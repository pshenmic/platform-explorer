import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getValidatorByProTxHash } from 'src/util/Api'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Validator from './Validator'

interface ValidatorRouteProps {
  params: Promise<{ hash: string }>
}

export async function generateMetadata(props: ValidatorRouteProps): Promise<Metadata> {
  const params = await props.params
  return pageMetadata(
    `/validator/${encodeURIComponent(params.hash)}`,
    `Validator ${params.hash} — Dash Platform Explorer`,
    `Check status, proposed blocks and rewards for Dash Platform validator ${params.hash}.`
  )
}

async function ValidatorRoute(props: ValidatorRouteProps) {
  const { hash } = await props.params
  if (!/^[a-f0-9]{64}$/i.test(hash)) notFound()
  return (
    <EntityData queryKey={['validator-detail', hash]} load={() => getValidatorByProTxHash(hash)}>
      <Validator hash={hash} />
    </EntityData>
  )
}

export default ValidatorRoute
