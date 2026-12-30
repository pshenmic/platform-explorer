import { wordlist } from '@scure/bip39/wordlists/english.js'
import { search } from '../../util/Api'
import type { SearchResultsData } from './SearchResultsList'

export function searchOptions(network: string, term: string) {
  return {
    queryKey: ['navbar-search', network, term],
    queryFn: () => search(term) as Promise<SearchResultsData>,
    retry: false,
    staleTime: 30000
  }
}

const recoveryWords = new Set(wordlist)
const keyPattern =
  /\b(?:[7Xc][1-9A-HJ-NP-Za-km-z]{50,51}|sk-[\w-]{16,}|(?:xprv|tprv)[1-9A-HJ-NP-Za-km-z]+)\b/
export const fullHash = /^[a-f0-9]{64}$/i
export const hashPrefix = /^(?=.*\d)(?=.*[a-f])[a-f0-9]{8,63}$/i
export const searchTerm = /^[a-z0-9\s.-]+$/i

export function canSuggest(term: string) {
  if (!/^[a-z0-9.-]+$/i.test(term)) return false
  if (fullHash.test(term) || /^[0-9]{1,10}$/.test(term)) return true
  if (/^(?:[7Xc]|sk-|xprv|tprv)/.test(term)) return false
  return term.length >= 3 && term.length <= 90
}

export function isSensitive(value: string) {
  let consecutive = 0
  return (
    keyPattern.test(value) ||
    value
      .toLowerCase()
      .split(/[^a-z]+/)
      .some(word => {
        consecutive = recoveryWords.has(word) ? consecutive + 1 : 0
        return consecutive >= 12
      })
  )
}

export function validateInput(field: HTMLInputElement | HTMLTextAreaElement) {
  field.setCustomValidity(
    isSensitive(field.value.trim()) ? 'Remove private keys or recovery phrases.' : ''
  )
  return field.reportValidity()
}
