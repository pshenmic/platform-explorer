const OpenAI = require('openai')
const AiSearchDAO = require('./AiSearchDAO')
const BlocksDAO = require('../dao/BlocksDAO')
const TransactionsDAO = require('../dao/TransactionsDAO')
const DocumentsDAO = require('../dao/DocumentsDAO')
const IdentitiesDAO = require('../dao/IdentitiesDAO')
const DataContractsDAO = require('../dao/DataContractsDAO')
const ValidatorsDAO = require('../dao/ValidatorsDAO')
const TokensDAO = require('../dao/TokensDAO')
const PlatformAddressesDAO = require('../dao/PlatformAddressesDAO')
const MasternodeVotesDAO = require('../dao/MasternodeVotesDAO')
const { EXPLORER_TOOLS, runExplorerTool } = require('./tools')
const { buildSystemPrompt, MODERATION_PROMPT, TRUNCATION_PROMPT } = require('./prompts')
const constants = require('../constants')

class AiSearchService {
  constructor (knex, sdk) {
    this.daos = {
      aiSearch: new AiSearchDAO(knex),
      blocks: new BlocksDAO(knex, sdk),
      transactions: new TransactionsDAO(knex, sdk),
      documents: new DocumentsDAO(knex, sdk),
      identities: new IdentitiesDAO(knex, sdk),
      contracts: new DataContractsDAO(knex, sdk),
      validators: new ValidatorsDAO(knex, sdk),
      tokens: new TokensDAO(knex, sdk),
      addresses: new PlatformAddressesDAO(knex, sdk),
      votes: new MasternodeVotesDAO(knex, sdk)
    }
    this.client = null
  }

  getClient () {
    if (!this.client) {
      const apiKey = constants.OPENAI_API_KEY
      const baseURL = constants.OPENAI_BASE_URL
      if (!apiKey || !baseURL) {
        throw new Error('AI search is not configured: set OPENAI_API_KEY and OPENAI_BASE_URL')
      }
      this.client = new OpenAI({ apiKey, baseURL, timeout: 60000, maxRetries: 1 })
    }
    return this.client
  }

  // prompt rules inside the agent loop get ignored, so classify the request first
  async moderate (client, query) {
    const completion = await client.chat.completions.create({
      model: constants.AI_SEARCH_MODEL,
      messages: [{ role: 'system', content: MODERATION_PROMPT }, { role: 'user', content: query }],
      enable_thinking: false,
      max_tokens: 8
    })
    if (completion.choices[0].message.content?.trim().toLowerCase() !== 'ok') {
      throw new Error('AI search: request rejected by moderation')
    }
  }

  async search (query, history = []) {
    const client = this.getClient()
    const messages = [
      { role: 'system', content: buildSystemPrompt(await this.daos.aiSearch.getSchema()) },
      ...history,
      { role: 'user', content: query }
    ]
    // moderation gates the SQL and the answer; run it alongside the first round so it adds no latency
    const moderation = this.moderate(client, query)
    moderation.catch(() => {}) // keep a rejection handled even if the agent call fails first
    let lastError = null
    // Chart inputs are scoped to this request. History is client-supplied.
    const results = new Map()
    const charts = new Set()

    for (let round = 0; round < constants.AI_SEARCH_MAX_ROUNDS; round++) {
      // with data in hand the model must stop querying and compose the answer
      const forceAnswer = results.size > 0 && round + 1 >= constants.AI_SEARCH_FORCE_ANSWER_ROUND
      const completion = await client.chat.completions.create({
        model: constants.AI_SEARCH_MODEL,
        messages,
        tools: EXPLORER_TOOLS,
        tool_choice: forceAnswer ? 'none' : undefined,
        enable_thinking: false,
        max_tokens: constants.AI_SEARCH_MAX_TOKENS
      })
      await moderation
      const { message, finish_reason: finishReason } = completion.choices[0]
      messages.push(message)
      // a truncated reply is not an answer: ask for a shorter one
      if (finishReason === 'length') {
        messages.push({ role: 'user', content: TRUNCATION_PROMPT })
        continue
      }
      if (!message.tool_calls?.length) {
        // A model-written diagram could duplicate a chart or change its values.
        const content = message.content ?? ''
        const answer = content.replace(/(?:`{3,}|~{3,})[ \t]*mermaid\b[\s\S]*?(?:`{3,}|~{3,}|$)/gi, '')
        if (!charts.size && answer !== content) {
          messages.push({ role: 'user', content: 'Use create_chart for diagrams. If unavailable, give a text answer without Mermaid code.' })
          continue
        }
        if (!answer && !charts.size) {
          throw new Error('AI search: empty model response')
        }
        return charts.size ? [answer.trim(), ...charts].filter(Boolean).join('\n\n') : answer
      }

      // independent read-only calls: run them concurrently, keep the reply order
      const calls = await Promise.all(message.tool_calls.map(async ({ id, function: call }) => {
        try {
          const payload = await runExplorerTool(this.daos, call.name, JSON.parse(call.arguments), results)
          if (call.name === 'create_chart') {
            return { id, chart: payload, content: 'Chart attached. Reply with text only.' }
          }
          return { id, name: call.name, payload, content: JSON.stringify(payload) }
        } catch (e) {
          lastError = e.message // feed the error back so the model can fix the query
          return { id, content: `ERROR: ${e.message}` }
        }
      }))

      // Publish results only after the round, in call order even if queries raced.
      for (const { id, name, payload, chart, content } of calls) {
        if (chart) charts.add(chart)
        if (payload != null) results.set(name, payload)
        messages.push({ role: 'tool', tool_call_id: id, content })
      }
    }

    throw new Error(`AI search exceeded the round limit${lastError ? `: ${lastError}` : ''}`)
  }
}

module.exports = AiSearchService
