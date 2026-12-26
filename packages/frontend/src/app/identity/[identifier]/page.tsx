import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getIdentity } from 'src/util/Api'
import type { Metadata } from 'next'
import Identity from './Identity'

interface IdentityRouteProps {
  params: Promise<{ identifier: string }>
}

export async function generateMetadata(props: IdentityRouteProps): Promise<Metadata> {
  const params = await props.params
  return pageMetadata(
    `/identity/${encodeURIComponent(params.identifier)}`,
    `Identity ${params.identifier} — Dash Platform Explorer`,
    `Explore the balance, names, transfers and documents of Dash Platform identity ${params.identifier}.`
  )
}

async function IdentityRoute(props: IdentityRouteProps) {
  const { identifier } = await props.params
  return (
    <EntityData queryKey={['identity', identifier]} load={() => getIdentity(identifier)}>
      <Identity identifier={identifier} />
    </EntityData>
  )
}

export default IdentityRoute
