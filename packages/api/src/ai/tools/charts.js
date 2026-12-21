const { AI_SEARCH_MAX_ROWS } = require('../../constants')

const MAX_ROWS = { line: AI_SEARCH_MAX_ROWS, bar: AI_SEARCH_MAX_ROWS, pie: 12, sankey: 20, flowchart: 12, sequence: 12, timeline: 12 }

// Only select columns from a previous server-side result. Labels and titles
// are untrusted in both Markdown and Mermaid, even when they came from the DB.
const field = (row, key) => {
  if (typeof key !== 'string' || row == null || !Object.hasOwn(row, key)) {
    throw new Error(`missing chart column: ${key}`)
  }

  return row[key]
}

const text = value => {
  if (value instanceof Date) value = value.toISOString()
  if (Number.isFinite(value)) value = String(value)

  if (typeof value !== 'string' || !value.trim() || !/^[\p{L}\p{M}\p{N} _.,/()+:%–—-]{1,100}$/u.test(value) || value.includes('%%')) {
    throw new Error('chart labels and titles require 1-100 plain text characters')
  }

  return value.trim()
}

const number = value => {
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) value = Number(value)
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    throw new Error('chart values must be finite numbers in range, rescale large amounts or filter missing values')
  }

  return value
}

// Mermaid's XY grammar requires decimal notation even for very small amounts.
const decimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 17 }).format

const plot = (rows, { type, label, value }, title) => {
  let labels = rows.map(row => text(field(row, label)))
  const values = rows.map(row => number(field(row, value)))

  if (new Set(labels).size !== labels.length) {
    throw new Error('chart labels must be unique, group the rows first')
  }

  if (type === 'pie') {
    if (values.some(n => n <= 0)) throw new Error('pie slices must be positive')
    return [`pie showData title ${title}`, ...labels.map((name, i) => `  "${name}" : ${decimal(values[i])}`)]
  }

  // Keep the time for intraday points, including a series crossing midnight.
  if (labels.every(name => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(name) && name.slice(10) === labels[0].slice(10))) {
    labels = labels.map(name => name.slice(0, 10))
  }

  const lines = ['xychart', `  title "${title}"`, `  x-axis [${labels.map(name => `"${name}"`).join(', ')}]`]
  // Bars need a zero baseline. A constant series needs a non-empty range.
  if (type === 'bar' || Math.min(...values) === Math.max(...values)) {
    const min = Math.min(0, ...values)
    const max = Math.max(0, ...values)
    lines.push(`  y-axis ${decimal(min)} --> ${decimal(max === min ? 1 : max)}`)
  }
  lines.push(`  ${type} [${values.map(decimal).join(', ')}]`)

  return lines
}

const sankey = edges => {
  if (edges.some(edge => edge.value <= 0)) throw new Error('Sankey amounts must be positive')

  // Mermaid cannot lay out circular flows. Remove sources until no edges remain.
  let remaining = edges
  while (remaining.length) {
    const targets = new Set(remaining.map(edge => edge.to))
    const next = remaining.filter(edge => targets.has(edge.from))
    if (next.length === remaining.length) throw new Error('Sankey contains a cycle, use a flowchart instead')
    remaining = next
  }

  return ['sankey', ...edges.map(edge => `"${edge.from}","${edge.to}",${decimal(edge.value)}`)]
}

const relationships = (rows, { type, label, target, value }, title) => {
  const edges = rows.map(row => {
    const from = text(field(row, label))
    const to = text(field(row, target))
    if (type === 'flowchart' && value == null) return { from, to }

    const detail = field(row, value)
    return { from, to, value: type === 'sankey' ? number(detail) : text(detail) }
  })

  if (type === 'sankey') return sankey(edges)

  const names = [...new Set(edges.flatMap(edge => [edge.from, edge.to]))]
  const id = name => 'n' + names.indexOf(name)

  if (type === 'sequence') {
    return [
      'sequenceDiagram', `  title ${title}`,
      ...names.map(name => `  participant ${id(name)} as ${name}`),
      ...edges.map(edge => `  ${id(edge.from)}->>${id(edge.to)}: ${edge.value}`)
    ]
  }

  return [
    'flowchart TD',
    ...names.map(name => `  ${id(name)}["${name}"]`),
    ...edges.map(edge => `  ${id(edge.from)} -->${edge.value ? `|"${edge.value}"|` : ''} ${id(edge.to)}`)
  ]
}

// A tool may run several times per request; a chart must address the intended
// call, so a bare tool name is only accepted when it matches exactly one result.
const sourcePayload = (results, source) => {
  const direct = results?.get(source)
  if (direct) return direct.payload

  const matches = [...(results ?? [])].filter(([, entry]) => entry.name === source)
  if (matches.length === 1) return matches[0][1].payload
  if (matches.length > 1) {
    const calls = matches.map(([id, entry]) => `${id} ${JSON.stringify(entry.args).slice(0, 100)}`).join('; ')
    throw new Error(`source "${source}" matches ${matches.length} calls: ${calls}. Pass the tool_call_id as source`)
  }
  throw new Error(`no earlier result for source "${source}": call the data tool first`)
}

module.exports = {
  description: 'Attach a Mermaid chart using columns of an earlier data tool result in this request. Supply column names only. Rows stay in result order. The server attaches the chart to your final text.',
  properties: {
    type: {
      type: 'string',
      enum: Object.keys(MAX_ROWS),
      description: 'Choose by data shape: line for trends over time; bar for category comparisons or top-N; pie for shares of one whole (positive values); sankey only for actual from-to flows, never for category counts; flowchart for relationships; sequence for ordered interactions; timeline for events in time'
    },
    source: { type: 'string', description: 'Data tool name when it ran once, or the tool_call_id of the intended call when it ran several times' },
    dataset: { type: 'string', description: 'Optional payload key holding the rows when the result has several arrays, e.g. shielded_by_type of chain_stats' },
    title: { type: 'string', description: 'Short plain title in the user language, include units' },
    label: { type: 'string', description: 'Column for category, timestamp or source node' },
    value: { type: 'string', description: 'Column for number, timeline event or sequence message. Optional edge label for flowchart.' },
    target: { type: 'string', description: 'Destination column for sankey, flowchart or sequence' }
  },
  required: ['type', 'source', 'title', 'label'],
  dataAccess: false,

  handler: async (_, args, results) => {
    const { type, source, label, value, dataset } = args
    if (typeof type !== 'string' || !Object.hasOwn(MAX_ROWS, type)) throw new Error('unknown chart type')

    const data = sourcePayload(results, source)
    const rows = dataset != null ? data?.[dataset] : (Array.isArray(data) ? data : data?.rows ?? data?.transactions)
    const min = type === 'line' ? 2 : 1
    if (!Array.isArray(rows) || rows.length < min || rows.length > MAX_ROWS[type]) {
      throw new Error(`${type} needs ${min}-${MAX_ROWS[type]} rows from an earlier data tool call, adjust the query or grouping`)
    }

    const title = text(args.title)
    let lines
    if (['line', 'bar', 'pie'].includes(type)) {
      lines = plot(rows, args, title)
    } else if (type === 'timeline') {
      // Colons delimit timeline entries, including those in ISO timestamps.
      const entry = item => text(item).replaceAll(':', '#58;')
      lines = ['timeline', `  title ${title}`, ...rows.map(row => `  ${entry(field(row, label))} : ${entry(field(row, value))}`)]
    } else {
      lines = relationships(rows, args, title)
    }

    const heading = type === 'sankey' || type === 'flowchart' ? `**${title}**\n\n` : ''
    return heading + '```mermaid\n' + lines.join('\n') + '\n```'
  }
}
