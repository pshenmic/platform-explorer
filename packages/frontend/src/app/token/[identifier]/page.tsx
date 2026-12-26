import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getToken } from 'src/util/Api'
import type { Metadata } from 'next'
import Token from './Token'

interface TokenRouteProps {
  params: Promise<{ identifier: string }>
}

export async function generateMetadata(props: TokenRouteProps): Promise<Metadata> {
  const params = await props.params
  return pageMetadata(
    `/token/${encodeURIComponent(params.identifier)}`,
    `Token ${params.identifier} — Dash Platform Explorer`,
    `View supply, ownership and transfers for Dash Platform token ${params.identifier}.`
  )
}

async function TokenRoute(props: TokenRouteProps) {
  const { identifier } = await props.params
  return (
    <EntityData queryKey={['token', identifier]} load={() => getToken(identifier)}>
      <Token identifier={identifier} />
    </EntityData>
  )
}

export default TokenRoute
