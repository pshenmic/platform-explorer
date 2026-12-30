'use client'

import { currentProvider } from 'src/util/apiProvider'
import { useEffect, useState, useCallback, useRef } from 'react'
import * as Api from '../../util/Api'
import IdentitiesList from '../../components/identities/IdentitiesList'
import { useListPagination } from '../../hooks/useListPagination'
import { ErrorMessageBlock } from '../../components/Errors'
import { fetchHandlerSuccess, fetchHandlerError } from '../../util'
import type { Identity, LoadableState, PaginatedResultSet } from '../../types'
import './IdentitiesPage.css'

type QueryFilters = Record<string, string | number | boolean | string[] | null | undefined>
const IDENTIFIER_RE = new RegExp('^[A-Za-z0-9]{43,44}$')

function toNumber(value: unknown): number | null {
  if (value === '' || value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function addRange(
  out: QueryFilters,
  value: unknown,
  minKey: string,
  maxKey: string,
  minAllowed: number,
  maxAllowed: number
) {
  const range = value as { min?: unknown; max?: unknown } | undefined
  const min = toNumber(range?.min)
  const max = toNumber(range?.max)
  if (min != null && min >= minAllowed) out[minKey] = min
  if (max != null && max >= maxAllowed) out[maxKey] = max
  const sentMin = out[minKey] as number | undefined
  const sentMax = out[maxKey] as number | undefined
  if (sentMin != null && sentMax != null && sentMax < sentMin) {
    delete out[minKey]
    delete out[maxKey]
  }
}

function toApiFilters(state: Record<string, unknown>): QueryFilters {
  const out: QueryFilters = {}
  addRange(out, state.balance, 'balance_min', 'balance_max', 0, 0)
  addRange(out, state.tx_count, 'tx_count_min', 'tx_count_max', 0, 0)
  addRange(out, state.documents_count, 'documents_count_min', 'documents_count_max', 0, 0)
  addRange(out, state.data_contracts, 'data_contracts_min', 'data_contracts_max', 0, 0)

  if (typeof state.identifier === 'string') {
    const query = state.identifier.trim()
    if (IDENTIFIER_RE.test(query)) out.identifier = query
    else if (query) out.name = query
  }

  const types = Array.isArray(state.identity_type)
    ? (state.identity_type as string[]).filter(v => v === 'regular' || v === 'masternode')
    : []
  if (types.length === 1) out.identity_type = types[0]

  return out
}

function isEmptyFilterValue(value: unknown) {
  if (value == null || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).every(
      item => item == null || item === ''
    )
  }
  return false
}

function flattenSearchIdentities(payload: unknown): string[] {
  const raw = (payload as { identities?: unknown })?.identities
  const list = Array.isArray(raw) ? raw.flat(2) : []
  const ids: string[] = []
  for (const item of list) {
    if (typeof item === 'string' && IDENTIFIER_RE.test(item)) ids.push(item)
    else if (
      item &&
      typeof item === 'object' &&
      typeof (item as Identity).identifier === 'string'
    ) {
      ids.push((item as Identity).identifier)
    }
  }
  return [...new Set(ids)]
}

function Identities({ initialPage }: { initialPage?: PaginatedResultSet<Identity> }) {
  const [identities, setIdentities] = useState<LoadableState<PaginatedResultSet<Identity>>>({
    data: initialPage ?? null,
    loading: !initialPage,
    error: false
  })
  const [total, setTotal] = useState(initialPage?.pagination.total ?? 1)
  const {
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    scrollMode,
    onScrollModeChange,
    pageHref
  } = useListPagination('identities')
  const [loadingMore, setLoadingMore] = useState(false)
  const fetchGen = useRef(0)
  const hasInitialPage = useRef(Boolean(initialPage) && currentProvider === 'Official')
  const [retryKey, setRetryKey] = useState(0)
  const [filters, setFilters] = useState<QueryFilters>({ identity_type: 'regular' })
  const [columnFilters, setColumnFilters] = useState<Record<string, unknown>>({
    identity_type: ['regular']
  })
  const [sort, setSort] = useState<{ order_by: string; order: 'asc' | 'desc' }>({
    order_by: 'balance',
    order: 'desc'
  })

  useEffect(() => {
    if (!scrollMode) return
    const gen = ++fetchGen.current
    if (gen === 1 && hasInitialPage.current) return
    const replace = scrollMode === 'pages' || currentPage === 0
    if (replace) {
      setIdentities(prev => ({ ...prev, loading: true, error: false }))
      setLoadingMore(false)
    } else {
      setIdentities(prev => ({ ...prev, error: false }))
      setLoadingMore(true)
    }

    const identifier = typeof filters.identifier === 'string' ? filters.identifier : ''
    const name = typeof filters.name === 'string' ? filters.name : ''
    const listFilters: QueryFilters = { ...filters }
    delete listFilters.identifier
    delete listFilters.name

    const request = identifier
      ? Api.getIdentity(identifier)
          .then(identity => ({
            resultSet: [identity],
            pagination: { page: 1, limit: pageSize, total: 1 }
          }))
          .catch(() => ({
            resultSet: [] as Identity[],
            pagination: { page: 1, limit: pageSize, total: 0 }
          }))
      : name
        ? Api.search(encodeURIComponent(name)).then(async (res: unknown) => {
            const ids = flattenSearchIdentities(res).slice(0, pageSize)
            const q = name.toLowerCase()
            const items = (
              await Promise.all(ids.map(id => Api.getIdentity(id).catch(() => null)))
            ).filter((item): item is Identity => {
              if (!item) return false
              const alias = item.aliases?.find(a => a.status === 'ok')?.alias?.toLowerCase() ?? ''
              return item.identifier.toLowerCase() === q || alias === q || alias.startsWith(q)
            })
            return {
              resultSet: items,
              pagination: { page: 1, limit: Math.max(1, items.length), total: items.length }
            }
          })
        : Api.getIdentities(
            Math.max(1, currentPage + 1),
            Math.max(1, pageSize),
            sort.order,
            sort.order_by,
            {
              includeMasternodes: !listFilters.identity_type,
              filters: listFilters
            }
          )

    request
      .then(res => {
        if (gen !== fetchGen.current) return
        setTotal(res.pagination.total)
        if (replace) {
          fetchHandlerSuccess(setIdentities, res)
        } else {
          setIdentities(prev => {
            const seen = new Set((prev.data?.resultSet ?? []).map(item => item.identifier))
            const extra = res.resultSet.filter(item => {
              if (!item.identifier || seen.has(item.identifier)) return false
              seen.add(item.identifier)
              return true
            })
            return {
              loading: false,
              error: false,
              data: {
                ...res,
                resultSet: [...(prev.data?.resultSet ?? []), ...extra]
              }
            }
          })
        }
        setLoadingMore(false)
      })
      .catch(err => {
        if (gen !== fetchGen.current) return
        if (replace) {
          setTotal(0)
          fetchHandlerError(setIdentities, err)
        } else {
          setIdentities(prev => ({ ...prev, loading: false, error: true }))
        }
        setLoadingMore(false)
      })
  }, [currentPage, pageSize, filters, scrollMode, sort.order, sort.order_by, retryKey])

  const onColumnFilterChange = (key: string, value: unknown) => {
    setColumnFilters(prev => {
      if (isEmptyFilterValue(value)) {
        const next = { ...prev }
        delete next[key]
        return next
      }
      return { ...prev, [key]: value }
    })
  }

  useEffect(() => {
    const id = window.setTimeout(() => {
      const next = toApiFilters(columnFilters)
      setFilters(prev => {
        if (JSON.stringify(prev) === JSON.stringify(next)) return prev
        setCurrentPage(0)
        return next
      })
    }, 400)
    return () => window.clearTimeout(id)
  }, [columnFilters])

  const onLoadMore = useCallback(() => {
    setCurrentPage(page => page + 1)
  }, [])

  const items = identities.data?.resultSet ?? []
  const paging = {
    mode: scrollMode ?? (currentPage > 0 ? 'pages' : 'continuous'),
    pageHref,
    onModeChange: onScrollModeChange,
    total,
    pageSize,
    page: currentPage,
    onPageChange: setCurrentPage,
    onPageSizeChange: (size: number) => {
      setPageSize(size)
      setCurrentPage(0)
    },
    onLoadMore,
    loadingMore,
    hasMore: !identities.error && items.length < total
  }

  return (
    <div className={'ListPage IdentitiesPage'}>
      <div className={'InfoBlock'}>
        {identities.error && items.length === 0 ? (
          <div className={'ListPage__Error'}>
            <ErrorMessageBlock onRetry={() => setRetryKey(key => key + 1)} />
          </div>
        ) : null}
        <IdentitiesList
          identities={items}
          loading={identities.loading && (scrollMode === 'pages' || items.length === 0)}
          filterValues={columnFilters}
          onFilterChange={onColumnFilterChange}
          paging={paging}
          title={'Identities'}
          pinFirst={true}
          page={currentPage}
          sort={sort}
          sortDefault={{ order_by: 'balance', order: 'desc' }}
          onSortChange={next => {
            setSort({
              order_by: next.order_by,
              order: next.order === 'asc' ? 'asc' : 'desc'
            })
            setCurrentPage(0)
          }}
        />
        {identities.error && items.length > 0 ? (
          <div className={'ListPage__Error'}>
            <ErrorMessageBlock
              inline
              text={"Couldn't load more —"}
              onRetry={() => setRetryKey(key => key + 1)}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default Identities
