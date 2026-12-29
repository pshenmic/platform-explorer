import type { Owner } from './Owner'

export interface MarketplaceName {
  identifier: string
  name: string | null
  owner: Owner
  price: string
  txHash: string | null
  timestamp: string | null
}
