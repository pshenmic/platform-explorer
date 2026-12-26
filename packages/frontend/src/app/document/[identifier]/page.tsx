import { pageMetadata } from 'src/app/pageMetadata'
import { EntityData } from 'src/app/serverData'
import { getDocumentByIdentifier } from 'src/util/Api'
import type { Metadata } from 'next'
import Document from './Document'

interface DocumentRouteProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
  params: Promise<{ identifier: string }>
}

async function documentParams(props: DocumentRouteProps) {
  const search = await props.searchParams
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value) || undefined
  const params = new URLSearchParams()
  for (const key of ['contract-id', 'document-type-name']) {
    const value = first(search[key])
    if (value) params.set(key, value)
  }
  return params
}

export async function generateMetadata(props: DocumentRouteProps): Promise<Metadata> {
  const params = await props.params
  const query = (await documentParams(props)).toString()
  return pageMetadata(
    `/document/${encodeURIComponent(params.identifier)}${query ? '?' + query : ''}`,
    `Document ${params.identifier} — Dash Platform Explorer`,
    `Explore the data and revisions of Dash Platform document ${params.identifier}.`
  )
}

async function DocumentRoute(props: DocumentRouteProps) {
  const { identifier } = await props.params
  const search = await documentParams(props)
  const contractId = search.get('contract-id') ?? undefined
  const typeName = search.get('document-type-name') ?? undefined
  return (
    <EntityData
      queryKey={['document', identifier, contractId, typeName]}
      load={() => getDocumentByIdentifier(identifier, contractId, typeName)}
    >
      <Document identifier={identifier} />
    </EntityData>
  )
}

export default DocumentRoute
