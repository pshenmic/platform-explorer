import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_BASE_URL
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: base ? new URL('/sitemap.xml', base).href : undefined
  }
}
