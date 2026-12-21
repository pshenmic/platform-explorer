const { iso8601duration, creditsToDash } = require('../../utils')
const StateTransitionEnum = require('../../enums/StateTransitionEnum')
const { getShieldedDirection } = require('../../enums/ShieldedTransitionEnum')

const GRANULARITY_MS = { hour: 3600000, day: 86400000, week: 604800000, month: 2592000000 }
const DEFAULT_PERIOD_MS = 30 * 86400000

const parsePeriod = ({ start, end } = {}) => {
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

const parseGranularity = (granularity = 'day') => {
  const ms = Object.hasOwn(GRANULARITY_MS, granularity) ? GRANULARITY_MS[granularity] : undefined

  if (!ms) {
    throw new Error(`granularity must be one of: ${Object.keys(GRANULARITY_MS).join(', ')}`)
  }

  return [iso8601duration(ms), ms]
}

// an unbounded period x granularity would blow up generate_series and its
// lateral subqueries
const MAX_SERIES_BUCKETS = 100

const seriesWindow = (period, granularity) => {
  const [from, to] = parsePeriod(period)
  const [interval, ms] = parseGranularity(granularity)

  if ((to - from) / ms > MAX_SERIES_BUCKETS) {
    throw new Error(`period too wide for granularity "${granularity}": at most ${MAX_SERIES_BUCKETS} buckets, narrow the period or coarsen the granularity`)
  }

  return [from, to, interval, ms]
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

const shieldedFlowSeries = {
  description: 'Shielded pool dynamics in DASH per time bucket: in/out flows, net and the cumulative pool balance at bucket end. Use it for "growth/dynamics of the shielded pool". Flows are not the balance.',
  properties: { granularity: GRANULARITY_ARG, period: PERIOD_ARG },
  deps: ['transactionsDAO'],
  dataAccess: true,

  handler: async ({ transactionsDAO }, { granularity, period }) => {
    const [from, to, interval, ms] = seriesWindow(period, granularity)
    const [ins, outs, allTime] = await Promise.all([
      transactionsDAO.getShieldHistorySeries(from, to, interval, ms, true),
      transactionsDAO.getShieldHistorySeries(from, to, interval, ms, false),
      transactionsDAO.getShieldedStatistic()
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
}

const SERIES_METRICS = {
  transactions: ['transactionsDAO', 'getHistorySeries', 'txs', 'count'],
  gas: ['transactionsDAO', 'getGasHistorySeries', 'gas', 'credits'],
  identities: ['identitiesDAO', 'getIdentitiesHistorySeries', 'registeredIdentities', 'count'],
  avg_block_time: ['blocksDAO', 'getAvgBlockTimeHistorySeries', 'avgBlockTime', 'ms']
}

const activitySeries = {
  description: 'Time series of chain activity: transaction count, gas (credits), identity count or average block time (ms) per bucket.',
  properties: {
    metric: { type: 'string', enum: Object.keys(SERIES_METRICS) },
    granularity: GRANULARITY_ARG,
    period: PERIOD_ARG
  },
  required: ['metric'],
  deps: ['transactionsDAO', 'identitiesDAO', 'blocksDAO'],
  dataAccess: true,

  handler: async ({ transactionsDAO, identitiesDAO, blocksDAO }, { metric, granularity, period }) => {
    if (!Object.hasOwn(SERIES_METRICS, metric)) {
      throw new Error(`metric must be one of: ${Object.keys(SERIES_METRICS).join(', ')}`)
    }

    const [daoKey, method, field, unit] = SERIES_METRICS[metric]
    const dao = { transactionsDAO, identitiesDAO, blocksDAO }[daoKey]
    const [from, to, interval, ms] = seriesWindow(period, granularity)
    const rows = await dao[method](from, to, interval, ms)

    return { unit, rows: rows.map(r => ({ timestamp: r.timestamp, value: r.data[field], ...(metric === 'gas' ? { value_dash: creditsToDash(r.data[field]) } : {}) })) }
  }
}

const chainStats = {
  description: 'Chain statistics for a period: transaction statistic, collected fees (last 24h), block height interval, and shielded pool totals in DASH (in/out flows, all-time balance, per-transition-type breakdown).',
  properties: { period: PERIOD_ARG },
  deps: ['transactionsDAO'],
  dataAccess: true,

  handler: async ({ transactionsDAO }, { period }) => {
    const [from, to] = parsePeriod(period)
    const [transactions, collectedFees, heightInterval, flows, allTime] = await Promise.all([
      transactionsDAO.getTransactionStatistic(from, to),
      transactionsDAO.getCollectedFees('24h'),
      transactionsDAO.getHeightInterval(from, to),
      transactionsDAO.getShieldedStatistic(from, to),
      transactionsDAO.getShieldedStatistic()
    ])

    return {
      transactions,
      collected_fees_24h: collectedFees,
      collected_fees_24h_dash: creditsToDash(collectedFees),
      height_interval: heightInterval,
      shielded_in_dash: creditsToDash(flows.totalShieldedIn),
      shielded_out_dash: creditsToDash(flows.totalShieldedOut),
      // the pool balance is the all-time net, not the period flow
      shielded_pool_balance_dash: creditsToDash(BigInt(allTime.totalShieldedIn) - BigInt(allTime.totalShieldedOut)),
      shielded_by_type: flows.types.map(t => ({
        type: t.transactionType,
        direction: getShieldedDirection(StateTransitionEnum[t.transactionType]),
        count: t.count,
        dash: creditsToDash(t.amount)
      }))
    }
  }
}

module.exports = { shieldedFlowSeries, activitySeries, chainStats }
