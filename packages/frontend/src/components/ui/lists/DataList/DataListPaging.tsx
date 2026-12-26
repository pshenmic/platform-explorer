'use client'

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react'
import type { ListScrollMode } from './listScrollMode'
import { formatNumberWithSpaces } from '../../../../util/numbers'

import { pageSizes } from 'src/util/listPage'

export type DataListPagingConfig = {
  scrollTarget?: 'page' | 'container'
  mode: ListScrollMode
  onModeChange: (mode: ListScrollMode) => void
  hideModeSwitch?: boolean
  total: number
  pageSize: number
  page: number
  pageHref?: (page: number) => string
  onPageChange: (page: number) => void
  onPageSizeChange?: (size: number) => void
  pageSizeValues?: number[]
  onLoadMore: () => void
  loadingMore?: boolean
  hasMore?: boolean
}

function buildPageList(current: number, total: number): (number | '...')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const pages: (number | '...')[] = [1]
  if (current > 3) pages.push('...')
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  for (let i = start; i <= end; i++) pages.push(i)
  if (current < total - 2) pages.push('...')
  pages.push(total)
  return pages
}

export function DataListPagingBar({
  paging,
  itemCount,
  scrollRef,
  sentinelRef,
  loading,
  pageScroll = false
}: {
  paging: DataListPagingConfig
  itemCount: number
  scrollRef: RefObject<HTMLDivElement | null>
  sentinelRef: RefObject<HTMLDivElement | null>
  loading: boolean
  pageScroll?: boolean
}) {
  const loadLock = useRef(false)
  const onLoadMoreRef = useRef(paging.onLoadMore)
  onLoadMoreRef.current = paging.onLoadMore

  const mode = paging.mode
  const loadingMore = Boolean(paging.loadingMore)
  const hasMore = paging.hasMore ?? itemCount < paging.total
  const continuous = mode === 'continuous'

  useEffect(() => {
    if (!loadingMore) loadLock.current = false
  }, [loadingMore])

  useEffect(() => {
    if (!continuous || loadingMore || loading || !hasMore) return
    const root = pageScroll ? null : scrollRef.current
    const sentinel = sentinelRef.current
    if ((!pageScroll && !root) || !sentinel) return
    const observer = new IntersectionObserver(
      entries => {
        if (!entries[0]?.isIntersecting) return
        if (loadLock.current) return
        loadLock.current = true
        onLoadMoreRef.current()
      },
      { root, rootMargin: pageScroll ? '80px' : '200px', threshold: 0 }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [continuous, loadingMore, loading, hasMore, scrollRef, sentinelRef, pageScroll])

  if (paging.hideModeSwitch) return null

  return (
    <div className="DataList__StatusBar">
      <DataListModeSwitch {...paging} />
    </div>
  )
}

export function DataListModeSwitch({
  mode,
  onModeChange
}: Pick<DataListPagingConfig, 'mode' | 'onModeChange'>) {
  return (
    <div className="DataList__ModeSwitch" role="group" aria-label="List view">
      {(['continuous', 'pages'] as const).map(value => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          className={`DataList__ModeBtn${mode === value ? ' DataList__ModeBtn--On' : ''}`}
          onClick={() => onModeChange(value)}
        >
          {value === 'continuous' ? 'Scroll' : 'Pages'}
        </button>
      ))}
    </div>
  )
}

export function DataListPageFooter({
  paging,
  loading
}: {
  paging: DataListPagingConfig
  loading: boolean
}) {
  if (paging.total <= 0) return null
  if (paging.mode !== 'pages') {
    return paging.pageHref && paging.total > (paging.page + 1) * paging.pageSize ? (
      <a className="DataList__NextPage" href={paging.pageHref(paging.page + 2)}>
        Next page
      </a>
    ) : null
  }

  const pageCount = Math.max(1, Math.ceil(paging.total / Math.max(1, paging.pageSize)))
  const current = paging.page + 1
  const pageList = buildPageList(current, pageCount)
  const sizes = paging.pageSizeValues?.length ? paging.pageSizeValues : pageSizes
  const control = (number: number, children: ReactNode, label?: string) => {
    const disabled = loading || number < 1 || number > pageCount
    const active = !label && number === current
    const neighbor = !label && !active && number !== 1 && number !== pageCount
    const props = {
      className: `DataList__PagerBtn${label ? ' DataList__PagerBtn--Wide' : ''}${active ? ' DataList__PagerBtn--On' : ''}${neighbor ? ' DataList__PagerBtn--Neighbor' : ''}`,
      'aria-label': label,
      'aria-current': active ? ('page' as const) : undefined
    }
    const go = () => paging.onPageChange(number - 1)
    if (!paging.pageHref || disabled) {
      return (
        <button key={label ?? number} {...props} type="button" disabled={disabled} onClick={go}>
          {children}
        </button>
      )
    }
    return (
      <a
        key={label ?? number}
        {...props}
        href={paging.pageHref(number)}
        onClick={event => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          )
            return
          event.preventDefault()
          go()
        }}
      >
        {children}
      </a>
    )
  }

  return (
    <div className={'DataList__Pager'}>
      {paging.onPageSizeChange ? (
        <PagerRowsSelect
          value={paging.pageSize}
          sizes={sizes}
          disabled={loading}
          onChange={paging.onPageSizeChange}
        />
      ) : null}
      <nav className={'DataList__PagerNav'} aria-label={'Pagination'}>
        {control(
          current - 1,
          <ChevronLeft size={14} strokeWidth={2} aria-hidden />,
          'Previous page'
        )}
        {pageList.map((item, i) =>
          item === '...' ? (
            <span key={`e-${i}`} className={'DataList__PagerEllipsis'} aria-hidden>
              <MoreHorizontal size={14} strokeWidth={2} />
              <span className={'DataList__PagerSr'}>More pages</span>
            </span>
          ) : (
            control(item, formatNumberWithSpaces(item))
          )
        )}
        {control(current + 1, <ChevronRight size={14} strokeWidth={2} aria-hidden />, 'Next page')}
      </nav>
    </div>
  )
}

function PagerRowsSelect({
  value,
  sizes,
  disabled,
  onChange
}: {
  value: number
  sizes: number[]
  disabled?: boolean
  onChange: (size: number) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={'DataList__PagerRows'} ref={rootRef}>
      <span className={'DataList__PagerRowsLabel'}>Show</span>
      <button
        type={'button'}
        className={'DataList__PagerSelect'}
        aria-label={'Rows per page'}
        aria-haspopup={'listbox'}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(v => !v)}
      >
        {value}
        <ChevronDown size={14} strokeWidth={2} aria-hidden />
      </button>
      <span>records</span>
      {open ? (
        <div className={'DataList__PagerMenu'} role={'listbox'} aria-label={'Rows'}>
          {sizes.map(size => (
            <button
              type={'button'}
              key={size}
              role={'option'}
              aria-selected={size === value}
              className={`DataList__PagerOption${size === value ? ' DataList__PagerOption--On' : ''}`}
              onClick={() => {
                onChange(size)
                setOpen(false)
              }}
            >
              <span>{size}</span>
              {size === value ? <Check size={14} strokeWidth={2} aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
