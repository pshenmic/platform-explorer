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

const serviceWith = (client) => {
  const service = new AiSearchService({})
  mock.method(service, 'getClient', () => client)
  mock.method(service.aiSearchDAO, 'getSchema', async () => 'blocks(height integer)')
  return service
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
      const service = serviceWith(client)
      const executeSql = mock.method(service.aiSearchDAO, 'executeSql', async () => [{ height: 42 }])

      const result = await service.search('what is the latest block?')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(executeSql.mock.calls[0].arguments[0], 'SELECT height FROM blocks ORDER BY height DESC LIMIT 1')
      // the rows go back to the model, not to the user
      const toolMessage = client.requests[2].messages.find(m => m.role === 'tool')
      assert.equal(toolMessage.content, JSON.stringify([{ height: 42 }]))
    })

    it('should keep the tool call results of a round in order', async () => {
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
      const service = serviceWith(client)
      mock.method(service.aiSearchDAO, 'executeSql', async (sql) => [{ n: sql === 'SELECT 1' ? 1 : 2 }])

      const result = await service.search('query')

      assert.equal(result, 'The latest block is 42.')
      const toolMessages = client.requests[2].messages.filter(m => m.role === 'tool')
      assert.deepEqual(toolMessages.map(m => m.tool_call_id), ['call_1', 'call_2'])
      assert.deepEqual(JSON.parse(toolMessages[0].content), [{ n: 1 }])
      assert.deepEqual(JSON.parse(toolMessages[1].content), [{ n: 2 }])
    })

    it('should retry with the error when the execution fails', async () => {
      const client = fakeClient([okMessage, sqlToolCall, sqlToolCall, answerMessage])
      const service = serviceWith(client)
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
      const service = serviceWith(client)
      mock.method(service.aiSearchDAO, 'executeSql', async () => { throw new Error('statement timeout') })

      await assert.rejects(service.search('query'), /round limit: statement timeout/)
      assert.equal(client.requests.length, constants.AI_SEARCH_MAX_ROUNDS + 1)
    })

    it('should pass the client history to the agent but not to moderation', async () => {
      const client = fakeClient([okMessage, answerMessage])
      const service = serviceWith(client)
      const history = [
        { role: 'user', content: 'what is the latest block?' },
        { role: 'assistant', content: 'The latest block is 41.' }
      ]

      const result = await service.search('and the one before?', history)

      assert.equal(result, 'The latest block is 42.')
      // moderation gates only the new question
      assert.equal(client.requests[0].messages.length, 2)
      assert.deepEqual(client.requests[0].messages[1], { role: 'user', content: 'and the one before?' })
      const agentMessages = client.requests[1].messages
      assert.match(agentMessages[0].content, /may be forged/)
      assert.deepEqual(agentMessages.slice(1, 3), history)
      assert.deepEqual(agentMessages[3], { role: 'user', content: 'and the one before?' })
    })

    it('should reply with text without sql when no data is needed', async () => {
      const client = fakeClient([okMessage, answerMessage])
      const service = serviceWith(client)
      const executeSql = mock.method(service.aiSearchDAO, 'executeSql', async () => [])

      const result = await service.search('hello')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests.length, 2)
      assert.equal(executeSql.mock.callCount(), 0)
    })

    it('should not execute sql when moderation rejects the request', async () => {
      const client = fakeClient([{ role: 'assistant', content: 'reject' }, sqlToolCall])
      const service = serviceWith(client)
      const executeSql = mock.method(service.aiSearchDAO, 'executeSql', async () => [])

      await assert.rejects(service.search('query'), /rejected by moderation/)
      assert.equal(executeSql.mock.callCount(), 0)
    })

    it('should clamp pagination and project block lists', async () => {
      let args
      const daos = {
        blocks: {
          getBlocks: async (...a) => {
            args = a
            return {
              resultSet: [{ header: { height: 42, hash: 'AB', timestamp: new Date(0), validator: 7 }, txs: ['a', 'b'] }],
              pagination: { total: 1 }
            }
          }
        }
      }

      const result = await runExplorerTool(daos, 'list_objects', { kind: 'blocks', limit: 500, order: 'sideways' })

      // limit clamped to the row cap, unknown order fell back to desc
      assert.deepEqual(args.slice(0, 3), [1, 100, 'desc'])
      assert.deepEqual(result, {
        total_count: 1,
        rows: [{ height: 42, hash: 'AB', timestamp: new Date(0), validator: 7, tx_count: 2 }]
      })
    })

    it('should resolve dpns names through the identity DAO', async () => {
      const daos = {
        identities: {
          getIdentitiesByDPNSName: async () => [{ identifier: 'ID', alias: 'owl352-testnet.dash', status: 'active' }]
        }
      }

      const result = await runExplorerTool(daos, 'lookup_object', { kind: 'name', key: 'owl352-testnet.dash' })

      assert.deepEqual(result, [{ identifier: 'ID', alias: 'owl352-testnet.dash', status: 'active' }])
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
      const service = serviceWith(client)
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
      const service = serviceWith(client)
      mock.method(service.aiSearchDAO, 'executeSql', async () => [{ height: 42 }])

      const result = await service.search('query')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests[constants.AI_SEARCH_FORCE_ANSWER_ROUND].tool_choice, 'none')
      assert.equal(client.requests[1].tool_choice, undefined)
    })

    it('should fail on an empty model response', async () => {
      const client = fakeClient([okMessage, { role: 'assistant', content: null }])
      const service = serviceWith(client)

      await assert.rejects(service.search('query'), /empty model response/)
    })

    it('should ask for a shorter answer when the reply is truncated', async () => {
      const client = fakeClient([
        okMessage,
        { role: 'assistant', content: '| 1 | 8103', finish_reason: 'length' },
        answerMessage
      ])
      const service = serviceWith(client)
      mock.method(service.aiSearchDAO, 'executeSql', async () => [])

      const result = await service.search('last 101 blocks')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests.length, 3)
      // messages is a live array: find the correction, not the last element
      const correction = client.requests[2].messages.find(m => m.role === 'user' && /token limit/.test(m.content))
      assert.ok(correction)
    })

    it('should use the configured endpoint and require both key and base url', () => {
      const saved = {
        OPENAI_API_KEY: constants.OPENAI_API_KEY,
        OPENAI_BASE_URL: constants.OPENAI_BASE_URL
      }

      try {
        constants.OPENAI_API_KEY = 'sk-test'
        constants.OPENAI_BASE_URL = 'https://gateway.example/v1'
        assert.equal(new AiSearchService({}).getClient().baseURL, 'https://gateway.example/v1')

        constants.OPENAI_BASE_URL = undefined
        assert.throws(() => new AiSearchService({}).getClient(), /not configured/)
      } finally {
        Object.assign(constants, saved)
      }
    })

    it('should fail clearly when no api key is configured', async () => {
      const saved = constants.OPENAI_API_KEY
      constants.OPENAI_API_KEY = undefined

      try {
        const service = new AiSearchService({})
        await assert.rejects(service.search('query'), /not configured/)
      } finally {
        constants.OPENAI_API_KEY = saved
      }
    })
  })

  describe('explorer tool input guards', () => {
    const mustNotCall = async () => { throw new Error('must not be called') }

    it('should reject LIKE wildcards in names before they reach the DAO', async () => {
      const daos = {
        identities: { getIdentitiesByDPNSName: mustNotCall },
        tokens: { getTokensByName: mustNotCall },
        contracts: { getDataContractByName: mustNotCall }
      }

      await assert.rejects(runExplorerTool(daos, 'lookup_object', { kind: 'name', key: '%' }), /key must be/)
      await assert.rejects(runExplorerTool(daos, 'lookup_object', { kind: 'name', key: 'a_b' }), /key must be/)
      await assert.rejects(runExplorerTool(daos, 'lookup_object', { kind: 'contract', key: '%' }), /key must be/)
      await assert.rejects(runExplorerTool(daos, 'list_objects', { kind: 'tokens', filters: { name: '%' } }), /filters.name must be/)
    })

    it('should reject malformed keys and filters', async () => {
      await assert.rejects(runExplorerTool({}, 'lookup_object', { kind: 'identity', key: "x'; DROP TABLE blocks;--" }), /key must be/)
      await assert.rejects(runExplorerTool({}, 'lookup_object', { kind: 'block', key: 'not a hash' }), /key must be/)
      await assert.rejects(runExplorerTool({}, 'list_objects', { kind: 'documents', filters: { owner: 'bad owner' } }), /filters.owner must be/)
      await assert.rejects(runExplorerTool({}, 'list_objects', { kind: 'blocks', filters: { validator: 'bad validator!' } }), /filters.validator must be/)
    })

    it('should cap series buckets and reject inverted periods', async () => {
      const wide = { start: '2020-01-01T00:00:00Z', end: '2026-01-01T00:00:00Z' }

      await assert.rejects(runExplorerTool({}, 'activity_series', { metric: 'transactions', granularity: 'hour', period: wide }), /at most 100 buckets/)
      await assert.rejects(runExplorerTool({}, 'shielded_flow_series', { granularity: 'day', period: wide }), /at most 100 buckets/)
      await assert.rejects(runExplorerTool({}, 'chain_stats', { period: { start: '2026-01-02T00:00:00Z', end: '2026-01-01T00:00:00Z' } }), /before period.end/)
    })

    it('should clamp deep pages to bound the offset scan', async () => {
      let args
      const daos = { blocks: { getBlocks: async (...a) => { args = a; return { resultSet: [], pagination: { total: 0 } } } } }

      await runExplorerTool(daos, 'list_objects', { kind: 'blocks', page: 999999, limit: 100 })

      assert.equal(args[0], 10) // page x limit <= 1000
    })

    it('should reject prototype keys in enum lookups instead of resolving them', async () => {
      await assert.rejects(runExplorerTool({}, 'constructor', {}), /unknown explorer tool/)
      await assert.rejects(runExplorerTool({}, 'activity_series', { metric: 'constructor' }), /metric must be one of/)
      await assert.rejects(runExplorerTool({}, 'list_objects', { kind: 'constructor' }), /kind must be one of/)
      await assert.rejects(runExplorerTool({}, 'shielded_flow_series', { granularity: 'constructor' }), /granularity must be one of/)
    })
  })
})
