import { useInfiniteQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useActiveNetwork, useWallet } from '../../../contexts'
import { useIsMobile } from '../../../hooks/useBreakpointKey'
import { Alias } from '../../../components/data'
import { ErrorMessageBlock } from '../../../components/Errors'
import { DataList } from '../../../components/ui/lists'
import type { DataListColumn } from '../../../components/ui/lists/DataList/DataList'
import ListingAction, { formatPrice } from '../../../components/documents/ListingAction'
import {
  getOwnedNames,
  verifyWalletNetwork,
  type Listing
} from '../../../components/documents/dpnsTrading'
import styles from '../../../components/documents/ListingAction.module.css'
import { columnLayout } from './Marketplace.columns'

function nameLink(listing: Listing) {
  return (
    <Link className="DataList__Entity" href={`/document/${listing.identifier}`}>
      <Alias alias={listing.name ?? listing.identifier} />
    </Link>
  )
}

const action: DataListColumn<Listing> = {
  key: 'action',
  header: 'Action',
  align: 'right',
  cell: listing => <ListingAction key={listing.price} listing={listing} />
}

const columns: DataListColumn<Listing>[] = [
  { ...columnLayout.name, cell: nameLink },
  {
    ...columnLayout.price,
    cell: listing => (listing.price ? formatPrice(listing.price) : 'Not listed')
  },
  action
]

const compactColumns: DataListColumn<Listing>[] = [
  {
    ...columnLayout.name,
    minWidth: 110,
    cell: listing => (
      <div>
        {nameLink(listing)}
        <div>{listing.price ? formatPrice(listing.price) + ' DASH' : 'Not listed'}</div>
      </div>
    )
  },
  action
]

export default function MyNames() {
  const mobile = useIsMobile()
  const { name: network } = useActiveNetwork()
  const { currentIdentity, connectWallet, isConnecting, error, getSDK } = useWallet()
  const query = useInfiniteQuery({
    queryKey: ['dpnsOwned', network, currentIdentity],
    retry: false,
    enabled: !!currentIdentity,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      if (!currentIdentity) throw new Error('Connect a wallet first.')
      const sdk = await getSDK()
      await verifyWalletNetwork(sdk)
      return getOwnedNames(sdk, currentIdentity, pageParam)
    },
    getNextPageParam: page => page.next
  })

  return (
    <div className="ListPage">
      <div className="InfoBlock">
        {!currentIdentity ? (
          <div className={styles.connect}>
            <p>Connect your wallet to manage your .dash names on {network}.</p>
            <button
              className={styles.trigger}
              disabled={isConnecting}
              onClick={() => connectWallet()}
            >
              {isConnecting ? 'Connecting…' : 'Connect wallet'}
            </button>
            {error && <p role="alert">{error}</p>}
          </div>
        ) : (
          <>
            <DataList
              items={query.data?.pages.flatMap(page => page.items) ?? []}
              columns={mobile ? compactColumns : columns}
              rowKey={listing => listing.identifier}
              loading={query.isPending}
              emptyMessage={query.isError ? '' : 'No DPNS names found for this identity.'}
            />
            {query.isError && (
              <ErrorMessageBlock text={query.error.message} onRetry={() => query.refetch()} />
            )}
            {query.hasNextPage && (
              <button
                className={styles.trigger}
                disabled={query.isFetching}
                onClick={() => query.fetchNextPage()}
              >
                Load more
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
