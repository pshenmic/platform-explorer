import type { MetadataRoute } from 'next'
import { getDataContracts, getTokens, getValidators } from 'src/util/Api'

export const revalidate = 3600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_BASE_URL
  if (!base) return []
  const paths = [
    '/',
    '/blocks',
    '/transactions',
    '/validators',
    '/identities',
    '/tokens',
    '/dataContracts',
    '/contestedResources',
    '/masternodeVotes',
    '/api'
  ]
  const cache = { revalidate, timeoutMs: 12000 }
  const sections = await Promise.allSettled([
    getTokens(1, 100, 'asc', {}, cache).then(({ resultSet }) =>
      resultSet.flatMap(token => (token.identifier ? [`/token/${token.identifier}`] : []))
    ),
    getDataContracts(1, 100, 'desc', 'block_height', {}, cache).then(({ resultSet }) =>
      resultSet.map(contract => `/dataContract/${contract.identifier}`)
    ),
    getValidators(1, 100, 'asc', {}, cache).then(({ resultSet }) =>
      resultSet.flatMap(node => (node.proTxHash ? [`/validator/${node.proTxHash}`] : []))
    )
  ])
  for (const section of sections) {
    if (section.status === 'fulfilled') paths.push(...section.value)
  }
  return paths.map(path => ({ url: new URL(path, base).href }))
}
