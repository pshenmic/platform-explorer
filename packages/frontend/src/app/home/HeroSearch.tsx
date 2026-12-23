'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import dynamic from 'next/dynamic'
import { FloatingPortal } from '@floating-ui/react'
import { LoaderCircle, Search, Sparkles, X } from 'lucide-react'
import { useActiveNetwork } from '../../contexts'
import useDebounce from '../../hooks/useDebounce'
import { search } from '../../util/Api'
import { ResponseErrorNotFound } from '../../util/Errors'
import type { SearchResultsData } from '../../components/search/SearchResultsList'
import { getOnlyResultUrl } from '../../components/search/getFirstResultUrl'
import {
  canSuggest,
  fullHash,
  hashPrefix,
  isQuestion,
  searchTerm,
  validateInput
} from './heroQuery'
import { useHeroPanel } from './useHeroPanel'
import { useAssistant } from './useAssistant'
import Assistant, { AssistantStart } from './Assistant'

const SearchResultsList = dynamic(() => import('../../components/search/SearchResultsList'), {
  loading: () => <>Searching…</>
})

export default function HeroSearch() {
  const { name } = useActiveNetwork()
  return <NetworkSearch key={name} name={name} />
}

function NetworkSearch({ name }: { name: string }) {
  const enabled = name === 'testnet'
  const input = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const [value, setValue] = useState('')
  const [previewPaste, setPreviewPaste] = useState(false)
  const [panel, setPanel] = useState<'examples' | 'results' | 'chat' | null>(null)
  const open = panel !== null
  const term = value.trim()
  const lookup = panel === 'results' ? term : ''
  const query = useDebounce(lookup, 200)
  const results = useQuery({
    queryKey: ['hero-search', name, query],
    queryFn: () => search(query) as Promise<SearchResultsData>,
    enabled: !!lookup && query === lookup,
    retry: false,
    staleTime: 30000
  })
  const loading = lookup !== query || results.isPending
  const noMatches =
    results.error instanceof ResponseErrorNotFound ||
    (results.isSuccess && !Object.values(results.data).some(items => items?.length))
  const assistant = useAssistant(name)
  const {
    refs,
    floatingStyles,
    getReferenceProps,
    getFloatingProps,
    expanded,
    toggleExpanded,
    bindResize,
    move,
    close
  } = useHeroPanel(open, () => setPanel(null))

  function suggest(value: string) {
    const term = value.trim()
    if (expanded) return
    if (!term && enabled) setPanel('examples')
    else setPanel(canSuggest(term) ? 'results' : null)
  }

  function ask(value: string, fresh = false) {
    const field = input.current
    if (!field) return
    setPanel('chat')
    if (window.matchMedia('(pointer: coarse)').matches) field.blur()
    if (!value || (!fresh && assistant.pending)) return
    setValue('')
    void assistant.submit(value, fresh)
  }

  return (
    <>
      <form
        {...getReferenceProps()}
        ref={refs.setReference}
        role="search"
        aria-label="Platform Explorer"
        className="HomeHero__Search"
        onSubmit={event => {
          const field = input.current
          if (!field) return
          const query = field.value.trim()
          const { submitter } = event.nativeEvent as SubmitEvent
          event.preventDefault()
          const action = submitter?.getAttribute('value')
          if (query && !validateInput(field)) return
          if (enabled && (action === 'ai' || (action !== 'search' && isQuestion(query)))) {
            ask(query)
          } else if (searchTerm.test(query)) {
            const url = query === lookup && !loading ? getOnlyResultUrl(results.data) : null
            router.push(url ?? `/search?query=${encodeURIComponent(query)}`)
          } else {
            field.setCustomValidity(
              enabled ? 'Press Enter to ask AI instead.' : 'Enter a hash, address or name.'
            )
            field.reportValidity()
          }
        }}
      >
        <button type="submit" value="search" aria-label="Search" title="Search Platform">
          <Search size={17} aria-hidden />
        </button>
        <div className="HomeHero__Field">
          <input
            ref={input}
            value={value}
            type="search"
            aria-label="Search Dash Platform"
            data-preview={previewPaste || undefined}
            onPointerDown={() => setPreviewPaste(false)}
            onBlur={() => setPreviewPaste(false)}
            placeholder={enabled ? 'Search or ask AI…' : 'Search Platform…'}
            required
            pattern=".*\S.*"
            maxLength={1000}
            autoComplete="off"
            aria-controls={panel && panel !== 'chat' ? 'hero-results' : undefined}
            onFocus={event => {
              if (!open && !refs.floating.current?.contains(event.relatedTarget)) {
                suggest(event.currentTarget.value)
              }
            }}
            onChange={event => {
              event.currentTarget.setCustomValidity('')
              setPreviewPaste((event.nativeEvent as InputEvent).inputType === 'insertFromPaste')
              setValue(event.currentTarget.value)
              suggest(event.currentTarget.value)
            }}
            onKeyDown={event => {
              setPreviewPaste(false)
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
              if (event.key === 'ArrowDown' && open) {
                event.preventDefault()
                refs.floating.current
                  ?.querySelector<HTMLElement>('a, .Assistant__Examples button, textarea')
                  ?.focus()
              }
            }}
          />
          {fullHash.test(term) && (
            <span className="HomeHero__Hash" aria-hidden>
              <span>{term.slice(0, -8)}</span>
              {term.slice(-8)}
            </span>
          )}
        </div>
        {value && (
          <button
            type="button"
            className="HomeHero__Clear"
            aria-label="Clear search"
            onClick={() => {
              input.current?.setCustomValidity('')
              setValue('')
              input.current?.focus()
              suggest('')
            }}
          >
            <X size={15} aria-hidden />
          </button>
        )}
        {enabled && (
          <button
            type="submit"
            value="ai"
            formNoValidate
            className="HomeHero__Ask"
            aria-label="Ask AI"
            title="Ask AI"
            aria-expanded={panel === 'chat'}
            aria-controls={panel === 'chat' ? 'hero-assistant' : undefined}
          >
            {assistant.pending ? (
              <LoaderCircle size={14} aria-hidden />
            ) : (
              <Sparkles size={14} aria-hidden />
            )}
            AI
          </button>
        )}
      </form>
      {open && (
        <FloatingPortal>
          <section
            {...getFloatingProps()}
            id={panel === 'chat' ? 'hero-assistant' : 'hero-results'}
            ref={refs.setFloating}
            style={floatingStyles}
            className={panel === 'chat' ? 'Assistant' : 'Assistant HeroResults'}
            data-expanded={expanded}
            aria-label={panel === 'results' ? 'Search results' : 'Ask AI'}
          >
            {panel === 'examples' ? (
              <AssistantStart
                chats={assistant.chats}
                term={term}
                onAsk={question => ask(question, true)}
                onSelect={id => {
                  setValue('')
                  assistant.select(id)
                  ask('')
                }}
              />
            ) : lookup ? (
              <div aria-live="polite">
                {loading ? (
                  'Searching…'
                ) : noMatches ? (
                  hashPrefix.test(lookup) ? (
                    'Enter all 64 characters of the hash.'
                  ) : (
                    'Nothing found'
                  )
                ) : results.isError ? (
                  'Search unavailable'
                ) : (
                  <SearchResultsList
                    results={{ data: results.data, loading: false, error: false }}
                  />
                )}
              </div>
            ) : (
              <Assistant
                {...assistant}
                expanded={expanded}
                onExpand={toggleExpanded}
                onMove={move}
                onAsk={ask}
                onClose={() => {
                  close()
                  input.current?.focus({ preventScroll: true })
                }}
              />
            )}
            {expanded &&
              ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'].map(edge => (
                <span
                  key={edge}
                  {...bindResize(edge)}
                  onMouseDown={event => event.preventDefault()}
                  aria-hidden
                  className="Assistant__Resize"
                  data-edge={edge}
                  style={{ cursor: `${edge}-resize` }}
                />
              ))}
          </section>
        </FloatingPortal>
      )}
    </>
  )
}
