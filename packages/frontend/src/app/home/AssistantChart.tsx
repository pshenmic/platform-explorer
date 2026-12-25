import { useRef, useState, type RefObject } from 'react'
import useResizeObserver from '@react-hook/resize-observer'
import * as d3 from 'd3'

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })

function tickLabel(value: number) {
  return value !== 0 && Math.abs(value) < 0.001 ? value.toExponential(2) : compact.format(value)
}

function parseSeries(source: string) {
  const match = source.match(
    /^xychart(?:-beta)?\s+title "([^"\n]+)"\s+x-axis (\[[^\n]+\])\s+(?:y-axis ([-.\d]+) --> ([-.\d]+)\s+)?(line|bar) (\[[^\n]+\])$/
  )
  if (!match) return
  const [, title, names, min, max, type, data] = match
  try {
    const labels: string[] = JSON.parse(names)
    const values: number[] = JSON.parse(data)
    if (
      !values.length ||
      values.length > 100 ||
      labels.length !== values.length ||
      !labels.every(name => typeof name === 'string') ||
      !values.every(value => Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER)
    )
      return
    if (new Set(labels).size !== labels.length) return
    const low = Math.min(...values)
    const high = Math.max(...values)
    const baseline = type === 'bar' || low === high
    const start = baseline ? Math.min(low, 0) : low
    const end = baseline ? Math.max(high, 0) : high
    const domain = [start, start === end ? 1 : end]
    if (min !== undefined && (Number(min) !== domain[0] || Number(max) !== domain[1])) return
    return { title, labels, values, domain, type }
  } catch {
    return
  }
}

function Series({
  title,
  labels,
  values,
  domain,
  type
}: NonNullable<ReturnType<typeof parseSeries>>) {
  const ref = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(320)
  const [selected, select] = useState(0)
  useResizeObserver(ref as RefObject<HTMLElement>, entry => setWidth(entry.contentRect.width))
  const height = Math.min(260, Math.max(150, width * 0.45))
  const scale = d3.scaleLinear(domain, [height, 10]).nice(4)
  const ticks: number[] = scale.ticks(4)
  const names = ticks.map(tickLabel)
  const format = new Set(names).size === names.length ? tickLabel : String
  const left = Math.max(...ticks.map(value => format(value).length)) * 7 + 10
  const span = Math.max(1, width - left - 4)
  const step = span / values.length
  const center = (index: number) => left + step * (index + 0.5)
  const labelWidth = Math.max(...labels.map(name => name.length)) * 7 + 16
  const count = Math.min(labels.length, Math.floor(span / labelWidth))
  const detail = `${labels[selected]}: ${values[selected]}`

  return (
    <figure ref={ref} className="AssistantChart">
      <figcaption>{title}</figcaption>
      <output>{detail}</output>
      <div
        className="AssistantChart__Plot"
        onPointerMove={event => {
          const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - left
          select(Math.max(0, Math.min(values.length - 1, Math.floor(offset / step))))
        }}
      >
        <svg width="100%" height={height + 24} aria-hidden="true">
          {ticks.map(value => (
            <g key={value} transform={`translate(0,${scale(value)})`}>
              <text x={left - 7} dy="0.35em" textAnchor="end">
                {format(value)}
              </text>
              <line x1={left} x2={width} stroke="currentColor" opacity={value === 0 ? 0.5 : 0.15} />
            </g>
          ))}
          {Array.from({ length: count }, (_, slot) => {
            const index = Math.round((slot * (labels.length - 1)) / Math.max(1, count - 1))
            const edge = (labelWidth - 16) / 2
            const position = Math.max(left + edge, Math.min(width - edge - 4, center(index)))
            return (
              <text key={index} x={position} y={height + 18} textAnchor="middle">
                {labels[index]}
              </text>
            )
          })}
          {type === 'bar' ? (
            values.map((value, index) => (
              <rect
                key={labels[index]}
                x={center(index) - step * 0.38}
                width={step * 0.76}
                y={scale(Math.max(0, value))}
                height={Math.abs(scale(value) - scale(0))}
                fill="#2cbbff"
              />
            ))
          ) : (
            <polyline
              points={values.map((value, index) => `${center(index)},${scale(value)}`).join(' ')}
              fill="none"
              stroke="#2cbbff"
              strokeWidth="2"
            />
          )}
          <circle cx={center(selected)} cy={scale(values[selected])} r="4" fill="white" />
        </svg>
        <input
          type="range"
          min={0}
          max={values.length - 1}
          value={selected}
          aria-label={title}
          aria-valuetext={detail}
          onChange={event => select(event.target.valueAsNumber)}
          style={{ left, width: span }}
        />
      </div>
    </figure>
  )
}

function pie(source: string) {
  const [header, ...rows] = source.split('\n')
  if (!header.startsWith('pie showData title ') || !rows.length || rows.length > 12) return
  const slices: { name: string; value: number; start: number; color: string }[] = []
  let total = 0
  for (const row of rows) {
    const match = row.match(/^\s*"([^"]+)"\s*:\s*(\d+(?:\.\d+)?)$/)
    if (!match || !(Number(match[2]) > 0) || Number(match[2]) > Number.MAX_SAFE_INTEGER) return
    const value = Number(match[2])
    if (slices.some(slice => slice.name === match[1])) return
    slices.push({ name: match[1], value, start: total, color: d3.schemePaired[slices.length] })
    total += value
  }
  const stops = slices.map(
    ({ color, start, value }) => `${color} ${start / total}turn ${(start + value) / total}turn`
  )
  return (
    <figure>
      <figcaption>{header.slice('pie showData title '.length)}</figcaption>
      <div
        className="AssistantChart__Pie"
        style={{ background: `conic-gradient(${stops.join(',')})` }}
      >
        {slices.map(({ name, start, value }) => {
          const angle = ((start + value / 2) / total) * Math.PI * 2
          return (
            value / total >= 0.05 && (
              <span
                key={name}
                style={{
                  left: `${50 + 34 * Math.sin(angle)}%`,
                  top: `${50 - 34 * Math.cos(angle)}%`
                }}
              >
                {Math.round((value / total) * 100)}%
              </span>
            )
          )
        })}
      </div>
      {slices.map(({ name, value, color }) => (
        <div className="AssistantChart__Slice" key={name}>
          <span style={{ background: color }} />
          {name}
          <strong>{value}</strong>
        </div>
      ))}
    </figure>
  )
}

export function assistantChart(source: string) {
  if (source.length > 20000 || source.includes('%%')) return
  const series = parseSeries(source)
  if (series) return <Series key={source} {...series} />
  if (source.startsWith('pie')) return pie(source)
}
