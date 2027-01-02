const Identity = require('../models/Identity')
const Transfer = require('../models/Transfer')
const Transaction = require('../models/Transaction')
const Document = require('../models/Document')
const DataContract = require('../models/DataContract')
const PaginatedResultSet = require('../models/PaginatedResultSet')
const { IDENTITY_CREDIT_WITHDRAWAL, IDENTITY_TOP_UP } = require('../enums/StateTransitionEnum')
const {
  convertToHomographSafeChars,
  decodeStateTransition,
  getAliasStateByVote,
  getAliasFromDocument,
  getAliasInfo, getAliasDocumentForIdentifiers
} = require('../utils')
const StateTransitionEnum = require('../enums/StateTransitionEnum')
const BatchEnum = require('../enums/BatchEnum')
const SeriesData = require('../models/SeriesData')

module.exports = class IdentitiesDAO {
  constructor (knex, sdk) {
    this.knex = knex
    this.sdk = sdk
  }

  getIdentityByIdentifier = async (identifier) => {
    const aliasSubquery = this.knex('identity_aliases')
      .select('identity_identifier')
      .select(this.knex.raw(`
          array_agg(
            json_build_object(
              'alias', alias,
              'timestamp', timestamp::timestamptz,
              'tx', state_transition_hash,
              'deleted', deleted,
              'tombstoned', tombstoned
            )
          ) as aliases
        `))
      .where('identity_identifier', '=', identifier)
      .groupBy('identity_identifier')
      .leftJoin('state_transitions', 'state_transitions.hash', 'state_transition_hash')
      .leftJoin('blocks', 'block_hash', 'blocks.hash')
      .as('identity_alias')

    const subquery = this.knex('identities')
      .select('identities.id', 'identities.identifier as identifier', 'identities.owner as owner',
        'identities.state_transition_hash as tx_hash', 'identities.state_transition_id as tx_id', 'identities.revision as revision',
        'identities.is_system as is_system', 'identities.type as type')
      .select(this.knex.raw('rank() over (partition by identities.identifier order by identities.id desc) rank'))
      .where('identities.identifier', '=', identifier)
      .as('all_identities')

    // Masternode voting and operator identities are never written to the identities table
    const lastRevisionIdentities = this.knex
      .select('requested_identity.identifier as identifier', 'owner', 'revision', 'tx_hash', 'tx_id',
        'is_system', 'type', 'transfers.id as transfer_id', 'transfers.sender as sender',
        'transfers.recipient as recipient', 'transfers.amount as amount')
      .from(this.knex.raw('(values (?)) as requested_identity(identifier)', [identifier]))
      .leftJoin(subquery, function () {
        this.on('all_identities.identifier', '=', 'requested_identity.identifier')
          .andOnVal('all_identities.rank', '=', 1)
      })
      .leftJoin('transfers', 'transfers.recipient', 'requested_identity.identifier')

    const transfersSubquery = this.knex('transfers')
      .select('transfers.id as id', 'transfers.sender as sender', 'transfers.recipient as recipient')
      .where('sender', identifier)
      .orWhere('recipient', identifier)
      .as('transfer_alias')

    const mainQuery = this.knex.with('with_alias', lastRevisionIdentities)
      .select(
        'identifier', 'with_alias.owner as owner', 'revision',
        'transfer_id', 'sender', 'tx_hash', 'is_system', 'with_alias.type as type',
        'blocks.timestamp as timestamp', 'with_alias.recipient as recipient', 'with_alias.amount as amount',
        'state_transitions.data as tx_data'
      )
      .select(this.knex('state_transitions').count('*').where('owner', identifier).as('total_txs'))
      .select(this.knex('state_transitions').sum('gas_used').where('owner', identifier).as('total_gas_spent'))
      // one per identifier, revisions are separate rows
      .select(this.knex('documents').countDistinct('identifier').where('owner', identifier).as('total_documents'))
      .select(this.knex('data_contracts').countDistinct('identifier').where('owner', identifier).as('total_data_contracts'))
      .select(this.knex(transfersSubquery).count('*').as('total_transfers'))
      .select(this.knex(aliasSubquery).select('aliases').limit(1).as('aliases'))
      .leftJoin('state_transitions', 'state_transitions.id', 'tx_id')
      .leftJoin('blocks', 'state_transitions.block_height', 'blocks.height')
      .from('with_alias')
      .limit(1)

    const statisticSubquery = this.knex('state_transitions')
      .whereRaw('owner = identifier and type = ?', [IDENTITY_CREDIT_WITHDRAWAL])
      .as('statistic')

    const rows = await this.knex.with('with_alias', mainQuery)
      .select(
        'identifier', 'owner', 'revision',
        'transfer_id', 'sender', 'tx_hash',
        'is_system', 'type', 'timestamp', 'recipient',
        'amount', 'total_txs', 'total_gas_spent',
        'total_documents', 'total_data_contracts',
        'total_transfers', 'aliases', 'tx_data',
        this.knex.raw('ROUND(total_gas_spent/total_txs) as average_gas_spent')
      )
      .select(this.knex('transfers')
        .select(this.knex.raw('sum(transfers.amount)'))
        .where('transfers.recipient', identifier)
        .orWhere('transfers.sender', identifier)
        .andWhere('type', IDENTITY_TOP_UP)
        .leftJoin('state_transitions', 'state_transition_hash', 'hash')
        .as('total_top_ups_amount'))
      .select(this.knex('transfers')
        .select(this.knex.raw('sum(transfers.amount)'))
        .where('transfers.sender', identifier)
        .andWhere('type', IDENTITY_CREDIT_WITHDRAWAL)
        .leftJoin('state_transitions', 'state_transition_hash', 'hash')
        .as('total_withdrawals_amount'))
      .select(this.knex(statisticSubquery)
        .select('hash')
        .where('type', IDENTITY_CREDIT_WITHDRAWAL)
        .orderBy('id', 'desc')
        .limit(1)
        .as('last_withdrawal_hash'))
      .select(this.knex(statisticSubquery)
        .select('timestamp')
        .where('type', IDENTITY_CREDIT_WITHDRAWAL)
        .orderBy('id', 'desc')
        .limit(1)
        .as('last_withdrawal_timestamp'))
      .select(
        this.knex(statisticSubquery)
          .count('id')
          .whereRaw('type=?', [IDENTITY_CREDIT_WITHDRAWAL])
          .as('total_withdrawals'))
      .select(
        this.knex(statisticSubquery)
          .count('id')
          .whereRaw('type=?', [IDENTITY_TOP_UP])
          .as('total_top_ups'))
      .from('with_alias')

    if (!rows.length) {
      return null
    }

    const [row] = rows

    if (!row) {
      return null
    }

    if (row.owner == null && Number(row.total_txs) === 0 && Number(row.total_transfers) === 0) {
      return null
    }

    const identity = Identity.fromRow(row)

    const [aliases, identityNonce, identityInfo, fundingCoreTx] = await Promise.all([
      Promise.all(identity.aliases.map(async alias => {
        if (alias.deleted || alias.tombstoned) {
          return getAliasStateByVote({}, alias, identifier)
        }

        const aliasInfo = await getAliasInfo(alias.alias, this.sdk, identifier)

        return getAliasStateByVote(aliasInfo, alias, identifier)
      })),
      this.sdk.identities.getIdentityNonce(identity.identifier),
      this.sdk.identities.getIdentityByIdentifier(identity.identifier),
      row.tx_data
        ? decodeStateTransition(row.tx_data).then(({ assetLockProof }) => assetLockProof?.fundingCoreTx ?? null)
        : null
    ])

    // the identity response already carries all of its public keys
    const publicKeys = identityInfo.getPublicKeys()

    return Identity.fromObject({
      ...identity,
      // an identity the indexer has not seen has no type to report
      type: row.type ?? null,
      owner: identity.owner ?? identity.identifier,
      isSystem: identity.isSystem ?? false,
      aliases,
      balance: String(identityInfo.balance),
      nonce: String(identityNonce),
      revision: String(identityInfo.revision),
      publicKeys: publicKeys?.map(key => {
        const contractBounds = key.getContractBounds()

        return {
          keyId: key.keyId,
          keyType: key.keyType,
          raw: key.hex(),
          data: key.data,
          purpose: key.purpose,
          securityLevel: key.securityLevel,
          readOnly: key.readOnly,
          publicKeyHash: key.getPublicKeyHash(),
          contractBounds: contractBounds
            ? {
                identifier: contractBounds.identifier.base58(),
                documentTypeName: contractBounds.documentTypeName ?? null
              }
            : null,
          disabledAt: key.disabledAt?.toString() ?? null
        }
      }),
      fundingCoreTx
    })
  }

  getIdentitiesByDPNSName = async (dpns) => {
    if (!dpns) {
      return null
    }

    const normalizedName = convertToHomographSafeChars(dpns)
    const rows = await this.knex('identity_aliases')
      .select('identity_identifier', 'alias', 'timestamp', 'state_transition_hash as tx', 'deleted', 'tombstoned')
      .where('deleted', false)
      .where('tombstoned', false)
      .whereLike('normalized_alias', `${normalizedName}%`)
      .leftJoin('state_transitions', 'state_transition_hash', 'hash')
      .leftJoin('blocks', 'blocks.hash', 'block_hash')

    if (rows.length === 0) {
      return null
    }

    return Promise.all(rows.map(async row => {
      const aliasInfo = await getAliasInfo(row.alias, this.sdk, row.identity_identifier)

      return {
        identifier: row.identity_identifier,
        alias: row.alias,
        status: getAliasStateByVote(aliasInfo, { ...row }, row.identity_identifier)
      }
    }))
  }

  getIdentities = async (page, limit, order, orderBy, txCountMin, txCountMax, documentsCountMin, documentsCountMax, dataContractsCountMin, dataContractsCountMax, balanceMin, balanceMax, identityType) => {
    const fromRank = (page - 1) * limit

    const orderByOptions = [{ column: 'identity_id', order }]

    if (orderBy === 'tx_count') {
      orderByOptions.unshift({ column: 'total_txs', order })
    }

    if (orderBy === 'balance') {
      orderByOptions.unshift({ column: 'balance', order })
    }

    let txCountQueryString = ''
    let documentCountQueryString = ''
    let dataContractCountQueryString = ''
    let balanceQueryString = ''

    const txCountQueryBindings = []
    const documentCountQueryBindings = []
    const dataContractsCountQueryBindings = []
    const balanceQueryBindings = []

    if (txCountMin != null) {
      txCountQueryString = 'total_txs >= ?'
      txCountQueryBindings.push(txCountMin)
    }
    if (txCountMax != null) {
      txCountQueryString = txCountQueryString === '' ? 'total_txs <= ?' : 'total_txs BETWEEN ? AND ?'
      txCountQueryBindings.push(txCountMax)
    }

    if (documentsCountMin != null) {
      documentCountQueryString = 'total_documents >= ?'
      documentCountQueryBindings.push(documentsCountMin)
    }
    if (documentsCountMax != null) {
      documentCountQueryString = documentCountQueryString === '' ? 'total_documents <= ?' : 'total_documents BETWEEN ? AND ?'
      documentCountQueryBindings.push(documentsCountMax)
    }

    if (dataContractsCountMin != null) {
      dataContractCountQueryString = 'total_data_contracts >= ?'
      dataContractsCountQueryBindings.push(dataContractsCountMin)
    }
    if (dataContractsCountMax != null) {
      dataContractCountQueryString = dataContractCountQueryString === '' ? 'total_data_contracts <= ?' : 'total_data_contracts BETWEEN ? AND ?'
      dataContractsCountQueryBindings.push(dataContractsCountMax)
    }

    if (balanceMin != null) {
      balanceQueryString = 'balance >= ?'
      balanceQueryBindings.push(balanceMin)
    }
    if (balanceMax != null) {
      balanceQueryString = balanceQueryString === '' ? 'balance <= ?' : 'balance BETWEEN ? AND ?'
      balanceQueryBindings.push(balanceMax)
    }

    const transfersSubquery = this.knex
      .unionAll([
        this.knex('transfers')
          .select('sender as identifier', this.knex.raw('-amount as amount'))
          .whereRaw('sender is not null'),
        this.knex('transfers')
          .select('recipient as identifier', 'amount')
          .whereRaw('recipient is not null')
      ])
      .as('transfers_subquery')

    const transfersStatsSubquery = this.knex(transfersSubquery)
      .select('identifier')
      .select(this.knex.raw('SUM(amount) as balance'))
      .count('*', { as: 'total_transfers' })
      .groupBy('identifier')
      .as('transfers_subquery')

    const subqueryRanked = this.knex('identities')
      .select('identities.id as identity_id', 'identities.identifier as identifier', 'identities.owner as identity_owner',
        'identities.is_system as is_system', 'identities.state_transition_hash as tx_hash', 'identities.state_transition_id as tx_id',
        'identities.revision as revision', 'identities.type as type')
      .select(this.knex.raw('rank() over (partition by identities.identifier order by identities.id desc) rank'))
      .as('identities')

    const subqueryLastRevision = this.knex(subqueryRanked)
      .select('identity_id', 'identifier', 'identity_owner',
        'is_system', 'tx_hash', 'tx_id', 'revision', 'type')
      .where('rank', 1)
      .as('identities')

    const documentsSubQuery = this.knex('documents')
      .select('owner')
      .count('*', { as: 'documents_count' })
      .where('revision', 1)
      .groupBy('owner')

    const dataContractsSubQuery = this.knex('data_contracts')
      .select('owner')
      .count('*', { as: 'data_contracts_count' })
      .where('version', 1)
      .groupBy('owner')

    const txCountRequired = orderBy === 'tx_count' || txCountMin != null || txCountMax != null

    const subqueryAdditionalInfo = this.knex(subqueryLastRevision)
      .with('as_documents', documentsSubQuery)
      .with('as_data_contracts', dataContractsSubQuery)
      .select('identity_id', 'identities.identifier', 'identity_owner',
        'is_system', 'tx_hash', 'tx_id', 'revision', 'type', 'total_transfers')
      .select(
        this.knex.raw('COALESCE(balance, 0) as balance'),
        this.knex.raw('COALESCE(data_contracts_count, 0) as total_data_contracts'),
        this.knex.raw('COALESCE(documents_count, 0) as total_documents')
      )
      .modify(qb => {
        if (txCountRequired) qb.select(this.knex('state_transitions').count('*').whereRaw('owner = identities.identifier').as('total_txs'))
      })
      .leftJoin(transfersStatsSubquery, 'transfers_subquery.identifier', 'identities.identifier')
      .leftJoin('as_documents', 'as_documents.owner', 'identities.identifier')
      .leftJoin('as_data_contracts', 'as_data_contracts.owner', 'identities.identifier')
      .as('identities')

    const filteredIdentities = this.knex(subqueryAdditionalInfo)
      .select('balance', 'identity_id', 'identifier', 'total_data_contracts',
        'identity_owner', 'tx_hash', 'tx_id', 'revision', 'is_system', 'type', 'total_transfers', 'total_documents')
      .modify(qb => {
        if (txCountRequired) qb.select('total_txs')
      })
      .whereRaw(txCountQueryString, txCountQueryBindings)
      .whereRaw(documentCountQueryString, documentCountQueryBindings)
      .whereRaw(dataContractCountQueryString, dataContractsCountQueryBindings)
      .whereRaw(balanceQueryString, balanceQueryBindings)
      .modify(qb => {
        if (identityType != null) qb.where('type', identityType)
      })

    // the page is cut before joining the creation block, so only its rows are joined
    const pageSubquery = this.knex('with_alias')
      .select('*')
      .select(this.knex('with_alias').count('*').as('total_count'))
      .offset(fromRank)
      .limit(limit)
      .orderBy(orderByOptions)
      .as('page')

    const rows = await this.knex
      .with('with_alias', filteredIdentities)
      .select(
        'identity_id', 'identifier', 'identity_owner', 'revision', 'tx_hash',
        'tx_id', 'blocks.timestamp as timestamp', 'is_system', 'page.type as type',
        'balance', 'total_transfers', 'total_documents', 'total_data_contracts', 'total_count'
      )
      .select(txCountRequired
        ? 'total_txs'
        : this.knex('state_transitions as owner_transitions').count('*').whereRaw('owner_transitions.owner = page.identifier').as('total_txs'))
      .leftJoin('state_transitions', 'state_transitions.id', 'tx_id')
      .leftJoin('blocks', 'state_transitions.block_height', 'blocks.height')
      .orderBy(orderByOptions)
      .from(pageSubquery)

    const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0

    const identifiers = rows.map(row => row.identifier.trim())

    const aliasDocuments = await getAliasDocumentForIdentifiers(identifiers, this.sdk)

    const resultSet = await Promise.all(rows.map(async row => {
      const identityInfo = await this.sdk.identities.getIdentityByIdentifier(row.identifier)
      const balance = identityInfo.balance

      const aliasDocument = aliasDocuments[row.identifier.trim()]

      const aliases = []

      if (aliasDocument) {
        aliases.push(getAliasFromDocument(aliasDocument))
      }

      return Identity.fromRow({
        ...row,
        owner: row.identity_owner,
        total_data_contracts: parseInt(row.total_data_contracts),
        revision: String(identityInfo.revision),
        total_documents: parseInt(row.total_documents),
        total_txs: parseInt(row.total_txs),
        balance: String(balance),
        aliases
      })
    }))

    return new PaginatedResultSet(resultSet, page, limit, totalCount)
  }

  getDataContractsByIdentity = async (identifier, page, limit, order) => {
    const fromRank = (page - 1) * limit + 1
    const toRank = fromRank + limit - 1

    const sumDocuments = this.knex('documents')
      .select('documents.id', 'data_contracts.identifier as dc_identifier', 'documents.data_contract_id')
      .leftJoin('data_contracts', 'data_contracts.id', 'documents.data_contract_id')
      .as('sum_documents')

    const subquery = this.knex('data_contracts')
      .select('data_contracts.id', 'data_contracts.identifier as identifier', 'data_contracts.name as name',
        'data_contracts.owner as data_contract_owner', 'data_contracts.version as version', 'description', 'keywords',
        'data_contracts.state_transition_hash as tx_hash', 'data_contracts.is_system as is_system')
      .select(this.knex.raw('rank() over (partition by data_contracts.identifier order by data_contracts.id desc) rank'))
      .where('owner', '=', identifier)

    const filteredDataContracts = this.knex.with('with_alias', subquery)
      .select('id', 'identifier', 'data_contract_owner', 'version', 'tx_hash', 'rank', 'is_system', 'description', 'keywords')
      .select(this.knex('with_alias').count('*').where('rank', 1).as('total_count'))
      .select(this.knex.raw(`rank() over (order by id ${order}) row_number`))
      .from('with_alias')
      .where('rank', 1)
      .as('data_contract_subquery')

    const rows = await this.knex(filteredDataContracts)
      .select('data_contract_subquery.id as id', 'identifier', 'data_contract_owner', 'version', 'tx_hash', 'rank', 'total_count', 'row_number', 'is_system', 'blocks.timestamp as timestamp', 'description', 'keywords')
      .select(this.knex('data_contracts')
        .select('name')
        .whereRaw('data_contracts.identifier = data_contract_subquery.identifier and name is not null')
        .orderBy('id', 'desc')
        .limit(1)
        .as('name')
      )
      .select(this.knex(sumDocuments)
        .count('*')
        .whereRaw('sum_documents.dc_identifier = data_contract_subquery.identifier')
        .as('documents_count')
      )
      .select(this.knex('tokens')
        .count('* as count')
        .whereRaw('tokens.data_contract_id = data_contract_subquery.id')
        .as('tokens_count')
      )
      .leftJoin('state_transitions', 'state_transitions.hash', 'tx_hash')
      .leftJoin('blocks', 'blocks.height', 'state_transitions.block_height')
      .whereBetween('row_number', [fromRank, toRank])
      .orderBy('blocks.height ', order)

    const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0

    return new PaginatedResultSet(rows.map(row => DataContract.fromRow({
      ...row,
      owner: row.data_contract_owner
    })), page, limit, totalCount)
  }

  getDocumentsByIdentity = async (identifier, typeName, timestampStart, timestampEnd, deleted, page, limit, order) => {
    const fromRank = (page - 1) * limit + 1
    const toRank = fromRank + limit - 1

    let typeQuery = 'documents.owner = ?'
    const typeQueryBindings = [identifier]

    let filtersQuery = ''
    const filtersBindings = []

    if (typeName) {
      typeQuery = typeQuery + ' and document_type_name = ?'

      typeQueryBindings.push(typeName)
    }

    if (timestampStart != null && timestampEnd != null) {
      filtersQuery = filtersQuery + 'blocks.timestamp >= ? and blocks.timestamp <= ?'
      filtersBindings.push(timestampStart, timestampEnd)
    }

    if (deleted != null) {
      filtersQuery = filtersQuery !== '' ? filtersQuery + ' and deleted = ?' : 'deleted = ?'
      filtersBindings.push(deleted)
    }

    const subquery = this.knex('documents')
      .select('documents.id', 'documents.identifier as identifier', 'documents.owner as document_owner', 'documents.data_contract_id as data_contract_id',
        'documents.revision as revision', 'documents.state_transition_hash as tx_hash', 'price',
        'documents.deleted as deleted', 'documents.is_system as document_is_system', 'document_type_name', 'transition_type')
      .select(this.knex.raw('rank() over (partition by documents.identifier order by documents.id desc) rank'))
      .whereRaw(typeQuery, typeQueryBindings)

    const lastRevisionSubquery = this.knex.with('with_alias', subquery)
      .select('with_alias.id as document_id', 'identifier', 'document_owner', 'revision', 'data_contract_id',
        'deleted', 'tx_hash', 'document_is_system', 'rank', 'document_type_name', 'transition_type', 'price')
      .select(this.knex('with_alias as wa')
        .select('tx_hash')
        .whereRaw('wa.identifier=with_alias.identifier')
        .andWhere('wa.revision', 1)
        .limit(1)
        .as('initial_tx_hash')
      )
      .from('with_alias')
      .where('rank', 1)
      .as('documents')

    const filteredSubquery = this.knex(lastRevisionSubquery)
      .select('document_id', 'documents.identifier as identifier', 'document_owner', 'data_contracts.identifier as data_contract_identifier',
        'revision', 'deleted', 'initial_tx_hash as tx_hash', 'document_type_name',
        'data_contract_id', 'blocks.timestamp as timestamp', 'document_is_system', 'price')
      .select(this.knex.raw(`rank() over (order by document_id ${order}) row_number`))
      .whereRaw(filtersQuery, filtersBindings)
      .leftJoin('state_transitions', 'state_transitions.hash', 'initial_tx_hash')
      .leftJoin('blocks', 'blocks.height', 'state_transitions.block_height')
      .leftJoin('data_contracts', 'data_contracts.id', 'data_contract_id')

    const rows = await this.knex
      .with('filtered_subquery', filteredSubquery)
      .select('document_id', 'identifier', 'document_owner', 'data_contract_identifier',
        'revision', 'deleted', 'tx_hash', 'row_number', 'document_type_name',
        'data_contract_id', 'timestamp', 'document_is_system', 'price')
      .select(this.knex('filtered_subquery').count('*').as('total_count'))
      .whereBetween('row_number', [fromRank, toRank])
      .orderBy('document_id ', order)
      .from('filtered_subquery')

    const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0

    const owners = rows.map(row => row.document_owner.trim())

    const aliasDocuments = await getAliasDocumentForIdentifiers(owners, this.sdk)

    const resultSet = await Promise.all(rows.map(async (row) => {
      const aliasDocument = aliasDocuments[row.document_owner.trim()]

      const aliases = []

      if (aliasDocument) {
        aliases.push(getAliasFromDocument(aliasDocument))
      }

      return Document.fromRow({
        ...row,
        is_system: row.document_is_system,
        transition_type: BatchEnum.fromDocumentAction(row.transition_type),
        owner: {
          identifier: row.document_owner?.trim() ?? null,
          aliases: aliases ?? []
        }
      })
    }))

    return new PaginatedResultSet(resultSet, page, limit, totalCount)
  }

  getTransactionsByIdentity = async (identifier, page, limit, order) => {
    const fromRank = (page - 1) * limit

    const subquery = this.knex('state_transitions')
      .select('state_transitions.id as state_transition_id', 'state_transitions.hash as tx_hash',
        'state_transitions.index as index', 'state_transitions.type as type', 'state_transitions.block_hash as block_hash',
        'state_transitions.gas_used as gas_used', 'state_transitions.status as status', 'state_transitions.error as error',
        'state_transitions.owner as owner', 'state_transitions.data as data',
        'state_transitions.amount as amount'
      )
      .whereRaw('(state_transitions.owner = ? OR state_transitions.recipient = ?)', [identifier, identifier])

    const rows = await this.knex.with('with_alias', subquery)
      .select('state_transition_id', 'tx_hash', 'index', 'block_hash', 'type',
        'gas_used', 'status', 'gas_used', 'owner', 'data', 'amount',
        'blocks.timestamp as timestamp', 'blocks.height as block_height')
      .select(this.knex('with_alias').count('*').as('total_count'))
      .leftJoin('blocks', 'blocks.hash', 'block_hash')
      .from('with_alias')
      .offset(fromRank)
      .limit(limit)
      .orderBy('state_transition_id', order)

    const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0

    const resultSet = await Promise.all(rows.map(async (row) => {
      const decodedTransaction = row.type === StateTransitionEnum.BATCH ? await decodeStateTransition(row.data) : {}
      const [transition] = decodedTransaction?.transitions ?? []

      return Transaction.fromRow({
        ...row,
        type: StateTransitionEnum[row.type],
        batch_type: transition?.action
      })
    }))

    return new PaginatedResultSet(resultSet, page, limit, totalCount)
  }

  getTransfersByIdentity = async (identifier, hash, page, limit, order, type) => {
    const fromRank = (page - 1) * limit

    let searchQuery = '(transfers.sender = ? OR transfers.recipient = ?)'
    const searchBingings = [identifier, identifier]

    if (typeof type === 'number') {
      searchQuery = searchQuery + ' AND state_transitions.type = ?'
      searchBingings.push(type)
    }

    if (hash) {
      searchQuery = searchQuery + ' AND state_transitions.hash = ?'
      searchBingings.push(hash)
    }

    const subquery = this.knex('transfers')
      .select(
        'transfers.id as id', 'transfers.amount as amount',
        'transfers.sender as sender', 'transfers.recipient as recipient',
        'transfers.state_transition_hash as tx_hash',
        'state_transitions.block_hash as block_hash',
        'state_transitions.type as type',
        'state_transitions.gas_used as gas_used',
        'state_transitions.status as status',
        'state_transitions.error as error'
      )
      .whereRaw(searchQuery, searchBingings)
      .leftJoin('state_transitions', 'state_transitions.hash', 'transfers.state_transition_hash')

    const rows = await this.knex
      .with('with_alias', subquery)
      .select(
        'amount', 'block_hash', 'type',
        'sender', 'recipient', 'with_alias.id',
        'tx_hash', 'blocks.timestamp as timestamp',
        'gas_used', 'status', 'error'
      )
      .select(this.knex('with_alias').count('*').as('total_count'))
      .leftJoin('blocks', 'blocks.hash', 'with_alias.block_hash')
      .from('with_alias')
      .offset(fromRank)
      .limit(limit)
      .orderBy('with_alias.id', order)

    const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0

    return new PaginatedResultSet(rows.map(row => Transfer.fromRow({
      ...row,
      type: StateTransitionEnum[row.type]
    })), page, limit, totalCount)
  }

  getIdentityWithdrawalsByTimestamps = async (identifier, timestamps = []) => {
    return this.knex('state_transitions')
      .select('state_transitions.hash', 'blocks.timestamp as timestamp', 'state_transitions.data as data')
      .whereIn(
        'blocks.timestamp',
        timestamps
      )
      .andWhere('owner', identifier)
      .andWhere('type', IDENTITY_CREDIT_WITHDRAWAL)
      .leftJoin('blocks', 'block_hash', 'blocks.hash')
      .orderBy('id', 'desc')
  }

  getIdentitiesHistorySeries = async (start, end, interval, intervalInMs) => {
    const startSql = `'${new Date(start.getTime() + intervalInMs).toISOString()}'::timestamptz`

    const endSql = `'${new Date(end.getTime()).toISOString()}'::timestamptz`

    const ranges = this.knex
      .from(this.knex.raw(`generate_series(${startSql}, ${endSql}, '${interval}'::interval) date_to`))
      .select('date_to')
      .select(
        this.knex.raw(
          'LAG(date_to, 1, ?::timestamptz) OVER (ORDER BY date_to ASC) AS date_from',
          [start.toISOString()]
        )
      )

    const lastBlock = this.knex('blocks')
      .select('height')
      .whereRaw('blocks.timestamp <= ranges.date_to')
      .orderBy('blocks.timestamp', 'desc')
      .limit(1)

    const bounds = this.knex('ranges')
      .select('date_from', 'last_block.height as last_height')
      .joinRaw('left join lateral (?) as last_block on true', [lastBlock])

    const dataSubquery = this.knex('state_transitions')
      .select('identifier', 'state_transitions.block_height')
      .whereIn('state_transitions.type', [StateTransitionEnum.IDENTITY_CREATE, StateTransitionEnum.IDENTITY_CREATE_FROM_SHIELDED_POOL, StateTransitionEnum.IDENTITY_CREATE_FROM_ADDRESSES])
      .whereRaw('identifier is not null')
      .leftJoin('identities', 'state_transition_id', 'state_transitions.id')
      .as('filtered_data')

    const rows = await this.knex
      .with('ranges', ranges)
      .with('bounds', bounds)
      .select('date_from')
      .select(this.knex.raw('count(identifier) as identities_count'))
      .leftJoin(dataSubquery, 'filtered_data.block_height', '<=', 'bounds.last_height')
      .groupBy('date_from')
      .from('bounds')

    return rows.map(row => ({
      timestamp: row.date_from.toISOString(),
      data: {
        registeredIdentities: Number(row.identities_count ?? 0)
      }
    }))
      .map(({ timestamp, data }) => new SeriesData(timestamp, data))
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
  }

  getActiveIdentities = async (start, end, page, limit, order) => {
    const fromRank = (page - 1) * limit

    const rankedSubquery = this.knex('blocks')
      .select('owner')
      .count()
      .whereRaw('blocks.timestamp >= ? and blocks.timestamp <= ?', [start, end])
      .andWhereRaw('state_transitions.owner is not null')
      .leftJoin('state_transitions', 'block_height', 'blocks.height')
      .groupBy('owner')

    const rows = await this.knex
      .with('ranked_subquery', rankedSubquery)
      .select('count as transactions_count', 'owner as identifier')
      .select(
        this.knex('ranked_subquery')
          .select(this.knex.raw('count(*)'))
          .limit(1)
          .as('total_count')
      )
      .orderBy('transactions_count', order)
      .limit(limit)
      .offset(fromRank)
      .from('ranked_subquery')

    const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0

    const identifiers = rows.map(row => row.identifier.trim())

    const aliasDocuments = await getAliasDocumentForIdentifiers(identifiers, this.sdk)

    const resultSet = await Promise.all(rows.map(async row => {
      const aliasDocument = aliasDocuments[row.identifier.trim()]

      const aliases = []

      if (aliasDocument) {
        aliases.push(getAliasFromDocument(aliasDocument))
      }

      return {
        identifier: row.identifier,
        transactionsCount: row.transactions_count,
        aliases
      }
    }))

    return new PaginatedResultSet(resultSet, page, limit, totalCount)
  }
}
