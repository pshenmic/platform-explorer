'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { listMetadata } from './pageMetadata'

export default function ListMetadata({ name, description }: { name: string; description: string }) {
  const params = useSearchParams()
  const pathname = usePathname()
  const { title, summary, canonical } = listMetadata(
    pathname,
    name,
    description,
    Object.fromEntries(params)
  )
  const base = process.env.NEXT_PUBLIC_BASE_URL
  const url = canonical && base ? new URL(canonical, base).href : canonical
  return (
    <>
      <title>{title}</title>
      <meta name="description" content={summary} />
      {url ? <link rel="canonical" href={url} /> : <meta name="robots" content="noindex, follow" />}
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="Dash Platform Explorer" />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={summary} />
      {url && <meta property="og:url" content={url} />}
      {base && <meta property="og:image" content={new URL('/logo512.png', base).href} />}
      <meta name="twitter:card" content="summary" />
    </>
  )
}
