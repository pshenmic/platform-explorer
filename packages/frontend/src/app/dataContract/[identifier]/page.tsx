import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getDataContractByIdentifier } from 'src/util/Api'
import DataContract from './DataContract'

interface PageParams {
  identifier: string
}

interface PageProps {
  params: Promise<PageParams>
}

export async function generateMetadata(props: PageProps) {
  const params = await props.params
  return pageMetadata(
    `/dataContract/${encodeURIComponent(params.identifier)}`,
    `Data contract ${params.identifier} — Dash Platform Explorer`,
    `View the schema, documents, owner and revisions of Dash Platform data contract ${params.identifier}.`
  )
}

async function DataContractRoute(props: PageProps) {
  const { identifier } = await props.params
  return (
    <EntityData
      queryKey={['dataContract', identifier]}
      load={() => getDataContractByIdentifier(identifier)}
    >
      <DataContract identifier={identifier} />
    </EntityData>
  )
}

export default DataContractRoute
