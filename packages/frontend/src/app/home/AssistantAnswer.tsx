import { isValidElement, memo, useEffect, useState } from 'react'
import Image from 'next/image'
import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { assistantChart } from './AssistantChart'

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

const components: Components = {
  img: () => null,
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <>{children}</>
    ),
  table: ({ children }) => (
    <div className="Assistant__Table">
      <table>{children}</table>
    </div>
  ),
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

export default memo(function AssistantAnswer({ text }: { text: string }) {
  return (
    <div className="Assistant__Answer">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  )
})
