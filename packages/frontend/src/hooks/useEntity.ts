import { useQuery } from '@tanstack/react-query'
import type { LoadableState } from 'src/types'

export function useEntity<T>(
  queryKey: readonly unknown[],
  queryFn: () => Promise<T>
): LoadableState<T> {
  const query = useQuery({ queryKey, queryFn, staleTime: 30_000 })
  return { data: query.data ?? null, loading: query.isPending, error: query.isError && !query.data }
}
