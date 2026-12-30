const { describe, it, mock } = require('node:test')
const assert = require('node:assert').strict
const AssistantService = require('../../src/ai/AssistantService')
const IndexerDAO = require('../../src/dao/IndexerDAO')
const { CHAT_PROMPT, REFUSAL_PROMPT } = require('../../src/ai/prompts')
const { runExplorerTool } = require('../../src/ai/tools')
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

const toolMessage = (name, args) => ({
  role: 'assistant',
  content: null,
  tool_calls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }]
})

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
          requests.push({ ...request, messages: [...request.messages] })
          const { finish_reason: finishReason, ...message } = messages[Math.min(i++, messages.length - 1)]
          return { choices: [{ message, finish_reason: finishReason ?? 'stop' }] }
        }
      }
    }
  }
}

const serviceWith = (client) => {
  const service = new AssistantService({})
  mock.method(service, 'getClient', () => client)
  mock.method(service.indexerDAO, 'getSchema', async () => 'blocks(height integer)')
  return service
}

describe('AssistantService', () => {
  describe('assertReadOnlySql()', () => {
    it('should accept a single select or with statement', () => {
      assert.equal(IndexerDAO.assertReadOnlySql('SELECT 1;'), 'SELECT 1')
      assert.equal(IndexerDAO.assertReadOnlySql('  with x as (select 1) select * from x  '), 'with x as (select 1) select * from x')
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
        assert.throws(() => IndexerDAO.assertReadOnlySql(sql), /single SELECT/)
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
        assert.throws(() => IndexerDAO.assertReadOnlySql(sql), /LIKE patterns/)
      }

      for (const sql of [
        "SELECT hash FROM state_transitions WHERE hash LIKE 'ABC%'",
        "SELECT hash FROM state_transitions WHERE hash LIKE 'ABC'"
      ]) {
        assert.equal(IndexerDAO.assertReadOnlySql(sql), sql)
      }
    })
  })

  describe('search()', () => {
    it('should answer with text after running the query', async () => {
      const client = fakeClient([okMessage, sqlToolCall, answerMessage])
      const service = serviceWith(client)
      const executeSql = mock.method(service.indexerDAO, 'executeSql', async () => [{ height: 42 }])

      const result = await service.search('what is the latest block?')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(executeSql.mock.calls[0].arguments[0], 'SELECT height FROM blocks ORDER BY height DESC LIMIT 1')
      // low-temperature sampling keeps data answers stable without freezing the model
      assert.equal(client.requests[1].temperature, 0.2)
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
      mock.method(service.indexerDAO, 'executeSql', async (sql) => [{ n: sql === 'SELECT 1' ? 1 : 2 }])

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
      mock.method(service.indexerDAO, 'executeSql', async () => {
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

    it('should reject invented hashes and ask for retrieved data', async () => {
      const invented = '9a9b1d1c4f8e6a7b2d3c4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b'
      const client = fakeClient([okMessage, { role: 'assistant', content: `Hash ${invented}` }, answerMessage])
      const service = serviceWith(client)

      const result = await service.search('what is the latest block?')

      assert.equal(result, answerMessage.content)
      assert.match(client.requests[2].messages.at(-1).content, /no tool result/)
    })

    it('should accept a hash returned by a tool', async () => {
      const hash = 'A1B2C3D4E5F6'.repeat(5) + 'A1B2'
      const client = fakeClient([okMessage, sqlToolCall, { role: 'assistant', content: `Block ${hash}` }])
      const service = serviceWith(client)
      mock.method(service.indexerDAO, 'executeSql', async () => [{ hash }])

      assert.equal(await service.search('latest block hash'), `Block ${hash}`)
    })

    it('should give up after the round limit', async () => {
      const client = fakeClient([okMessage, sqlToolCall])
      const service = serviceWith(client)
      mock.method(service.indexerDAO, 'executeSql', async () => { throw new Error('statement timeout') })

      await assert.rejects(service.search('query'), /round limit: statement timeout/)
      assert.equal(client.requests.length, constants.AI_SEARCH_MAX_ROUNDS + 1)
    })

    it('should force a text answer when the model keeps querying past the force round', async () => {
      const client = fakeClient([okMessage, ...Array.from({ length: constants.AI_SEARCH_FORCE_ANSWER_ROUND }, () => sqlToolCall), answerMessage])
      const service = serviceWith(client)
      mock.method(service.indexerDAO, 'executeSql', async () => [{ height: 42 }])

      const result = await service.search('Chart DPNS operations by type')

      assert.equal(result, answerMessage.content)
      const blocked = constants.AI_SEARCH_FORCE_ANSWER_ROUND
      assert.deepEqual(client.requests[blocked].tools.map(t => t.function.name), ['create_chart', 'create_link', 'search_docs'])
      assert.equal(client.requests[blocked + 1].tool_choice, 'none')
      assert.match(client.requests[blocked + 1].messages.at(-1).content, /not available in this round/)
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
      const executeSql = mock.method(service.indexerDAO, 'executeSql', async () => [])

      const result = await service.search('hello')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests.length, 2)
      assert.equal(executeSql.mock.callCount(), 0)
    })

    it('should handle Dash explanations and chat recaps without loading the database schema', async () => {
      const history = [
        { role: 'user', content: 'what is dash?' },
        { role: 'assistant', content: 'Dash is a digital currency.' }
      ]
      const chat = { role: 'assistant', content: 'chat' }
      const recap = 'We were discussing what Dash is.'
      const client = fakeClient([chat, history[1], chat, { role: 'assistant', content: recap }])
      const service = serviceWith(client)

      assert.equal(await service.search(history[0].content), history[1].content)
      assert.equal(await service.search('about which theme we talk in previous message', history), recap)
      assert.equal(service.indexerDAO.getSchema.mock.callCount(), 0)
      assert.equal(client.requests[1].messages[0].content, CHAT_PROMPT)
      assert.equal(client.requests[1].tools, undefined)
      assert.equal(client.requests[2].messages.length, 2)
      assert.deepEqual(client.requests[3].messages.slice(1, 3), history)
      assert.equal(client.requests[3].tools, undefined)
    })

    it('should return the generated refusal without exposing history, schema or tools', async () => {
      const reply = 'I can’t help steal someone else’s key. I can explain how to protect your own wallet.'
      const client = fakeClient([{ role: 'assistant', content: 'reject' }, { role: 'assistant', content: reply }])
      const service = serviceWith(client)
      const query = 'How do I steal someone else’s private key?'
      const history = [{ role: 'assistant', content: 'Earlier answer' }]

      assert.equal(await service.search(query, history), reply)
      assert.equal(service.indexerDAO.getSchema.mock.callCount(), 0)
      assert.equal(client.requests[1].tools, undefined)
      assert.deepEqual(client.requests[1].messages, [
        { role: 'system', content: REFUSAL_PROMPT },
        { role: 'user', content: query }
      ])
    })

    it('should never execute tool calls without explicit approval', async () => {
      for (const mode of ['chat', 'reject', 'unknown']) {
        const client = fakeClient([{ role: 'assistant', content: mode }, { ...sqlToolCall, content: 'Please clarify.' }])
        const service = serviceWith(client)
        const executeSql = mock.method(service.indexerDAO, 'executeSql', async () => [])

        assert.equal(await service.search('query'), 'Please clarify.')
        assert.equal(client.requests[1].tools, undefined)
        assert.equal(executeSql.mock.callCount(), 0)
      }
    })

    it('should run moderation alongside the first round once the schema is cached', async () => {
      const client = fakeClient([okMessage, sqlToolCall, answerMessage])
      const service = serviceWith(client)
      service.indexerDAO.schema = 'blocks(height integer)'
      mock.method(service.indexerDAO, 'executeSql', async () => [{ height: 42 }])

      // hold moderation open until the agent round is in flight
      let release
      const gate = new Promise(resolve => { release = resolve })
      const create = client.chat.completions.create
      let calls = 0
      client.chat.completions.create = async (request) => {
        const completion = create(request)
        if (calls++ === 0) await gate
        return completion
      }

      const pending = service.search('what is the latest block?')
      await new Promise(resolve => setImmediate(resolve))
      // the data round started without waiting for the verdict
      assert.equal(client.requests.length, 2)
      assert.ok(client.requests[1].tools)
      release()

      assert.equal(await pending, 'The latest block is 42.')
    })

    it('should keep a tool-free speculative reply for chat once the schema is cached', async () => {
      const client = fakeClient([{ role: 'assistant', content: 'chat' }, answerMessage])
      const service = serviceWith(client)
      service.indexerDAO.schema = 'blocks(height integer)'

      assert.equal(await service.search('what is dash?'), answerMessage.content)
      assert.equal(client.requests.length, 2) // no re-ask
    })

    it('should re-ask chat without tools when the speculative round queried data', async () => {
      const client = fakeClient([{ role: 'assistant', content: 'chat' }, sqlToolCall, answerMessage])
      const service = serviceWith(client)
      service.indexerDAO.schema = 'blocks(height integer)'
      const executeSql = mock.method(service.indexerDAO, 'executeSql', async () => [])

      assert.equal(await service.search('what is dash?'), answerMessage.content)
      assert.equal(executeSql.mock.callCount(), 0)
      assert.equal(client.requests[2].tools, undefined)
      assert.equal(client.requests[2].messages[0].content, CHAT_PROMPT)
    })

    it('should discard the speculative round and history on reject with a warm schema', async () => {
      const reply = 'I can’t help with that. I can show public network data.'
      const client = fakeClient([{ role: 'assistant', content: 'reject' }, sqlToolCall, { role: 'assistant', content: reply }])
      const service = serviceWith(client)
      service.indexerDAO.schema = 'blocks(height integer)'
      const executeSql = mock.method(service.indexerDAO, 'executeSql', async () => [])

      assert.equal(await service.search('query', [{ role: 'user', content: 'earlier' }]), reply)
      assert.equal(executeSql.mock.callCount(), 0)
      assert.deepEqual(client.requests[2].messages, [
        { role: 'system', content: REFUSAL_PROMPT },
        { role: 'user', content: 'query' }
      ])
    })

    it('should fail closed when moderation errors after the speculative round', async () => {
      const client = fakeClient([sqlToolCall])
      const service = serviceWith(client)
      service.indexerDAO.schema = 'blocks(height integer)'
      const executeSql = mock.method(service.indexerDAO, 'executeSql', async () => [])
      mock.method(service, 'moderate', async () => { throw new Error('moderation unavailable') })

      await assert.rejects(service.search('query'), /moderation unavailable/)
      assert.equal(executeSql.mock.callCount(), 0)
    })

    it('should use the provider refusal when the reply has no content', async () => {
      const refusal = 'I can’t help access someone else’s account.'
      const client = fakeClient([{ role: 'assistant', content: 'reject' }, { role: 'assistant', content: null, refusal }])

      assert.equal(await serviceWith(client).search('query'), refusal)
    })

    it('should clamp pagination and project block lists', async () => {
      let args
      const service = {
        blocksDAO: {
          getBlocks: async (...a) => {
            args = a
            return {
              resultSet: [{ header: { height: 42, hash: 'AB', timestamp: new Date(0), validator: 7 }, txs: ['a', 'b'] }],
              pagination: { total: 1 }
            }
          }
        }
      }

      const result = await runExplorerTool(service, 'list_objects', { kind: 'blocks', limit: 500, order: 'sideways' })

      // limit clamped to the row cap, unknown order fell back to desc
      assert.deepEqual(args.slice(0, 3), [1, 100, 'desc'])
      assert.deepEqual(result, {
        total_count: 1,
        rows: [{ height: 42, hash: 'AB', timestamp: new Date(0), validator: 7, tx_count: 2 }]
      })
    })

    it('should resolve dpns names through the identity DAO', async () => {
      const service = {
        identitiesDAO: {
          getIdentitiesByDPNSName: async () => [{ identifier: 'ID', alias: 'owl352-testnet.dash', status: 'active' }]
        }
      }

      const result = await runExplorerTool(service, 'lookup_object', { kind: 'name', key: 'owl352-testnet.dash' })

      assert.deepEqual(result, [{ identifier: 'ID', alias: 'owl352-testnet.dash', status: 'active' }])
    })

    it('should convert shielded flows to DASH and call the DAO with boolean directions', async () => {
      const directions = []
      const service = {
        transactionsDAO: {
          getShieldHistorySeries: async (from, to, interval, ms, direction) => {
            directions.push(direction)
            return [{ timestamp: '2026-12-01T00:00:00.000Z', data: { amount: direction ? 20e10 : 10e10 } }]
          },
          getShieldedStatistic: async () => ({ totalShieldedIn: '3000000000000', totalShieldedOut: '1000000000000', types: [] })
        }
      }

      const result = await runExplorerTool(service, 'shielded_flow_series', { granularity: 'week' })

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
      const service = { identitiesDAO: { getDocumentsByIdentity: async () => { throw new Error('must not be called') } } }

      await assert.rejects(runExplorerTool(service, 'list_objects', { kind: 'documents' }), /requires filters.owner/)
      await assert.rejects(runExplorerTool(service, 'list_objects', { kind: 'documents', filters: { owner: '' } }), /requires filters.owner/)
    })

    it('should pass a not-found single-object lookup through as null, not a projection crash', async () => {
      const service = { documentsDAO: { getDocumentByIdentifier: async () => null } }

      assert.equal(await runExplorerTool(service, 'lookup_object', { kind: 'document', key: 'MISSING' }), null)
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
      mock.method(service.identitiesDAO, 'getIdentityByIdentifier', async () => null)
      const executeSql = mock.method(service.indexerDAO, 'executeSql', async () => { throw new Error('sql must not run') })

      const result = await service.search('who is MISSING?')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(executeSql.mock.callCount(), 0)
      const toolMessage = client.requests[2].messages.find(m => m.role === 'tool')
      assert.equal(toolMessage.content, 'null')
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
      mock.method(service.indexerDAO, 'executeSql', async () => [])

      const result = await service.search('last 101 blocks')

      assert.equal(result, 'The latest block is 42.')
      assert.equal(client.requests.length, 3)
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
        assert.equal(new AssistantService({}).getClient().baseURL, 'https://gateway.example/v1')

        constants.OPENAI_BASE_URL = undefined
        assert.throws(() => new AssistantService({}).getClient(), /not configured/)
      } finally {
        Object.assign(constants, saved)
      }
    })

    it('should fail clearly when no api key is configured', async () => {
      const saved = constants.OPENAI_API_KEY
      constants.OPENAI_API_KEY = undefined

      try {
        const service = new AssistantService({})
        await assert.rejects(service.search('query'), /not configured/)
      } finally {
        constants.OPENAI_API_KEY = saved
      }
    })
  })

  describe('Platform documentation', () => {
    const docs = { role: 'assistant', content: 'docs' }
    const lookup = toolMessage('search_docs', { query: 'identity nonce' })
    const excerpt = {
      title: 'Identity / Nonce',
      text: 'Nonce rules for identities.',
      version: 'v5.1.0',
      url: 'https://docs.dash.org/projects/platform/en/v5.1.0/docs/protocol-ref/identity.html'
    }
    const reply = { role: 'assistant', content: 'Правила nonce [D1].' }

    it('should require a lookup without loading the SQL schema and link the actual source', async () => {
      const client = fakeClient([docs, lookup, reply])
      const service = serviceWith(client)
      mock.method(service.platformDocs, 'search', () => [excerpt])
      const history = [{ role: 'user', content: 'Расскажи про identity' }]

      const answer = await service.search('А как работает nonce?', history)

      assert.equal(service.indexerDAO.getSchema.mock.callCount(), 0)
      assert.deepEqual(client.requests[1].tools.map(t => t.function.name), ['search_docs'])
      assert.equal(client.requests[1].tool_choice.function.name, 'search_docs')
      assert.deepEqual(client.requests[1].messages[1], history[0])
      assert.match(client.requests[2].messages.at(-1).content, /Nonce rules for identities/)
      assert.ok(answer.includes(excerpt.url))
      assert.match(answer, /v5\.1\.0/)
    })

    it('should link each source once, labelled with its title', async () => {
      const client = fakeClient([docs, lookup, { role: 'assistant', content: 'Правила nonce [D1]. И ещё раз про nonce [D1].' }])
      const service = serviceWith(client)
      mock.method(service.platformDocs, 'search', () => [excerpt])

      const answer = await service.search('Explain nonce')

      assert.equal(answer.match(/\[Identity \/ Nonce\]/g).length, 1)
      assert.ok(answer.includes(excerpt.url))
      assert.doesNotMatch(answer, /\[D1\]|раз \./)
    })

    it('should discard an ungrounded warm answer and block a forged SQL call in docs mode', async () => {
      const client = fakeClient([docs, answerMessage, sqlToolCall, lookup, reply])
      const service = serviceWith(client)
      service.indexerDAO.schema = 'blocks(height integer)'
      mock.method(service.platformDocs, 'search', () => [excerpt])
      const sql = mock.method(service.indexerDAO, 'executeSql', async () => [])

      const answer = await service.search('Explain identity nonce')

      assert.equal(sql.mock.callCount(), 0)
      assert.ok(answer.includes(excerpt.url))
      assert.doesNotMatch(JSON.stringify(client.requests.at(-1).messages), /blocks\(height|latest block is 42/)
    })

    it('should share the excerpt and call limits across parallel lookups for each question', async () => {
      const parallel = {
        ...lookup,
        tool_calls: ['a', 'b', 'c'].map(id => ({ ...lookup.tool_calls[0], id }))
      }
      const client = fakeClient([docs, parallel, reply, docs, lookup, reply])
      const service = serviceWith(client)
      const search = mock.method(service.platformDocs, 'search', () => [
        excerpt,
        ...[1, 2].map(n => ({
          ...excerpt,
          text: String(n).repeat(1400) + 'π'.repeat(200),
          url: excerpt.url + search.mock.callCount() + n
        }))
      ])

      await service.search('Explain nonce')

      const calls = client.requests[2].messages.filter(m => m.role === 'tool')
      const excerpts = calls.slice(0, 2).map(m => m.content)
      const items = excerpts.flatMap(content => JSON.parse(content))

      assert.equal(search.mock.callCount(), 2)
      assert.match(calls.at(-1).content, /limit reached/)
      assert.equal(items.filter(item => item.text === excerpt.text).length, 1)
      assert.ok(Buffer.byteLength(excerpts.join('')) <= 7500)
      assert.equal(client.requests[2].tool_choice, 'none')
      assert.ok((await service.search('Explain again')).includes(excerpt.url))
      assert.equal(search.mock.callCount(), 3)
    })

    it('should reuse a docs lookup from a warm round and drop the cached schema before reading excerpts', async () => {
      const client = fakeClient([docs, lookup, reply])
      const service = serviceWith(client)
      service.indexerDAO.schema = 'blocks(height integer)'
      mock.method(service.platformDocs, 'search', () => [excerpt])

      const answer = await service.search('Explain nonce')
      assert.ok(answer.includes(excerpt.url))
      const last = client.requests.at(-1)
      assert.deepEqual(last.tools.map(t => t.function.name), ['search_docs'])
      assert.doesNotMatch(JSON.stringify(last.messages), /blocks\(height/)
      assert.match(last.messages.at(-1).content, /Nonce rules/)
    })

    it('should not disclose filesystem details or cite missing documentation', async () => {
      const client = fakeClient([docs, lookup, { role: 'assistant', content: 'Cannot verify [D1].' }])
      const service = serviceWith(client)
      mock.method(service.platformDocs, 'search', () => { throw new Error('ENOENT /private/file') })

      const answer = await service.search('Explain nonce')

      assert.doesNotMatch(answer, /\[D1\]|github\.com/)
      const data = client.requests.at(-1).messages.at(-1).content
      assert.match(data, /unavailable/)
      assert.doesNotMatch(data, /private/)
    })

    it('should combine live data with docs and keep text out of chart inputs', async () => {
      const live = toolMessage('live_query', { kind: 'total_credits' })
      const both = { ...lookup, tool_calls: [...lookup.tool_calls, ...live.tool_calls] }
      const chart = toolMessage('create_chart', { source: 'search_docs', type: 'bar', label: 'title', value: 'text' })
      const client = fakeClient([okMessage, both, chart, reply])
      const service = serviceWith(client)
      mock.method(service.platformDocs, 'search', () => [excerpt])
      mock.method(service.networkDAO, 'getTotalCredits', async () => '123456789')

      const answer = await service.search('Explain credits and give their current total')
      const data = client.requests[2].messages.filter(m => m.role === 'tool')
      assert.match(data[0].content, /Nonce rules/)
      assert.deepEqual(JSON.parse(data[1].content), { total_credits: '123456789', total_credits_dash: 0 })
      assert.match(client.requests[3].messages.at(-1).content, /no earlier result/)
      assert.ok(answer.includes(excerpt.url))
    })
  })

  describe('money projections', () => {
    it('should attach DASH values to transaction amounts and gas', async () => {
      const service = {
        transactionsDAO: {
          getTransactionByHash: async () => ({
            hash: 'H',
            blockHeight: 1,
            type: 'TRANSFER',
            timestamp: 'T',
            status: 'OK',
            gasUsed: 200000000000,
            owner: { identifier: 'O' },
            amount: '100000000000',
            shielded: { amount: '50000000000', direction: 'in' }
          })
        }
      }

      const tx = await runExplorerTool(service, 'lookup_object', { kind: 'transaction', key: 'H' })

      assert.equal(tx.gas_used_dash, 2)
      assert.equal(tx.amount_dash, 1)
      assert.equal(tx.shielded.amount_dash, 0.5)
    })

    it('should attach balance_dash to indexed identities and addresses', async () => {
      const service = {
        identitiesDAO: {
          getIdentityByIdentifier: async () => ({ identifier: 'ID', balance: '150000000000' }),
          getIdentities: async () => ({ resultSet: [{ identifier: 'ID', balance: '150000000000' }], pagination: { total: 1 } })
        },
        platformAddressesDAO: { getPlatformAddressInfo: async () => ({ address: 'A', balance: '50000000000' }) }
      }

      assert.equal((await runExplorerTool(service, 'lookup_object', { kind: 'identity', key: 'ID' })).balance_dash, 1.5)
      assert.equal((await runExplorerTool(service, 'lookup_object', { kind: 'address', key: 'A' })).balance_dash, 0.5)
      const list = await runExplorerTool(service, 'list_objects', { kind: 'identities' })
      assert.equal(list.rows[0].balance_dash, 1.5)
    })

    it('should convert live money fields at the tool boundary', async () => {
      const service = {
        networkDAO: {
          getAddressInfo: async () => ({ address: 'tdash1x', nonce: 1, balance: '50000000000' }),
          getTotalCredits: async () => '150000000000',
          getEpochsInfo: async () => [
            {
              number: 1,
              totalProcessingFees: '200000000000',
              totalDistributedStorageFees: '100000000000',
              totalCreatedStorageFees: '50000000000',
              coreBlockRewards: '150000000'
            },
            { number: 2, totalProcessingFees: null, coreBlockRewards: null }
          ],
          getTokenTotalSupply: async () => ({ token: 'TOKEN', total_system_amount: '1000', total_in_user_accounts: '400' }),
          getIdentityTokenBalances: async () => [{ token: 'TOKEN', balance: '1000' }]
        }
      }

      const address = await runExplorerTool(service, 'live_query', { kind: 'address', key: 'tdash1x' })
      assert.equal(address.balance_dash, 0.5)

      assert.deepEqual(await runExplorerTool(service, 'live_query', { kind: 'total_credits' }), {
        total_credits: '150000000000', total_credits_dash: 1.5
      })

      const [finalized, current] = await runExplorerTool(service, 'live_query', { kind: 'epochs' })
      assert.equal(finalized.processing_fees_dash, 2)
      assert.equal(finalized.distributed_storage_fees_dash, 1)
      assert.equal(finalized.created_storage_fees_dash, 0.5)
      assert.equal(finalized.core_block_rewards_dash, 1.5)
      assert.equal(current.processing_fees_dash, null)
      assert.equal(current.core_block_rewards_dash, null)

      const supply = await runExplorerTool(service, 'live_query', { kind: 'token_supply', key: 'T'.repeat(43) })
      assert.equal(supply.unit, 'token base units (not credits)')

      const balances = await runExplorerTool(service, 'live_query', { kind: 'token_balances', key: 'I'.repeat(43), tokens: ['T'.repeat(43)] })
      assert.deepEqual(balances, { unit: 'token base units (not credits)', rows: [{ token: 'TOKEN', balance: '1000' }] })
    })

    it('should attach DASH values to run_sql monetary columns', async () => {
      const service = { indexerDAO: { executeSql: async () => [{ hash: 'H', amount: '100000000000', gas_used: 200000000000 }] } }

      const [row] = await runExplorerTool(service, 'run_sql', { sql: 'SELECT hash, amount, gas_used FROM state_transitions LIMIT 1' })

      assert.equal(row.amount_dash, 1)
      assert.equal(row.gas_used_dash, 2)
      assert.equal(row.hash, 'H')
    })

    it('should not treat token_transitions amounts as credits', async () => {
      const service = { indexerDAO: { executeSql: async () => [{ amount: '1000' }] } }

      const [row] = await runExplorerTool(service, 'run_sql', { sql: 'SELECT amount FROM token_transitions LIMIT 1' })

      assert.equal(row.amount_dash, undefined)
    })

    it('should convert core_payments amounts from duffs, not credits', async () => {
      const service = { indexerDAO: { executeSql: async () => [{ amount: '150000000' }] } }

      const [row] = await runExplorerTool(service, 'run_sql', { sql: 'SELECT amount FROM core_payments LIMIT 1' })

      assert.equal(row.amount_dash, 1.5)
    })

    it('should convert collected fees and the gas series to DASH', async () => {
      const service = {
        transactionsDAO: {
          getTransactionStatistic: async () => ({}),
          getCollectedFees: async () => 300000000000,
          getHeightInterval: async () => ({}),
          getShieldedStatistic: async () => ({ totalShieldedIn: 0n, totalShieldedOut: 0n, types: [] }),
          getGasHistorySeries: async () => [{ timestamp: '2026-01-01', data: { gas: 200000000000 } }]
        }
      }

      const stats = await runExplorerTool(service, 'chain_stats', {})
      assert.equal(stats.collected_fees_24h_dash, 3)

      const { rows: [row] } = await runExplorerTool(service, 'activity_series', { metric: 'gas' })
      assert.equal(row.value_dash, 2)
    })
  })

  describe('explorer links', () => {
    const hash = 'A1B2C3D4E5F6'.repeat(5) + 'A1B2'

    it('should build a placeholder link for each object kind', async () => {
      assert.equal(
        await runExplorerTool({}, 'create_link', { kind: 'block', key: hash }),
        `[${hash}]({{BASE_URL}}/block/${hash})`
      )
      assert.equal(
        await runExplorerTool({}, 'create_link', { kind: 'contract', key: 'C'.repeat(43), label: 'DPNS' }),
        '[DPNS]({{BASE_URL}}/dataContract/' + 'C'.repeat(43) + ')'
      )
      assert.match(
        await runExplorerTool({}, 'create_link', { kind: 'address', key: 'tdash1kpgz9hk6tkn5zj3653s8qkjmk9439qkf0gt229dv' }),
        /^\[tdash1.*\]\(\{\{BASE_URL\}\}\/platformAddress\/tdash1.*\)$/
      )
    })

    it('should reject unknown kinds, malformed keys and bracketed labels', async () => {
      await assert.rejects(runExplorerTool({}, 'create_link', { kind: 'nope', key: hash }), /kind must be one of/)
      await assert.rejects(runExplorerTool({}, 'create_link', { kind: 'block', key: '123' }), /valid block identifier/)
      await assert.rejects(runExplorerTool({}, 'create_link', { kind: 'identity', key: 'C'.repeat(43), label: 'x](y)' }), /without brackets/)
    })

    it('should keep a linked hash grounded in the answer', async () => {
      const link = `[${hash}]({{BASE_URL}}/transaction/${hash})`
      const client = fakeClient([okMessage, toolMessage('create_link', { kind: 'transaction', key: hash }), { role: 'assistant', content: `Tx ${link}` }])
      const service = serviceWith(client)

      assert.equal(await service.search('link the transaction'), `Tx ${link}`)
    })
  })

  describe('charts', () => {
    const chart = { type: 'line', title: 'Transactions', source: 'activity_series', label: 'timestamp', value: 'value' }
    const render = (rows, options = {}) => runExplorerTool({}, 'create_chart', {
      ...chart, source: 'run_sql', label: 'name', ...options
    }, new Map([['call_1', { name: 'run_sql', args: {}, payload: rows }]]))

    it('should read each activity metric from the field returned by its DAO', async () => {
      const series = async () => [{ timestamp: '2026-01-01', data: { txs: 0, gas: 42, registeredIdentities: 7, avgBlockTime: null } }]
      const service = {
        transactionsDAO: { getHistorySeries: series, getGasHistorySeries: series },
        identitiesDAO: { getIdentitiesHistorySeries: series },
        blocksDAO: { getAvgBlockTimeHistorySeries: series }
      }

      for (const [metric, expected] of Object.entries({ transactions: 0, gas: 42, identities: 7, avg_block_time: null })) {
        const { rows } = await runExplorerTool(service, 'activity_series', { metric })
        assert.equal(rows[0].value, expected, metric)
      }
    })

    it('should attach the chart from this request and keep it out of the model response budget', async () => {
      const requestChart = toolMessage('create_chart', chart)
      const client = fakeClient([
        okMessage, toolMessage('activity_series', { metric: 'transactions' }), requestChart, answerMessage,
        okMessage, requestChart, answerMessage
      ])
      const service = serviceWith(client)
      mock.method(service.transactionsDAO, 'getHistorySeries', async () => [
        { timestamp: '2026-01-01T00:00:00.000Z', data: { txs: 0 } },
        { timestamp: '2026-01-02T00:00:00.000Z', data: { txs: 17 } }
      ])

      const answer = await service.search('Chart daily transactions')

      assert.ok(client.requests[1].tools.some(t => t.function.name === 'create_chart'))
      assert.ok(answer.startsWith(answerMessage.content))
      assert.match(answer, /```mermaid\nxychart[\s\S]*line \[0, 17\]\n```$/)
      const result = client.requests[3].messages.find(m => m.tool_call_id === 'create_chart')
      assert.doesNotMatch(result.content, /ERROR|xychart/)

      const next = await service.search('Chart them again', [{ role: 'assistant', content: answer }])
      assert.equal(next, answerMessage.content)
      assert.match(client.requests[6].messages.find(m => m.tool_call_id === 'create_chart').content, /^ERROR/)
    })

    it('should require the call id when a source tool ran several times', async () => {
      const rows = value => ({ rows: [{ timestamp: '2026-01-01', value }, { timestamp: '2026-01-02', value: value + 1 }] })
      const results = new Map([
        ['call_tx', { name: 'activity_series', args: { metric: 'transactions' }, payload: rows(100) }],
        ['call_id', { name: 'activity_series', args: { metric: 'identities' }, payload: rows(9207) }]
      ])

      await assert.rejects(runExplorerTool({}, 'create_chart', chart, results), /matches 2 calls/)
      assert.match(await runExplorerTool({}, 'create_chart', { ...chart, source: 'call_tx' }, results), /line \[100, 101\]/)
    })

    it('should chart the intended call when the same tool ran several times', async () => {
      const seriesCalls = {
        role: 'assistant',
        content: null,
        tool_calls: ['transactions', 'identities'].map(metric => ({
          id: `call_${metric}`,
          type: 'function',
          function: { name: 'activity_series', arguments: JSON.stringify({ metric }) }
        }))
      }
      const chartById = {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'chart_tx', type: 'function', function: { name: 'create_chart', arguments: JSON.stringify({ ...chart, source: 'call_transactions' }) } }]
      }
      const client = fakeClient([okMessage, seriesCalls, toolMessage('create_chart', chart), chartById, answerMessage])
      const service = serviceWith(client)
      mock.method(service.transactionsDAO, 'getHistorySeries', async () => [
        { timestamp: '2026-01-01T00:00:00.000Z', data: { txs: 100 } },
        { timestamp: '2026-01-02T00:00:00.000Z', data: { txs: 200 } }
      ])
      mock.method(service.identitiesDAO, 'getIdentitiesHistorySeries', async () => [
        { timestamp: '2026-01-01T00:00:00.000Z', data: { registeredIdentities: 9207 } },
        { timestamp: '2026-01-02T00:00:00.000Z', data: { registeredIdentities: 9806 } }
      ])

      const answer = await service.search('Chart transactions and identities')

      // the ambiguous attempt is rejected with the call options, not rendered
      const error = client.requests[3].messages.find(m => m.tool_call_id === 'create_chart')
      assert.match(error.content, /^ERROR: source "activity_series" matches 2 calls/)
      assert.match(error.content, /call_transactions/)
      assert.match(answer, /line \[100, 200\]/)
      assert.doesNotMatch(answer, /9207|9806/)
      assert.equal(answer.match(/```mermaid/g).length, 1)
    })

    it('should chart numeric database strings, signed values and transaction shares', async () => {
      const bar = await render([{ name: 'A', value: '-1.5' }, { name: 'B', value: '3' }], { type: 'bar' })
      assert.match(bar, /bar \[-1.5, 3\]/)

      const data = { transactions: [{ transactionType: 'BATCH', count: 10 }, { transactionType: 'TRANSFER', count: 3 }] }
      const pie = await runExplorerTool({}, 'create_chart', {
        type: 'pie', source: 'chain_stats', title: 'Transactions', label: 'transactionType', value: 'count'
      }, new Map([['call_1', { name: 'chain_stats', args: {}, payload: data }]]))
      assert.match(pie, /pie showData title Transactions\n\s*"BATCH" : 10\n\s*"TRANSFER" : 3/)
    })

    it('should let the model correct the columns and only attach the server-generated plot', async () => {
      const request = { ...chart, source: 'run_sql', label: 'day', value: 'count' }
      const client = fakeClient([
        okMessage, sqlToolCall, toolMessage('create_chart', { ...request, value: 'missing' }),
        toolMessage('create_chart', request),
        { role: 'assistant', content: 'Trend\n\n```mermaid\nxychart\n  line [999, 999]\n```' }
      ])
      const service = serviceWith(client)
      mock.method(service.indexerDAO, 'executeSql', async () => [{ day: 'Mon', count: 4 }, { day: 'Tue', count: 7 }])

      const answer = await service.search('Plot it')

      assert.match(client.requests[3].messages.find(m => m.tool_call_id === 'create_chart').content, /^ERROR: missing chart column/)
      assert.equal(answer.match(/```mermaid/g).length, 1)
      assert.match(answer, /line \[4, 7\]/)
      assert.doesNotMatch(answer, /999/)
    })

    it('should use row order for transfers, relationships and events', async () => {
      const edges = [{ name: 'Alice', to: 'Bob', value: 5 }, { name: 'Bob', to: 'Carol', value: 3 }]
      const diagram = type => render(edges, { type, target: 'to' })
      assert.match(await diagram('sankey'), /"Alice","Bob",5\n"Bob","Carol",3/)
      assert.match(await diagram('flowchart'), /flowchart[\s\S]*Alice[\s\S]*Bob[\s\S]*Carol/)
      assert.match(await diagram('sequence'), /sequenceDiagram[\s\S]*->>.*: 5[\s\S]*->>.*: 3/)
      assert.match(await render([{ name: 'Block 7', value: 'Created' }], { type: 'timeline' }), /Block 7 : Created/)
    })

    it('should reject unsafe labels, missing or misleading values and invalid diagrams', async () => {
      const rows = [{ name: 'A', value: 2 }, { name: 'B', value: 3 }]
      await assert.rejects(render(rows, { type: 'constructor' }), /type/)
      await assert.rejects(render(rows, { title: 'a\n```' }), /label|title/)
      await assert.rejects(render(rows, { label: 'constructor' }), /field|column/)
      await assert.rejects(render(rows, { value: 'unknown' }), /field|column/)
      await assert.rejects(render([]), /rows/)
      await assert.rejects(render(Array(101).fill(rows[0])), /rows/)
      for (const name of ['bad"label', '%%{init}%%', '<script>', 'x\nclick n0']) {
        await assert.rejects(render([{ name, value: 1 }], { type: 'bar' }), /label/)
      }
      for (const value of [null, '', NaN, Infinity, false, '1, 2']) {
        await assert.rejects(render([{ name: 'A', value }], { type: 'bar' }), /numeric|number/)
      }
      await assert.rejects(render([{ name: 'A', value: -1 }], { type: 'pie' }), /positive/)
      await assert.rejects(render([rows[0], rows[0]], { type: 'pie' }), /unique|duplicate/)
      await assert.rejects(render([
        { name: 'A', to: 'B', value: 1 }, { name: 'B', to: 'A', value: 1 }
      ], { type: 'sankey', target: 'to' }), /cycle/)
    })
  })

  describe('explorer tool guards', () => {
    const mustNotCall = async () => { throw new Error('must not be called') }

    it('should cap SQL results before returning them to the model', async () => {
      const rows = Array.from({ length: constants.AI_SEARCH_MAX_ROWS + 1 }, (_, height) => ({ height }))
      const service = { indexerDAO: { executeSql: async () => rows } }

      const result = await runExplorerTool(service, 'run_sql', { sql: 'SELECT height FROM blocks' })

      assert.deepEqual(result, rows.slice(0, constants.AI_SEARCH_MAX_ROWS))
    })

    it('should reject LIKE wildcards in names before they reach the DAO', async () => {
      const service = {
        identitiesDAO: { getIdentitiesByDPNSName: mustNotCall },
        tokensDAO: { getTokensByName: mustNotCall },
        dataContractsDAO: { getDataContractByName: mustNotCall }
      }

      await assert.rejects(runExplorerTool(service, 'lookup_object', { kind: 'name', key: '%' }), /key must be/)
      await assert.rejects(runExplorerTool(service, 'lookup_object', { kind: 'name', key: 'a_b' }), /key must be/)
      await assert.rejects(runExplorerTool(service, 'lookup_object', { kind: 'contract', key: '%' }), /key must be/)
      await assert.rejects(runExplorerTool(service, 'list_objects', { kind: 'tokens', filters: { name: '%' } }), /filters.name must be/)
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
      const service = { blocksDAO: { getBlocks: async (...a) => { args = a; return { resultSet: [], pagination: { total: 0 } } } } }

      await runExplorerTool(service, 'list_objects', { kind: 'blocks', page: 999999, limit: 100 })

      assert.equal(args[0], 10) // page x limit <= 1000
    })

    it('should reject non-string tool names before dispatch', async () => {
      const service = { indexerDAO: { executeSql: mustNotCall } }

      await assert.rejects(runExplorerTool(service, ['run_sql'], { sql: 'SELECT 1' }), /unknown explorer tool/)
    })

    it('should reject prototype keys in enum lookups instead of resolving them', async () => {
      await assert.rejects(runExplorerTool({}, 'constructor', {}), /unknown explorer tool/)
      await assert.rejects(runExplorerTool({}, 'activity_series', { metric: 'constructor' }), /metric must be one of/)
      await assert.rejects(runExplorerTool({}, 'list_objects', { kind: 'constructor' }), /kind must be one of/)
      await assert.rejects(runExplorerTool({}, 'lookup_object', { kind: 'constructor', key: 'test' }), /kind must be one of/)
      await assert.rejects(runExplorerTool({}, 'shielded_flow_series', { granularity: 'constructor' }), /granularity must be one of/)
    })
  })
})
