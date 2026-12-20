const constants = require('../constants')
const { iso8601duration, creditsToDash } = require('../utils')
const StateTransitionEnum = require('../enums/StateTransitionEnum')
const ChoiceEnum = require('../enums/ChoiceEnum')
const { getShieldedDirection } = require('../enums/ShieldedTransitionEnum')

// Tool args come from the model and are untrusted, while the DAOs assume
// pre-validated input: one text rule for every key/filter — alnum, dot, dash,
// no LIKE wildcards, quotes or spaces. Period dates are checked by period().
const SAFE_TEXT = /^[A-Za-z0-9.-]{0,100}$/
const TEXT_ERROR = 'must be at most 100 chars of letters, digits, dot or dash'

// The model speaks domain concepts, not house DAO signatures: every house
// quirk (boolean direction, Date objects, credits, type maps) is absorbed here.
const GRANULARITY_MS = { hour: 3600000, day: 86400000, week: 604800000, month: 2592000000 }
const DEFAULT_PERIOD_MS = 30 * 86400000

const period = ({ start, end } = {}) => {
  const from = new Date(start ?? Date.now() - DEFAULT_PERIOD_MS)
  const to = new Date(end ?? Date.now())

  if (isNaN(from.getTime()) || isNaN(to.getTime())) {
    throw new Error('period.start/period.end must be ISO timestamps, e.g. 2026-11-18T00:00:00Z')
  }

  if (from >= to) {
    throw new Error('period.start must be before period.end')
  }

  return [from, to]
}

const granularity = (g = 'day') => {
  const ms = Object.hasOwn(GRANULARITY_MS, g) ? GRANULARITY_MS[g] : undefined

  if (!ms) {
    throw new Error(`granularity must be one of: ${Object.keys(GRANULARITY_MS).join(', ')}`)
  }

  return [iso8601duration(ms), ms]
}

// an unbounded period x granularity would blow up generate_series and its
// lateral subqueries
const MAX_SERIES_BUCKETS = 100

const seriesWindow = (p, g) => {
  const [from, to] = period(p)
  const [interval, ms] = granularity(g)

  if ((to - from) / ms > MAX_SERIES_BUCKETS) {
    throw new Error(`period too wide for granularity "${g}": at most ${MAX_SERIES_BUCKETS} buckets, narrow the period or coarsen the granularity`)
  }

  return [from, to, interval, ms]
}

// bound the offset scan: deep pages must narrow filters instead
const MAX_OFFSET = 1000

const pageLimitOrder = ({ page = 1, limit = 20, order = 'desc' } = {}) => {
  const cappedLimit = Math.min(Math.max(Number(limit) || 20, 1), constants.AI_SEARCH_MAX_ROWS)

  return [
    Math.min(Math.max(Number(page) || 1, 1), Math.max(1, Math.floor(MAX_OFFSET / cappedLimit))),
    cappedLimit,
    order === 'asc' ? 'asc' : 'desc'
  ]
}

const projectBlock = b => ({
  height: b.header.height,
  hash: b.header.hash,
  timestamp: b.header.timestamp,
  validator: b.header.validator,
  tx_count: b.txs?.length ?? 0
})
const projectTx = t => ({
  hash: t.hash,
  block_height: t.blockHeight,
  type: t.type,
  timestamp: t.timestamp,
  status: t.status,
  gas_used: t.gasUsed,
  owner: t.owner?.identifier ?? t.owner
})
const projectDoc = d => ({
  identifier: d.identifier,
  revision: d.revision,
  owner: d.owner?.identifier ?? d.owner,
  document_type_name: d.documentTypeName,
  deleted: d.deleted,
  timestamp: d.timestamp,
  data: d.data
})

const lean = (result, project) => {
  const map = row => project && row != null ? project(row) : row

  if (result?.resultSet) {
    return { total_count: result.pagination.total, rows: result.resultSet.map(map) }
  }

  if (Array.isArray(result)) {
    return result.map(map)
  }

  return map(result)
}

const PERIOD_ARG = {
  type: 'object',
  description: 'optional, defaults to the last 30 days',
  properties: {
    start: { type: 'string', description: 'ISO timestamp' },
    end: { type: 'string', description: 'ISO timestamp' }
  }
}
const GRANULARITY_ARG = { type: 'string', enum: Object.keys(GRANULARITY_MS), description: 'bucket size, default day; period/granularity must fit at most 100 buckets' }
const PAGE_ARGS = {
  page: { type: 'integer', minimum: 1 },
  limit: { type: 'integer', minimum: 1, maximum: constants.AI_SEARCH_MAX_ROWS },
  order: { type: 'string', enum: ['asc', 'desc'] }
}

const shieldedPool = async (daos, { period: p } = {}) => {
  const [from, to] = period(p)
  const flows = await daos.transactions.getShieldedStatistic(from, to)
  const allTime = await daos.transactions.getShieldedStatistic()

  return {
    period: { start: from.toISOString(), end: to.toISOString() },
    in_dash: creditsToDash(flows.totalShieldedIn),
    out_dash: creditsToDash(flows.totalShieldedOut),
    // the pool balance is the all-time net, not the period flow
    pool_balance_dash: creditsToDash(BigInt(allTime.totalShieldedIn) - BigInt(allTime.totalShieldedOut)),
    by_type: flows.types.map(t => ({
      type: t.transactionType,
      direction: getShieldedDirection(StateTransitionEnum[t.transactionType]),
      count: t.count,
      dash: creditsToDash(t.amount)
    }))
  }
}

const shieldedFlowSeries = async (daos, { granularity: g, period: p } = {}) => {
  const [from, to, interval, ms] = seriesWindow(p, g)
  const [ins, outs, allTime] = await Promise.all([
    daos.transactions.getShieldHistorySeries(from, to, interval, ms, true),
    daos.transactions.getShieldHistorySeries(from, to, interval, ms, false),
    daos.transactions.getShieldedStatistic()
  ])

  const periodNet = ins.reduce((s, r) => s + Number(r.data.amount), 0) - outs.reduce((s, r) => s + Number(r.data.amount), 0)
  let cumulative = Number(BigInt(allTime.totalShieldedIn) - BigInt(allTime.totalShieldedOut)) - periodNet

  return {
    unit: 'DASH',
    semantics: 'in/out are flows per bucket; cumulative_net_dash is the pool balance at bucket end',
    rows: ins.map((row, i) => {
      const inDash = creditsToDash(row.data.amount)
      const outDash = creditsToDash(outs[i]?.data.amount)
      cumulative += Number(row.data.amount) - Number(outs[i]?.data.amount ?? 0)

      return {
        timestamp: row.timestamp,
        in_dash: inDash,
        out_dash: outDash,
        net_dash: Number((inDash - outDash).toFixed(2)),
        cumulative_net_dash: creditsToDash(cumulative)
      }
    })
  }
}

const SERIES_METRICS = {
  transactions: ['transactions', 'getHistorySeries', 'count'],
  gas: ['transactions', 'getGasHistorySeries', 'credits'],
  identities: ['identities', 'getIdentitiesHistorySeries', 'count'],
  avg_block_time: ['blocks', 'getAvgBlockTimeHistorySeries', 'ms']
}

const activitySeries = async (daos, { metric, granularity: g, period: p } = {}) => {
  const entry = Object.hasOwn(SERIES_METRICS, metric) ? SERIES_METRICS[metric] : undefined

  if (!entry) {
    throw new Error(`metric must be one of: ${Object.keys(SERIES_METRICS).join(', ')}`)
  }

  const [dao, method, unit] = entry
  const [from, to, interval, ms] = seriesWindow(p, g)
  const rows = await daos[dao][method](from, to, interval, ms)

  return { unit, rows: rows.map(r => ({ timestamp: r.timestamp, value: r.data.amount })) }
}

const LIST_KINDS = {
  blocks: (d, f, p) => d.blocks.getBlocks(...p, f.validator, undefined, undefined, undefined, undefined, undefined, f.period?.start, f.period?.end),
  transactions: (d, f, p) => d.transactions.getTransactions(...p, 'id', undefined, undefined, f.owner, 'ALL', undefined, undefined, f.period?.start, f.period?.end),
  identities: (d, f, p) => d.identities.getIdentities(...p),
  contracts: (d, f, p) => d.contracts.getDataContracts(...p, undefined, f.owner, undefined, undefined, f.period?.start, f.period?.end),
  documents: (d, f, p) => {
    if (!f.owner) {
      throw new Error('documents list requires filters.owner (identity identifier); for a contract use run_sql')
    }

    return d.identities.getDocumentsByIdentity(f.owner, f.type_name, f.period?.start, f.period?.end, undefined, ...p)
  },
  tokens: (d, f, p) => f.owner
    ? d.tokens.getTokensByIdentity(f.owner, ...p)
    : f.name ? d.tokens.getTokensByName(f.name, ...p) : d.tokens.getTokens(...p),
  validators: (d, f, p) => d.validators.getValidators(...p),
  addresses: (d, f, p) => d.addresses.getPlatformAddresses(...p),
  votes: (d, f, p) => d.votes.getMasternodeVotes(
    f.choice != null ? ChoiceEnum[f.choice] : undefined,
    f.period?.start, f.period?.end, f.owner, undefined, undefined, ...p
  )
}
const LIST_PROJECT = { blocks: projectBlock, transactions: projectTx, documents: projectDoc }

const listObjects = async (daos, { kind, filters = {}, page, limit, order } = {}) => {
  const entry = Object.hasOwn(LIST_KINDS, kind) ? LIST_KINDS[kind] : undefined

  if (!entry) {
    throw new Error(`kind must be one of: ${Object.keys(LIST_KINDS).join(', ')}`)
  }

  for (const [field, value] of Object.entries(filters)) {
    if (typeof value === 'string' && !SAFE_TEXT.test(value)) {
      throw new Error(`filters.${field} ${TEXT_ERROR}`)
    }
  }

  return lean(await entry(daos, filters, pageLimitOrder({ page, limit, order })), LIST_PROJECT[kind])
}

const lookupObject = async (daos, { kind, key } = {}) => {
  if (typeof key !== 'string' || key === '' || !SAFE_TEXT.test(key)) {
    throw new Error(`key ${TEXT_ERROR}`)
  }

  switch (kind) {
    case 'block': return lean(/^\d+$/.test(key) ? await daos.blocks.getBlockByHeight(Number(key)) : await daos.blocks.getBlockByHash(key), projectBlock)
    case 'transaction': return lean(await daos.transactions.getTransactionByHash(key), projectTx)
    case 'identity': return daos.identities.getIdentityByIdentifier(key)
    case 'contract': return /^[A-Za-z0-9]{43,44}$/.test(key)
      ? daos.contracts.getDataContractByIdentifier(key)
      : daos.contracts.getDataContractByName(key)
    case 'document': return lean(await daos.documents.getDocumentByIdentifier(key), projectDoc)
    case 'token': return daos.tokens.getTokenByIdentifier(key)
    case 'validator': return daos.validators.getValidatorByProTxHash(key, { firstBlockHeight: null })
    case 'address': return daos.addresses.getPlatformAddressInfo(key)
    case 'name': return (await daos.identities.getIdentitiesByDPNSName(key)) ?? []
    default: throw new Error('kind must be one of: block, transaction, identity, contract, document, token, validator, address, name')
  }
}

const chainStats = async (daos, { period: p } = {}) => {
  const [from, to] = period(p)

  return {
    transactions: await daos.transactions.getTransactionStatistic(from, to),
    collected_fees_24h: await daos.transactions.getCollectedFees('24h'),
    height_interval: await daos.transactions.getHeightInterval(from, to)
  }
}

const tool = (name, description, properties, required) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, ...(required ? { required } : {}) } }
})

const EXPLORER_TOOLS = [
  tool('shielded_pool',
    'Shielded pool totals in DASH: flows in/out for the period, the all-time pool balance, and a per-transition-type breakdown with IN/OUT/TRANSFER direction. Amounts are converted from credits server-side.',
    { period: PERIOD_ARG }),
  tool('shielded_flow_series',
    'Shielded pool dynamics in DASH per time bucket: in/out flows, net and the cumulative pool balance at bucket end. Use it for "growth/dynamics of the shielded pool". Flows are not the balance.',
    { granularity: GRANULARITY_ARG, period: PERIOD_ARG }),
  tool('activity_series',
    'Time series of chain activity: transaction count, gas (credits), identity count or average block time (ms) per bucket.',
    { metric: { type: 'string', enum: Object.keys(SERIES_METRICS) }, granularity: GRANULARITY_ARG, period: PERIOD_ARG },
    ['metric']),
  tool('list_objects',
    'Paginated list of explorer objects. filters: owner (identity identifier), validator (id), name (token/contract), type_name (document type), choice (vote: TowardsIdentity/ABSTAIN/LOCK), period. documents requires filters.owner.',
    { kind: { type: 'string', enum: Object.keys(LIST_KINDS) }, filters: { type: 'object' }, ...PAGE_ARGS },
    ['kind']),
  tool('lookup_object',
    'One object by key: block (hash or height), transaction (hash), identity/contract/document/token (identifier; contract also by name), validator (proTxHash), address, name (.dash name or prefix).',
    { kind: { type: 'string', enum: ['block', 'transaction', 'identity', 'contract', 'document', 'token', 'validator', 'address', 'name'] }, key: { type: 'string' } },
    ['kind', 'key']),
  tool('chain_stats',
    'Chain statistics for a period: transaction statistic, collected fees (last 24h) and the block height interval.',
    { period: PERIOD_ARG })
]

const HANDLERS = {
  shielded_pool: shieldedPool,
  shielded_flow_series: shieldedFlowSeries,
  activity_series: activitySeries,
  list_objects: listObjects,
  lookup_object: lookupObject,
  chain_stats: chainStats
}

const runExplorerTool = async (daos, name, args) => {
  // hasOwn: a prototype key like "constructor" would resolve to a function and
  // leak the daos object back to the model as the tool result
  const handler = Object.hasOwn(HANDLERS, name) ? HANDLERS[name] : undefined

  if (!handler) {
    throw new Error(`unknown explorer tool: ${name}`)
  }

  return handler(daos, args ?? {})
}

module.exports = { EXPLORER_TOOLS, runExplorerTool, tool }
