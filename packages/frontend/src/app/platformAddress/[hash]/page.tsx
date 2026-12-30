import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getPlatformAddressInfo } from 'src/util/Api'
import type { Metadata } from 'next'
import PlatformAddress from './PlatformAddress'

interface PlatformAddressRouteProps {
  params: Promise<{ hash: string }>
}

export async function generateMetadata(props: PlatformAddressRouteProps): Promise<Metadata> {
  const params = await props.params
  return pageMetadata(
    `/platformAddress/${encodeURIComponent(params.hash)}`,
    `Platform address ${params.hash} — Dash Platform Explorer`,
    `View balance, nonce and transactions for Dash Platform address ${params.hash}.`
  )
}

async function PlatformAddressRoute(props: PlatformAddressRouteProps) {
  const { hash } = await props.params
  return (
    <EntityData queryKey={['platformAddress', hash]} load={() => getPlatformAddressInfo(hash)}>
      <PlatformAddress />
    </EntityData>
  )
}

export default PlatformAddressRoute
