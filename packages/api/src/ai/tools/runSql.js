const { AI_SEARCH_MAX_ROWS } = require('../../constants')
const { creditsToDash, duffsToDash } = require('../../utils')

// monetary columns hold credits, except amount: core_payments stores duffs and
// token_transitions stores token base units. Attribute by the tables the query
// touches; a bare amount in a mixed join is ambiguous in SQL itself and must be
// aliased there, so it is left unconverted.
const CREDIT_COLUMNS = ['balance', 'gas_used', 'prefunded_voting_balance', 'price', 'collected_fees']
const amountConverter = sql => {
  if (/\btoken_transitions\b/i.test(sql)) return null

  return /\bcore_payments\b/i.test(sql) ? duffsToDash : creditsToDash
}

module.exports = {
  description: 'Run a single read-only SELECT query against the explorer PostgreSQL database and return the rows as JSON. Monetary columns are in credits (1 DASH = 100000000000 credits); rows also carry ready *_dash values — use those instead of converting yourself. amount units by table: credits in state_transitions, transfers, platform_address_transitions, shielded_transitions, platform_rewards; duffs (1 DASH = 100000000 duffs) in core_payments; token base units in token_transitions',
  properties: { sql: { type: 'string', description: 'A single SELECT (or WITH ... SELECT) statement, with LIMIT' } },
  required: ['sql'],
  deps: ['indexerDAO'],
  dataAccess: true,

  handler: async ({ indexerDAO }, { sql }) => {
    const rows = (await indexerDAO.executeSql(sql)).slice(0, AI_SEARCH_MAX_ROWS)
    const convertAmount = amountConverter(sql)

    return rows.map(row => {
      const dash = {}
      for (const column of [...CREDIT_COLUMNS, 'amount']) {
        const convert = column === 'amount' ? convertAmount : creditsToDash
        if (convert && row[column] != null && Number.isFinite(Number(row[column]))) dash[`${column}_dash`] = convert(row[column])
      }

      return Object.keys(dash).length ? { ...row, ...dash } : row
    })
  }
}
