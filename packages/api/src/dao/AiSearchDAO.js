const { AI_SEARCH_SQL_TIMEOUT_MS } = require('../constants')

// The DB user can be a superuser in dev setups, so also reject server-side
// file/program access functions reachable through a plain SELECT.
const FORBIDDEN_SQL = /\b(pg_read_file|pg_ls_dir|pg_stat_file|lo_import|lo_export|pg_execute_server_program|dblink)\b/i

module.exports = class AiSearchDAO {
  constructor (knex) {
    this.knex = knex
    this.schema = null
  }

  static assertReadOnlySql (sql) {
    const statement = String(sql).trim().replace(/;+\s*$/, '')

    if (!/^(select|with)\b/i.test(statement) || statement.includes(';') || FORBIDDEN_SQL.test(statement)) {
      throw new Error('Only a single SELECT statement is allowed')
    }

    // only a trailing % keeps LIKE index-usable; any other wildcard forces a scan
    for (const match of statement.match(/\blike\s+'[^']*'/gi) ?? []) {
      const pattern = match.slice(match.indexOf("'") + 1, -1)
      const literal = pattern.endsWith('%') ? pattern.slice(0, -1) : pattern

      if (/[%_]/.test(literal)) {
        throw new Error('LIKE patterns may only end with a single % wildcard: other wildcards cannot use an index')
      }
    }

    return statement
  }

  getSchema = async () => {
    if (!this.schema) {
      const [rows, indexes, sizeRows] = await Promise.all([
        this.knex('information_schema.columns')
          .select('table_name', 'column_name', 'data_type')
          .where('table_schema', 'public')
          .whereRaw('table_name NOT LIKE ?', ['knex_%'])
          .whereNot('table_name', 'refinery_schema_history')
          .orderBy('table_name')
          .orderBy('ordinal_position'),
        this.knex('pg_indexes')
          .select('tablename', 'indexdef')
          .where('schemaname', 'public')
          .whereRaw('tablename NOT LIKE ?', ['knex_%'])
          .whereNot('tablename', 'refinery_schema_history')
          .orderBy('tablename'),
        // row counts let the model plan indexed filters instead of full scans
        this.knex('pg_class')
          .select('relname', 'reltuples')
          .whereRaw("relnamespace = 'public'::regnamespace")
          .where('relkind', 'r')
      ])

      const sizes = new Map(sizeRows.map(({ relname, reltuples }) => [relname, reltuples]))

      const tables = new Map()

      for (const { table_name: table, column_name: column, data_type: type } of rows) {
        if (!tables.has(table)) {
          tables.set(table, { columns: [], indexes: [] })
        }

        tables.get(table).columns.push(`${column} ${type}`)
      }

      for (const { tablename, indexdef } of indexes) {
        tables.get(tablename)?.indexes.push(indexdef)
      }

      this.schema = [...tables]
        .map(([table, { columns, indexes }]) => {
          const reltuples = sizes.get(table)
          // reltuples is -1 until the first ANALYZE
          const size = reltuples >= 0 ? ` ~${Math.round(reltuples)} rows` : ''

          return `${table}(${columns.join(', ')})${size}${indexes.map(indexdef => `\n  index: ${indexdef}`).join('')}`
        })
        .join('\n')
    }

    return this.schema
  }

  // The statement itself comes from the model, so it cannot be built with the
  // query builder; the READ ONLY transaction is what keeps it safe.
  executeSql = async (sql) => {
    const statement = AiSearchDAO.assertReadOnlySql(sql)

    const { rows } = await this.knex.transaction(async trx => {
      // second line of defense: the database itself rejects any write
      await trx.raw('SET TRANSACTION READ ONLY')
      await trx.raw(`SET LOCAL statement_timeout = ${Number(AI_SEARCH_SQL_TIMEOUT_MS)}`)

      return trx.raw(statement)
    })

    return rows
  }
}
