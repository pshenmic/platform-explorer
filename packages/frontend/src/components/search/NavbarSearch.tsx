'use client'

import { useEffect, useRef, useState } from 'react'
import './NavbarSearch.css'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import dynamic from 'next/dynamic'
import {
  autoUpdate,
  FloatingPortal,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react'
import { Search, X } from 'lucide-react'
import { useActiveNetwork } from '../../contexts'
import useDebounce from '../../hooks/useDebounce'
import { ResponseErrorNotFound } from '../../util/Errors'
import { getOnlyResultUrl } from './getFirstResultUrl'
import { LoadingSearchItem } from './items/LoadingSearchItem'
import './SearchResultsListItem.css'
import {
  canSuggest,
  fullHash,
  hashPrefix,
  isSensitive,
  searchOptions,
  searchTerm,
  validateInput
} from './searchQuery'

function SearchSkeleton() {
  return (
    <div role="status" aria-label="Searching">
      <LoadingSearchItem />
    </div>
  )
}

const SearchResultsList = dynamic(() => import('./SearchResultsList'), {
  loading: SearchSkeleton
})

export default function NavbarSearch({ focusOnMount = false }: { focusOnMount?: boolean }) {
  const { name } = useActiveNetwork()
  return <NetworkSearch key={name} name={name} focusOnMount={focusOnMount} />
}

function NetworkSearch({ name, focusOnMount }: { name: string; focusOnMount: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focusOnMount) input.current?.focus()
  }, [focusOnMount])
  const router = useRouter()
  const [value, setValue] = useState('')
  const [previewPaste, setPreviewPaste] = useState(false)
  const [open, setOpen] = useState(false)
  const term = value.trim()
  const sensitive = open && isSensitive(term)
  const lookup = open && !sensitive && canSuggest(term) ? term : ''
  const query = useDebounce(lookup, 200)
  const results = useQuery({
    ...searchOptions(name, query),
    enabled: !!lookup && query === lookup
  })
  const loading = lookup !== query || results.isPending
  const resultUrl = lookup && !loading ? getOnlyResultUrl(results.data) : null
  const noMatches =
    results.error instanceof ResponseErrorNotFound ||
    (results.isSuccess && !Object.values(results.data).some(items => items?.length))
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    strategy: 'fixed',
    placement: 'bottom',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ rects, availableHeight, elements }) {
          if (!rects.reference.width) {
            setOpen(false)
            return
          }
          elements.floating.style.width = `${rects.reference.width}px`
          elements.floating.style.setProperty('--available', `${availableHeight}px`)
        }
      })
    ]
  })
  const { getReferenceProps, getFloatingProps } = useInteractions([useDismiss(context)])

  function suggest(value: string) {
    setOpen(canSuggest(value.trim()) || isSensitive(value.trim()))
  }

  function navigateResults(event: React.KeyboardEvent) {
    if (!open || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
    const items = refs.floating.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not(:disabled)'
    )
    if (!items?.length) return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index =
      event.target === input.current
        ? step === 1
          ? 0
          : items.length - 1
        : Array.from(items).indexOf(event.target as HTMLElement) + step
    const next = items[index] ?? input.current
    next?.focus({ preventScroll: true })
    items[index]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <>
      <form
        {...getReferenceProps()}
        ref={refs.setReference}
        role="search"
        aria-label="Platform Explorer"
        className="NavbarSearch"
        onSubmit={event => {
          const field = input.current
          if (!field) return
          const query = field.value.trim()
          event.preventDefault()
          if (!validateInput(field)) return
          if (searchTerm.test(query)) {
            setOpen(false)
            router.push(resultUrl ?? `/search?query=${encodeURIComponent(query)}`)
          } else {
            field.setCustomValidity('Enter a hash, address or name.')
            field.reportValidity()
          }
        }}
      >
        <button type="submit" value="search" aria-label="Search">
          <Search size={17} aria-hidden />
        </button>
        <div className="NavbarSearch__Field">
          <input
            ref={input}
            value={value}
            type="search"
            aria-label="Search Dash Platform"
            data-preview={previewPaste || undefined}
            onPointerDown={() => setPreviewPaste(false)}
            onBlur={() => setPreviewPaste(false)}
            placeholder="Search Platform…"
            required
            pattern=".*\S.*"
            maxLength={1000}
            autoComplete="off"
            aria-controls={open ? 'navbar-results' : undefined}
            onFocus={event => {
              if (!refs.floating.current?.contains(event.relatedTarget)) {
                suggest(event.currentTarget.value)
              }
            }}
            onClick={event => {
              if (!open) suggest(event.currentTarget.value)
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
              if (event.key === 'Escape' && open) {
                event.preventDefault()
                setOpen(false)
                return
              }
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
              navigateResults(event)
            }}
          />
          {fullHash.test(term) && (
            <span className="NavbarSearch__Hash" aria-hidden>
              <span>{term.slice(0, -8)}</span>
              {term.slice(-8)}
            </span>
          )}
        </div>
        {value && (
          <button
            type="button"
            className="NavbarSearch__Clear"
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
      </form>
      {open && (
        <FloatingPortal>
          <section
            {...getFloatingProps({ onKeyDown: navigateResults })}
            id="navbar-results"
            ref={refs.setFloating}
            style={floatingStyles}
            className="NavbarSearch__Results"
            aria-label="Search results"
          >
            {sensitive ? (
              <span role="alert">Remove private keys or recovery phrases.</span>
            ) : (
              <div aria-live="polite">
                {loading ? (
                  <SearchSkeleton />
                ) : noMatches ? (
                  hashPrefix.test(lookup) ? (
                    'Enter all 64 characters of the hash.'
                  ) : (
                    'Nothing found'
                  )
                ) : results.isError ? (
                  'Explorer search unavailable'
                ) : (
                  <SearchResultsList
                    results={{ data: results.data, loading: false, error: false }}
                  />
                )}
              </div>
            )}
          </section>
        </FloatingPortal>
      )}
    </>
  )
}
