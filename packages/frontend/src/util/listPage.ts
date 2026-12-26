export const defaultPageSize = 25
export const pageSizes = [10, defaultPageSize, 50, 75, 100]

export function listPage(page: unknown, size: unknown) {
  const limit = pageSizes.includes(Number(size)) ? Number(size) : defaultPageSize
  const number = Number(page)
  return {
    page: Number.isSafeInteger(number) && number > 0 && number <= 2147483647 / limit ? number : 1,
    limit
  }
}

export function listHref(path: string, page: number, limit: number, search = '') {
  const params = new URLSearchParams(search)
  if (page > 1) params.set('page', String(page))
  else params.delete('page')
  if (limit !== defaultPageSize) params.set('page-size', String(limit))
  else params.delete('page-size')
  return params.size ? `${path}?${params}` : path
}
