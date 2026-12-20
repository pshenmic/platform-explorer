const { shieldedPool, shieldedFlowSeries, activitySeries, chainStats } = require('./statistics')
const { listObjects, lookupObject } = require('./objects')
const runSql = require('./runSql')
const createChart = require('./charts')

const tools = {
  shielded_pool: shieldedPool,
  shielded_flow_series: shieldedFlowSeries,
  activity_series: activitySeries,
  list_objects: listObjects,
  lookup_object: lookupObject,
  chain_stats: chainStats,
  run_sql: runSql,
  create_chart: createChart
}

const EXPLORER_TOOLS = Object.entries(tools).map(([name, { description, properties, required }]) => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: { type: 'object', properties, ...(required ? { required } : {}) }
  }
}))

const runExplorerTool = async (daos, name, args, results) => {
  if (typeof name !== 'string' || !Object.hasOwn(tools, name)) {
    throw new Error(`unknown explorer tool: ${name}`)
  }

  return tools[name].handler(daos, args ?? {}, results)
}

module.exports = { EXPLORER_TOOLS, runExplorerTool }
