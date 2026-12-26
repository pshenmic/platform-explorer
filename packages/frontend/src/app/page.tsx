import { pageMetadata } from 'src/app/pageMetadata'
import Home from './home/Home'
import HomeHeroBrand from './home/HomeHeroBrand'
import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query'
import { getBlocks } from 'src/util/Api'
import { transactionSummaries } from './serverData'

export const revalidate = 30

export const metadata = pageMetadata(
  '/',
  'Dashboard — Dash Platform Explorer',
  'Track the latest Dash Platform blocks, transactions, epochs, identities and network activity.'
)

async function HomeRoute() {
  const client = new QueryClient()
  const cache = { revalidate, timeoutMs: 5000 }
  await Promise.all([
    client.prefetchQuery({
      queryKey: ['home', 'transactions'],
      queryFn: () => transactionSummaries(10, 1, cache)
    }),
    client.prefetchQuery({
      queryKey: ['home', 'blocks'],
      queryFn: () => getBlocks(1, 10, 'desc', {}, cache)
    })
  ])
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <Home brand={<HomeHeroBrand />} />
    </HydrationBoundary>
  )
}

export default HomeRoute
