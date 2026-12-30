import { getValidators } from 'src/util/Api'
import { loadListPage } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import Validators from './Validators'

export default async function ValidatorsRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    getValidators(page, limit, 'asc', {}, cache)
  )
  return (
    <>
      <ListMetadata
        name="Validators"
        description="Check validator status, proposed blocks and recent activity on Dash Platform."
      />
      <Validators initialPage={initialPage} />
    </>
  )
}
