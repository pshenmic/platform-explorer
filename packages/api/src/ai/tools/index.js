const { shieldedPool, shieldedFlowSeries, activitySeries, chainStats } = require('./statistics')
const { listObjects, lookupObject } = require('./objects')
const runSql = require('./runSql')
const createChart = require('./charts')
const liveQuery = require('./live')
const { searchDocs, DocsContext } = require('./docs')

const tools = {
  shielded_pool: shieldedPool,
  shielded_flow_series: shieldedFlowSeries,
  activity_series: activitySeries,
  list_objects: listObjects,
  lookup_object: lookupObject,
  chain_stats: chainStats,
  run_sql: runSql,
  create_chart: createChart,
  live_query: liveQuery,
  search_docs: searchDocs
}

const EXPLORER_TOOLS = Object.entries(tools).map(([name, { description, properties, required }]) => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: { type: 'object', properties, ...(required ? { required } : {}) }
  }
}))

const DOCS_TOOLS = EXPLORER_TOOLS.filter(tool => tool.function.name === 'search_docs')

const runExplorerTool = async (service, name, args, results) => {
  if (typeof name !== 'string' || !Object.hasOwn(tools, name)) {
    throw new Error(`unknown explorer tool: ${name}`)
  }

  // pass only the DAOs the tool declares, not the whole service
  const { handler, deps = [] } = tools[name]
  const scope = Object.fromEntries(deps.map(key => [key, service[key]]))

  return handler(scope, args ?? {}, results)
}

module.exports = { EXPLORER_TOOLS, DOCS_TOOLS, DocsContext, runExplorerTool }
