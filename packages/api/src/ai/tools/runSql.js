const { AI_SEARCH_MAX_ROWS } = require('../../constants')

module.exports = {
  description: 'Run a single read-only SELECT query against the explorer PostgreSQL database and return the rows as JSON',
  properties: { sql: { type: 'string', description: 'A single SELECT (or WITH ... SELECT) statement, with LIMIT' } },
  required: ['sql'],
  deps: ['indexerDAO'],
  dataAccess: true,

  handler: async ({ indexerDAO }, { sql }) => {
    const rows = await indexerDAO.executeSql(sql)

    return rows.slice(0, AI_SEARCH_MAX_ROWS)
  }
}
