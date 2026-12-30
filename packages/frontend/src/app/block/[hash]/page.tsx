import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getBlockByHash } from 'src/util/Api'
import type { Metadata } from 'next'
import Block from './Block'

interface BlockRouteProps {
  params: Promise<{ hash: string }>
}

export async function generateMetadata(props: BlockRouteProps): Promise<Metadata> {
  const params = await props.params
  return pageMetadata(
    `/block/${encodeURIComponent(params.hash)}`,
    `Block ${params.hash} — Dash Platform Explorer`,
    `Inspect the timestamp, height, proposer and transactions of Dash Platform block ${params.hash}.`
  )
}

async function BlockRoute(props: BlockRouteProps) {
  const { hash } = await props.params
  return (
    <EntityData queryKey={['block', hash]} load={() => getBlockByHash(hash)}>
      <Block hash={hash} />
    </EntityData>
  )
}

export default BlockRoute
