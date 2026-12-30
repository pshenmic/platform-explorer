import {
  Children,
  createContext,
  isValidElement,
  memo,
  useContext,
  useEffect,
  useState,
  type ReactNode
} from 'react'
import { Sparkles } from 'lucide-react'
import Link from 'next/link'
import { entityPattern, isEntityRoute, useAnswerLinks } from './useAnswerLinks'
import Tooltip from '../../components/ui/Tooltips/Tooltip'
import Image from 'next/image'
import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { assistantChart, pieChart } from './AssistantChart'
import { dpnsOperationsPrompt } from './assistantApi'
import './AssistantAnswer.css'

let diagramId = 0

function spaceChartLabels(svg: string) {
  const chart = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const labels = Array.from(chart.querySelectorAll<SVGTextElement>('.bottom-axis .label text'))
  if (labels.length < 2) return svg

  const last = labels.length - 1
  const labelWidth = Math.max(...labels.map(label => label.textContent?.length ?? 0)) * 11 + 20
  const rightEdge = chart.querySelector('svg')?.viewBox.baseVal.width
  if (!rightEdge) return svg
  const slots = Math.max(2, Math.floor((rightEdge - 80) / labelWidth))
  if (labels.length <= slots) return svg

  const visible = new Set(
    Array.from({ length: slots }, (_, index) => Math.round((index * last) / (slots - 1)))
  )
  labels.forEach((label, index) => {
    if (!visible.has(index)) label.remove()
  })
  const lastLabel = labels[last]
  const labelCenter = lastLabel.transform.baseVal.consolidate()?.matrix.e
  if (labelCenter !== undefined && labelCenter + labelWidth / 2 > rightEdge) {
    lastLabel.setAttribute('x', String(rightEdge - labelCenter - labelWidth / 2))
  }
  return new XMLSerializer().serializeToString(chart)
}

async function loadMermaid() {
  const { default: mermaid } = await import('mermaid')
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'dark',
    htmlLabels: false,
    xyChart: {
      width: 520,
      height: 300,
      xAxis: { labelFontSize: 17 },
      yAxis: { labelFontSize: 16 }
    },
    themeVariables: {
      fontFamily: 'monospace',
      pie1: '#087cbd',
      pie2: '#248875',
      pie3: '#885db6',
      pie4: '#af653d',
      pieStrokeColor: '#21272c',
      pieTitleTextSize: '18px',
      xyChart: {
        backgroundColor: '#21272c',
        plotColorPalette: '#2cbbff, #58f4bc',
        titleColor: '#ffffff',
        xAxisLabelColor: '#d3e2e8',
        yAxisLabelColor: '#d3e2e8',
        xAxisTitleColor: '#d3e2e8',
        yAxisTitleColor: '#d3e2e8',
        xAxisLineColor: '#8198a4',
        yAxisLineColor: '#8198a4',
        xAxisTickColor: '#8198a4',
        yAxisTickColor: '#8198a4'
      }
    }
  })
  return mermaid
}

let mermaidReady: ReturnType<typeof loadMermaid> | undefined

async function renderChart(source: string) {
  if (
    !/^(xychart(-beta)?|pie|sankey(-beta)?|flowchart|sequenceDiagram|timeline)\b/.test(source) ||
    source.includes('%%') ||
    source.length > 20000
  ) {
    throw new Error('Unsupported diagram')
  }
  mermaidReady ??= loadMermaid()
  const mermaid = await mermaidReady
  const isXY = source.startsWith('xychart')
  const title = isXY ? source.match(/^[ \t]*title[ \t]+(.+)$/m) : null
  const sankey = source.startsWith('sankey')
  const diagram = sankey
    ? source.replace(/"([^"\n]+)"/g, (_, name) => `"${encodeURIComponent(name)}"`)
    : title
      ? source.replace(title[0], '')
      : source
  const { svg } = await mermaid.render(`assistant-chart-${++diagramId}`, diagram)
  let content = isXY ? spaceChartLabels(svg) : svg
  if (sankey) {
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
    for (const label of document.querySelectorAll('text')) {
      label.textContent = decodeURIComponent(label.textContent ?? '')
    }
    content = new XMLSerializer().serializeToString(document)
  }
  const image = new Blob([content], { type: 'image/svg+xml' })
  return { url: URL.createObjectURL(image), title: title?.[1].trim().replace(/^"|"$/g, '') }
}

function Diagram({ source }: { source: string }) {
  const [chart, setChart] = useState<Awaited<ReturnType<typeof renderChart>> | null>()
  useEffect(() => {
    let disposed = false
    let image: string | undefined
    renderChart(source)
      .then(result => {
        if (disposed) URL.revokeObjectURL(result.url)
        else {
          image = result.url
          setChart(result)
        }
      })
      .catch(() => setChart(null))
    return () => {
      disposed = true
      if (image) URL.revokeObjectURL(image)
    }
  }, [source])

  return (
    <figure>
      {chart === undefined && <span role="status">Rendering chart…</span>}
      {chart === null && <span role="status">Chart unavailable</span>}
      {chart?.title && <figcaption>{chart.title}</figcaption>}
      {chart && (
        <Image
          unoptimized
          width={640}
          height={400}
          src={chart.url}
          alt={chart.title || 'Dash Platform chart'}
          onError={() => setChart(null)}
        />
      )}
    </figure>
  )
}

const AnswerLinks = createContext<ReturnType<typeof useAnswerLinks>['links']>(new Map())

function EntityReference({ value }: { value: string }) {
  const href = useContext(AnswerLinks).get(value)
  if (!href) return value
  if (/\s/.test(value))
    return (
      <Link href={href} prefetch={false}>
        {value}
      </Link>
    )
  return (
    <Tooltip content={value}>
      <Link
        href={href}
        prefetch={false}
        className="Assistant__Identifier"
        aria-label={`View ${href.split('/')[1]} ${value}`}
      >
        {`${value.slice(0, 8)}…${value.slice(-8)}`}
      </Link>
    </Tooltip>
  )
}

function compactIdentifiers(children: ReactNode) {
  return Children.map(children, child =>
    typeof child === 'string'
      ? child
          .split(entityPattern)
          .map((part, index) => (index % 2 ? <EntityReference key={index} value={part} /> : part))
      : child
  )
}

function tableElements(children: ReactNode) {
  return Children.toArray(children).filter(isValidElement<{ children: ReactNode }>)
}

function AnswerTable({ children }: { children?: ReactNode }) {
  const [head, body] = tableElements(children)
  const header = tableElements(head?.props.children)[0]
  const columns = tableElements(header?.props.children)
  const wide = columns.length > 2 && body
  return (
    <div className="Assistant__Table">
      <table className={wide ? 'Assistant__Wide' : undefined}>
        {wide ? (
          <>
            {head}
            <tbody>
              {tableElements(body.props.children).map(row => (
                <tr key={row.key}>
                  {tableElements(row.props.children).map((cell, index) => (
                    <td key={cell.key}>
                      <span className="Assistant__Column" aria-hidden>
                        {columns[index]?.props.children}
                      </span>
                      <span>{compactIdentifiers(cell.props.children)}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </>
        ) : (
          children
        )}
      </table>
    </div>
  )
}

function cellText(node: ReactNode): string {
  return Children.toArray(node)
    .map(child =>
      isValidElement<{ children: ReactNode }>(child)
        ? cellText(child.props.children)
        : String(child)
    )
    .join('')
    .trim()
}

function OperationsTable({ children }: { children?: ReactNode }) {
  const [head, body] = tableElements(children)
  const columns = tableElements(tableElements(head?.props.children)[0]?.props.children)
  const fallback = <AnswerTable>{children}</AnswerTable>
  if (columns.map(cellText).join('|').toLowerCase() !== 'operation|count') return fallback
  const entries = []
  let total: number | undefined
  for (const row of tableElements(body?.props.children)) {
    const [name, count] = tableElements(row.props.children).map(cellText)
    if (!name || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) return fallback
    if (/^total\b/i.test(name)) {
      if (total !== undefined) return fallback
      total = Number(count)
    } else entries.push({ name, value: Number(count) })
  }
  const sum = entries.reduce((result, entry) => result + entry.value, 0)
  if (total !== sum) return fallback
  return pieChart(entries, `DPNS operations · ${sum} total`) ?? fallback
}

const components: Components = {
  img: () => null,
  strong: ({ children }) => <strong>{compactIdentifiers(children)}</strong>,
  h1: ({ children }) => <h1>{compactIdentifiers(children)}</h1>,
  h2: ({ children }) => <h2>{compactIdentifiers(children)}</h2>,
  h3: ({ children }) => <h3>{compactIdentifiers(children)}</h3>,
  p: ({ children }) => <p>{compactIdentifiers(children)}</p>,
  li: ({ children }) => <li>{compactIdentifiers(children)}</li>,
  td: ({ children }) => <td>{compactIdentifiers(children)}</td>,
  code: ({ children, className }) => (
    <code className={className}>{className ? children : compactIdentifiers(children)}</code>
  ),
  a: ({ href, children }) => {
    if (href && isEntityRoute(href))
      return (
        <Link href={href} prefetch={false}>
          {children}
        </Link>
      )
    if (!href || !/^https?:\/\//i.test(href)) return <>{children}</>
    const path = typeof children === 'string' && children.split(' / ')
    const section = path && path.length >= 3 ? path.at(-1) : undefined
    const link = (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={section ? 'Assistant__Reference' : undefined}
      >
        {section || children}
      </a>
    )
    return section ? <Tooltip content={String(children)}>{link}</Tooltip> : link
  },
  table: AnswerTable,
  pre: ({ children }) =>
    isValidElement<{ className?: string; children?: string }>(children) &&
    children.props.className === 'language-mermaid' &&
    typeof children.props.children === 'string' ? (
      (assistantChart(children.props.children.trim()) ?? (
        <Diagram source={children.props.children.trim()} />
      ))
    ) : (
      <pre>{children}</pre>
    )
}

const operationsComponents = { ...components, table: OperationsTable }

export default memo(function AssistantAnswer({
  question,
  text
}: {
  question: string
  text: string
}) {
  const { ref, links } = useAnswerLinks(text)
  const operations = question === dpnsOperationsPrompt && !text.includes('```mermaid')
  return (
    <div className="Assistant__Answer" ref={ref}>
      <div className="Assistant__Byline">
        <Sparkles size={18} aria-hidden />
        Platform AI
      </div>
      <AnswerLinks.Provider value={links}>
        <Markdown
          skipHtml
          remarkPlugins={[remarkGfm]}
          components={operations ? operationsComponents : components}
        >
          {text}
        </Markdown>
      </AnswerLinks.Provider>
    </div>
  )
})
