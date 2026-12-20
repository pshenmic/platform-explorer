const { creditsToDash, getAliasFromDocument } = require('../utils')
const { AI_SEARCH_MAX_ROWS } = require('../constants')
const { IdentifierWASM } = require('pshenmic-dpp')
const Epoch = require('../models/Epoch')

// Live read-only access to the network through the SDK (gRPC), the counterpart
// of IndexerDAO. WASM objects and bigints are projected to plain JSON here.

const projectIdentity = identity => ({
  identifier: identity.id.base58(),
  balance: String(identity.balance),
  balance_dash: creditsToDash(identity.balance),
  revision: Number(identity.revision)
})

const projectDocument = document => ({
  identifier: document.id.base58(),
  data_contract: document.dataContractId.base58(),
  owner: document.ownerId.base58(),
  revision: document.revision != null ? Number(document.revision) : null,
  created_at: document.createdAt != null ? new Date(Number(document.createdAt)).toISOString() : null,
  data: document.properties
})

const tokenBalance = balance => balance != null ? String(balance) : null

// the alias projection must carry the owner identity: without it the model
// mistakes the document id for an identity id and queries a nonexistent one
const projectAlias = document => ({
  ...getAliasFromDocument(document),
  identifier: new IdentifierWASM(document.properties.records.identity).base58()
})

module.exports = class NetworkDAO {
  constructor (sdk) {
    this.sdk = sdk
  }

  // node
  getStatus = async () => this.sdk.node.status()

  getEpochsInfo = async (count = 1) => (await this.sdk.node.getEpochsInfo(count, false)).map(info => Epoch.fromObject(info))

  getCurrentQuorums = async () => this.sdk.node.getCurrentQuorumsInfo()

  getTotalCredits = async () => String(await this.sdk.node.totalCredits())

  // identities
  getIdentity = async identifier => projectIdentity(await this.sdk.identities.getIdentityByIdentifier(identifier))

  getIdentityByPublicKeyHash = async hex => projectIdentity(await this.sdk.identities.getIdentityByPublicKeyHash(hex))

  // the SDK silently returns 0 for a nonexistent identity; the existence
  // check makes a wrong key loud instead of plausible
  getIdentityBalance = async identifier => {
    const [, balance] = await Promise.all([
      this.sdk.identities.getIdentityByIdentifier(identifier),
      this.sdk.identities.getIdentityBalance(identifier)
    ])

    return { balance: String(balance), balance_dash: creditsToDash(balance) }
  }

  getIdentityNonce = async identifier => {
    const [, nonce] = await Promise.all([
      this.sdk.identities.getIdentityByIdentifier(identifier),
      this.sdk.identities.getIdentityNonce(identifier)
    ])

    return Number(nonce)
  }

  getIdentityPublicKeys = async identifier => (await this.sdk.identities.getIdentityPublicKeys(identifier)).map(key => ({
    key_id: key.keyId,
    purpose: key.purpose,
    security_level: key.securityLevel,
    key_type: key.keyType,
    read_only: key.readOnly,
    data: key.data,
    disabled_at: key.disabledAt != null ? String(key.disabledAt) : null
  }))

  // documents
  queryDocuments = async (contractIdentifier, documentType, where = [], orderBy = [], limit = 20) => {
    const capped = Math.min(Math.max(Number(limit) || 20, 1), AI_SEARCH_MAX_ROWS)
    const documents = await this.sdk.documents.query(contractIdentifier, documentType, where, orderBy, capped)

    return documents.map(projectDocument)
  }

  // contracts
  getContract = async identifier => {
    const contract = await this.sdk.dataContracts.getDataContractByIdentifier(identifier)

    return {
      identifier: contract.id.base58(),
      owner: contract.ownerId.base58(),
      version: contract.version,
      schemas: contract.getSchemas(),
      config: contract.getConfig(),
      tokens: contract.tokens,
      description: contract.description ?? null,
      keywords: contract.keywords
    }
  }

  // names
  searchNames = async name => (await this.sdk.names.searchByName(name)).map(projectAlias)

  getNamesByIdentity = async identifier => (await this.sdk.names.searchByIdentity(identifier)).map(projectAlias)

  // tokens
  getTokenTotalSupply = async identifier => {
    const supply = await this.sdk.tokens.getTokenTotalSupply(identifier)

    return {
      token: supply.tokenId.base58(),
      total_system_amount: String(supply.totalSystemAmount),
      total_in_user_accounts: String(supply.totalAggregatedAmountInUserAccounts)
    }
  }

  getTokenContractInfo = async identifier => {
    const info = await this.sdk.tokens.getTokenContractInfo(identifier)

    return { token_contract: info.dataContractId.base58(), position: info.tokenContractPosition }
  }

  getIdentityTokenBalances = async (identifier, tokenIdentifiers) =>
    (await this.sdk.tokens.getIdentityTokensBalances(identifier, tokenIdentifiers))
      .map(b => ({ token: b.tokenId.base58(), balance: tokenBalance(b.balance) }))

  getTokenBalances = async (identifiers, tokenIdentifier) =>
    (await this.sdk.tokens.getIdentitiesTokenBalances(identifiers, tokenIdentifier))
      .map(b => ({ identity: b.identityId.base58(), balance: tokenBalance(b.balance) }))

  // shielded
  getShieldedPoolState = async tokenIdentifier => {
    const state = await this.sdk.shielded.getShieldedPoolState(tokenIdentifier)

    return state != null ? { pool_balance_dash: creditsToDash(state) } : null
  }

  getShieldedNotesCount = async tokenIdentifier => {
    const count = await this.sdk.shielded.getShieldedNotesCount(tokenIdentifier)

    return count != null ? Number(count) : null
  }

  // addresses
  getAddressInfo = async address => {
    const info = await this.sdk.platformAddresses.getAddressInfo(address)

    return { address, nonce: info.nonce, balance: String(info.balance) }
  }
}
