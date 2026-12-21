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

const shieldedPool = {
  description: 'Shielded pool totals in DASH: flows in/out for the period, the all-time pool balance, and a per-transition-type breakdown with IN/OUT/TRANSFER direction. Amounts are converted from credits server-side.',
  properties: { period: PERIOD_ARG },
  deps: ['transactionsDAO'],
  dataAccess: true,

  handler: async ({ transactionsDAO }, { period }) => {
    const [from, to] = parsePeriod(period)
    const flows = await transactionsDAO.getShieldedStatistic(from, to)
    const allTime = await transactionsDAO.getShieldedStatistic()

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
}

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

    return { unit, rows: rows.map(r => ({ timestamp: r.timestamp, value: r.data[field] })) }
  }
}

const chainStats = {
  description: 'Chain statistics for a period: transaction statistic, collected fees (last 24h) and the block height interval.',
  properties: { period: PERIOD_ARG },
  deps: ['transactionsDAO'],
  dataAccess: true,

  handler: async ({ transactionsDAO }, { period }) => {
    const [from, to] = parsePeriod(period)

    return {
      transactions: await transactionsDAO.getTransactionStatistic(from, to),
      collected_fees_24h: await transactionsDAO.getCollectedFees('24h'),
      height_interval: await transactionsDAO.getHeightInterval(from, to)
    }
  }
}

module.exports = { shieldedPool, shieldedFlowSeries, activitySeries, chainStats }
