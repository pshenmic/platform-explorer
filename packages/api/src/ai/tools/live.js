const { createHash } = require('node:crypto')
const { base58 } = require('@scure/base')
const { PlatformAddressWASM } = require('pshenmic-dpp')
const { AI_SEARCH_MAX_ROWS, NETWORK } = require('../../constants')
const { creditsToDash, duffsToDash } = require('../../utils')

const SAFE_TEXT = /^[A-Za-z0-9.-]{0,100}$/
const TEXT_ERROR = 'must be at most 100 chars of letters, digits, dot or dash'
const FIELD = /^[A-Za-z0-9_.]{1,100}$/
const WHERE_OPS = ['=', '!=', '<', '>', '<=', '>=']

// base58check address versions -> platform address variant (P2PKH / P2SH)
const ADDRESS_VERSIONS = { 76: 0, 140: 0, 16: 1, 19: 1 }

// token amounts are in the token's own base units; DASH conversion needs the
// contract decimals, so label the unit instead of guessing a divisor
const TOKEN_UNIT = 'token base units (not credits)'
const nullable = (value, convert) => value != null ? convert(value) : null

// the SDK takes bech32m; accept the base58 form the explorer shows and convert
const toBech32m = (address) => {
  if (/^(dash|tdash)1/.test(address)) return address

  const decoded = base58.decode(address)
  if (decoded.length !== 25) throw new Error('address must be bech32m (tdash1...) or a base58check address')

  const double = createHash('sha256').update(createHash('sha256').update(decoded.slice(0, 21)).digest()).digest()
  if (!double.subarray(0, 4).equals(decoded.subarray(21))) throw new Error('address checksum mismatch')

  const variant = ADDRESS_VERSIONS[decoded[0]]
  if (variant == null) throw new Error(`unsupported address version ${decoded[0]}`)

  return PlatformAddressWASM.fromBytes(Uint8Array.from([variant, ...decoded.subarray(1, 21)])).toBech32m(NETWORK)
}

const assertText = (value, label) => {
  if (typeof value !== 'string' || !SAFE_TEXT.test(value)) throw new Error(`${label} ${TEXT_ERROR}`)
}

const whereValue = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && SAFE_TEXT.test(value)) return value
  throw new Error('where value must be a finite number or a plain string')
}

const parseWhere = (where = []) => {
  if (!Array.isArray(where) || where.length > 10) throw new Error('where must be an array of at most 10 clauses')

  return where.map(clause => {
    if (!Array.isArray(clause) || clause.length !== 3) throw new Error('where clause must be [field, operator, value]')
    const [field, op, value] = clause
    if (typeof field !== 'string' || !FIELD.test(field)) throw new Error('where field must be a plain column path')
    if (!WHERE_OPS.includes(op)) throw new Error(`where operator must be one of: ${WHERE_OPS.join(' ')}`)

    return [field, op, whereValue(value)]
  })
}

const parseOrderBy = (orderBy = []) => {
  if (!Array.isArray(orderBy) || orderBy.length > 3) throw new Error('order_by must be an array of at most 3 pairs')

  return orderBy.map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error('order_by pair must be [field, asc|desc]')
    const [field, dir] = pair
    if (typeof field !== 'string' || !FIELD.test(field)) throw new Error('order_by field must be a plain column path')
    if (dir !== 'asc' && dir !== 'desc') throw new Error('order_by direction must be asc or desc')

    return [field, dir]
  })
}

const KEY_KINDS = new Set([
  'identity', 'identity_balance', 'identity_nonce', 'identity_keys', 'identity_by_key',
  'contract', 'name', 'names_by_identity', 'token_supply', 'token_info', 'token_balances', 'address'
])

// identifier kinds take base58 IDs, not aliases: a cryptic SDK decoding error
// sends the model guessing, an actionable one sends it to the name lookup
const IDENTIFIER_KINDS = new Set([
  'identity', 'identity_balance', 'identity_nonce', 'identity_keys',
  'contract', 'names_by_identity', 'token_supply', 'token_info', 'token_balances'
])
const IDENTIFIER = /^[A-Za-z0-9]{43,44}$/
const IDENTIFIER_ERROR = 'key must be a base58 identifier (43-44 chars); for a .dash name use lookup_object kind=name to resolve it first'

const LIVE_KINDS = {
  identity: (dao, { key }) => dao.getIdentity(key),
  identity_balance: (dao, { key }) => dao.getIdentityBalance(key),
  identity_nonce: (dao, { key }) => dao.getIdentityNonce(key),
  identity_keys: (dao, { key }) => dao.getIdentityPublicKeys(key),
  identity_by_key: (dao, { key }) => dao.getIdentityByPublicKeyHash(key),
  contract: (dao, { key }) => dao.getContract(key),
  name: (dao, { key }) => dao.searchNames(key),
  names_by_identity: (dao, { key }) => dao.getNamesByIdentity(key),
  token_supply: async (dao, { key }) => ({ ...await dao.getTokenTotalSupply(key), unit: TOKEN_UNIT }),
  token_info: (dao, { key }) => dao.getTokenContractInfo(key),
  token_balances: async (dao, { key, tokens }) => {
    if (!Array.isArray(tokens) || tokens.length < 1 || tokens.length > AI_SEARCH_MAX_ROWS) {
      throw new Error(`tokens must be an array of 1-${AI_SEARCH_MAX_ROWS} token identifiers`)
    }
    tokens.forEach(token => {
      assertText(token, 'tokens[]')
      if (!IDENTIFIER.test(token)) throw new Error(`tokens[] ${IDENTIFIER_ERROR}`)
    })

    return { unit: TOKEN_UNIT, rows: await dao.getIdentityTokenBalances(key, tokens) }
  },
  address: async (dao, { key }) => {
    const info = await dao.getAddressInfo(toBech32m(key))

    return { ...info, balance_dash: creditsToDash(info.balance) }
  },
  documents: (dao, { contract, type_name: typeName, where, order_by: orderBy, limit }) => {
    assertText(contract, 'contract')
    assertText(typeName, 'type_name')

    return dao.queryDocuments(contract, typeName, parseWhere(where), parseOrderBy(orderBy), limit)
  },
  node_status: dao => dao.getStatus(),
  epochs: async (dao, { count = 1 }) => (await dao.getEpochsInfo(Math.min(Math.max(Number(count) || 1, 1), 10))).map(epoch => ({
    ...epoch,
    processing_fees_dash: nullable(epoch.totalProcessingFees, creditsToDash),
    distributed_storage_fees_dash: nullable(epoch.totalDistributedStorageFees, creditsToDash),
    created_storage_fees_dash: nullable(epoch.totalCreatedStorageFees, creditsToDash),
    // core rewards are Layer 1 duffs, not platform credits
    core_block_rewards_dash: nullable(epoch.coreBlockRewards, duffsToDash)
  })),
  quorums: dao => dao.getCurrentQuorums(),
  total_credits: async dao => {
    const total = await dao.getTotalCredits()

    return { total_credits: total, total_credits_dash: creditsToDash(total) }
  },
  shielded_pool: (dao, { token }) => {
    if (token != null) assertText(token, 'token')

    return dao.getShieldedPoolState(token)
  },
  shielded_notes_count: (dao, { token }) => {
    if (token != null) assertText(token, 'token')

    return dao.getShieldedNotesCount(token)
  }
}

module.exports = {
  description: 'Live read-only network state via gRPC, not the indexer: current identity balance/nonce/keys, live documents and contracts, DPNS names, token supply and balances, node status/epochs/quorums/total credits, live shielded pool, address info (base58 or bech32m). Use for "right now" questions; history and statistics stay with the indexed tools.',
  properties: {
    kind: { type: 'string', enum: Object.keys(LIVE_KINDS) },
    key: { type: 'string', description: 'identifier, .dash name, address or public key hash, depending on kind' },
    contract: { type: 'string', description: 'documents: data contract identifier' },
    type_name: { type: 'string', description: 'documents: document type name' },
    where: { type: 'array', description: 'documents: [field, operator, value] clauses, operators = != < > <= >=' },
    order_by: { type: 'array', description: 'documents: [field, asc|desc] pairs' },
    limit: { type: 'integer', minimum: 1, maximum: AI_SEARCH_MAX_ROWS },
    count: { type: 'integer', minimum: 1, maximum: 10, description: 'epochs: how many recent epochs' },
    token: { type: 'string', description: 'optional token identifier for the shielded kinds' },
    tokens: { type: 'array', description: 'token_balances: token identifiers' }
  },
  required: ['kind'],
  deps: ['networkDAO'],
  dataAccess: true,

  handler: async ({ networkDAO }, args) => {
    const { kind, key } = args
    if (typeof kind !== 'string' || !Object.hasOwn(LIVE_KINDS, kind)) {
      throw new Error(`kind must be one of: ${Object.keys(LIVE_KINDS).join(', ')}`)
    }

    if (KEY_KINDS.has(kind)) assertText(key, 'key')
    if (IDENTIFIER_KINDS.has(kind) && !IDENTIFIER.test(key)) throw new Error(IDENTIFIER_ERROR)
    if (kind === 'identity_by_key' && !/^[A-Fa-f0-9]{64}$/.test(key)) {
      throw new Error('key must be a 64-char hex public key hash')
    }
    if (kind === 'name' && !key.includes('.')) {
      throw new Error('name must be a full domain (e.g. alice.dash); for prefix search use lookup_object kind=name')
    }

    return LIVE_KINDS[kind](networkDAO, args)
  }
}
