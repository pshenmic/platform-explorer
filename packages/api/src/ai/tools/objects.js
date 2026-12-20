const { AI_SEARCH_MAX_ROWS } = require('../../constants')
const ChoiceEnum = require('../../enums/ChoiceEnum')

// Model-supplied keys and filters must not include LIKE wildcards, quotes or spaces.
const SAFE_TEXT = /^[A-Za-z0-9.-]{0,100}$/
const TEXT_ERROR = 'must be at most 100 chars of letters, digits, dot or dash'

const projectBlock = b => ({
  height: b.header.height,
  hash: b.header.hash,
  timestamp: b.header.timestamp,
  validator: b.header.validator,
  tx_count: b.txs?.length ?? 0
})

const projectTx = t => ({
  hash: t.hash,
  block_height: t.blockHeight,
  type: t.type,
  timestamp: t.timestamp,
  status: t.status,
  gas_used: t.gasUsed,
  owner: t.owner?.identifier ?? t.owner
})

const projectDoc = d => ({
  identifier: d.identifier,
  revision: d.revision,
  owner: d.owner?.identifier ?? d.owner,
  document_type_name: d.documentTypeName,
  deleted: d.deleted,
  timestamp: d.timestamp,
  data: d.data
})

const lean = (result, project) => {
  const map = row => project && row != null ? project(row) : row

  if (result?.resultSet) {
    return { total_count: result.pagination.total, rows: result.resultSet.map(map) }
  }

  if (Array.isArray(result)) {
    return result.map(map)
  }

  return map(result)
}

// Bound the offset scan. Deep pages must narrow filters instead.
const MAX_OFFSET = 1000

const pageLimitOrder = ({ page = 1, limit = 20, order = 'desc' }) => {
  const cappedLimit = Math.min(Math.max(Number(limit) || 20, 1), AI_SEARCH_MAX_ROWS)

  return [
    Math.min(Math.max(Number(page) || 1, 1), Math.max(1, Math.floor(MAX_OFFSET / cappedLimit))),
    cappedLimit,
    order === 'asc' ? 'asc' : 'desc'
  ]
}

const LIST_KINDS = {
  blocks: (daos, { validator, period }, pagination) => daos.blocks.getBlocks(
    ...pagination, validator, undefined, undefined, undefined, undefined, undefined, period?.start, period?.end
  ),
  transactions: (daos, { owner, period }, pagination) => daos.transactions.getTransactions(
    ...pagination, 'id', undefined, undefined, owner, 'ALL', undefined, undefined, period?.start, period?.end
  ),
  identities: (daos, filters, pagination) => daos.identities.getIdentities(...pagination),
  contracts: (daos, { owner, period }, pagination) => daos.contracts.getDataContracts(
    ...pagination, undefined, owner, undefined, undefined, period?.start, period?.end
  ),
  documents: (daos, { owner, type_name: typeName, period }, pagination) => {
    if (!owner) {
      throw new Error('documents list requires filters.owner (identity identifier); for a contract use run_sql')
    }

    return daos.identities.getDocumentsByIdentity(owner, typeName, period?.start, period?.end, undefined, ...pagination)
  },
  tokens: (daos, { owner, name }, pagination) => {
    if (owner) {
      return daos.tokens.getTokensByIdentity(owner, ...pagination)
    }

    return name ? daos.tokens.getTokensByName(name, ...pagination) : daos.tokens.getTokens(...pagination)
  },
  validators: (daos, filters, pagination) => daos.validators.getValidators(...pagination),
  addresses: (daos, filters, pagination) => daos.addresses.getPlatformAddresses(...pagination),
  votes: (daos, { choice, period, owner }, pagination) => daos.votes.getMasternodeVotes(
    choice != null ? ChoiceEnum[choice] : undefined,
    period?.start, period?.end, owner, undefined, undefined, ...pagination
  )
}

const LIST_PROJECT = { blocks: projectBlock, transactions: projectTx, documents: projectDoc }

const listObjects = {
  description: 'Paginated list of explorer objects. filters: owner (identity identifier), validator (id), name (token/contract), type_name (document type), choice (vote: TowardsIdentity/ABSTAIN/LOCK), period. documents requires filters.owner.',
  properties: {
    kind: { type: 'string', enum: Object.keys(LIST_KINDS) },
    filters: { type: 'object' },
    page: { type: 'integer', minimum: 1 },
    limit: { type: 'integer', minimum: 1, maximum: AI_SEARCH_MAX_ROWS },
    order: { type: 'string', enum: ['asc', 'desc'] }
  },
  required: ['kind'],

  handler: async (daos, { kind, filters = {}, page, limit, order }) => {
    if (!Object.hasOwn(LIST_KINDS, kind)) {
      throw new Error(`kind must be one of: ${Object.keys(LIST_KINDS).join(', ')}`)
    }

    for (const [field, value] of Object.entries(filters)) {
      if (typeof value === 'string' && !SAFE_TEXT.test(value)) {
        throw new Error(`filters.${field} ${TEXT_ERROR}`)
      }
    }

    const result = await LIST_KINDS[kind](daos, filters, pageLimitOrder({ page, limit, order }))

    return lean(result, LIST_PROJECT[kind])
  }
}

const LOOKUP_KINDS = {
  block: async (daos, key) => {
    const block = /^\d+$/.test(key)
      ? await daos.blocks.getBlockByHeight(Number(key))
      : await daos.blocks.getBlockByHash(key)

    return lean(block, projectBlock)
  },
  transaction: async (daos, key) => lean(await daos.transactions.getTransactionByHash(key), projectTx),
  identity: (daos, key) => daos.identities.getIdentityByIdentifier(key),
  contract: (daos, key) => /^[A-Za-z0-9]{43,44}$/.test(key)
    ? daos.contracts.getDataContractByIdentifier(key)
    : daos.contracts.getDataContractByName(key),
  document: async (daos, key) => lean(await daos.documents.getDocumentByIdentifier(key), projectDoc),
  token: (daos, key) => daos.tokens.getTokenByIdentifier(key),
  validator: (daos, key) => daos.validators.getValidatorByProTxHash(key, { firstBlockHeight: null }),
  address: (daos, key) => daos.addresses.getPlatformAddressInfo(key),
  name: async (daos, key) => (await daos.identities.getIdentitiesByDPNSName(key)) ?? []
}

const lookupObject = {
  description: 'One object by key: block (hash or height), transaction (hash), identity/contract/document/token (identifier; contract also by name), validator (proTxHash), address, name (.dash name or prefix).',
  properties: {
    kind: { type: 'string', enum: Object.keys(LOOKUP_KINDS) },
    key: { type: 'string' }
  },
  required: ['kind', 'key'],

  handler: async (daos, { kind, key }) => {
    if (typeof key !== 'string' || key === '' || !SAFE_TEXT.test(key)) {
      throw new Error(`key ${TEXT_ERROR}`)
    }

    if (typeof kind !== 'string' || !Object.hasOwn(LOOKUP_KINDS, kind)) {
      throw new Error(`kind must be one of: ${Object.keys(LOOKUP_KINDS).join(', ')}`)
    }

    return LOOKUP_KINDS[kind](daos, key)
  }
}

module.exports = { listObjects, lookupObject }
