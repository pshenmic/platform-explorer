const { describe, it, mock } = require('node:test')
const assert = require('node:assert').strict
const AiSearchService = require('../../src/services/AiSearchService')
const AiSearchDAO = require('../../src/dao/AiSearchDAO')
const { runExplorerTool } = require('../../src/services/AiDaoTools')
const constants = require('../../src/constants')

const sqlToolCall = {
  role: 'assistant',
  content: null,
  tool_calls: [{
    id: 'call_1',
    type: 'function',
    function: {
      name: 'run_sql',
      arguments: JSON.stringify({ sql: 'SELECT height FROM blocks ORDER BY height DESC LIMIT 1' })
    }
  }]
}

const answerMessage = { role: 'assistant', content: 'The latest block is 42.' }
const okMessage = { role: 'assistant', content: 'ok' }

// scripted OpenAI client: returns the given messages one by one and records
// the requests it received
const fakeClient = (messages) => {
  const requests = []
  let i = 0

  return {
    requests,
    chat: {
      completions: {
        create: async (request) => {
          requests.push(request)
          const { finish_reason: finishReason, ...message } = messages[Math.min(i++, messages.length - 1)]
          return { choices: [{ message, finish_reason: finishReason ?? 'stop' }] }
        }
      }
    }
  }
}

describe('AiSearchService', () => {
  describe('assertReadOnlySql()', () => {
    it('should accept a single select or with statement', () => {
      assert.equal(AiSearchDAO.assertReadOnlySql('SELECT 1;'), 'SELECT 1')
      assert.equal(AiSearchDAO.assertReadOnlySql('  with x as (select 1) select * from x  '), 'with x as (select 1) select * from x')
    })

    it('should reject writes, multiple statements and server-side functions', () => {
      for (const sql of [
        'DELETE FROM blocks',
        'UPDATE blocks SET height = 0',
        'DROP TABLE blocks',
        'SELECT 1; DELETE FROM blocks',
        "SELECT pg_read_file('/etc/passwd')",
        'SELECT lo_import(1)'
      ]) {
        assert.throws(() => AiSearchDAO.assertReadOnlySql(sql), /single SELECT/)
      }
    })

    it('should reject leading-wildcard LIKE patterns that force a full scan', () => {
      for (const sql of [
        "SELECT hash FROM state_transitions WHERE hash LIKE '%abc'",
        "SELECT hash FROM state_transitions WHERE hash LIKE '____'",
        "SELECT hash FROM state_transitions WHERE hash NOT LIKE '%abc'",
        // circumvention: a literal prefix does not make inner wildcards index-usable
        "SELECT hash FROM state_transitions WHERE hash LIKE 'a____%'"
      ]) {
        assert.throws(() => AiSearchDAO.assertReadOnlySql(sql), /LIKE patterns/)
      }

      for (const sql of [
        "SELECT hash FROM state_transitions WHERE hash LIKE 'ABC%'",
        "SELECT hash FROM state_transitions WHERE hash LIKE 'ABC'"
      ]) {
        assert.equal(AiSearchDAO.assertReadOnlySql(sql), sql)
      }
    })
  })

  describe('search()', () => {
    it('should answer with text after running the query', async () => {
      const client = fakeClient([okMessage, sqlToolCall, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      const executeSql = mock.method(service.aiSearchDAO, 'executeSql', async () => [{ height: 42 }])

      const result = await service.search('what is the latest block?')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(executeSql.mock.calls[0].arguments[0], 'SELECT height FROM blocks ORDER BY height DESC LIMIT 1')
      // moderation call plus one tool round plus the final-answer round
      assert.equal(client.requests.length, 3)
      // the model is free to answer with text instead of calling the tool
      assert.equal(client.requests[1].tool_choice, undefined)
      assert.equal(client.requests[1].enable_thinking, false)
      // the DAO catalog is offered before raw SQL
      assert.equal(client.requests[1].tools[0].function.name, 'shielded_pool')
      // the rows go back to the model, not to the user
      const toolMessage = client.requests[2].messages.find(m => m.role === 'tool')
      assert.equal(toolMessage.content, JSON.stringify([{ height: 42 }]))
    })

    // sequential execution would deadlock on the blocked first call and time out
    it('should run the tool calls of a round in parallel and keep their order', { timeout: 5000 }, async () => {
      const twoCalls = {
        role: 'assistant',
        content: null,
        tool_calls: ['SELECT 1', 'SELECT 2'].map((sql, i) => ({
          id: `call_${i + 1}`,
          type: 'function',
          function: { name: 'run_sql', arguments: JSON.stringify({ sql }) }
        }))
      }
      const client = fakeClient([okMessage, twoCalls, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      let releaseFirst
      const firstBlocked = new Promise(resolve => { releaseFirst = resolve })
      const started = []
      mock.method(service.aiSearchDAO, 'executeSql', async (sql) => {
        started.push(sql)
        if (sql === 'SELECT 1') {
          await firstBlocked
          return [{ n: 1 }]
        }

        // the second call only finishes while the first is still in flight
        releaseFirst()
        return [{ n: 2 }]
      })

      const result = await service.search('query')

      assert.equal(result, 'The latest block is 42.')
      assert.deepEqual(started, ['SELECT 1', 'SELECT 2'])
      const toolMessages = client.requests[2].messages.filter(m => m.role === 'tool')
      assert.deepEqual(toolMessages.map(m => m.tool_call_id), ['call_1', 'call_2'])
      assert.deepEqual(JSON.parse(toolMessages[0].content), [{ n: 1 }])
      assert.deepEqual(JSON.parse(toolMessages[1].content), [{ n: 2 }])
    })

    it('should retry with the error when the execution fails', async () => {
      const client = fakeClient([okMessage, sqlToolCall, sqlToolCall, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      let attempt = 0
      mock.method(service.aiSearchDAO, 'executeSql', async () => {
        if (attempt++ === 0) {
          throw new Error('column does not exist')
        }

        return [{ height: 42 }]
      })

      const result = await service.search('query')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests.length, 4)
      const toolMessage = client.requests[2].messages.find(m => m.role === 'tool')
      assert.match(toolMessage.content, /^ERROR: column does not exist/)
    })

    it('should give up after the round limit', async () => {
      const client = fakeClient([okMessage, sqlToolCall])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      mock.method(service.aiSearchDAO, 'executeSql', async () => { throw new Error('statement timeout') })

      await assert.rejects(service.search('query'), /round limit: statement timeout/)
      assert.equal(client.requests.length, constants.AI_SEARCH_MAX_ROUNDS + 1)
    })

    it('should reply with text without sql when no data is needed', async () => {
      const client = fakeClient([okMessage, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      const executeSql = mock.method(service.aiSearchDAO, 'executeSql', async () => [])

      const result = await service.search('hello')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests.length, 2)
      assert.equal(executeSql.mock.callCount(), 0)
    })

    it('should not execute sql when moderation rejects during the first agent round', async () => {
      const client = fakeClient([{ role: 'assistant', content: 'reject' }, sqlToolCall])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      const executeSql = mock.method(service.aiSearchDAO, 'executeSql', async () => [])

      await assert.rejects(service.search('query'), /rejected by moderation/)
      assert.equal(executeSql.mock.callCount(), 0)
    })

    it('should serve block lists through the optimized DAO tool with a lean projection', async () => {
      const client = fakeClient([okMessage, {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'call_1',
          type: 'function',
          function: { name: 'list_objects', arguments: JSON.stringify({ kind: 'blocks', limit: 500, order: 'sideways' }) }
        }]
      }, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      const getBlocks = mock.method(service.daos.blocks, 'getBlocks', async () => ({
        resultSet: [{ header: { height: 42, hash: 'AB', timestamp: new Date(0), validator: 7 }, txs: ['a', 'b'] }],
        pagination: { total: 1 }
      }))

      const result = await service.search('latest blocks')

      assert.equal(result, 'The latest block is 42.')
      // limit clamped to the row cap, unknown order fell back to desc
      assert.deepEqual(getBlocks.mock.calls[0].arguments.slice(0, 3), [1, 100, 'desc'])
      const toolMessage = client.requests[2].messages.find(m => m.role === 'tool')
      assert.deepEqual(JSON.parse(toolMessage.content), {
        total_count: 1,
        rows: [{ height: 42, hash: 'AB', timestamp: '1970-01-01T00:00:00.000Z', validator: 7, tx_count: 2 }]
      })
    })

    it('should resolve dpns names through the alias index tool', async () => {
      const client = fakeClient([okMessage, {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'call_1',
          type: 'function',
          function: { name: 'lookup_object', arguments: JSON.stringify({ kind: 'name', key: 'owl352-testnet.dash' }) }
        }]
      }, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      mock.method(service.daos.identities, 'getIdentitiesByDPNSName', async () => [{ identifier: 'ID', alias: 'owl352-testnet.dash', status: 'active' }])

      const result = await service.search('who is owl352-testnet.dash?')

      assert.equal(result, 'The latest block is 42.')
      const toolMessage = client.requests[2].messages.find(m => m.role === 'tool')
      assert.deepEqual(JSON.parse(toolMessage.content), [{ identifier: 'ID', alias: 'owl352-testnet.dash', status: 'active' }])
    })

    it('should convert shielded flows to DASH and call the DAO with boolean directions', async () => {
      const directions = []
      const daos = {
        transactions: {
          getShieldHistorySeries: async (from, to, interval, ms, direction) => {
            directions.push(direction)
            return [{ timestamp: '2026-12-01T00:00:00.000Z', data: { amount: direction ? 20e10 : 10e10 } }]
          },
          getShieldedStatistic: async () => ({ totalShieldedIn: '3000000000000', totalShieldedOut: '1000000000000', types: [] })
        }
      }

      const result = await runExplorerTool(daos, 'shielded_flow_series', { granularity: 'week' })

      // the house DAO takes a boolean, the model never sees it
      assert.deepEqual(directions, [true, false])
      assert.equal(result.rows[0].in_dash, 2)
      assert.equal(result.rows[0].out_dash, 1)
      // all-time net 20 DASH minus period net 1, plus the bucket net 1
      assert.equal(result.rows[0].cumulative_net_dash, 20)
    })

    it('should reject wrong enums and unknown tools with actionable errors', async () => {
      await assert.rejects(runExplorerTool({}, 'activity_series', { metric: 'nope' }), /metric must be one of/)
      await assert.rejects(runExplorerTool({}, 'shielded_flow_series', { granularity: 'fortnight' }), /granularity must be one of/)
      await assert.rejects(runExplorerTool({}, 'no_such_tool', {}), /unknown explorer tool/)
    })

    it('should reject a list call missing required filters before touching the database', async () => {
      const daos = { identities: { getDocumentsByIdentity: async () => { throw new Error('must not be called') } } }

      await assert.rejects(runExplorerTool(daos, 'list_objects', { kind: 'documents' }), /requires filters.owner/)
      await assert.rejects(runExplorerTool(daos, 'list_objects', { kind: 'documents', filters: { owner: '' } }), /requires filters.owner/)
    })

    it('should pass a not-found single-object lookup through as null, not a projection crash', async () => {
      const daos = { documents: { getDocumentByIdentifier: async () => null } }

      assert.equal(await runExplorerTool(daos, 'lookup_object', { kind: 'document', key: 'MISSING' }), null)
    })

    it('should not fall through to sql when a DAO lookup finds nothing', async () => {
      const client = fakeClient([okMessage, {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'call_1',
          type: 'function',
          function: { name: 'lookup_object', arguments: JSON.stringify({ kind: 'identity', key: 'MISSING' }) }
        }]
      }, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      mock.method(service.daos.identities, 'getIdentityByIdentifier', async () => null)
      const executeSql = mock.method(service.aiSearchDAO, 'executeSql', async () => { throw new Error('sql must not run') })

      const result = await service.search('who is MISSING?')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(executeSql.mock.callCount(), 0)
      const toolMessage = client.requests[2].messages.find(m => m.role === 'tool')
      assert.equal(toolMessage.content, 'null')
    })

    it('should force the answer once data is in hand and the round budget is spent', async () => {
      const client = fakeClient([okMessage, sqlToolCall, sqlToolCall, sqlToolCall, answerMessage])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      mock.method(service.aiSearchDAO, 'executeSql', async () => [{ height: 42 }])

      const result = await service.search('query')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests[constants.AI_SEARCH_FORCE_ANSWER_ROUND].tool_choice, 'none')
      assert.equal(client.requests[1].tool_choice, undefined)
    })

    it('should fail on an empty model response', async () => {
      const client = fakeClient([okMessage, { role: 'assistant', content: null }])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')

      await assert.rejects(service.search('query'), /empty model response/)
    })

    it('should ask for a shorter answer when the reply is truncated', async () => {
      const client = fakeClient([
        okMessage,
        { role: 'assistant', content: '| 1 | 8103', finish_reason: 'length' },
        answerMessage
      ])
      const service = new AiSearchService({}, client)

      mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
      mock.method(service.aiSearchDAO, 'executeSql', async () => [])

      const result = await service.search('last 101 blocks')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests.length, 3)
      // messages is a live array: find the correction, not the last element
      const correction = client.requests[2].messages.find(m => m.role === 'user' && /token limit/.test(m.content))
      assert.ok(correction)
    })

    it('should route the endpoint by key type', async () => {
      const saved = {
        QWENCLOUD_API_KEY: constants.QWENCLOUD_API_KEY,
        QWENCLOUD_BASE_URL: constants.QWENCLOUD_BASE_URL
      }

      try {
        constants.QWENCLOUD_BASE_URL = null

        constants.QWENCLOUD_API_KEY = 'sk-sp-test'
        assert.match((await new AiSearchService({}).getClient()).baseURL, /token-plan/)

        constants.QWENCLOUD_API_KEY = 'sk-test'
        assert.match((await new AiSearchService({}).getClient()).baseURL, /dashscope-intl/)

        constants.QWENCLOUD_BASE_URL = 'https://gateway.example/v1'
        assert.equal((await new AiSearchService({}).getClient()).baseURL, 'https://gateway.example/v1')
      } finally {
        Object.assign(constants, saved)
      }
    })

    it('should fail clearly when no api key is configured', async () => {
      const saved = constants.QWENCLOUD_API_KEY
      constants.QWENCLOUD_API_KEY = undefined

      try {
        const service = new AiSearchService({})
        await assert.rejects(service.search('query'), /not configured/)
      } finally {
        constants.QWENCLOUD_API_KEY = saved
      }
    })
  })
})
