import { getBlocks } from 'src/util/Api'
import { loadListPage } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import Blocks from './Blocks'

export default async function BlocksRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    getBlocks(page, limit, 'desc', {}, cache)
  )
  return (
    <>
      <ListMetadata
        name="Blocks"
        description="Browse Dash Platform blocks by height, hash, transaction count and timestamp."
      />
      <Blocks initialPage={initialPage} />
    </>
  )
}
