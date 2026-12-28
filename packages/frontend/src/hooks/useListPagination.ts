import { useCallback, useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { listHref, listPage } from 'src/util/listPage'
import {
  readListScrollMode,
  writeListScrollMode,
  type ListScrollMode
} from '../components/ui/lists/DataList/listScrollMode'

export function useListPagination(key: string) {
  const pathname = usePathname()
  const params = useSearchParams()
  const [scrollMode, setScrollMode] = useState<ListScrollMode>()
  const { page, limit } = listPage(params.get('page'), params.get('page-size'))
  const [pageSize, setPageSize] = useState(limit)
  const [currentPage, setCurrentPage] = useState(page - 1)
  const pageHref = (number: number) => listHref(pathname, number, pageSize, params.toString())

  useEffect(() => {
    setPageSize(limit)
    setScrollMode(mode => (page > 1 ? 'pages' : (mode ?? readListScrollMode(key))))
    setCurrentPage(page - 1)
  }, [page, key, limit])

  useEffect(() => {
    if (!scrollMode) return
    const number = scrollMode === 'pages' ? currentPage + 1 : 1
    const href = listHref(pathname, number, pageSize, window.location.search)
    if (href !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, '', href + window.location.hash)
    }
  }, [currentPage, pageSize, scrollMode, pathname])

  const onScrollModeChange = useCallback(
    (mode: ListScrollMode) => {
      writeListScrollMode(key, mode)
      setScrollMode(mode)
      setCurrentPage(0)
    },
    [key]
  )

  return {
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    scrollMode,
    onScrollModeChange,
    pageHref
  }
}
