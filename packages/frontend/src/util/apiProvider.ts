import { activeNetwork } from '../constants/networks'
import type { Status } from '../types'

const storageKey = `pe:api-provider:${activeNetwork}`

export const providers = {
  Official:
    typeof window === 'undefined' ? process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') : '/api',
  DashHQ:
    activeNetwork === 'mainnet' ? 'https://api.pe.dashhq.org' : 'https://api.testnet.pe.dashhq.org'
}

export type ApiProvider = keyof typeof providers
export const providerNames = Object.keys(providers) as ApiProvider[]

function readProvider(): ApiProvider {
  if (typeof window === 'undefined') return 'Official'
  try {
    const saved = localStorage.getItem(storageKey)
    return providerNames.find(name => name === saved) ?? 'Official'
  } catch {
    return 'Official'
  }
}

export const currentProvider = readProvider()

export async function checkProvider(name: ApiProvider) {
  const url = providers[name]
  if (!url) throw new Error('Missing API URL')

  const start = performance.now()
  const response = await fetch(`${url}/status`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(6000)
  })
  if (!response.ok && response.status !== 503) throw new Error(response.statusText)

  const { api, indexer, network }: Status = await response.json()
  if (!api?.version) throw new Error('Invalid API status')
  const height = api.block?.height
  const latency = Math.round(performance.now() - start)
  const wrongNetwork =
    network &&
    (activeNetwork === 'mainnet' ? network !== 'evo1' : !network.startsWith('dash-testnet'))
  if (wrongNetwork) return { state: 'Wrong network' }
  if (height == null || !network) return { state: 'Unavailable' }
  if (indexer?.status === 'syncing') return { state: 'Syncing', api, latency }
  if (!response.ok || indexer?.status !== 'synced') return { state: 'Unavailable' }
  return { state: 'Online', api, latency }
}

export function switchProvider(provider: ApiProvider) {
  localStorage.setItem(storageKey, provider)
  window.location.reload()
}
