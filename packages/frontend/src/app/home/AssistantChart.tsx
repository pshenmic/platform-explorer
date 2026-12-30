import { useId, useRef, useState, type RefObject } from 'react'
import { creditsToDash } from '../../util'
import useResizeObserver from '@react-hook/resize-observer'
import * as d3 from 'd3'

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
const dashSupplyUpperBound = 21_000_000

function tickLabel(value: number) {
  return value !== 0 && Math.abs(value) < 0.001 ? value.toExponential(2) : compact.format(value)
}

function parseSeries(source: string) {
  const match = source.match(
    /^xychart(?:-beta)?\s+title "([^"\n]+)"\s+x-axis (\[[^\n]+\])\s+(?:y-axis (?:"[^"\n]*" )?([-.\d]+) --> ([-.\d]+)\s+)?(line|bar) (\[[^\n]+\])$/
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
    if (min !== undefined && !(Number(min) <= start && Number(max) >= end)) return
    if (
      /\bepochs?\b/i.test(title) &&
      /\brewards?\b/i.test(title) &&
      labels.every(label => /^#?\d+$/.test(label)) &&
      low >= 0
    ) {
      const dash = /\(dash\)$/i.test(title)
      const exceedsSupply = dash && high > dashSupplyUpperBound
      const credits =
        /\(credits\)$/i.test(title) ||
        (exceedsSupply &&
          values.every(
            value => value === 0 || (Number.isInteger(value) && value > dashSupplyUpperBound)
          ))
      const points = labels
        .map((label, index) => ({
          epoch: label.replace(/^#/, ''),
          value: credits ? creditsToDash(values[index]) : values[index]
        }))
        .sort((first, second) => Number(first.epoch) - Number(second.epoch))
      const peak = credits ? creditsToDash(high) : high
      return {
        title: credits || dash ? 'Epoch rewards' : title,
        unit: exceedsSupply && !credits ? 'Unit unverified' : credits || dash ? 'DASH' : '',
        labels: points.map(point => point.epoch),
        values: points.map(point => point.value),
        domain: [0, peak || 1],
        type: 'bar'
      }
    }
    return { title, labels, values, domain, type }
  } catch {
    return
  }
}

function Series({
  title,
  unit,
  labels,
  values,
  domain,
  type
}: NonNullable<ReturnType<typeof parseSeries>>) {
  const ref = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(320)
  const gradient = useId()
  const [selected, select] = useState(values.length - 1)
  const bars = type === 'bar'
  useResizeObserver(ref as RefObject<HTMLElement>, entry => setWidth(entry.contentRect.width))
  const height = Math.min(180, Math.max(135, width * 0.25))
  const scale = d3.scaleLinear(domain, [height, 10]).nice(4)
  const ticks: number[] = scale.ticks(4)
  const names = ticks.map(tickLabel)
  const format = new Set(names).size === names.length ? tickLabel : String
  const left = Math.max(...ticks.map(value => format(value).length)) * 7 + 10
  const span = Math.max(1, width - left - 4)
  const step = span / values.length
  const center = (index: number) => left + step * (index + 0.5)
  const labelWidth = Math.max(...labels.map(name => name.length)) * 7 + 16
  const count = Math.min(5, labels.length, Math.floor(span / labelWidth))
  const amount = values[selected].toLocaleString(
    'en-US',
    unit === 'DASH' ? { maximumFractionDigits: 8 } : { maximumSignificantDigits: 16 }
  )
  const detail = `${unit !== undefined ? 'Epoch #' : ''}${labels[selected]}: ${amount}`
  const peak = Math.max(...values)

  return (
    <figure ref={ref} className="AssistantChart">
      <figcaption>
        <span>{title}</span>
        <output>{detail}</output>
        {unit && <small>{unit}</small>}
      </figcaption>
      <div
        className="AssistantChart__Plot"
        onPointerMove={event => {
          const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - left
          select(Math.max(0, Math.min(values.length - 1, Math.floor(offset / step))))
        }}
      >
        <svg width="100%" height={height + 24} aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x2="0%" y2="100%">
              <stop stopColor="#2ca2da" />
              <stop offset="100%" stopColor="#175d86" />
            </linearGradient>
          </defs>
          {ticks.map(value => (
            <g key={value} transform={`translate(0,${scale(value)})`}>
              <text x={left - 7} dy="0.35em" textAnchor="end">
                {format(value)}
              </text>
              <line x1={left} x2={width} stroke="#32464f" strokeDasharray="4 4" />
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
          {bars ? (
            values.map((value, index) => (
              <rect
                key={labels[index]}
                x={center(index) - step * 0.35}
                width={step * 0.7}
                rx={Math.min(4, step * 0.15)}
                y={scale(Math.max(0, value))}
                height={Math.abs(scale(value) - scale(0))}
                fill={
                  index === selected ? '#82e3fc' : value === peak ? '#16aff1' : `url(#${gradient})`
                }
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
          {!bars && (
            <circle cx={center(selected)} cy={scale(values[selected])} r="4" fill="white" />
          )}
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
  const [header, ...rows] = source
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  const matchTitle = header.match(/^pie(?:\s+showData)?(?:\s+title\s+(.+))?$/)
  if (!matchTitle) return
  const title = matchTitle[1] ?? (rows[0]?.startsWith('title ') ? rows.shift()?.slice(6) : null)
  if (!rows.length || rows.length > 12) return
  const entries = []
  for (const row of rows) {
    const match = row.match(/^\s*"([^"]+)"\s*:\s*(\d+(?:\.\d+)?)$/)
    if (!match || !(Number(match[2]) > 0) || Number(match[2]) > Number.MAX_SAFE_INTEGER) return
    entries.push({ name: match[1], value: Number(match[2]) })
  }
  return pieChart(entries, title)
}

export function pieChart(entries: { name: string; value: number }[], title?: string | null) {
  if (
    !entries.length ||
    entries.length > 12 ||
    new Set(entries.map(entry => entry.name)).size !== entries.length
  )
    return
  let total = 0
  const slices = entries.map(({ name, value }, index) => {
    const start = total
    total += value
    return { name, value, start, color: d3.schemePaired[index] }
  })
  if (!total) return
  const stops = slices.map(
    ({ color, start, value }) => `${color} ${start / total}turn ${(start + value) / total}turn`
  )
  return (
    <figure>
      {title && <figcaption>{title}</figcaption>}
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
