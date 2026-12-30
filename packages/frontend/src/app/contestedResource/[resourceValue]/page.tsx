import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getContestedResourceByValue } from 'src/util/Api'
import type { Metadata } from 'next'
import ContestedResource from './ContestedResource'
import contestedResources from '../../../util/contestedResources'

interface ContestedResourceRouteProps {
  params: Promise<{ resourceValue: string }>
}

export const generateMetadata = async (props: ContestedResourceRouteProps): Promise<Metadata> => {
  const params = await props.params
  const decodedValue = contestedResources.decodeValue(params.resourceValue)
  const readableValue = contestedResources.getResourceValue(decodedValue as never)

  return pageMetadata(
    `/contestedResource/${encodeURIComponent(params.resourceValue)}`,
    `Contested resource ${readableValue || params.resourceValue} — Dash Platform Explorer`,
    `Track masternode votes and dispute status for Dash Platform resource ${readableValue || params.resourceValue}.`
  )
}

const ContestedResourceRoute = async (props: ContestedResourceRouteProps) => {
  const { resourceValue } = await props.params
  return (
    <EntityData
      queryKey={['contestedResource', resourceValue]}
      load={() => getContestedResourceByValue(resourceValue)}
    >
      <ContestedResource resourceValue={resourceValue} />
    </EntityData>
  )
}

export default ContestedResourceRoute
