'use client'

import { useInfiniteQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Alias, BigNumber, Identifier, NotActive, TimeDelta } from '../../../components/data'
import { ErrorMessageBlock } from '../../../components/Errors'
import { Tooltip } from '../../../components/ui/Tooltips'
import { DataList } from '../../../components/ui/lists'
import type { DataListColumn } from '../../../components/ui/lists/DataList/DataList'
import {
  readListScrollMode,
  writeListScrollMode,
  type ListScrollMode
} from '../../../components/ui/lists/DataList/listScrollMode'
import type { MarketplaceName } from '../../../types'
import { findActiveAlias } from '../../../util'
import { getMarketplaceNames } from '../../../util/Api'
import { concatDecimal, sliceNumberByDecimals, trimEndZeros } from '../../../util/numbers'
import { useWallet } from '../../../contexts'
import { Tab, TabList, TabPanel, TabPanels, Tabs } from '../../../components/ui/Tabs'
import MyNames from './MyNames'
import ListingAction from '../../../components/documents/ListingAction'
import { columnLayout } from './Marketplace.columns'

const storageKey = 'dpns-marketplace'
const defaultSort = { order_by: 'price', order: 'asc' }

const columns: DataListColumn<MarketplaceName>[] = [
  {
    ...columnLayout.name,
    cell: listing => (
      <Link
        className={'DataList__Entity'}
        href={`/document/${listing.identifier}`}
        title={listing.name ?? listing.identifier}
      >
        {listing.name ? (
          <Alias alias={listing.name} />
        ) : (
          <Identifier>{listing.identifier}</Identifier>
        )}
      </Link>
    )
  },
  {
    ...columnLayout.price,
    sortKey: 'price',
    cell: ({ price }) => {
      const { integer, fractional } = sliceNumberByDecimals(price, 11)
      return (
        <Tooltip
          asChild
          content={
            <span>
              <BigNumber>{price}</BigNumber> Credits
            </span>
          }
        >
          <span tabIndex={0}>{concatDecimal(integer, trimEndZeros(fractional))}</span>
        </Tooltip>
      )
    }
  },
  {
    ...columnLayout.owner,
    cell: ({ owner }) => {
      const alias = findActiveAlias(owner.aliases)
      return (
        <Link className={'DataList__Entity'} href={`/identity/${owner.identifier}`}>
          {alias ? (
            <Alias alias={alias.alias} avatarSource={owner.identifier} />
          ) : (
            <Identifier avatar>{owner.identifier}</Identifier>
          )}
        </Link>
      )
    }
  },
  {
    ...columnLayout.transaction,
    cell: ({ txHash }) =>
      txHash ? (
        <Link className={'DataList__Entity'} href={`/transaction/${txHash}`}>
          <Identifier styles={['highlight-both']}>{txHash}</Identifier>
        </Link>
      ) : (
        <NotActive />
      )
  },
  {
    ...columnLayout.timestamp,
    cell: ({ timestamp }) =>
      timestamp ? <TimeDelta showTimestampTooltip endDate={new Date(timestamp)} /> : <NotActive />
  },
  {
    key: 'action',
    header: 'Action',
    minWidth: 120,
    align: 'right',
    cell: listing =>
      listing.name ? (
        <ListingAction key={listing.txHash ?? listing.identifier} listing={listing} />
      ) : (
        <NotActive />
      )
  }
]

export default function Marketplace() {
  const { currentIdentity } = useWallet()
  return (
    <Tabs isLazy preserveScroll={false}>
      <TabList>
        <Tab>For sale</Tab>
        <Tab>My names</Tab>
      </TabList>
      <TabPanels>
        <TabPanel>
          <MarketList />
        </TabPanel>
        <TabPanel>
          <MyNames key={currentIdentity} />
        </TabPanel>
      </TabPanels>
    </Tabs>
  )
}

function MarketList() {
  const searchParams = useSearchParams()
  const [preferredMode, setPreferredMode] = useState<ListScrollMode>('continuous')
  useEffect(() => setPreferredMode(readListScrollMode(storageKey)), [])
  const requestedPage = Number(searchParams.get('page'))
  const requestedSize = Number(searchParams.get('page-size'))
  const hasPage = Number.isSafeInteger(requestedPage) && requestedPage > 0
  const mode = hasPage ? 'pages' : preferredMode
  const page = hasPage ? requestedPage - 1 : 0
  const pageSize = [10, 25, 50, 75, 100].includes(requestedSize) ? requestedSize : 10
  const order = searchParams.get('order') === 'desc' ? 'desc' : 'asc'

  function updateList({ nextPage = 0, size = pageSize, sort = order, scrollMode = mode } = {}) {
    const url = new URL(window.location.href)
    const params = url.searchParams
    if (scrollMode === 'pages') params.set('page', String(nextPage + 1))
    else params.delete('page')
    if (size === 10) params.delete('page-size')
    else params.set('page-size', String(size))
    if (sort === 'asc') params.delete('order')
    else params.set('order', sort)
    window.history.replaceState(null, '', url)
  }

  const query = useInfiniteQuery({
    queryKey: ['dpnsMarketplace', mode, page, pageSize, order],
    initialPageParam: page + 1,
    queryFn: ({ pageParam }) => getMarketplaceNames(pageParam, pageSize, order),
    getNextPageParam: ({ pagination, resultSet }) =>
      mode === 'continuous' && resultSet.length && pagination.page * pageSize < pagination.total
        ? pagination.page + 1
        : undefined
  })

  const items = query.data?.pages.flatMap(result => result.resultSet) ?? []

  return (
    <div className={'ListPage'}>
      <div className={'InfoBlock'}>
        {query.isError && !query.data ? (
          <div className={'ListPage__Error'}>
            <ErrorMessageBlock onRetry={() => query.refetch()} />
          </div>
        ) : (
          <DataList
            title={'DPNS Marketplace'}
            items={items}
            columns={columns}
            pinFirst
            rowKey={listing => listing.identifier}
            loading={query.isPending}
            emptyMessage={'No DPNS names are listed for sale.'}
            sort={{ order_by: 'price', order }}
            sortDefault={defaultSort}
            onSortChange={next => updateList({ sort: next.order })}
            paging={{
              mode,
              onModeChange: next => {
                writeListScrollMode(storageKey, next)
                setPreferredMode(next)
                updateList({ scrollMode: next })
              },
              page,
              pageSize,
              total: Math.max(0, query.data?.pages[0]?.pagination.total ?? 0),
              onPageChange: nextPage => updateList({ nextPage }),
              onPageSizeChange: size => updateList({ size }),
              hasMore: query.hasNextPage && !query.isFetchNextPageError,
              loadingMore: query.isFetchingNextPage,
              onLoadMore: () => {
                if (!query.isFetching) void query.fetchNextPage()
              }
            }}
          />
        )}
        {query.isFetchNextPageError && (
          <div className={'ListPage__Error'}>
            <ErrorMessageBlock
              inline
              text={"Couldn't load more —"}
              onRetry={() => query.fetchNextPage()}
            />
          </div>
        )}
      </div>
    </div>
  )
}
