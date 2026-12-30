import { getDataContracts } from 'src/util/Api'
import { loadListPage } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import DataContracts from './DataContracts'

export default async function DataContractsRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    getDataContracts(page, limit, 'desc', 'block_height', {}, cache)
  )
  return (
    <>
      <ListMetadata
        name="Data contracts"
        description="Explore Dash Platform data contracts, owners, revisions and registration blocks."
      />
      <DataContracts initialPage={initialPage} />
    </>
  )
}
