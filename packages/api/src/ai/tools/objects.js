const { AI_SEARCH_MAX_ROWS } = require('../../constants')
const { creditsToDash } = require('../../utils')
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
  gas_used_dash: creditsToDash(t.gasUsed),
  owner: t.owner?.identifier ?? t.owner,
  ...(t.amount != null ? { amount: t.amount, amount_dash: creditsToDash(t.amount) } : {}),
  ...(t.shielded != null ? { shielded: { ...t.shielded, amount_dash: creditsToDash(t.shielded.amount) } } : {})
})

// indexed balances are raw credits; the model must read DASH, not convert
const withBalanceDash = row => row?.balance != null ? { ...row, balance_dash: creditsToDash(row.balance) } : row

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
  blocks: ({ blocksDAO }, { validator, period }, pagination) => blocksDAO.getBlocks(
    ...pagination, validator, undefined, undefined, undefined, undefined, undefined, period?.start, period?.end
  ),
  transactions: ({ transactionsDAO }, { owner, period }, pagination) => transactionsDAO.getTransactions(
    ...pagination, 'id', undefined, undefined, owner, 'ALL', undefined, undefined, period?.start, period?.end
  ),
  identities: ({ identitiesDAO }, filters, pagination) => identitiesDAO.getIdentities(...pagination),
  contracts: ({ dataContractsDAO }, { owner, period }, pagination) => dataContractsDAO.getDataContracts(
    ...pagination, undefined, owner, undefined, undefined, period?.start, period?.end
  ),
  documents: ({ identitiesDAO }, { owner, type_name: typeName, period }, pagination) => {
    if (!owner) {
      throw new Error('documents list requires filters.owner (identity identifier); for a contract use run_sql')
    }

    return identitiesDAO.getDocumentsByIdentity(owner, typeName, period?.start, period?.end, undefined, ...pagination)
  },
  tokens: ({ tokensDAO }, { owner, name }, pagination) => {
    if (owner) {
      return tokensDAO.getTokensByIdentity(owner, ...pagination)
    }

    return name ? tokensDAO.getTokensByName(name, ...pagination) : tokensDAO.getTokens(...pagination)
  },
  validators: ({ validatorsDAO }, filters, pagination) => validatorsDAO.getValidators(...pagination),
  addresses: ({ platformAddressesDAO }, filters, pagination) => platformAddressesDAO.getPlatformAddresses(...pagination),
  votes: ({ masternodeVotesDAO }, { choice, period, owner }, pagination) => masternodeVotesDAO.getMasternodeVotes(
    choice != null ? ChoiceEnum[choice] : undefined,
    period?.start, period?.end, owner, undefined, undefined, ...pagination
  )
}

const LIST_PROJECT = { blocks: projectBlock, transactions: projectTx, documents: projectDoc, identities: withBalanceDash, addresses: withBalanceDash }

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
  deps: ['blocksDAO', 'transactionsDAO', 'identitiesDAO', 'dataContractsDAO', 'documentsDAO', 'tokensDAO', 'validatorsDAO', 'platformAddressesDAO', 'masternodeVotesDAO'],
  dataAccess: true,

  handler: async (deps, { kind, filters = {}, page, limit, order }) => {
    if (!Object.hasOwn(LIST_KINDS, kind)) {
      throw new Error(`kind must be one of: ${Object.keys(LIST_KINDS).join(', ')}`)
    }

    for (const [field, value] of Object.entries(filters)) {
      if (typeof value === 'string' && !SAFE_TEXT.test(value)) {
        throw new Error(`filters.${field} ${TEXT_ERROR}`)
      }
    }

    const result = await LIST_KINDS[kind](deps, filters, pageLimitOrder({ page, limit, order }))

    return lean(result, LIST_PROJECT[kind])
  }
}

const LOOKUP_KINDS = {
  block: async ({ blocksDAO }, key) => {
    const block = /^\d+$/.test(key)
      ? await blocksDAO.getBlockByHeight(Number(key))
      : await blocksDAO.getBlockByHash(key)

    return lean(block, projectBlock)
  },
  transaction: async ({ transactionsDAO }, key) => lean(await transactionsDAO.getTransactionByHash(key), projectTx),
  identity: async ({ identitiesDAO }, key) => withBalanceDash(await identitiesDAO.getIdentityByIdentifier(key)),
  contract: ({ dataContractsDAO }, key) => /^[A-Za-z0-9]{43,44}$/.test(key)
    ? dataContractsDAO.getDataContractByIdentifier(key)
    : dataContractsDAO.getDataContractByName(key),
  document: async ({ documentsDAO }, key) => lean(await documentsDAO.getDocumentByIdentifier(key), projectDoc),
  token: ({ tokensDAO }, key) => tokensDAO.getTokenByIdentifier(key),
  validator: ({ validatorsDAO }, key) => validatorsDAO.getValidatorByProTxHash(key, { firstBlockHeight: null }),
  address: async ({ platformAddressesDAO }, key) => withBalanceDash(await platformAddressesDAO.getPlatformAddressInfo(key)),
  name: async ({ identitiesDAO }, key) => ((await identitiesDAO.getIdentitiesByDPNSName(key)) ?? []).map(withBalanceDash)
}

const lookupObject = {
  description: 'One object by key: block (hash or height), transaction (hash), identity/contract/document/token (identifier; contract also by name), validator (proTxHash), address, name (.dash name or prefix).',
  properties: {
    kind: { type: 'string', enum: Object.keys(LOOKUP_KINDS) },
    key: { type: 'string' }
  },
  required: ['kind', 'key'],
  deps: ['blocksDAO', 'transactionsDAO', 'identitiesDAO', 'dataContractsDAO', 'documentsDAO', 'tokensDAO', 'validatorsDAO', 'platformAddressesDAO'],
  dataAccess: true,

  handler: async (deps, { kind, key }) => {
    if (typeof key !== 'string' || key === '' || !SAFE_TEXT.test(key)) {
      throw new Error(`key ${TEXT_ERROR}`)
    }

    if (typeof kind !== 'string' || !Object.hasOwn(LOOKUP_KINDS, kind)) {
      throw new Error(`kind must be one of: ${Object.keys(LOOKUP_KINDS).join(', ')}`)
    }

    return LOOKUP_KINDS[kind](deps, key)
  }
}

module.exports = { listObjects, lookupObject }
