import type { Metadata } from 'next'
import Marketplace from './Marketplace'

export const metadata: Metadata = {
  title: 'DPNS Marketplace — Dash Platform Explorer',
  description: 'Browse DPNS names listed for sale on Dash Platform and compare prices in DASH.'
}

export default function MarketplaceRoute() {
  return <Marketplace />
}
