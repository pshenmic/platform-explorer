import { getIdentities } from 'src/util/Api'
import { loadListPage } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import Identities from './Identities'
import './IdentitiesPage.css'

export default async function IdentitiesRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    getIdentities(page, limit, 'desc', 'balance', {}, cache)
  )
  return (
    <>
      <ListMetadata
        name="Identities"
        description="Browse Dash Platform identities by balance, identifier and registration date."
      />
      <Identities initialPage={initialPage} />
    </>
  )
}
