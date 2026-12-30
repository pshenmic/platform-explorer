const OpenAI = require('openai')
const IndexerDAO = require('../dao/IndexerDAO')
const BlocksDAO = require('../dao/BlocksDAO')
const TransactionsDAO = require('../dao/TransactionsDAO')
const DocumentsDAO = require('../dao/DocumentsDAO')
const IdentitiesDAO = require('../dao/IdentitiesDAO')
const DataContractsDAO = require('../dao/DataContractsDAO')
const ValidatorsDAO = require('../dao/ValidatorsDAO')
const TokensDAO = require('../dao/TokensDAO')
const PlatformAddressesDAO = require('../dao/PlatformAddressesDAO')
const MasternodeVotesDAO = require('../dao/MasternodeVotesDAO')
const NetworkDAO = require('../dao/NetworkDAO')
const PlatformDocs = require('../platformDocs')
const { EXPLORER_TOOLS, COMPOSITION_TOOLS, DOCS_TOOLS, DocsContext, runExplorerTool } = require('./tools')
const { buildSystemPrompt, CHAT_PROMPT, DOCS_PROMPT, MODERATION_PROMPT, REFUSAL_PROMPT, TRUNCATION_PROMPT } = require('./prompts')
const constants = require('../constants')

class AssistantService {
  constructor (knex, sdk) {
    this.indexerDAO = new IndexerDAO(knex)
    this.blocksDAO = new BlocksDAO(knex, sdk)
    this.transactionsDAO = new TransactionsDAO(knex, sdk)
    this.documentsDAO = new DocumentsDAO(knex, sdk)
    this.identitiesDAO = new IdentitiesDAO(knex, sdk)
    this.dataContractsDAO = new DataContractsDAO(knex, sdk)
    this.validatorsDAO = new ValidatorsDAO(knex, sdk)
    this.tokensDAO = new TokensDAO(knex, sdk)
    this.platformAddressesDAO = new PlatformAddressesDAO(knex, sdk)
    this.masternodeVotesDAO = new MasternodeVotesDAO(knex, sdk)
    this.networkDAO = new NetworkDAO(sdk)
    this.platformDocs = new PlatformDocs()
    this.sdk = sdk
    this.client = null
  }

  getClient () {
    if (!this.client) {
      const apiKey = constants.OPENAI_API_KEY
      const baseURL = constants.OPENAI_BASE_URL
      if (!apiKey || !baseURL) {
        throw new Error('Assistant is not configured: set OPENAI_API_KEY and OPENAI_BASE_URL')
      }
      this.client = new OpenAI({ apiKey, baseURL, timeout: 60000, maxRetries: 1 })
    }
    return this.client
  }

  async moderate (client, query) {
    const completion = await client.chat.completions.create({
      model: constants.AI_SEARCH_MODEL,
      messages: [{ role: 'system', content: MODERATION_PROMPT }, { role: 'user', content: query }],
      enable_thinking: false,
      max_tokens: 8
    })

    return completion.choices[0].message.content?.trim().toLowerCase()
  }

  async initialMessages (mode, query, history) {
    let prompt

    if (mode === null || mode === 'ok') {
      prompt = buildSystemPrompt(await this.indexerDAO.getSchema())
    } else if (mode === 'docs') {
      prompt = DOCS_PROMPT
    } else if (mode === 'chat') {
      prompt = CHAT_PROMPT
    } else {
      // Unknown moderation decisions have the same limited context as a refusal.
      prompt = REFUSAL_PROMPT
      history = []
    }

    return [
      { role: 'system', content: prompt },
      ...history,
      { role: 'user', content: query }
    ]
  }

  async search (query, history = []) {
    const client = this.getClient()
    // moderation gates SQL and the answer; with a warm schema cache it runs
    // alongside the first round so it adds no latency
    const moderation = this.moderate(client, query)
    moderation.catch(() => {}) // keep a rejection handled even if the agent call fails first

    // cold cache: the verdict decides whether the schema is loaded at all
    let mode = this.indexerDAO.schema != null ? null : await moderation
    let messages = await this.initialMessages(mode, query, history)
    let lastError = null
    let forceText = false

    const docs = new DocsContext()
    // Chart inputs are scoped to this request. History is client-supplied.
    const results = new Map()
    const charts = new Set()

    for (let round = 0; round < constants.AI_SEARCH_MAX_ROUNDS; round++) {
      let tools
      let toolChoice

      if (mode === 'docs') {
        tools = DOCS_TOOLS

        if (!docs.calls) {
          toolChoice = { type: 'function', function: { name: 'search_docs' } }
        } else if (docs.exhausted) {
          toolChoice = 'none'
        }
      } else if (mode === null || mode === 'ok') {
        tools = EXPLORER_TOOLS

        if (results.size > 0 && round + 1 >= constants.AI_SEARCH_FORCE_ANSWER_ROUND) {
          // block further data queries but keep composition tools (charts)
          tools = COMPOSITION_TOOLS
          // a model that still asked for data tools must answer with text
          if (forceText) toolChoice = 'none'
        }
      }

      const offered = new Set((tools ?? []).map(tool => tool.function.name))

      const completion = await client.chat.completions.create({
        model: constants.AI_SEARCH_MODEL,
        messages,
        tools,
        tool_choice: toolChoice,
        temperature: 0.2,
        enable_thinking: false,
        max_tokens: constants.AI_SEARCH_MAX_TOKENS
      })
      const { message, finish_reason: finishReason } = completion.choices[0]

      if (mode === null) {
        mode = await moderation
        if (mode !== 'ok') {
          // Keep a useful speculative lookup, but drop the schema before
          // sending excerpts. A speculative text answer has no docs evidence.
          messages = await this.initialMessages(mode, query, history)
          const chatReply = mode === 'chat' && !message.tool_calls?.length
          const docsLookup = mode === 'docs' && message.tool_calls?.length &&
            message.tool_calls.every(call => call.function.name === 'search_docs')

          if (finishReason === 'length' || (!chatReply && !docsLookup)) {
            continue
          }
        }
      }

      if (mode === 'docs' && !docs.calls && !message.tool_calls?.length) {
        continue
      }

      messages.push(message)
      // a truncated reply is not an answer: ask for a shorter one
      if (finishReason === 'length') {
        messages.push({ role: 'user', content: TRUNCATION_PROMPT })
        continue
      }
      if (!tools || !message.tool_calls?.length) {
        // A model-written diagram could duplicate a chart or change its values.
        const content = message.content || message.refusal || ''
        const answer = content.replace(/(?:`{3,}|~{3,})[ \t]*mermaid\b[\s\S]*?(?:`{3,}|~{3,}|$)/gi, '')
        if (!charts.size && answer !== content) {
          messages.push({ role: 'user', content: 'Use create_chart for diagrams. If unavailable, give a text answer without Mermaid code.' })
          continue
        }
        // Hashes must come from this request's tool output, the history or the question.
        const grounded = new Set()
        const collect = text => { for (const m of String(text).matchAll(/\b[A-Fa-f0-9]{64}\b/g)) grounded.add(m[0].toLowerCase()) }
        collect(query)
        history.forEach(m => collect(m.content))
        messages.filter(m => m.role === 'tool').forEach(m => collect(m.content))
        const invented = [...new Set([...answer.matchAll(/\b[A-Fa-f0-9]{64}\b/g)].map(m => m[0]))]
          .filter(hash => !grounded.has(hash.toLowerCase()))
        if (invented.length) {
          messages.push({ role: 'user', content: `These hashes appear in no tool result: ${invented.join(', ')}. Never invent hashes; answer only from retrieved data, or say it cannot be retrieved.` })
          continue
        }
        if (!answer && !charts.size) {
          throw new Error('Assistant: empty model response')
        }
        const cited = docs.cite(answer)
        return charts.size ? [cited.trim(), ...charts].filter(Boolean).join('\n\n') : cited
      }

      // independent read-only calls: run them concurrently, keep the reply order
      const calls = await Promise.all(message.tool_calls.map(async ({ id, function: call }) => {
        try {
          // the model may call a tool it was not offered; never execute it
          if (!offered.has(call.name)) {
            if (tools === COMPOSITION_TOOLS) forceText = true
            throw new Error(`${call.name} is not available in this round; compose the answer from the data already retrieved`)
          }

          if (call.name === 'search_docs') {
            docs.reserve()
          }

          const args = JSON.parse(call.arguments)
          const payload = await runExplorerTool(this, call.name, args, results)

          if (call.name === 'search_docs') {
            return { id, content: docs.excerpts(payload) }
          }
          if (call.name === 'create_chart') {
            return { id, chart: payload, content: 'Chart attached. Reply with text only.' }
          }
          return { id, name: call.name, args, payload, content: JSON.stringify(payload) }
        } catch (e) {
          lastError = e.message // feed the error back so the model can fix the query
          return { id, content: `ERROR: ${e.message}` }
        }
      }))

      // Publish results only after the round, in call order even if queries raced.
      // Keyed by call id: the same tool may run several times and a chart must
      // address the intended result, not the latest one.
      for (const { id, name, args, payload, chart, content } of calls) {
        if (chart) charts.add(chart)
        if (payload != null) results.set(id, { name, args, payload })
        messages.push({ role: 'tool', tool_call_id: id, content })
      }
    }

    throw new Error(`Assistant exceeded the round limit${lastError ? `: ${lastError}` : ''}`)
  }
}

module.exports = AssistantService
