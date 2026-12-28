import type { DashPlatformSDK } from 'dash-platform-sdk/types'
import type { DocumentWASM } from 'pshenmic-dpp'
import type { MarketplaceName } from '../../types'

export const dpnsContract = 'GWRSAVFMjXx8HpQFaNJMqBV7MBgMK4br5UESsB4S31Ec'
export type Listing = Pick<MarketplaceName, 'identifier' | 'owner' | 'name'> & {
  price: string | null
}
const domainType = 'domain'
const credits = 100000000000n

function parsePrice(input: string) {
  if (!/^\d{1,8}(\.\d{1,11})?$/.test(input))
    throw new Error('Enter a positive price with up to 11 decimal places.')
  const [whole, fraction = ''] = input.split('.')
  const price = BigInt(whole) * credits + BigInt(fraction.padEnd(11, '0'))
  if (!price) throw new Error('Price must be positive.')
  return price
}

async function prepare(
  sdk: DashPlatformSDK,
  document: DocumentWASM,
  actor: string,
  nonce: bigint,
  input?: string
) {
  const { StateTransitionWASM, BatchTransitionWASM } = await import('pshenmic-dpp')
  const owner = document.ownerId.base58()
  const selling = input !== undefined
  if (selling !== (owner === actor)) throw new Error('The owner has changed. Refresh the listing.')
  const listed = document.properties.$price
  if (!selling && !(typeof listed === 'bigint' || Number.isSafeInteger(listed))) {
    throw new Error('No verifiable sale price. Purchase unavailable.')
  }
  const price = selling ? parsePrice(input) : BigInt(listed)
  if (price <= 0n) throw new Error('Not listed for sale.')
  if (selling && listed != null && String(price) === String(listed))
    throw new Error('Enter a different price.')
  const actionFeeAgreement = await sdk.documents.getActionFeeAgreement(
    dpnsContract,
    domainType,
    selling ? 'updatePrice' : 'purchase'
  )
  const params = { identityContractNonce: nonce, actionFeeAgreement }
  const transaction = selling
    ? sdk.documents.createStateTransition(document, 'updatePrice', { ...params, price })
    : sdk.documents.createStateTransition(document, 'purchase', { ...params, amount: price })
  if (!selling) transaction.setOwnerId(actor)
  const batch = BatchTransitionWASM.fromStateTransition(
    StateTransitionWASM.fromBase64(transaction.base64())
  )
  const operation = batch.transitions[0].toTransition()
  if (
    batch.transitions.length !== 1 ||
    batch.ownerId.base58() !== actor ||
    !('purchaseTransition' in operation) ||
    operation.actionType !== (selling ? 'UpdatePrice' : 'Purchase') ||
    operation.documentTypeName !== domainType ||
    operation.id.base58() !== document.id.base58() ||
    operation.dataContractId.base58() !== dpnsContract ||
    operation.identityContractNonce !== nonce ||
    document.revision == null ||
    operation.revision !== document.revision + 1n ||
    (selling ? operation.updatePriceTransition : operation.purchaseTransition).price !== price
  ) {
    throw new Error('Decoded transaction does not match the preview.')
  }
  return transaction
}

export async function getOwnedNames(sdk: DashPlatformSDK, actor: string, cursor?: string) {
  const { IdentifierWASM } = await import('pshenmic-dpp')
  const documents = await sdk.documents.query(
    dpnsContract,
    domainType,
    [['records.identity', '=', actor]],
    [['records.identity', 'asc']],
    100,
    undefined,
    cursor ? new IdentifierWASM(cursor) : undefined
  )
  const items: Listing[] = []
  for (const document of documents) {
    const { label, parentDomainName, $price } = document.properties
    if (document.ownerId.base58() !== actor || parentDomainName !== 'dash' || !label) continue
    if ($price != null && typeof $price !== 'bigint' && !Number.isSafeInteger($price)) {
      throw new Error('Unable to verify the listing price.')
    }
    items.push({
      identifier: document.id.base58(),
      owner: { identifier: actor, aliases: [] },
      name: label + '.dash',
      price: $price == null ? null : String($price)
    })
  }
  return { items, next: documents.length === 100 ? documents[99].id.base58() : undefined }
}

async function prepareListing(
  sdk: DashPlatformSDK,
  listing: Listing,
  actor: string,
  input?: string
) {
  const [document] = await sdk.documents.query(
    dpnsContract,
    domainType,
    [['$id', '=', listing.identifier]],
    undefined,
    1
  )
  if (
    !document ||
    document.dataContractId.base58() !== dpnsContract ||
    document.id.base58() !== listing.identifier ||
    (document.documentTypeName && document.documentTypeName !== domainType) ||
    document.ownerId.base58() !== listing.owner.identifier ||
    document.properties.parentDomainName !== 'dash' ||
    document.properties.label + '.dash' !== listing.name ||
    (document.properties.$price == null ? null : String(document.properties.$price)) !==
      listing.price
  ) {
    throw new Error('This listing has changed or is no longer available. Refresh the marketplace.')
  }
  if (!document.documentTypeName) document.documentTypeName = domainType
  const nonce = await sdk.identities.getIdentityContractNonce(actor, dpnsContract)
  return prepare(sdk, document, actor, nonce + 1n, input)
}

export async function verifyWalletNetwork(sdk: DashPlatformSDK) {
  const signer = window.dashPlatformExtension?.signer
  if (!signer?.getCoreBalance)
    throw new Error('Update Dash Platform Extension to verify the wallet network.')
  const { network } = await signer.getCoreBalance()
  if (network !== sdk.getNetwork() || (network !== 'mainnet' && network !== 'testnet')) {
    throw new Error(`Switch your wallet to ${sdk.getNetwork()} and reconnect.`)
  }
  return signer
}

export async function submitListing(
  sdk: DashPlatformSDK,
  listing: Listing,
  actor: string,
  onApproval: () => void,
  input?: string
) {
  const signer = await verifyWalletNetwork(sdk)
  const wallet = await signer.connect()
  if (wallet.currentIdentity !== actor)
    throw new Error('Wallet identity changed. Reconnect before continuing.')
  const transaction = await prepareListing(sdk, listing, actor, input)
  const balance = await sdk.identities.getIdentityBalance(actor)
  const cost = input === undefined && listing.price ? BigInt(listing.price) : 0n
  if (balance <= cost) throw new Error('Insufficient Platform balance for this transaction.')
  const { StateTransitionWASM } = await import('pshenmic-dpp')
  const encoded = transaction.base64()
  if ((await verifyWalletNetwork(sdk)) !== signer)
    throw new Error('Wallet changed. Reconnect before continuing.')
  onApproval()
  let hash: string | undefined
  try {
    const signed = await signer.signAndBroadcast(encoded)
    if (!/^[a-f0-9]{64}$/i.test(signed.signedHash)) throw new Error('Invalid transaction hash')
    hash = signed.signedHash
    const result = StateTransitionWASM.fromBase64(signed.signedBase64)
    if (
      result.hash(false).toLowerCase() !== hash.toLowerCase() ||
      result.hash(true) !== transaction.hash(true)
    ) {
      return { status: 'unknown', hash } as const
    }
    await sdk.stateTransitions.waitForStateTransitionResult(result)
    return { status: 'confirmed', hash } as const
  } catch (reason) {
    if (!hash && reason instanceof Error && reason.message === 'Transaction signing was rejected') {
      throw new Error('Transaction cancelled in the wallet.')
    }
    return { status: 'unknown', hash } as const
  }
}
