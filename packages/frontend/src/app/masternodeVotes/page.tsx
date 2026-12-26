import { getMasternodeVotes } from 'src/util/Api'
import { loadListPage } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import MasternodeVotes from './MasternodeVotes'

export default async function MasternodeVotesRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    getMasternodeVotes(page, limit, 'desc', {}, cache)
  )
  return (
    <>
      <ListMetadata
        name="Masternode votes"
        description="Review masternode votes on Dash Platform, including voters, choices and timestamps."
      />
      <MasternodeVotes initialPage={initialPage} />
    </>
  )
}
