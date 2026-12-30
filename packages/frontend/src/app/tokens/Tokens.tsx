'use client'

import { currentProvider } from 'src/util/apiProvider'
import { useEffect, useState, useCallback, useRef } from 'react'
import * as Api from '../../util/Api'
import TokensList from '../../components/tokens/TokensList'
import { useListPagination } from '../../hooks/useListPagination'
import { ErrorMessageBlock } from '../../components/Errors'
import { fetchHandlerSuccess, fetchHandlerError } from '../../util'
import type { LoadableState, PaginatedResultSet, Token } from '../../types'
import './Tokens.css'

type QueryFilters = Record<string, string | number | boolean | string[] | null | undefined>

const IDENTIFIER_RE = /^[A-Za-z0-9]{43,44}$/

function toTokensApiFilters(state: Record<string, unknown>): QueryFilters {
  const out: QueryFilters = {}

  if (typeof state.name === 'string') {
    const name = state.name.trim()
    if (IDENTIFIER_RE.test(name)) out.token_id = name
    else if (name) out.token_name = name
  }

  if (typeof state.contract === 'string') {
    const contract = state.contract.trim()
    if (IDENTIFIER_RE.test(contract)) out.contract_id = contract
  }

  if (typeof state.owner === 'string') {
    const owner = state.owner.trim()
    if (IDENTIFIER_RE.test(owner)) out.owner = owner
  }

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

function Tokens({ initialPage }: { initialPage?: PaginatedResultSet<Token> }) {
  const [tokens, setTokens] = useState<LoadableState<PaginatedResultSet<Token>>>({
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
  } = useListPagination('tokens')
  const [loadingMore, setLoadingMore] = useState(false)
  const fetchGen = useRef(0)
  const hasInitialPage = useRef(Boolean(initialPage) && currentProvider === 'Official')
  const [retryKey, setRetryKey] = useState(0)
  const [filters, setFilters] = useState<QueryFilters>({})
  const [columnFilters, setColumnFilters] = useState<Record<string, unknown>>({})

  useEffect(() => {
    if (!scrollMode) return
    const gen = ++fetchGen.current
    if (gen === 1 && hasInitialPage.current) return
    const replace = scrollMode === 'pages' || currentPage === 0
    if (replace) {
      setTokens(prev => ({ ...prev, loading: true, error: false }))
      setLoadingMore(false)
    } else {
      setTokens(prev => ({ ...prev, error: false }))
      setLoadingMore(true)
    }

    Api.getTokens(Math.max(1, currentPage + 1), Math.max(1, pageSize), 'asc', filters)
      .then(res => {
        if (gen !== fetchGen.current) return
        setTotal(res.pagination.total)
        if (replace) {
          fetchHandlerSuccess(setTokens, res)
        } else {
          setTokens(prev => {
            const seen = new Set((prev.data?.resultSet ?? []).map(token => token.identifier))
            const extra = res.resultSet.filter(token => {
              if (!token.identifier || seen.has(token.identifier)) return false
              seen.add(token.identifier)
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
          fetchHandlerError(setTokens, err)
        } else {
          setTokens(prev => ({ ...prev, loading: false, error: true }))
        }
        setLoadingMore(false)
      })
  }, [currentPage, pageSize, filters, scrollMode, retryKey])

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
      const next = toTokensApiFilters(columnFilters)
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

  const items = tokens.data?.resultSet ?? []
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
    hasMore: !tokens.error && items.length < total
  }

  return (
    <div className={'ListPage Tokens'}>
      <div className={'InfoBlock'}>
        {tokens.error && items.length === 0 ? (
          <div className={'ListPage__Error'}>
            <ErrorMessageBlock onRetry={() => setRetryKey(key => key + 1)} />
          </div>
        ) : null}
        <TokensList
          tokens={items}
          loading={tokens.loading && (scrollMode === 'pages' || items.length === 0)}
          filterValues={columnFilters}
          onFilterChange={onColumnFilterChange}
          paging={paging}
          title={'Tokens'}
          pinFirst={true}
        />
        {tokens.error && items.length > 0 ? (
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

export default Tokens
