'use client'

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useActiveNetwork } from '../../contexts/NetworkProvider'
import CopyButton from '../../components/ui/Buttons/CopyButton'
import { ChevronIcon } from '../../components/ui/icons'

export function ApiExample({
  text,
  label = 'Example',
  children
}: {
  text: string
  label?: string
  children?: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const long = text.split('\n').length > 16
  return (
    <div className="ApiExample">
      <div className="ApiExample__Toolbar">
        <span>{label}</span>
        <CopyButton text={text} label={`Copy ${label.toLowerCase()}`} />
      </div>
      <pre
        id={id}
        className={long && !expanded ? 'ApiExample__Collapsed' : ''}
        tabIndex={0}
        aria-label={label}
      >
        <code>{children ?? text}</code>
      </pre>
      {long && (
        <button
          type="button"
          className="ApiExample__Toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? 'Show less'
            : label === 'Response example'
              ? 'View full response'
              : 'View full example'}
        </button>
      )}
    </div>
  )
}

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '')

export function ApiConnection() {
  const network = useActiveNetwork()
  return (
    <div className="ApiConnection">
      <div className="ApiConnection__Heading">
        <strong>Base URL</strong>
        <span className="ApiConnection__Network">{network.name}</span>
      </div>
      {apiBaseUrl ? (
        <div className="ApiConnection__Address">
          <code>{apiBaseUrl}</code>
          <CopyButton text={apiBaseUrl} label="Copy base URL" />
        </div>
      ) : (
        <p>API URL is not configured for this deployment.</p>
      )}
      <p>Sample identifiers and responses may belong to another network or an earlier block.</p>
      <a
        className="ApiConnection__Markdown"
        href="/api/markdown"
        download="platform-explorer-api.md"
      >
        Download Markdown
      </a>
    </div>
  )
}

export function ApiRequest({
  path,
  method = 'GET',
  body = ''
}: {
  path: string
  method?: string
  body?: string
}) {
  const [format, setFormat] = useState<'http' | 'curl'>('http')
  const url = apiBaseUrl ? `${apiBaseUrl}${path}` : undefined
  const quote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`
  const command = url
    ? `curl --request ${method} ${quote(url)}${body ? ` --header 'Content-Type: application/json' --data-raw ${quote(body)}` : ''}`
    : undefined
  const text =
    format === 'curl' && command
      ? command
      : `${method} ${path}${body ? `\nContent-Type: application/json\n\n${body}` : ''}`

  return (
    <div className="ApiExample ApiRequest">
      <div className="ApiExample__Toolbar">
        <span>Request</span>
        <div className="ApiRequest__Actions">
          <div role="group" aria-label="Request format">
            <button
              type="button"
              aria-pressed={format === 'http'}
              onClick={() => setFormat('http')}
            >
              HTTP
            </button>
            {command && (
              <button
                type="button"
                aria-pressed={format === 'curl'}
                onClick={() => setFormat('curl')}
              >
                cURL
              </button>
            )}
          </div>
          <CopyButton text={text} label={format === 'curl' ? 'Copy cURL' : 'Copy request'} />
        </div>
      </div>
      <pre tabIndex={0} aria-label="Request">
        <code>{text}</code>
      </pre>
    </div>
  )
}

function revealEndpoint(hash: string) {
  let id: string
  try {
    id = decodeURIComponent(hash.slice(1))
  } catch {
    return
  }
  const target = document.getElementById(id)
  const endpoint = target?.closest<HTMLDetailsElement>('.ApiEndpoint')
  if (endpoint) endpoint.open = true
  return target
}

export function ApiEndpoint({
  id,
  title,
  method,
  path,
  markdown,
  children
}: {
  id: string
  title: string
  method?: string
  path?: string
  markdown: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (window.location.hash !== `#${id}` || !ref.current) return
    ref.current.open = true
    const frame = requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [id])
  return (
    <details ref={ref} className="ApiEndpoint" id={id}>
      <summary>
        <span className="ApiEndpoint__Heading">
          {method && (
            <span className="ApiMethod" data-method={method}>
              {method}
            </span>
          )}
          <span className="ApiEndpoint__Name" role="heading" aria-level={3}>
            {title}
          </span>
          <span className="ApiEndpoint__Chevron" aria-hidden="true">
            <ChevronIcon w="6px" h="10px" />
          </span>
          <CopyButton
            className="ApiEndpoint__Copy"
            text={markdown}
            label={`Copy ${title} as Markdown`}
          />
        </span>
        {path && (
          <code className="ApiEndpoint__Path" title={path}>
            {path}
          </code>
        )}
      </summary>
      <div className="ApiEndpoint__Body">{children}</div>
    </details>
  )
}

type ReferenceEntry = {
  id: string
  group: string
  searchText: string
  card: ReactNode
}

function groupId(name: string) {
  return `resource-${name.toLowerCase().replaceAll(' ', '-')}`
}

export function ApiReference({
  entries,
  introduction
}: {
  entries: ReferenceEntry[]
  introduction: ReactNode
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('')
  const id = useId()
  const term = query.trim().toLowerCase()
  const groups = useMemo(() => {
    const matches = new Map<string, ReferenceEntry[]>()
    const words = term.split(/\s+/)
    for (const entry of entries) {
      if (!words.every(word => entry.searchText.includes(word))) continue
      const group = matches.get(entry.group)
      if (group) group.push(entry)
      else matches.set(entry.group, [entry])
    }
    return [...matches]
  }, [entries, term])

  useEffect(() => {
    const sections = groups.map(([name]) => document.getElementById(groupId(name)))
    let frame = 0
    const update = () => {
      frame = 0
      const scroller = document.scrollingElement
      if (
        scroller &&
        scroller.scrollTop > 0 &&
        scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1
      ) {
        setActive(groups.at(-1)?.[0] ?? '')
        return
      }
      let current = groups[0]?.[0] ?? ''
      for (const section of sections) {
        if (!section || section.getBoundingClientRect().top > 160) break
        current = section.dataset.resource ?? current
      }
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [groups])

  useEffect(() => {
    const reveal = () => {
      const hash = window.location.hash
      if (!hash) return
      if (!document.getElementById(hash.slice(1))) setQuery('')
      requestAnimationFrame(() => revealEndpoint(hash)?.scrollIntoView({ block: 'start' }))
    }
    window.addEventListener('hashchange', reveal)
    reveal()
    return () => window.removeEventListener('hashchange', reveal)
  }, [])

  return (
    <div className="Api__Layout">
      <nav className="ApiNavigation" aria-label="API sections">
        <button
          type="button"
          className="ApiNavigation__Toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          Sections: {active || 'All'} <span aria-hidden="true">{open ? '−' : '+'}</span>
        </button>
        <div id={id} className={`ApiNavigation__Content ${open ? 'is-open' : ''}`}>
          <ul>
            {groups.map(([name, matches]) => (
              <li key={name}>
                <a
                  href={`#${groupId(name)}`}
                  aria-current={active === name ? 'location' : undefined}
                  onClick={() => setOpen(false)}
                >
                  {name} <span className="Api__Count">{matches.length}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <div className="Api__Reference">
        {introduction}
        <div className="ApiSearch">
          <label htmlFor={`${id}-filter`}>Find an endpoint</label>
          <input
            id={`${id}-filter`}
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search by resource, method or path…"
          />
          <span role="status">
            {groups.length
              ? `${groups.reduce((total, [, matches]) => total + matches.length, 0)} endpoints`
              : 'No endpoints found.'}
          </span>
        </div>
        {groups.map(([name, matches]) => (
          <section className="ApiResource" id={groupId(name)} data-resource={name} key={name}>
            <h2>
              {name} <span className="Api__Count">{matches.length}</span>
            </h2>
            {matches.map(entry => entry.card)}
          </section>
        ))}
      </div>
    </div>
  )
}
