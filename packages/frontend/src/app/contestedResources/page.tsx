import { getContestedResources } from 'src/util/Api'
import { loadListPage } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import ContestedResources from './ContestedResources'

export default async function ContestedResourcesRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    getContestedResources(page, limit, 'desc', undefined, {}, cache)
  )
  return (
    <>
      <ListMetadata
        name="Contested resources"
        description="Track contested Dash Platform resources, voting deadlines and dispute outcomes."
      />
      <ContestedResources initialPage={initialPage} />
    </>
  )
}
