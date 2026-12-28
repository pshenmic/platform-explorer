import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
  useTransitionStatus
} from '@floating-ui/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { useActiveNetwork, useWallet } from '../../contexts'
import InfoLine from '../data/InfoLine'
import type { Document } from '../../types'
import { concatDecimal, sliceNumberByDecimals, trimEndZeros } from '../../util/numbers'
import { dpnsContract, submitListing, type Listing } from './dpnsTrading'
import styles from './ListingAction.module.css'

export function formatPrice(value: string) {
  const { integer, fractional } = sliceNumberByDecimals(value, 11)
  return concatDecimal(integer, trimEndZeros(fractional))
}

export function DocumentListing({ document }: { document: Document }) {
  if (
    document.dataContractIdentifier !== dpnsContract ||
    document.documentTypeName !== 'domain' ||
    document.deleted ||
    !document.owner?.identifier ||
    !document.price ||
    !/^[1-9]\d*$/.test(document.price)
  )
    return null
  let name: string
  try {
    const data = JSON.parse(document.data)
    if (typeof data.label !== 'string' || data.parentDomainName !== 'dash') return null
    name = data.label + '.dash'
  } catch {
    return null
  }
  return (
    <InfoLine
      className="DocumentTotalCard__InfoLine"
      title="Price"
      value={
        <div className={styles.price}>
          <span>{formatPrice(document.price)} DASH</span>
          <ListingAction
            key={document.identifier}
            listing={{ ...document, name, price: document.price }}
          />
        </div>
      }
    />
  )
}

export default function ListingAction({ listing }: { listing: Listing }) {
  const { name: network } = useActiveNetwork()
  const { currentIdentity, connectWallet, getSDK, isConnecting, error } = useWallet()
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [approving, setApproving] = useState(false)
  const owner = currentIdentity === listing.owner.identifier
  const price = listing.price === null ? null : formatPrice(listing.price)
  const key = [
    'dpnsTrade',
    network,
    listing.identifier,
    listing.owner.identifier,
    listing.price,
    currentIdentity
  ]
  type Receipt = Awaited<ReturnType<typeof submitListing>>
  const receipt = client.getQueryData<Receipt>(key)
  const check = useMutation({
    mutationKey: key,
    mutationFn: async (actor: string) => {
      if (client.getQueryData(key) || client.isMutating({ mutationKey: key }) > 1) {
        throw new Error('Already requested. Check your wallet.')
      }
      const sdk = await getSDK()
      const result = await submitListing(
        sdk,
        listing,
        actor,
        () => setApproving(true),
        owner ? input : undefined
      )
      client.setQueryData(key, result)
      if (result.status === 'confirmed') {
        void client.invalidateQueries({ queryKey: ['dpnsMarketplace'] })
        void client.invalidateQueries({ queryKey: ['dpnsOwned', network, actor] })
      }
      return result
    },
    onSettled: () => setApproving(false),
    retry: false
  })
  const priceLabel = price ? 'New price in DASH' : 'Sale price in DASH'
  const { refs, floatingStyles, context, placement } = useFloating({
    open,
    onOpenChange(next) {
      setOpen(next)
      if (!next && !check.isPending) {
        check.reset()
        setInput('')
      }
    },
    placement: 'bottom-end',
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [offset(4), flip(), shift({ padding: 12 })]
  })
  const { isMounted, status } = useTransitionStatus(context, {
    duration: { open: 180, close: 120 }
  })
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context),
    useRole(context)
  ])

  return (
    <>
      <button ref={refs.setReference} className={styles.trigger} {...getReferenceProps()}>
        {receipt
          ? receipt.status === 'confirmed'
            ? 'Confirmed'
            : 'Check status'
          : owner
            ? price
              ? 'Edit price'
              : 'Sell'
            : 'Buy'}
      </button>
      {isMounted && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <section
              ref={refs.setFloating}
              style={floatingStyles}
              className={styles.panel}
              data-placement={placement}
              data-status={status}
              {...getFloatingProps({ 'aria-label': 'DPNS marketplace' })}
            >
              <header>
                <strong>{listing.name}</strong>
                <button
                  className={styles.close}
                  aria-label="Close"
                  onClick={() => context.onOpenChange(false)}
                >
                  ×
                </button>
              </header>
              <div className={styles.row}>
                <span>Network</span>
                <span>{network === 'mainnet' ? 'Mainnet' : 'Testnet'}</span>
              </div>
              {price && (
                <div className={styles.row}>
                  <span>Price</span>
                  <span>{price} DASH</span>
                </div>
              )}
              {currentIdentity && !owner && !receipt && (
                <div className={styles.row}>
                  <span>Buyer</span>
                  <span title={currentIdentity}>
                    {currentIdentity.slice(0, 8)}…{currentIdentity.slice(-6)}
                  </span>
                </div>
              )}
              {owner && !receipt && (
                <input
                  inputMode="decimal"
                  placeholder={priceLabel}
                  aria-label={priceLabel}
                  value={input}
                  disabled={check.isPending}
                  onChange={event => {
                    setInput(event.target.value)
                    check.reset()
                  }}
                />
              )}
              {receipt && (
                <p role="status">
                  {receipt.status === 'confirmed'
                    ? 'Transaction confirmed.'
                    : 'Not confirmed. Check your wallet before retrying.'}
                  {receipt.hash && (
                    <>
                      {' '}
                      <Link href={`/transaction/${receipt.hash}`}>View transaction</Link>
                    </>
                  )}
                </p>
              )}
              {(check.error || error) && <p role="alert">{check.error?.message ?? error}</p>}
              {!receipt &&
                !check.isSuccess &&
                (!currentIdentity ? (
                  <button
                    className={styles.button}
                    disabled={isConnecting}
                    onClick={() => connectWallet()}
                  >
                    {isConnecting ? 'Connecting…' : 'Connect wallet'}
                  </button>
                ) : (
                  <button
                    className={styles.button}
                    disabled={check.isPending || (owner && !input)}
                    onClick={() => check.mutate(currentIdentity)}
                  >
                    {check.isPending
                      ? approving
                        ? 'Awaiting confirmation…'
                        : 'Checking…'
                      : 'Confirm in wallet'}
                  </button>
                ))}
            </section>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  )
}
