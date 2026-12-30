import { getTokens } from 'src/util/Api'
import { loadListPage } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import Tokens from './Tokens'

export default async function TokensRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    getTokens(page, limit, 'asc', {}, cache)
  )
  return (
    <>
      <ListMetadata
        name="Tokens"
        description="Browse Dash Platform tokens, their supply, owners and data contracts."
      />
      <Tokens initialPage={initialPage} />
    </>
  )
}
