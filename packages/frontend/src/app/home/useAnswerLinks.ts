import { useQueries } from '@tanstack/react-query'
import useNearViewport from '../../hooks/useNearViewport'
import { useActiveNetwork } from '../../contexts'
import { getOnlyResultUrl } from '../../components/search/getFirstResultUrl'
import type { SearchResultsData } from '../../components/search/SearchResultsList'
import type { Block } from '../../types'
import { fullHash, searchOptions } from '../../components/search/searchQuery'

export const entityPattern =
  /\b((?<!\b(?:core|l1|bitcoin)\s)(?:platform )?block\s+(?:height\s*)?#?(?:\d{1,3}(?:,\d{3}){1,3}|\d{1,10})(?![,. ]\d)|[a-f0-9]{64}|[1-9A-HJ-NP-Za-km-z]{43,44})\b/gi
const internalRoute =
  /^\/(?:(?:block|transaction|validator)\/[a-fA-F0-9]{64}|(?:identity|dataContract|token|document)\/[1-9A-HJ-NP-Za-km-z]{43,44})$/

export function isEntityRoute(href: string) {
  return internalRoute.test(href)
}

function resolveMatch(value: string, results: SearchResultsData) {
  if (/^\d{1,10}$/.test(value)) {
    const blocks = (results.blocks as Block[] | undefined)?.filter(
      block => Number(block.header?.height) === Number(value)
    )
    const hash = blocks?.[0]?.header?.hash
    return blocks?.length === 1 && hash && fullHash.test(hash) ? `/block/${hash}` : null
  }
  const href = getOnlyResultUrl(results)
  if (!href || !isEntityRoute(href)) return null
  const id = href.split('/')[2]
  return (fullHash.test(value) ? id.toUpperCase() === value.toUpperCase() : id === value)
    ? href
    : null
}

export function useAnswerLinks(text: string) {
  const { name } = useActiveNetwork()
  const { ref, enabled } = useNearViewport('0px')

  const prose = enabled
    ? text.replace(/```[\s\S]*?```|https?:\/\/\S+|\[[^\]]*\]\([^)]+\)/g, ' ')
    : ''
  const terms = [...new Set(prose.match(entityPattern))]
  const values = terms.map(term =>
    term.replace(/^(?:platform )?block\s+(?:height\s*)?#?/i, '').replaceAll(',', '')
  )
  const unique = [...new Set(values)].slice(0, 5)
  const results = useQueries({
    queries: unique.map(value => ({
      ...searchOptions(name, value),
      staleTime: 300000,
      select: (data: SearchResultsData) => resolveMatch(value, data)
    }))
  })
  const links = new Map(
    terms.map((term, index) => [term, results[unique.indexOf(values[index])]?.data])
  )
  return { ref, links }
}
