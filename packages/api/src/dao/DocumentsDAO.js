const Document = require('../models/Document')
const MarketplaceName = require('../models/MarketplaceName')
const PaginatedResultSet = require('../models/PaginatedResultSet')
const DocumentActionEnum = require('../enums/DocumentActionEnum')
const { DPNS_CONTRACT } = require('../constants')
const { decodeStateTransition, getAliasFromDocument, getAliasDocumentForIdentifier, getAliasDocumentForIdentifiers } = require('../utils')
const BatchEnum = require('../enums/BatchEnum')

module.exports = class DocumentsDAO {
  constructor (knex, sdk) {
    this.knex = knex
    this.sdk = sdk
  }

  getDocumentByIdentifier = async (identifier) => {
    const gasSubquery = this.knex('documents')
      .select(this.knex.raw('sum(gas_used) as total_gas_used'))
      .where('documents.identifier', '=', identifier)
      .leftJoin('state_transitions', 'state_transition_hash', 'state_transitions.hash')
      .as('subquery')

    const subquery = this.knex('documents')
      .select('documents.id as id', 'documents.identifier as identifier', 'documents.owner as document_owner',
        'data_contracts.identifier as data_contract_identifier', 'documents.data as data', 'document_type_name',
        'documents.revision as revision', 'documents.state_transition_hash as tx_hash', 'state_transitions.data as tx_data',
        'documents.deleted as deleted', 'documents.is_system as is_system', 'documents.transition_type as transition_type', 'price')
      .leftJoin('data_contracts', 'data_contracts.id', 'documents.data_contract_id')
      .leftJoin('state_transitions', 'hash', 'documents.state_transition_hash')
      .where('documents.identifier', '=', identifier)

    const rows = await this.knex
      .with('subquery', subquery)
      .select('identifier', 'document_owner', 'data_contract_identifier', 'transition_type',
        'deleted', 'tx_hash', 'is_system', 'blocks.timestamp as timestamp', 'document_type_name', 'revision', 'price')
      .select(
        this.knex('subquery')
          .select('data')
          .whereRaw('data is not null')
          .orderBy('subquery.id', 'desc')
          .limit(1)
          .as('data')
      )
      .select(
        this.knex('subquery')
          .select('tx_data')
          .where('transition_type', DocumentActionEnum.Create)
          .limit(1)
          .as('create_tx_data')
      )
      .select(this.knex(gasSubquery).select('total_gas_used').as('total_gas_used'))
      .leftJoin('state_transitions', 'state_transitions.hash', 'tx_hash')
      .leftJoin('blocks', 'blocks.hash', 'state_transitions.block_hash')
      .orderBy('subquery.id', 'desc')
      .limit(1)
      .from('subquery')

    const [row] = rows

    if (!row) {
      return null
    }

    const aliasDocument = await getAliasDocumentForIdentifier(row.document_owner.trim(), this.sdk)

    const aliases = []

    if (aliasDocument) {
      aliases.push(getAliasFromDocument(aliasDocument))
    }

    let transitions = []

    if (row.create_tx_data) {
      const decodedTransitions = await decodeStateTransition(row.create_tx_data)

      transitions = decodedTransitions.transitions ?? []
    }

    const [transitionWithEntropy] = transitions?.filter(transition => transition.id === row.identifier)

    const document = Document.fromRow({
      ...row,
      data: !row.deleted ? row.data : undefined,
      transition_type: BatchEnum.fromDocumentAction(row.transition_type),
      owner: {
        identifier: row.document_owner?.trim(),
        aliases: aliases ?? []
      }
    })

    return {
      ...Document.fromObject({
        ...document,
        entropy: transitionWithEntropy?.entropy,
        prefundedVotingBalance: transitionWithEntropy?.prefundedVotingBalance
      })
    }
  }

  getDocumentsByDataContract = async (identifier, typeName, page, limit, order, owner, revisionMin, revisionMax, timestampStart, timestampEnd) => {
    const fromRank = ((page - 1) * limit) + 1
    const toRank = fromRank + limit - 1

    let typeQuery = 'data_contracts.identifier = ?'
    const queryBindings = [identifier]

    if (typeName) {
      typeQuery = typeQuery + ' and document_type_name = ?'
      queryBindings.push(typeName)
    }

    if (owner) {
      typeQuery = typeQuery + ' and documents.owner = ?'
      queryBindings.push(owner)
    }

    const dataSubquery = this.knex('documents')
      .select('documents.data as data', 'documents.identifier as identifier')
      .select(this.knex.raw('rank() over (partition by documents.identifier order by documents.revision desc nulls last) rank'))
      .orderBy('documents.id', 'desc')
      .as('documents_data')

    const filterDataSubquery = this.knex(dataSubquery)
      .select('data', 'identifier')
      .where('documents_data.rank', '1')
      .as('documents_data')

    const subquery = this.knex('documents')
      .select('documents.id as id', 'documents.identifier as identifier', 'documents.owner as document_owner',
        'data_contracts.identifier as data_contract_identifier', 'document_type_name', 'documents.data as document_data',
        'documents.revision as revision', 'documents.state_transition_hash as tx_hash',
        'documents.deleted as deleted', 'documents.is_system as is_system', 'transition_type', 'prefunded_voting_balance', 'price')
      .select(this.knex.raw('rank() over (partition by documents.identifier order by documents.id desc) rank'))
      .leftJoin('data_contracts', 'data_contracts.id', 'documents.data_contract_id')
      .whereRaw(typeQuery, queryBindings)

    const rankOneFiltered = this.knex.with('with_alias', subquery)
      .select('with_alias.id as id', 'with_alias.identifier as identifier', 'document_owner', 'revision', 'data_contract_identifier',
        'tx_hash', 'deleted', 'is_system', 'document_data', 'document_type_name', 'transition_type', 'prefunded_voting_balance',
        'blocks.timestamp as block_timestamp', 'price')
      .from('with_alias')
      .where('rank', '1')
      .leftJoin('state_transitions', 'state_transitions.hash', 'with_alias.tx_hash')
      .leftJoin('blocks', 'blocks.hash', 'state_transitions.block_hash')
      .modify(qb => {
        if (revisionMin != null) qb.andWhere('revision', '>=', revisionMin)
        if (revisionMax != null) qb.andWhere('revision', '<=', revisionMax)
        if (timestampStart) qb.andWhere('blocks.timestamp', '>=', timestampStart)
        if (timestampEnd) qb.andWhere('blocks.timestamp', '<=', timestampEnd)
      })
      .as('rank_one_filtered')

    const filteredDocuments = this.knex(rankOneFiltered)
      .select('id', 'identifier', 'document_owner', 'revision', 'data_contract_identifier',
        'tx_hash', 'deleted', 'is_system', 'document_data', 'document_type_name', 'transition_type',
        'prefunded_voting_balance', 'block_timestamp', 'price')
      .select(this.knex.raw('count(*) over () as total_count'))
      .select(this.knex.raw(`rank() over (order by id ${order}) row_number`))
      .as('documents')

    const rows = await this.knex(filteredDocuments)
      .select('documents.id as id', 'documents.identifier as identifier', 'document_owner', 'row_number', 'revision', 'data_contract_identifier',
        'tx_hash', 'deleted', 'document_data', 'total_count', 'is_system', 'block_timestamp as timestamp', 'prefunded_voting_balance',
        'document_type_name', 'transition_type', 'price')
      .whereBetween('row_number', [fromRank, toRank])
      .leftJoin(filterDataSubquery, 'documents.identifier', '=', 'documents_data.identifier')
      .orderBy('id', order)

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
        data: row.document_data,
        transition_type: BatchEnum.fromDocumentAction(row.transition_type),
        owner: {
          identifier: row.document_owner?.trim(),
          aliases: aliases ?? []
        }
      })
    }))

    return new PaginatedResultSet(resultSet, page, limit, totalCount)
  }

  getMarketplaceNames = async (page, limit, order) => {
    const fromRank = (page - 1) * limit
    const dataContract = await this.knex('data_contracts')
      .select('id')
      .where('identifier', DPNS_CONTRACT)
      .first()

    if (!dataContract) {
      return new PaginatedResultSet([], page, limit, 0)
    }

    const marketplace = this.knex('documents')
      .select(
        'documents.id as id',
        'documents.identifier as identifier',
        'documents.owner as owner',
        'documents.price as price',
        'documents.state_transition_hash as tx_hash'
      )
      .where('documents.data_contract_id', dataContract.id)
      .andWhere('documents.document_type_name', 'domain')
      .andWhere('documents.transition_type', DocumentActionEnum.UpdatePrice)
      .whereNotNull('documents.price')
      .whereNotExists(function () {
        this.select(1)
          .from('documents as newer')
          .whereRaw('newer.identifier = documents.identifier')
          .andWhereRaw('newer.id > documents.id')
      })

    const rows = await this.knex
      .with('marketplace', marketplace)
      .select(
        'id', 'identifier', 'owner', 'price', 'tx_hash',
        this.knex('marketplace').count('*').as('total_count'),
        this.knex('state_transitions')
          .select('blocks.timestamp')
          .leftJoin('blocks', 'blocks.hash', 'state_transitions.block_hash')
          .whereRaw('state_transitions.hash = marketplace.tx_hash')
          .limit(1)
          .as('block_timestamp'),
        this.knex('documents as data_doc')
          .select('data')
          .whereRaw('data_doc.identifier = marketplace.identifier')
          .whereNotNull('data')
          .orderBy('data_doc.id', 'desc')
          .limit(1)
          .as('data')
      )
      .orderBy('price', order)
      .orderBy('id', order)
      .offset(fromRank)
      .limit(limit)
      .from('marketplace')

    const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0

    const owners = rows.map(row => row.owner.trim())

    const aliasDocuments = await getAliasDocumentForIdentifiers(owners, this.sdk)

    const resultSet = await Promise.all(rows.map(async (row) => {
      const aliasDocument = aliasDocuments[row.owner.trim()]

      const aliases = []

      if (aliasDocument) {
        aliases.push(getAliasFromDocument(aliasDocument))
      }

      const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data

      return MarketplaceName.fromRow({
        ...row,
        data_contract_identifier: DPNS_CONTRACT,
        data,
        owner: {
          identifier: row.owner?.trim(),
          aliases: aliases ?? []
        }
      })
    }))

    return new PaginatedResultSet(resultSet, page, limit, totalCount)
  }

  getDocumentRevisions = async (identifier, page, limit, order) => {
    const fromRank = ((page - 1) * limit)

    const subquery = this.knex('documents')
      .select(
        'documents.id as id', 'revision', 'transition_type', 'gas_used', 'timestamp', 'identifier',
        'state_transitions.owner as owner', 'state_transitions.hash as hash', 'documents.data as data', 'state_transitions.data as tx_data')
      .where('documents.identifier', '=', identifier)
      .leftJoin('state_transitions', 'state_transition_hash', 'state_transitions.hash')
      .leftJoin('blocks', 'state_transitions.block_hash', 'blocks.hash')
      .as('subquery')

    const rows = await this.knex(subquery)
      .select('revision', 'gas_used', 'subquery.owner', 'hash as tx_hash', 'timestamp',
        'transition_type', 'data', 'identifier', 'tx_data')
      .select(this.knex(subquery).count('*').as('total_count'))
      .offset(fromRank)
      .limit(limit)
      .orderBy('id', order)

    const [row] = rows

    const totalCount = row?.total_count

    const owners = rows.map(row => row.owner.trim())

    const aliasDocuments = await getAliasDocumentForIdentifiers(owners, this.sdk)

    const resultSet = await Promise.all(rows.map(async (row) => {
      const aliasDocument = aliasDocuments[row.owner.trim()]

      const aliases = []

      if (aliasDocument) {
        aliases.push(getAliasFromDocument(aliasDocument))
      }

      let transitions = []

      if (row.tx_data) {
        const decodedTransitions = await decodeStateTransition(row.tx_data)

        transitions = decodedTransitions.transitions ?? []
      }

      const [transitionWithEntropy] = transitions?.filter(transition => transition.id === row.identifier && transition.revision === row.revision?.toString())

      const document = Document.fromRow({
        ...row,
        transition_type: BatchEnum.fromDocumentAction(row.transition_type),
        owner: {
          identifier: row.owner?.trim(),
          aliases: aliases ?? []
        }
      })

      return Document.fromObject({
        ...document,
        entropy: transitionWithEntropy?.entropy,
        prefundedVotingBalance: transitionWithEntropy?.prefundedVotingBalance,
        identityContractNonce: transitionWithEntropy?.identityContractNonce
      })
    }))

    return new PaginatedResultSet(resultSet, page, limit, Number(totalCount))
  }
}
