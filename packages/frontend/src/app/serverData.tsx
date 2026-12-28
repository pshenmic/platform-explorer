import 'server-only'
import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { ResponseErrorNotFound } from 'src/util/Errors'
import { getTransactions } from 'src/util/Api'
import { listParams, type ListRouteProps } from './pageMetadata'
import type { PaginatedResultSet } from 'src/types'

const listCache = { revalidate: 15, timeoutMs: 5000 }

export async function transactionSummaries(limit: number, number = 1, cache?: typeof listCache) {
  const page = await getTransactions(number, limit, 'desc', {}, cache)
  return {
    ...page,
    resultSet: page.resultSet.map(transaction => ({ ...transaction, data: null }))
  }
}

export async function loadListPage<T>(
  props: ListRouteProps,
  load: (page: number, limit: number, cache: typeof listCache) => Promise<PaginatedResultSet<T>>
) {
  const { page, limit, filtered } = listParams(await props.searchParams)
  if (filtered) return undefined
  const result = await initialData(() => load(page, limit, listCache))
  if (page > 1 && result?.resultSet.length === 0) notFound()
  return result
}

async function initialData<T>(load: () => Promise<T>, detail = false) {
  try {
    return await load()
  } catch (error) {
    if (detail && error instanceof ResponseErrorNotFound) notFound()
    return undefined
  }
}

export async function EntityData({
  queryKey,
  load,
  children
}: {
  queryKey: readonly [string, string, ...unknown[]]
  load: () => Promise<unknown>
  children: ReactNode
}) {
  const identifier = queryKey[1]
  if (!identifier || /[/?#\\%]/.test(identifier) || identifier === '.' || identifier === '..')
    notFound()
  const client = new QueryClient()
  const data = await initialData(
    () => client.fetchQuery({ queryKey, queryFn: load, retry: false }),
    true
  )
  return (
    <HydrationBoundary state={dehydrate(client)}>
      {data === undefined && (
        <noscript>Data temporarily unavailable. Reload to try again.</noscript>
      )}
      {children}
    </HydrationBoundary>
  )
}
