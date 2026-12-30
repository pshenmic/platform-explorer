import type { Metadata } from 'next'
import { defaultPageSize, listHref, listPage } from '../util/listPage'

export function pageMetadata(path: string, title: string, description: string): Metadata {
  const base = process.env.NEXT_PUBLIC_BASE_URL
  const images = base ? [new URL('/logo512.png', base).href] : undefined
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: 'Dash Platform Explorer',
      title,
      description,
      url: path,
      images
    },
    twitter: { card: 'summary', title, description, images }
  }
}

export interface ListRouteProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

type ListParams = Awaited<ListRouteProps['searchParams']>

export function listParams(params: ListParams) {
  const { page, limit } = listPage(params.page, params['page-size'])
  const filtered = Object.keys(params).some(
    key => !/^(page|page-size|utm_.*|gclid|fbclid)$/i.test(key)
  )
  return { page, limit, filtered }
}

export function listMetadata(path: string, name: string, description: string, params: ListParams) {
  const { page, limit, filtered } = listParams(params)
  const suffix = page > 1 ? ` — Page ${page}` : ''
  return {
    title: `${name}${suffix} — Dash Platform Explorer`,
    summary: page > 1 ? `Page ${page}. ${description}` : description,
    canonical: filtered || limit !== defaultPageSize ? undefined : listHref(path, page, limit)
  }
}
