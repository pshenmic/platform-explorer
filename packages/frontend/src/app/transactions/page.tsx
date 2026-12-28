import { loadListPage, transactionSummaries } from '../serverData'
import ListMetadata from '../ListMetadata'
import type { ListRouteProps } from '../pageMetadata'
import Transactions from './Transactions'

export default async function TransactionsRoute(props: ListRouteProps) {
  const initialPage = await loadListPage(props, (page, limit, cache) =>
    transactionSummaries(limit, page, cache)
  )
  return (
    <>
      <ListMetadata
        name="Transactions"
        description="Browse Dash Platform transactions by hash, status, type, block, gas and owner."
      />
      <Transactions initialPage={initialPage} />
    </>
  )
}
