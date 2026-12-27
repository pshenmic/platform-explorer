const { describe, it, before, after, beforeEach, mock } = require('node:test')
const assert = require('node:assert').strict
const supertest = require('supertest')
const cbor = require('cbor')
const server = require('../../src/server')
const { getKnex } = require('../../src/utils')
const fixtures = require('../utils/fixtures')
const mockDocumentsQuery = require('../utils/mockDocumentsQuery')
const StateTransitionEnum = require('../../src/enums/StateTransitionEnum')
const TokenTransitionsEnum = require('../../src/enums/TokenTransitionsEnum')
const DocumentActionEnum = require('../../src/enums/DocumentActionEnum')
const tenderdashRpc = require('../../src/tenderdashRpc')
const { ContestedResourcesController } = require('dash-platform-sdk/src/contestedResources')
const { IdentitiesController } = require('dash-platform-sdk/src/identities')
const { DocumentsController } = require('dash-platform-sdk/src/documents')
const { DataContractsController } = require('dash-platform-sdk/src/dataContracts')
const { IdentifierWASM, IdentityWASM } = require('pshenmic-dpp')

describe('Identities routes', () => {
  let app
  let client
  let knex

  let identity
  let alias
  let block
  let dataContract
  let dataContractTransaction
  let dataContracts
  let document
  let documents
  let transfer
  let transferTx
  let transfers
  let transaction
  let transactions
  let mockIdentity

  let dataContractSchema

  before(async () => {
    dataContractSchema = {
      withdrawal: {
        type: 'object',
        indices: [
          {
            name: 'identityStatus',
            unique: false,
            properties: [
              {
                $ownerId: 'asc'
              },
              {
                status: 'asc'
              },
              {
                $createdAt: 'asc'
              }
            ]
          },
          {
            name: 'identityRecent',
            unique: false,
            properties: [
              {
                $ownerId: 'asc'
              },
              {
                $updatedAt: 'asc'
              },
              {
                status: 'asc'
              }
            ]
          },
          {
            name: 'pooling',
            unique: false,
            properties: [
              {
                status: 'asc'
              },
              {
                pooling: 'asc'
              },
              {
                coreFeePerByte: 'asc'
              },
              {
                $updatedAt: 'asc'
              }
            ]
          },
          {
            name: 'transaction',
            unique: false,
            properties: [
              {
                status: 'asc'
              },
              {
                transactionIndex: 'asc'
              }
            ]
          }
        ],
        required: [
          '$createdAt',
          '$updatedAt',
          'amount',
          'coreFeePerByte',
          'pooling',
          'outputScript',
          'status'
        ],
        properties: {
          amount: {
            type: 'integer',
            minimum: 1000,
            position: 2,
            description: 'The amount to be withdrawn'
          },
          status: {
            enum: [
              0,
              1,
              2,
              3,
              4
            ],
            type: 'integer',
            position: 6,
            description: '0 - Pending, 1 - Signed, 2 - Broadcasted, 3 - Complete, 4 - Expired'
          },
          pooling: {
            enum: [
              0,
              1,
              2
            ],
            type: 'integer',
            position: 4,
            description: 'This indicated the level at which Platform should try to pool this transaction'
          },
          outputScript: {
            type: 'array',
            maxItems: 25,
            minItems: 23,
            position: 5,
            byteArray: true
          },
          coreFeePerByte: {
            type: 'integer',
            maximum: 4294967295,
            minimum: 1,
            position: 3,
            description: 'This is the fee that you are willing to spend for this transaction in Duffs/Byte'
          },
          transactionIndex: {
            type: 'integer',
            minimum: 1,
            position: 0,
            description: 'Sequential index of asset unlock (withdrawal) transaction. Populated when a withdrawal pooled into withdrawal transaction'
          },
          transactionSignHeight: {
            type: 'integer',
            minimum: 1,
            position: 1,
            description: 'The Core height on which transaction was signed'
          }
        },
        description: 'Withdrawal document to track underlying withdrawal transactions. Withdrawals should be created with IdentityWithdrawalTransition',
        additionalProperties: false,
        creationRestrictionMode: 2
      }
    }

    mockIdentity = new IdentityWASM('5DbLwAxGBzUzo81VewMUwn4b5P4bpv9FNFybi25XB5Bk')

    mockIdentity.revision = 123n

    mock.method(IdentitiesController.prototype, 'getIdentityBalance', async () => 0n)
    mock.method(IdentitiesController.prototype, 'getIdentityNonce', async () => 0n)
    mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)

    mock.method(IdentitiesController.prototype, 'getIdentityPublicKeys', async () => null)

    mock.method(DataContractsController.prototype, 'getDataContractByIdentifier', async () => ({}))
    mock.method(ContestedResourcesController.prototype, 'getContestedResourceVoteState', async () => null)

    mock.method(tenderdashRpc, 'getBlockByHeight', async () => ({
      block: {
        header: {
          time: new Date(0).toISOString()
        }
      }
    }))

    app = await server.start()
    client = supertest(app.server)
    knex = getKnex()
  })

  beforeEach(async () => {
    await fixtures.cleanup(knex)
  })

  after(async () => {
    await server.stop()
    await knex.destroy()
  })

  describe('getIdentityByIdentifier()', async () => {
    it('should return identity by identifier', async () => {
      const block = await fixtures.block(knex, { timestamp: new Date(0) })
      const owner = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const transaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: StateTransitionEnum.IDENTITY_CREATE,
        owner: owner.identifier,
        data: ''
      })
      const identity = await fixtures.identity(knex, {
        block_hash: block.hash,
        block_height: block.height,
        state_transition_hash: transaction.hash
      })
      const alias = await fixtures.identity_alias(knex,
        {
          alias: 'test.dash',
          identity,
          state_transition_hash: transaction.hash
        }
      )

      const { body } = await client.get(`/identity/${identity.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedIdentity = {
        identifier: identity.identifier,
        owner: identity.identifier,
        revision: String(mockIdentity.revision),
        nonce: '0',
        balance: '0',
        timestamp: block.timestamp.toISOString(),
        txHash: identity.txHash,
        totalTxs: 0,
        totalTransfers: 0,
        totalDocuments: 0,
        totalDataContracts: 0,
        isSystem: false,
        type: 'regular',
        aliases: [{
          alias: alias.alias,
          contested: false,
          status: 'ok',
          timestamp: '1970-01-01T00:00:00.000Z',
          txHash: alias.state_transition_hash,
          deleted: false,
          tombstoned: false
        }],
        totalGasSpent: 0,
        averageGasSpent: 0,
        totalTopUpsAmount: 0,
        totalWithdrawalsAmount: 0,
        lastWithdrawalHash: null,
        lastWithdrawalTimestamp: null,
        totalTopUps: 0,
        totalWithdrawals: 0,
        publicKeys: [],
        fundingCoreTx: null
      }

      assert.deepEqual(body, expectedIdentity)
    })

    it('should return identity when contested vote state is not found', async (t) => {
      const block = await fixtures.block(knex, { timestamp: new Date(0) })
      const owner = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const transaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: StateTransitionEnum.IDENTITY_CREATE,
        owner: owner.identifier,
        data: ''
      })
      const identity = await fixtures.identity(knex, {
        block_hash: block.hash,
        block_height: block.height,
        state_transition_hash: transaction.hash
      })
      const alias = await fixtures.identity_alias(knex,
        {
          alias: 'test.dash',
          identity,
          state_transition_hash: transaction.hash
        }
      )

      t.mock.method(ContestedResourcesController.prototype, 'getContestedResourceVoteState', async () => {
        throw new Error('Vote state not found')
      })

      const { body } = await client.get(`/identity/${identity.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.deepEqual(body.aliases, [{
        alias: alias.alias,
        contested: true,
        status: 'unknown',
        timestamp: '1970-01-01T00:00:00.000Z',
        txHash: alias.state_transition_hash,
        deleted: false,
        tombstoned: false
      }])
    })

    it('should return ok for a contested name transferred or purchased after the vote', async (t) => {
      const block = await fixtures.block(knex, { timestamp: new Date(0) })
      const owner = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const transaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: StateTransitionEnum.IDENTITY_CREATE,
        owner: owner.identifier,
        data: ''
      })
      const identity = await fixtures.identity(knex, {
        block_hash: block.hash,
        block_height: block.height,
        state_transition_hash: transaction.hash
      })
      const alias = await fixtures.identity_alias(knex,
        {
          alias: 'test.dash',
          identity,
          state_transition_hash: transaction.hash
        }
      )

      t.mock.method(ContestedResourcesController.prototype, 'getContestedResourceVoteState', async () => ({
        contenders: [],
        finishedVoteInfo: {
          wonByIdentityId: new IdentifierWASM('BjixEUbqeUZK7BRdqtLgjzwFBovx4BRwS2iwhMriiYqp')
        }
      }))

      t.mock.method(DocumentsController.prototype, 'query', async () => [{
        ownerId: new IdentifierWASM(identity.identifier)
      }])

      const { body } = await client.get(`/identity/${identity.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.deepEqual(body.aliases, [{
        alias: alias.alias,
        contested: true,
        status: 'ok',
        timestamp: '1970-01-01T00:00:00.000Z',
        txHash: alias.state_transition_hash,
        deleted: false,
        tombstoned: false
      }])
    })

    it('should return deleted alias with its flags without querying the platform', async (t) => {
      const block = await fixtures.block(knex, { timestamp: new Date(0) })
      const transaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: StateTransitionEnum.IDENTITY_CREATE,
        owner: 'D1111QnZXVpMW9yg4X6MjuWzSZ5Nui8TmCLUDY18FBtq',
        data: ''
      })
      const identity = await fixtures.identity(knex, {
        block_hash: block.hash,
        block_height: block.height,
        state_transition_hash: transaction.hash
      })

      await fixtures.identity_alias(knex, {
        alias: 'deleted.dash',
        identity,
        state_transition_hash: transaction.hash,
        deleted: true
      })

      t.mock.method(ContestedResourcesController.prototype, 'getContestedResourceVoteState', async () => {
        throw new Error('deleted aliases must not query the platform')
      })

      const { body } = await client.get(`/identity/${identity.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.deepEqual(body.aliases, [{
        alias: 'deleted.dash',
        contested: false,
        status: 'deleted',
        timestamp: '1970-01-01T00:00:00.000Z',
        txHash: transaction.hash,
        deleted: true,
        tombstoned: false
      }])
    })

    it('should return tombstoned alias with its flags without querying the platform', async (t) => {
      const block = await fixtures.block(knex, { timestamp: new Date(0) })
      const transaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: StateTransitionEnum.IDENTITY_CREATE,
        owner: 'D1111QnZXVpMW9yg4X6MjuWzSZ5Nui8TmCLUDY18FBtq',
        data: ''
      })
      const identity = await fixtures.identity(knex, {
        block_hash: block.hash,
        block_height: block.height,
        state_transition_hash: transaction.hash
      })

      await fixtures.identity_alias(knex, {
        alias: 'tombstoned.dash',
        identity,
        state_transition_hash: transaction.hash,
        tombstoned: true
      })

      t.mock.method(ContestedResourcesController.prototype, 'getContestedResourceVoteState', async () => {
        throw new Error('tombstoned aliases must not query the platform')
      })

      const { body } = await client.get(`/identity/${identity.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.deepEqual(body.aliases, [{
        alias: 'tombstoned.dash',
        contested: false,
        status: 'tombstoned',
        timestamp: '1970-01-01T00:00:00.000Z',
        txHash: transaction.hash,
        deleted: false,
        tombstoned: true
      }])
    })

    it('should return masternode identity that has no row in identities table', async () => {
      const block = await fixtures.block(knex, { timestamp: new Date(0) })

      // masternode voting identities are never indexed, they are only ever visible
      // through the masternode vote state transitions they own
      const voterIdentifier = 'e73ZaW2airbBZ7saALtPDJEjpWHGn3Fx4FjzDf5Fwvz'

      await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: StateTransitionEnum.MASTERNODE_VOTE,
        owner: voterIdentifier,
        gas_used: 10000000,
        data: ''
      })

      const { body } = await client.get(`/identity/${voterIdentifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.identifier, voterIdentifier)
      assert.equal(body.owner, voterIdentifier)
      assert.equal(body.isSystem, false)
      assert.equal(body.txHash, null)
      assert.equal(body.timestamp, null)
      assert.equal(body.totalTxs, 1)
      assert.equal(body.totalGasSpent, 10000000)
      assert.equal(body.revision, String(mockIdentity.revision))
      assert.equal(body.balance, '0')
      assert.equal(body.nonce, '0')
    })

    it('should return 404 when identity not found', async () => {
      await client.get('/identity/Cxo56ta5EMrWok8yp2Gpzm8cjBoa3mGYKZaAp9yqD3gW')
        .expect(404)
        .expect('Content-Type', 'application/json; charset=utf-8')
    })
  })

  describe('getIdentityWithdrawalByIdentifier()', async () => {
    it('should return default set of Withdrawals from state_transitions table', async () => {
      block = await fixtures.block(knex)
      const identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      dataContract = await fixtures.dataContract(knex, {
        owner: identity.identifier,
        schema: dataContractSchema,
        identifier: '4fJLR2GYTPFdomuTVvNy3VRrvWgvkKPzqehEBpNf2nk6'
      })

      transactions = []

      for (let i = 0; i < 10; i++) {
        // withdrawals are matched to their state transition by block timestamp, so the blocks
        // need distinct ones. Left to default they land in the same millisecond and two
        // withdrawals resolve to the same transition. The height is left alone, the expected
        // set below orders on it
        block = await fixtures.block(knex, { timestamp: new Date(i * 1000) })

        const transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          type: StateTransitionEnum.IDENTITY_CREDIT_WITHDRAWAL,
          owner: identity.owner,
          data: 'BQFh0z9HiTN5e+TeiDU8fC2EPCExD20A9u/zFCSnVu59+/0AAAB0alKIAAEAAAEAAUEf89R9GPHIX5QLD/HKJ1xjd86KrnTsfAOxPMxBNDO8cJkAT5yUhcl/sGbQYoHSuNVIZcVVTVnSsYMXIyimihp3Vw=='
        })

        transactions.push({ transaction, block })
      }

      const withdrawals = transactions.sort((a, b) => b.block.height - a.block.height).map(transaction => ({
        createdAt: transaction.block.timestamp.getTime(),
        hash: null,
        id: {
          base58: () => transaction.transaction.hash
        },
        ownerId: {
          base58: () => transaction.transaction.owner
        },
        properties: {
          status: 0,
          amount: 12345678,
          transactionIndex: 7,
          transactionSignHeight: 1234
        },
        getCreatedAt: () => transaction.block.timestamp,
        getId: () => transaction.transaction.hash,
        getOwnerId: () => transaction.transaction.owner,
        getData: () => ({ status: 0, amount: 12345678 })
      }))

      mock.method(DocumentsController.prototype, 'query', async () => withdrawals)

      const { body } = await client.get(`/identity/${identity.identifier}/withdrawals`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.deepEqual(body.resultSet, withdrawals.map(withdrawal => ({
        hash: withdrawal.id.base58(),
        document: withdrawal.id.base58(),
        sender: withdrawal.ownerId.base58(),
        status: 'QUEUED',
        timestamp: new Date(withdrawal.createdAt).toISOString(),
        amount: withdrawal.properties.amount,
        withdrawalAddress: null,
        transactionIndex: withdrawal.properties.transactionIndex,
        transactionSignHeight: withdrawal.properties.transactionSignHeight
      })))
    })

    it('should return 404 when identity not exist', async () => {
      mock.method(DocumentsController.prototype, 'query', async () => [])
      const { body } = await client.get('/identity/D1111QnZXVpMW9yg4X6MjuWzSZ5Nui8TmCLUDY18FBtq/withdrawals')
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.deepEqual(body.resultSet, [])
    })
  })

  describe('getIdentityByDPNS()', async () => {
    it('should return identity by dpns', async () => {
      const block = await fixtures.block(knex)
      const identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      const alias = await fixtures.identity_alias(knex, {
        alias: 'test-name.1.dash',
        identity,
        state_transition_hash: identity.transaction.hash
      })

      const { body } = await client.get('/dpns/identity?dpns=test-name.1.dash')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedIdentity = {
        identifier: identity.identifier,
        alias: alias.alias,
        status: {
          alias: alias.alias,
          contested: false,
          status: 'ok',
          timestamp: block.timestamp.toISOString(),
          txHash: alias.state_transition_hash,
          deleted: false,
          tombstoned: false
        }
      }

      assert.deepEqual(body, [expectedIdentity])
    })

    it('should return identity by dpns with any case', async () => {
      const block = await fixtures.block(knex)
      const identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      const alias = await fixtures.identity_alias(knex, {
        alias: 'test-name.2.dash',
        identity,
        state_transition_hash: identity.transaction.hash
      })

      const { body } = await client.get('/dpns/identity?dpns=TeSt-NaME.2.DAsH')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedIdentity = {
        identifier: identity.identifier,
        alias: alias.alias,
        status: {
          alias: alias.alias,
          contested: false,
          status: 'ok',
          timestamp: block.timestamp.toISOString(),
          txHash: alias.state_transition_hash,
          deleted: false,
          tombstoned: false
        }
      }

      assert.deepEqual(body, [expectedIdentity])
    })

    it('should not return a deleted name', async () => {
      const block = await fixtures.block(knex)
      const identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      await fixtures.identity_alias(knex, {
        alias: 'deleted-name.dash',
        identity,
        state_transition_hash: identity.transaction.hash,
        deleted: true
      })

      await client.get('/dpns/identity?dpns=deleted-name.dash')
        .expect(404)
        .expect('Content-Type', 'application/json; charset=utf-8')
    })

    it('should not return a tombstoned name', async () => {
      const block = await fixtures.block(knex)
      const identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      await fixtures.identity_alias(knex, {
        alias: 'tombstoned-name.dash',
        identity,
        state_transition_hash: identity.transaction.hash,
        tombstoned: true
      })

      await client.get('/dpns/identity?dpns=tombstoned-name.dash')
        .expect(404)
        .expect('Content-Type', 'application/json; charset=utf-8')
    })

    it('should return 404 when identity not found', async () => {
      await client.get('/dpns/identity?dpns=bad-name')
        .expect(404)
        .expect('Content-Type', 'application/json; charset=utf-8')
    })
  })

  describe('getIdentities()', async () => {
    before(() => {
      mock.method(DocumentsController.prototype, 'query', mockDocumentsQuery({
        properties: {
          label: 'test',
          parentDomainName: 'test',
          normalizedLabel: 'test'
        },
        id: new IdentifierWASM('Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7'),
        createdAt: 0
      }))
    })

    it('should return default set of identities', async () => {
      const identities = []

      for (let i = 0; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        identities.push({ identity, block })
      }

      const { body } = await client.get('/identities')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, identities.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedIdentities = identities.slice(0, 10).map((_identity) => ({
        identifier: _identity.identity.identifier,
        owner: _identity.identity.identifier,
        revision: String(mockIdentity.revision),
        nonce: null,
        balance: '0',
        timestamp: _identity.block.timestamp.toISOString(),
        txHash: _identity.identity.txHash,
        totalTxs: 1,
        totalTransfers: 0,
        totalDocuments: 0,
        totalDataContracts: 0,
        isSystem: false,
        type: 'regular',
        aliases: [
          {
            alias: 'test.test',
            status: 'ok',
            contested: true,
            documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
            deleted: false,
            tombstoned: false,
            timestamp: '1970-01-01T00:00:00.000Z'
          }
        ],
        totalGasSpent: null,
        averageGasSpent: null,
        totalTopUpsAmount: null,
        totalWithdrawalsAmount: null,
        lastWithdrawalHash: null,
        publicKeys: [],
        fundingCoreTx: null,
        lastWithdrawalTimestamp: null,
        totalTopUps: null,
        totalWithdrawals: null
      }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })
    it('should return default set of identities desc', async () => {
      const identities = []
      const aliases = []

      for (let i = 0; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        alias = await fixtures.identity_alias(knex, {
          alias: `#test1$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        identities.push({ identity, block })
        aliases.push(alias)
      }

      const { body } = await client.get('/identities?order=desc')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, identities.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedIdentities = identities
        .sort((a, b) => b.identity.id - a.identity.id)
        .slice(0, 10).map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: '0',
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: 1,
          totalTransfers: 0,
          totalDocuments: 0,
          totalDataContracts: 0,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should allow walk through pages', async () => {
      const identities = []
      const aliases = []

      for (let i = 0; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        alias = await fixtures.identity_alias(knex, {
          alias: `#test2$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        identities.push({ identity, block })
        aliases.push(alias)
      }

      const { body } = await client.get('/identities?page=2')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, identities.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 10)

      const expectedIdentities = identities
        .sort((a, b) => a.identity.id - b.identity.id)
        .slice(10, 20).map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: '0',
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: 1,
          totalTransfers: 0,
          totalDocuments: 0,
          totalDataContracts: 0,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should allow walk through pages desc', async () => {
      const identities = []
      const aliases = []

      for (let i = 0; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        alias = await fixtures.identity_alias(knex, {
          alias: `#test3$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        identities.push({ identity, block })
        aliases.push(alias)
      }

      const { body } = await client.get('/identities?page=2&limit=5&order=desc')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 5)
      assert.equal(body.pagination.total, identities.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 5)

      const expectedIdentities = identities
        .sort((a, b) => b.identity.id - a.identity.id)
        .slice(5, 10)
        .map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: '0',
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: 1,
          totalTransfers: 0,
          totalDocuments: 0,
          totalDataContracts: 0,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should allow walk through pages desc and filter by balance', async () => {
      const identities = []
      const aliases = []

      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async (identifier) => {
        const identityWASM = new IdentityWASM(identifier)

        identityWASM.revision = mockIdentity.revision
        identityWASM.balance = BigInt(identities.find(({ identity }) => identity.identifier === identifier)?.balance ?? 0)

        return identityWASM
      })

      for (let i = 0; i < 100; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        for (let t = 0; t < (i - i % 4) / 4; t++) {
          await fixtures.transfer(knex, {
            amount: 10000,
            recipient: identity.identifier,
            state_transition_hash: identity.transaction.hash
          })
        }
        alias = await fixtures.identity_alias(knex, {
          alias: `#test3$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        identities.push({ identity, block, balance: (i - i % 4) / 4 * 10000 })
        aliases.push(alias)
      }

      const { body } = await client.get('/identities?page=2&limit=5&order=desc&balance_min=120000&balance_max=150000')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 5)
      assert.equal(body.pagination.total, 16)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 5)

      const expectedIdentities = identities
        .filter(({ balance }) => balance >= 120000 && balance <= 150000)
        .sort((a, b) => b.identity.id - a.identity.id)
        .slice(5, 10)
        .map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: String(_identity.balance),
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: 1,
          totalTransfers: _identity.balance / 10000,
          totalDocuments: 0,
          totalDataContracts: 0,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should allow walk through pages desc and filter by balance and tx count', async () => {
      const identities = []
      const aliases = []

      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async (identifier) => {
        const identityWASM = new IdentityWASM(identifier)

        identityWASM.revision = mockIdentity.revision
        identityWASM.balance = BigInt(identities.find(({ identity }) => identity.identifier === identifier)?.balance ?? 0)

        return identityWASM
      })

      for (let i = 0; i < 100; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        for (let t = 0; t < (i - i % 4) / 4; t++) {
          const st = await fixtures.transaction(knex, {
            block_hash: block.hash,
            block_height: block.height,
            type: 0,
            owner: identity.identifier
          })
          await fixtures.transfer(knex, { amount: 10000, recipient: identity.identifier, state_transition_hash: st.hash })
        }
        alias = await fixtures.identity_alias(knex, {
          alias: `#test3$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        identities.push({ identity, block, balance: (i - i % 4) / 4 * 10000 })
        aliases.push(alias)
      }

      const { body } = await client.get('/identities?page=2&limit=5&order=desc&balance_min=120000&balance_max=150000&tx_count_min=12&tx_count_max=14')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 3)
      assert.equal(body.pagination.total, 8)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 5)

      const expectedIdentities = identities
        .filter(({ balance }) => balance >= 120000 && balance <= 150000)
        .filter(({ balance }) => balance / 10000 + 1 <= 14 && balance / 10000 + 1 >= 12)
        .sort((a, b) => b.identity.id - a.identity.id)
        .slice(5, 10)
        .map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: String(_identity.balance),
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: _identity.balance / 10000 + 1,
          totalTransfers: _identity.balance / 10000,
          totalDocuments: 0,
          totalDataContracts: 0,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should allow walk through pages desc and filter by balance, tx count, document count and data contract count', async () => {
      const identities = []
      const aliases = []

      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async (identifier) => {
        const identityWASM = new IdentityWASM(identifier)

        identityWASM.revision = mockIdentity.revision
        identityWASM.balance = BigInt(identities.find(({ identity }) => identity.identifier === identifier)?.balance ?? 0)

        return identityWASM
      })

      for (let i = 0; i < 100; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        for (let t = 0; t < (i - i % 4) / 4; t++) {
          const st = await fixtures.transaction(knex, {
            block_hash: block.hash,
            block_height: block.height,
            type: 0,
            owner: identity.identifier
          })
          const contract = await fixtures.dataContract(knex, {
            owner: identity.identifier,
            state_transition_hash: st.hash,
            version: 1
          })
          await fixtures.document(knex, {
            owner: identity.identifier,
            data_contract_id: contract.id
          })
          await fixtures.transfer(knex, { amount: 10000, recipient: identity.identifier, state_transition_hash: st.hash })
        }
        alias = await fixtures.identity_alias(knex, {
          alias: `#test3$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        identities.push({ identity, block, balance: (i - i % 4) / 4 * 10000 })
        aliases.push(alias)
      }

      const { body } = await client.get('/identities?page=2&limit=5&order=desc&balance_min=120000&balance_max=200000&tx_count_min=12&tx_count_max=20&documents_count_min=10&documents_count_max=15&data_contracts_min=12&data_contracts_max=15')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 5)
      assert.equal(body.pagination.total, 16)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 5)

      const expectedIdentities = identities
        .filter(({ balance }) => balance >= 120000 && balance <= 150000)
        .filter(({ balance }) => balance / 10000 + 1 <= 20 && balance / 10000 + 1 >= 12)
        .filter(({ balance }) => balance / 10000 >= 12 && balance / 10000 <= 15)
        .sort((a, b) => b.identity.id - a.identity.id)
        .slice(5, 10)
        .map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: String(_identity.balance),
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: _identity.balance / 10000 + 1,
          totalTransfers: _identity.balance / 10000,
          totalDocuments: _identity.balance / 10000,
          totalDataContracts: _identity.balance / 10000,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should allow sort by tx count', async () => {
      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)
      const identities = []
      const aliases = []

      for (let i = 0; i < 30; i++) {
        const transactions = []

        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

        for (let j = 0; j < Math.floor(Math.random() * 50); j++) {
          const tx = await fixtures.transaction(knex, {
            block_hash: block.hash,
            block_height: block.height,
            type: StateTransitionEnum.BATCH,
            owner: identity.identifier
          })

          transactions.push(tx)
        }

        identity.transactions = transactions

        identities.push({ identity, block })
        alias = await fixtures.identity_alias(knex, {
          alias: `#test3$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        aliases.push(alias)
      }

      const { body } = await client.get('/identities?order_by=tx_count&order=desc')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, identities.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedIdentities = identities
        .sort((a, b) => b.identity.transactions.length - a.identity.transactions.length || b.identity.id - a.identity.id)
        .slice(0, 10)
        .map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: '0',
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: _identity.identity.transactions.length + 1,
          totalTransfers: 0,
          totalDocuments: 0,
          totalDataContracts: 0,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should allow sort by balance', async () => {
      mock.method(DocumentsController.prototype, 'query', mockDocumentsQuery({
        properties: {
          label: 'test',
          parentDomainName: 'test',
          normalizedLabel: 'test'
        },
        id: new IdentifierWASM('Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7'),
        createdAt: 0
      }))

      const identities = []
      const aliases = []

      for (let i = 0; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        transferTx = await fixtures.transaction(knex, {
          block_height: block.height,
          block_hash: block.hash,
          type: StateTransitionEnum.IDENTITY_TOP_UP,
          owner: identity.identifier
        })
        transfer = await fixtures.transfer(knex, {
          amount: Math.floor(25 * (i + 1)),
          recipient: identity.identifier,
          state_transition_hash: transferTx.hash
        })

        identity.balance = transfer.amount

        identities.push({ identity, block, transfer })
        alias = await fixtures.identity_alias(knex, {
          alias: `#test3$${i}`,
          identity,
          state_transition_hash: identity.transaction.hash
        })
        aliases.push(alias)
      }

      mock.reset()

      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async (identifier) => {
        const { identity } = identities.find(({ identity }) => identity.identifier === identifier)

        const identityWASM = new IdentityWASM(identifier)

        identityWASM.revision = mockIdentity.revision
        identityWASM.balance = BigInt(identity.balance)

        return identityWASM
      })
      mock.method(tenderdashRpc, 'getBlockByHeight', async () => ({
        block: {
          header: {
            time: new Date(0).toISOString()
          }
        }
      }))

      const { body } = await client.get('/identities?order_by=balance&order=desc')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, identities.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedIdentities = identities
        .sort((a, b) => b.identity.balance - a.identity.balance)
        .slice(0, 10)
        .map((_identity) => ({
          identifier: _identity.identity.identifier,
          owner: _identity.identity.identifier,
          revision: String(mockIdentity.revision),
          nonce: null,
          balance: String(_identity.identity.balance),
          timestamp: _identity.block.timestamp.toISOString(),
          txHash: _identity.identity.txHash,
          totalTxs: 2,
          totalTransfers: 1,
          totalDocuments: 0,
          totalDataContracts: 0,
          isSystem: false,
          type: 'regular',
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ],
          totalGasSpent: null,
          averageGasSpent: null,
          totalTopUpsAmount: null,
          totalWithdrawalsAmount: null,
          lastWithdrawalHash: null,
          publicKeys: [],
          fundingCoreTx: null,
          lastWithdrawalTimestamp: null,
          totalTopUps: null,
          totalWithdrawals: null
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should return all identities when identity_type is omitted', async () => {
      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)

      const regular = []
      const masternode = []

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        regular.push(identity.identifier)
      }

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: 100 + i, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        await knex('identities').where('id', identity.id).update({ state_transition_hash: null, state_transition_id: null, type: 'masternode' })
        masternode.push(identity.identifier)
      }

      const { body } = await client.get('/identities')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, regular.length + masternode.length)
    })

    it('should return only regular identities when identity_type=regular', async () => {
      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)

      const regular = []
      const masternode = []

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        regular.push(identity.identifier)
      }

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: 200 + i, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        await knex('identities').where('id', identity.id).update({ state_transition_hash: null, state_transition_id: null, type: 'masternode' })
        masternode.push(identity.identifier)
      }

      const { body } = await client.get('/identities?identity_type=regular')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, regular.length)
      const returnedIdentifiers = body.resultSet.map(r => r.identifier)
      for (const mn of masternode) {
        assert.equal(returnedIdentifiers.includes(mn), false)
      }
    })

    it('should return only masternode identities when identity_type=masternode', async () => {
      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)

      const regular = []
      const masternode = []

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        regular.push(identity.identifier)
      }

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: 300 + i, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        await knex('identities').where('id', identity.id).update({ state_transition_hash: null, state_transition_id: null, type: 'masternode' })
        masternode.push(identity.identifier)
      }

      const { body } = await client.get('/identities?identity_type=masternode')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, masternode.length)
      const returnedIdentifiers = body.resultSet.map(r => r.identifier)
      for (const reg of regular) {
        assert.equal(returnedIdentifiers.includes(reg), false)
      }
    })

    it('should report the type of every identity', async () => {
      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)

      const regular = []
      const masternode = []

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        regular.push(identity.identifier)
      }

      for (let i = 0; i < 5; i++) {
        block = await fixtures.block(knex, { height: 400 + i, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        await knex('identities').where('id', identity.id).update({ state_transition_hash: null, state_transition_id: null, type: 'masternode' })
        masternode.push(identity.identifier)
      }

      const { body } = await client.get('/identities?limit=10')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const types = body.resultSet.reduce((types, identity) => ({ ...types, [identity.identifier]: identity.type }), {})

      for (const identifier of regular) {
        assert.equal(types[identifier], 'regular')
      }

      for (const identifier of masternode) {
        assert.equal(types[identifier], 'masternode')
      }
    })

    it('should filter by the masternode voting and operator types', async () => {
      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)

      const byType = {}

      for (const identityType of ['regular', 'masternode', 'masternode_voting', 'masternode_operator']) {
        block = await fixtures.block(knex, { height: Object.keys(byType).length + 1, timestamp: new Date(0) })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height, type: identityType })
        byType[identityType] = identity.identifier
      }

      for (const [identityType, identifier] of Object.entries(byType)) {
        const { body } = await client.get(`/identities?identity_type=${identityType}`)
          .expect(200)
          .expect('Content-Type', 'application/json; charset=utf-8')

        assert.deepEqual(body.resultSet.map(identity => identity.identifier), [identifier])
        assert.deepEqual(body.resultSet.map(identity => identity.type), [identityType])
      }
    })

    it('should reject an unknown identity type', async () => {
      // the schema rejects the value, the shared error handler reports every
      // validation failure as a 500
      const { body } = await client.get('/identities?identity_type=SOMETHING')
        .expect(500)

      assert.equal(body.error, 'querystring/identity_type must be equal to one of the allowed values')
    })
  })

  describe('getDataContractsByIdentity()', async () => {
    it('should return default set of data contracts by identity', async () => {
      dataContracts = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_height: block.height,
          block_hash: block.hash,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier
        })
        dataContracts.push({ dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/dataContracts`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, dataContracts.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedDataContracts = dataContracts.slice(0, 10).map((_dataContract) => ({
        identifier: _dataContract.dataContract.identifier,
        name: _dataContract.dataContract.name,
        owner: identity.identifier,
        version: 0,
        schema: null,
        txHash: _dataContract.transaction.hash,
        timestamp: _dataContract.block.timestamp.toISOString(),
        isSystem: false,
        documentsCount: 0,
        tokensCount: 0,
        averageGasUsed: null,
        identitiesInteracted: null,
        topIdentity: null,
        totalGasUsed: null,
        groups: null,
        tokens: null,
        keywords: _dataContract.dataContract.keywords ?? [],
        description: _dataContract.dataContract.description ?? null
      }))
      assert.deepEqual(body.resultSet, expectedDataContracts)
    })

    it('should return default set of data contracts by identity desc', async () => {
      dataContracts = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_height: block.height,
          block_hash: block.hash,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier
        })
        dataContracts.push({ dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/dataContracts?order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, dataContracts.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedDataContracts = dataContracts
        .sort((a, b) => b.dataContract.id - a.dataContract.id)
        .slice(0, 10)
        .map((_dataContract) => ({
          identifier: _dataContract.dataContract.identifier,
          name: _dataContract.dataContract.name,
          owner: identity.identifier,
          version: 0,
          schema: null,
          txHash: _dataContract.transaction.hash,
          timestamp: _dataContract.block.timestamp.toISOString(),
          isSystem: false,
          documentsCount: 0,
          tokensCount: 0,
          averageGasUsed: null,
          identitiesInteracted: null,
          topIdentity: null,
          totalGasUsed: null,
          groups: null,
          tokens: null,
          keywords: _dataContract.dataContract.keywords ?? [],
          description: _dataContract.dataContract.description ?? null
        }))
      assert.deepEqual(body.resultSet, expectedDataContracts)
    })

    it('should allow walk through pages', async () => {
      dataContracts = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_height: block.height,
          block_hash: block.hash,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier
        })
        dataContracts.push({ dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/dataContracts?page=2&limit=5`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 5)
      assert.equal(body.pagination.total, dataContracts.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 5)

      const expectedDataContracts = dataContracts
        .sort((a, b) => a.dataContract.id - b.dataContract.id)
        .slice(5, 10)
        .map((_dataContract) => ({
          identifier: _dataContract.dataContract.identifier,
          name: _dataContract.dataContract.name,
          owner: identity.identifier,
          version: 0,
          schema: null,
          txHash: _dataContract.transaction.hash,
          timestamp: _dataContract.block.timestamp.toISOString(),
          isSystem: false,
          documentsCount: 0,
          tokensCount: 0,
          averageGasUsed: null,
          identitiesInteracted: null,
          topIdentity: null,
          totalGasUsed: null,
          tokens: null,
          groups: null,
          keywords: _dataContract.dataContract.keywords ?? [],
          description: _dataContract.dataContract.description ?? null
        }))
      assert.deepEqual(body.resultSet, expectedDataContracts)
    })

    it('should allow walk through pages desc', async () => {
      dataContracts = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_height: block.height,
          block_hash: block.hash,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier
        })
        dataContracts.push({ dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/dataContracts?page=2&limit=5&order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 5)
      assert.equal(body.pagination.total, dataContracts.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 5)

      const expectedDataContracts = dataContracts
        .sort((a, b) => b.dataContract.id - a.dataContract.id)
        .slice(5, 10)
        .map((_dataContract) => ({
          identifier: _dataContract.dataContract.identifier,
          owner: identity.identifier,
          name: _dataContract.dataContract.name,
          version: 0,
          schema: null,
          txHash: _dataContract.transaction.hash,
          timestamp: _dataContract.block.timestamp.toISOString(),
          isSystem: false,
          documentsCount: 0,
          tokensCount: 0,
          averageGasUsed: null,
          identitiesInteracted: null,
          topIdentity: null,
          totalGasUsed: null,
          tokens: null,
          groups: null,
          keywords: _dataContract.dataContract.keywords ?? [],
          description: _dataContract.dataContract.description ?? null
        }))
      assert.deepEqual(body.resultSet, expectedDataContracts)
    })
  })

  describe('getDocumentsByIdentity()', async () => {
    it('should return default set of documents by identity', async () => {
      documents = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        dataContractTransaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: dataContractTransaction.hash,
          owner: identity.identifier
        })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        document = await fixtures.document(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier,
          data_contract_id: dataContract.id
        })
        documents.push({ document, dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/documents`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, documents.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedDocuments = documents.slice(0, 10).map((_document) => ({
        identifier: _document.document.identifier,
        owner: {
          identifier: identity.identifier,
          aliases: [
            {
              alias: 'test.test',
              status: 'ok',
              contested: true,
              documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
              deleted: false,
              tombstoned: false,
              timestamp: '1970-01-01T00:00:00.000Z'
            }
          ]
        },
        dataContractIdentifier: _document.dataContract.identifier,
        revision: 1,
        txHash: _document.transaction.hash,
        deleted: false,
        data: null,
        entropy: null,
        prefundedVotingBalance: null,
        documentTypeName: 'type_name',
        timestamp: _document.block.timestamp.toISOString(),
        system: false,
        transitionType: null,
        identityContractNonce: null,
        gasUsed: null,
        totalGasUsed: null,
        price: null
      }))

      assert.deepEqual(body.resultSet, expectedDocuments)
    })

    it('should return default set of documents by identity dsc', async () => {
      documents = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        dataContractTransaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: dataContractTransaction.hash,
          owner: identity.identifier
        })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        document = await fixtures.document(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier,
          data_contract_id: dataContract.id
        })
        documents.push({ document, dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/documents?order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, documents.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedDocuments = documents
        .sort((a, b) => b.document.id - a.document.id)
        .slice(0, 10)
        .map((_document) => ({
          identifier: _document.document.identifier,
          owner: {
            identifier: identity.identifier,
            aliases: [
              {
                alias: 'test.test',
                status: 'ok',
                contested: true,
                documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
                deleted: false,
                tombstoned: false,
                timestamp: '1970-01-01T00:00:00.000Z'
              }
            ]
          },
          dataContractIdentifier: _document.dataContract.identifier,
          revision: 1,
          txHash: _document.transaction.hash,
          deleted: false,
          data: null,
          entropy: null,
          prefundedVotingBalance: null,
          documentTypeName: 'type_name',
          timestamp: _document.block.timestamp.toISOString(),
          system: false,
          transitionType: null,
          gasUsed: null,
          identityContractNonce: null,
          totalGasUsed: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedDocuments)
    })

    it('should return default set of documents by identity and type_name dsc', async () => {
      documents = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        dataContractTransaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: dataContractTransaction.hash,
          owner: identity.identifier
        })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        document = await fixtures.document(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier,
          data_contract_id: dataContract.id,
          document_type_name: i % 2 === 0 ? 'my_type' : 'non_my_type'
        })
        documents.push({ document, dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/documents?order=desc&document_type_name=my_type`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, documents.length / 2)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedDocuments = documents
        .filter(({ document }) => document.document_type_name === 'my_type')
        .sort((a, b) => b.document.id - a.document.id)
        .slice(0, 10)
        .map((_document) => ({
          identifier: _document.document.identifier,
          owner: {
            identifier: identity.identifier,
            aliases: [
              {
                alias: 'test.test',
                status: 'ok',
                contested: true,
                documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
                deleted: false,
                tombstoned: false,
                timestamp: '1970-01-01T00:00:00.000Z'
              }
            ]
          },
          dataContractIdentifier: _document.dataContract.identifier,
          revision: 1,
          txHash: _document.transaction.hash,
          deleted: false,
          data: null,
          timestamp: _document.block.timestamp.toISOString(),
          system: false,
          transitionType: null,
          documentTypeName: 'my_type',
          prefundedVotingBalance: null,
          entropy: null,
          gasUsed: null,
          identityContractNonce: null,
          totalGasUsed: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedDocuments)
    })

    it('should be able to walk through pages', async () => {
      documents = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        dataContractTransaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: dataContractTransaction.hash,
          owner: identity.identifier
        })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        document = await fixtures.document(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier,
          data_contract_id: dataContract.id
        })
        documents.push({ document, dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/documents?page=2&limit=3`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 3)
      assert.equal(body.pagination.total, documents.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 3)

      const expectedDocuments = documents
        .sort((a, b) => a.document.id - b.document.id)
        .slice(3, 6)
        .map((_document) => ({
          identifier: _document.document.identifier,
          owner: {
            identifier: identity.identifier,
            aliases: [
              {
                alias: 'test.test',
                status: 'ok',
                contested: true,
                documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
                deleted: false,
                tombstoned: false,
                timestamp: '1970-01-01T00:00:00.000Z'
              }
            ]
          },
          dataContractIdentifier: _document.dataContract.identifier,
          revision: 1,
          txHash: _document.transaction.hash,
          deleted: false,
          data: null,
          entropy: null,
          prefundedVotingBalance: null,
          documentTypeName: 'type_name',
          timestamp: _document.block.timestamp.toISOString(),
          system: false,
          transitionType: null,
          gasUsed: null,
          identityContractNonce: null,
          totalGasUsed: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedDocuments)
    })

    it('should be able to walk through pages desc', async () => {
      documents = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        dataContractTransaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: dataContractTransaction.hash,
          owner: identity.identifier
        })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        document = await fixtures.document(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier,
          data_contract_id: dataContract.id
        })
        documents.push({ document, dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/documents?page=2&limit=3&order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 3)
      assert.equal(body.pagination.total, documents.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 3)

      const expectedDocuments = documents
        .sort((a, b) => b.document.id - a.document.id)
        .slice(3, 6)
        .map((_document) => ({
          identifier: _document.document.identifier,
          owner: {
            identifier: identity.identifier,
            aliases: [
              {
                alias: 'test.test',
                status: 'ok',
                contested: true,
                documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
                deleted: false,
                tombstoned: false,
                timestamp: '1970-01-01T00:00:00.000Z'
              }
            ]
          },
          dataContractIdentifier: _document.dataContract.identifier,
          revision: 1,
          txHash: _document.transaction.hash,
          deleted: false,
          data: null,
          entropy: null,
          prefundedVotingBalance: null,
          documentTypeName: 'type_name',
          timestamp: _document.block.timestamp.toISOString(),
          system: false,
          transitionType: null,
          gasUsed: null,
          identityContractNonce: null,
          totalGasUsed: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedDocuments)
    })

    it('should return set of documents by identity filtered by timestamp range', async () => {
      documents = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1, timestamp: new Date(i * 1000) })
        dataContractTransaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: dataContractTransaction.hash,
          owner: identity.identifier
        })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        document = await fixtures.document(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier,
          data_contract_id: dataContract.id
        })
        documents.push({ document, dataContract, transaction, identity, block })
      }

      const timestampStart = new Date(6 * 1000).toISOString()
      const timestampEnd = new Date(15 * 1000).toISOString()

      const { body } = await client.get(`/identity/${identity.identifier}/documents?timestamp_start=${timestampStart}&timestamp_end=${timestampEnd}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedDocuments = documents
        .filter(({ block }) => block.timestamp.getTime() >= new Date(timestampStart).getTime() && block.timestamp.getTime() <= new Date(timestampEnd).getTime())
        .sort((a, b) => a.document.id - b.document.id)
        .slice(0, 10)
        .map((_document) => ({
          identifier: _document.document.identifier,
          owner: {
            identifier: identity.identifier,
            aliases: [
              {
                alias: 'test.test',
                status: 'ok',
                contested: true,
                documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
                deleted: false,
                tombstoned: false,
                timestamp: '1970-01-01T00:00:00.000Z'
              }
            ]
          },
          dataContractIdentifier: _document.dataContract.identifier,
          revision: 1,
          txHash: _document.transaction.hash,
          deleted: false,
          data: null,
          entropy: null,
          prefundedVotingBalance: null,
          documentTypeName: 'type_name',
          timestamp: _document.block.timestamp.toISOString(),
          system: false,
          transitionType: null,
          gasUsed: null,
          identityContractNonce: null,
          totalGasUsed: null,
          price: null
        }))

      assert.equal(body.resultSet.length, expectedDocuments.length)
      assert.equal(body.pagination.total, expectedDocuments.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      assert.deepEqual(body.resultSet, expectedDocuments)
    })

    it('should return set of documents by identity filtered by deleted', async () => {
      documents = []
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        dataContractTransaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.DATA_CONTRACT_CREATE
        })
        dataContract = await fixtures.dataContract(knex, {
          state_transition_hash: dataContractTransaction.hash,
          owner: identity.identifier
        })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        document = await fixtures.document(knex, {
          state_transition_hash: transaction.hash,
          owner: identity.identifier,
          data_contract_id: dataContract.id,
          deleted: i % 2 === 0,
          revision: 1
        })
        documents.push({ document, dataContract, transaction, identity, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/documents?deleted=true&order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, documents.filter(({ document }) => document.deleted).length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedDocuments = documents
        .filter(({ document }) => document.deleted)
        .sort((a, b) => b.document.id - a.document.id)
        .slice(0, 10)
        .map((_document) => ({
          identifier: _document.document.identifier,
          owner: {
            identifier: identity.identifier,
            aliases: [
              {
                alias: 'test.test',
                status: 'ok',
                contested: true,
                documentId: 'Bwr4WHCPz5rFVAD87RqTs3izo4zpzwsEdKPWUT1NS1C7',
                deleted: false,
                tombstoned: false,
                timestamp: '1970-01-01T00:00:00.000Z'
              }
            ]
          },
          dataContractIdentifier: _document.dataContract.identifier,
          revision: 1,
          txHash: _document.transaction.hash,
          deleted: true,
          data: null,
          entropy: null,
          prefundedVotingBalance: null,
          documentTypeName: 'type_name',
          timestamp: _document.block.timestamp.toISOString(),
          system: false,
          transitionType: null,
          gasUsed: null,
          identityContractNonce: null,
          totalGasUsed: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedDocuments)
    })

    it('should return the price of the latest document revision', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      dataContractTransaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: identity.identifier,
        type: StateTransitionEnum.DATA_CONTRACT_CREATE
      })
      dataContract = await fixtures.dataContract(knex, {
        state_transition_hash: dataContractTransaction.hash,
        owner: identity.identifier
      })
      const createTransaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: identity.identifier,
        type: StateTransitionEnum.BATCH
      })
      const createDocument = await fixtures.document(knex, {
        state_transition_hash: createTransaction.hash,
        owner: identity.identifier,
        data_contract_id: dataContract.id,
        transition_type: DocumentActionEnum.Create
      })
      const priceTransaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: identity.identifier,
        type: StateTransitionEnum.BATCH
      })
      await fixtures.document(knex, {
        identifier: createDocument.identifier,
        state_transition_hash: priceTransaction.hash,
        owner: identity.identifier,
        data_contract_id: dataContract.id,
        transition_type: DocumentActionEnum.UpdatePrice,
        revision: 2,
        data: null,
        price: 123456789
      })

      const { body } = await client.get(`/identity/${identity.identifier}/documents`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, 1)
      assert.equal(body.resultSet.length, 1)
      assert.equal(body.resultSet[0].identifier, createDocument.identifier)
      assert.equal(body.resultSet[0].txHash, createTransaction.hash)
      assert.equal(body.resultSet[0].price, '123456789')
    })

    it('should return error for inverted timestamp range', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      await client.get(`/identity/${identity.identifier}/documents?timestamp_start=2999-01-01T00:00:00.000Z&timestamp_end=1970-01-01T00:00:00.000Z`)
        .expect(400)
    })
  })

  describe('getTransactionsByIdentity()', async () => {
    it('should report the credits a transfer moved', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const topUp = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: identity.identifier,
        type: StateTransitionEnum.IDENTITY_TOP_UP
      })
      await fixtures.transfer(knex, {
        amount: 1234567,
        recipient: identity.identifier,
        state_transition_hash: topUp.hash
      })

      const { body } = await client.get(`/identity/${identity.identifier}/transactions`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.find(tx => tx.hash === topUp.hash).amount, '1234567')
      // the identity create that owns no transfer stays null
      assert.equal(body.resultSet.find(tx => tx.hash === identity.txHash).amount, null)
    })

    it('should return transactions where identity is not the owner', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      const counterparty = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const incoming = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: counterparty.identifier,
        type: StateTransitionEnum.IDENTITY_CREDIT_TRANSFER
      })
      await fixtures.transfer(knex, {
        amount: 1000,
        sender: counterparty.identifier,
        recipient: identity.identifier,
        state_transition_hash: incoming.hash
      })

      const outgoing = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: identity.identifier,
        type: StateTransitionEnum.IDENTITY_CREDIT_TRANSFER
      })
      await fixtures.transfer(knex, {
        amount: 500,
        sender: identity.identifier,
        recipient: counterparty.identifier,
        state_transition_hash: outgoing.hash
      })

      const { body } = await client.get(`/identity/${identity.identifier}/transactions`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, 3)
      assert.deepEqual(
        body.resultSet.map(tx => tx.hash),
        [identity.txHash, incoming.hash, outgoing.hash]
      )
      // the counterparty identity create never touched our identity
      assert.equal(body.resultSet.some(tx => tx.hash === counterparty.txHash), false)
    })

    it('should not duplicate a transaction that moved credits to the identity twice', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      const counterparty = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const incoming = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: counterparty.identifier,
        type: StateTransitionEnum.IDENTITY_CREDIT_TRANSFER
      })
      await fixtures.transfer(knex, {
        amount: 1000,
        sender: counterparty.identifier,
        recipient: identity.identifier,
        state_transition_hash: incoming.hash
      })
      await fixtures.transfer(knex, {
        amount: 2000,
        sender: counterparty.identifier,
        recipient: identity.identifier,
        state_transition_hash: incoming.hash
      })

      const { body } = await client.get(`/identity/${identity.identifier}/transactions`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, 2)
      assert.equal(body.resultSet.filter(tx => tx.hash === incoming.hash).length, 1)
      assert.equal(body.resultSet.find(tx => tx.hash === incoming.hash).amount, '3000')
    })

    it('should return token transitions that handed tokens to the identity', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      const tokenOwner = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const contractTransaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: 0,
        owner: tokenOwner.identifier
      })
      dataContract = await fixtures.dataContract(knex, {
        owner: tokenOwner.identifier,
        state_transition_hash: contractTransaction.hash,
        version: 1
      })
      const token = await fixtures.token(knex, {
        position: 0,
        owner: tokenOwner.identifier,
        data_contract_id: dataContract.id,
        state_transition_hash: contractTransaction.hash,
        decimals: 8,
        base_supply: 1000
      })

      const mint = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: 0,
        owner: tokenOwner.identifier
      })
      await fixtures.tokeTransition(knex, {
        token_identifier: token.identifier,
        owner: tokenOwner.identifier,
        action: TokenTransitionsEnum.Mint,
        amount: 100,
        recipient: identity.identifier,
        state_transition_hash: mint.hash,
        token_contract_position: 0,
        data_contract_id: dataContract.id
      })

      const transfer = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: 0,
        owner: tokenOwner.identifier
      })
      await fixtures.tokeTransition(knex, {
        token_identifier: token.identifier,
        owner: tokenOwner.identifier,
        action: TokenTransitionsEnum.Transfer,
        amount: 25,
        recipient: identity.identifier,
        state_transition_hash: transfer.hash,
        token_contract_position: 0,
        data_contract_id: dataContract.id
      })

      const { body } = await client.get(`/identity/${identity.identifier}/transactions`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, 3)
      assert.deepEqual(
        body.resultSet.map(tx => tx.hash),
        [identity.txHash, mint.hash, transfer.hash]
      )
    })

    it('should return a document transferred to the identity', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      const documentOwner = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const contractTransaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: 0,
        owner: documentOwner.identifier
      })
      dataContract = await fixtures.dataContract(knex, {
        owner: documentOwner.identifier,
        state_transition_hash: contractTransaction.hash,
        version: 1
      })

      const documentTransfer = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        type: 0,
        owner: documentOwner.identifier
      })
      await fixtures.document(knex, {
        owner: identity.identifier,
        data_contract_id: dataContract.id,
        state_transition_hash: documentTransfer.hash,
        transition_type: DocumentActionEnum.Transfer
      })

      const { body } = await client.get(`/identity/${identity.identifier}/transactions`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, 2)
      assert.deepEqual(
        body.resultSet.map(tx => tx.hash),
        [identity.txHash, documentTransfer.hash]
      )
    })

    it('should return default set of transactions by identity', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transactions = [{ transaction: identity.transaction, block }]

      for (let i = 1; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        transactions.push({ transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transactions`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, transactions.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedTransactions = transactions
        .sort((a, b) => a.block.height - b.block.height)
        .slice(0, 10)
        .map((_transaction, i) => ({
          base58Address: null,
          bech32mAddress: null,
          incoming: null,
          amount: null,
          hash: _transaction.transaction.hash,
          index: 0,
          blockHash: _transaction.transaction.block_hash,
          blockHeight: _transaction.block.height,
          batchType: i === 0 ? null : 'DOCUMENT_CREATE',
          data: i === 0 ? '{}' : 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ==',
          type: i === 0 ? StateTransitionEnum[StateTransitionEnum.IDENTITY_CREATE] : StateTransitionEnum[StateTransitionEnum.BATCH],
          timestamp: _transaction.block.timestamp.toISOString(),
          gasUsed: _transaction.transaction.gas_used,
          status: _transaction.transaction.status,
          error: _transaction.transaction.error,
          owner: {
            identifier: _transaction.transaction.owner,
            aliases: []
          }
        }))

      assert.deepEqual(body.resultSet, expectedTransactions)
    })

    it('should return default set of transactions by identity desc', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transactions = [{ transaction: identity.transaction, block }]

      for (let i = 1; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        transactions.push({ transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transactions?order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, transactions.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedTransactions = transactions
        .sort((a, b) => b.block.height - a.block.height)
        .slice(0, 10)
        .map((_transaction) => ({
          base58Address: null,
          bech32mAddress: null,
          incoming: null,
          amount: null,
          hash: _transaction.transaction.hash,
          index: 0,
          blockHash: _transaction.transaction.block_hash,
          blockHeight: _transaction.block.height,
          batchType: 'DOCUMENT_CREATE',
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ==',
          type: StateTransitionEnum[StateTransitionEnum.BATCH],
          timestamp: _transaction.block.timestamp.toISOString(),
          gasUsed: _transaction.transaction.gas_used,
          status: _transaction.transaction.status,
          error: _transaction.transaction.error,
          owner: {
            identifier: _transaction.transaction.owner,
            aliases: []
          }
        }))

      assert.deepEqual(body.resultSet, expectedTransactions)
    })

    it('should allow walk through pages', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transactions = [{ transaction: identity.transaction, block }]

      for (let i = 1; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        transactions.push({ transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transactions?page=2&limit=4`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 4)
      assert.equal(body.pagination.total, transactions.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 4)

      const expectedTransactions = transactions
        .sort((a, b) => a.block.height - b.block.height)
        .slice(4, 8)
        .map((_transaction) => ({
          base58Address: null,
          bech32mAddress: null,
          incoming: null,
          amount: null,
          hash: _transaction.transaction.hash,
          index: 0,
          blockHash: _transaction.transaction.block_hash,
          blockHeight: _transaction.block.height,
          type: StateTransitionEnum[StateTransitionEnum.BATCH],
          batchType: 'DOCUMENT_CREATE',
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ==',
          timestamp: _transaction.block.timestamp.toISOString(),
          gasUsed: _transaction.transaction.gas_used,
          status: _transaction.transaction.status,
          error: _transaction.transaction.error,
          owner: {
            identifier: _transaction.transaction.owner,
            aliases: []
          }
        }))

      assert.deepEqual(body.resultSet, expectedTransactions)
    })

    it('should allow walk through pages desc', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transactions = [{ transaction: identity.transaction, block }]

      for (let i = 1; i < 30; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.BATCH,
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ=='
        })
        transactions.push({ transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transactions?page=2&limit=4&order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 4)
      assert.equal(body.pagination.total, transactions.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 4)

      const expectedTransactions = transactions
        .sort((a, b) => b.block.height - a.block.height)
        .slice(4, 8)
        .map((_transaction) => ({
          base58Address: null,
          bech32mAddress: null,
          incoming: null,
          amount: null,
          hash: _transaction.transaction.hash,
          index: 0,
          blockHash: _transaction.transaction.block_hash,
          blockHeight: _transaction.block.height,
          type: StateTransitionEnum[StateTransitionEnum.BATCH],
          batchType: 'DOCUMENT_CREATE',
          data: 'AgE+qIzJYi7CLZTbni56gjvhPCY9AygUa6gK/sM7NLqBrwEAAAAB7oqwuqydXWC3ZNKdsOewDBvVPG59q2STMTFBSX39PpsGBmRvbWFpbuZoxlmvZq7h5ywYbd57W34KHXEqCcQNVyH2Ir9TxTFVADX/3MRaB7Ujt7MChW+omvQ4l5lZQcj2oeuDAo1Xqp0DBwVsYWJlbBIRdGhlcmVhMXMxMW1zaGFkZHkPbm9ybWFsaXplZExhYmVsEhF0aGVyZWExczExbXNoYWRkeRpub3JtYWxpemVkUGFyZW50RG9tYWluTmFtZRIEZGFzaBBwYXJlbnREb21haW5OYW1lEgRkYXNoDHByZW9yZGVyU2FsdAwJO0EguXjRH+tISRlNWqdayLael99pDBeK2UHJ2GdO5AdyZWNvcmRzFgESCGlkZW50aXR5ED6ojMliLsItlNueLnqCO+E8Jj0DKBRrqAr+wzs0uoGvDnN1YmRvbWFpblJ1bGVzFgESD2FsbG93U3ViZG9tYWlucxMAARJwYXJlbnROYW1lQW5kTGFiZWz9AAAABKgXyAAAAUEfnR0sqWBSop6NAWColV8pyCWFMohaQWAFV0PbICNwdRltcTrEqKqQdowqzKZsz+PaWgkny8RwCmDE5Fxa7833rQ==',
          timestamp: _transaction.block.timestamp.toISOString(),
          gasUsed: _transaction.transaction.gas_used,
          status: _transaction.transaction.status,
          error: _transaction.transaction.error,
          owner: {
            identifier: _transaction.transaction.owner,
            aliases: []
          }
        }))

      assert.deepEqual(body.resultSet, expectedTransactions)
    })
  })

  describe('getTransfersByIdentity()', async () => {
    for (const { name, error, expectedError } of [
      {
        name: 'decoded consensus error',
        error: cbor.encode({ data: { serializedError: Buffer.alloc(8) } }).toString('base64'),
        expectedError: 'default error'
      },
      {
        name: 'malformed error fallback',
        error: 'Cannot deserialize',
        expectedError: 'Cannot deserialize'
      }
    ]) {
      it(`should return failed transfer status and ${name}`, async () => {
        block = await fixtures.block(knex, { height: 1 })
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.IDENTITY_TOP_UP,
          status: 'FAIL',
          error
        })
        await fixtures.transfer(knex, {
          amount: 1000,
          recipient: identity.identifier,
          sender: null,
          state_transition_hash: transaction.hash
        })

        const { body } = await client.get(`/identity/${identity.identifier}/transfers?hash=${transaction.hash}`)
          .expect(200)

        assert.equal(body.pagination.total, 1)
        assert.equal(body.resultSet.length, 1)
        assert.equal(body.resultSet[0].status, 'FAIL')
        assert.equal(body.resultSet[0].error, expectedError)
      })
    }

    it('should return default set of transfers by identity', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transfers = []

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.IDENTITY_TOP_UP,
          gas_used: 123
        })
        transfer = await fixtures.transfer(knex, {
          amount: 1000,
          recipient: identity.identifier,
          sender: null,
          state_transition_hash: transaction.hash
        })
        transfers.push({ transfer, transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transfers`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, transfers.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedTransfers = transfers
        .sort((a, b) => a.block.height - b.block.height)
        .slice(0, 10)
        .map((_transfer) => ({
          amount: String(_transfer.transfer.amount),
          sender: _transfer.transfer.sender,
          recipient: _transfer.transfer.recipient,
          timestamp: _transfer.block.timestamp.toISOString(),
          txHash: _transfer.transfer.state_transition_hash,
          type: StateTransitionEnum[_transfer.transaction.type],
          blockHash: _transfer.block.hash,
          gasUsed: _transfer.transaction.gas_used,
          status: _transfer.transaction.status,
          error: _transfer.transaction.error
        }))

      assert.deepEqual(body.resultSet, expectedTransfers)
    })

    it('should return default set of transfers by identity and type', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transfers = []

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: i % 2 === 0 ? 5 : 6,
          gas_used: 123
        })
        transfer = await fixtures.transfer(knex, {
          amount: 1000,
          recipient: identity.identifier,
          sender: null,
          state_transition_hash: transaction.hash
        })
        transfers.push({ transfer, transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transfers?type=5`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, 15)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedTransfers = transfers
        .filter(_transfer => _transfer.transaction.type === 5)
        .sort((a, b) => a.block.height - b.block.height)
        .slice(0, 10)
        .map((_transfer) => ({
          amount: String(_transfer.transfer.amount),
          sender: _transfer.transfer.sender,
          recipient: _transfer.transfer.recipient,
          timestamp: _transfer.block.timestamp.toISOString(),
          txHash: _transfer.transfer.state_transition_hash,
          type: StateTransitionEnum[_transfer.transaction.type],
          blockHash: _transfer.block.hash,
          gasUsed: _transfer.transaction.gas_used,
          status: _transfer.transaction.status,
          error: _transfer.transaction.error
        }))

      assert.deepEqual(body.resultSet, expectedTransfers)
    })

    it('should return default set of transfers by identity and type with string value', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transfers = []

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: i % 2 === 0 ? 5 : 6,
          gas_used: 123
        })
        transfer = await fixtures.transfer(knex, {
          amount: 1000,
          recipient: identity.identifier,
          sender: null,
          state_transition_hash: transaction.hash
        })
        transfers.push({ transfer, transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transfers?type=IDENTITY_UPDATE`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, 15)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedTransfers = transfers
        .filter(_transfer => _transfer.transaction.type === 5)
        .sort((a, b) => a.block.height - b.block.height)
        .slice(0, 10)
        .map((_transfer) => ({
          amount: String(_transfer.transfer.amount),
          sender: _transfer.transfer.sender,
          recipient: _transfer.transfer.recipient,
          timestamp: _transfer.block.timestamp.toISOString(),
          txHash: _transfer.transfer.state_transition_hash,
          type: StateTransitionEnum[_transfer.transaction.type],
          blockHash: _transfer.block.hash,
          gasUsed: _transfer.transaction.gas_used,
          status: _transfer.transaction.status,
          error: _transfer.transaction.error
        }))

      assert.deepEqual(body.resultSet, expectedTransfers)
    })

    it('should return transfer by identity and tx hash', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transfers = []

      transaction = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        owner: identity.identifier,
        type: StateTransitionEnum.IDENTITY_TOP_UP,
        gas_used: 123
      })
      transfer = await fixtures.transfer(knex, {
        amount: 1000,
        recipient: identity.identifier,
        sender: null,
        state_transition_hash: transaction.hash
      })

      const { body } = await client.get(`/identity/${identity.identifier}/transfers?hash=${transaction.hash}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 1)
      assert.equal(body.pagination.total, 1)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedTransfers = {
        amount: String(transfer.amount),
        sender: null,
        recipient: identity.identifier,
        timestamp: block.timestamp.toISOString(),
        txHash: transaction.hash,
        type: StateTransitionEnum[transaction.type],
        blockHash: block.hash,
        gasUsed: transaction.gas_used,
        status: transaction.status,
        error: transaction.error
      }

      assert.deepEqual(body.resultSet, [expectedTransfers])
    })

    it('should return default set of transfers by identity desc', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transfers = []

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.IDENTITY_TOP_UP,
          gas_used: 12
        })
        transfer = await fixtures.transfer(knex, {
          amount: 1000,
          recipient: identity.identifier,
          sender: null,
          state_transition_hash: transaction.hash
        })
        transfers.push({ transfer, transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transfers?order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 10)
      assert.equal(body.pagination.total, transfers.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedTransfers = transfers
        .sort((a, b) => b.block.height - a.block.height)
        .slice(0, 10)
        .map((_transfer) => ({
          amount: String(_transfer.transfer.amount),
          sender: _transfer.transfer.sender,
          recipient: _transfer.transfer.recipient,
          timestamp: _transfer.block.timestamp.toISOString(),
          txHash: _transfer.transfer.state_transition_hash,
          type: StateTransitionEnum[_transfer.transaction.type],
          blockHash: _transfer.block.hash,
          gasUsed: _transfer.transaction.gas_used,
          status: _transfer.transaction.status,
          error: _transfer.transaction.error
        }))

      assert.deepEqual(body.resultSet, expectedTransfers)
    })

    it('should allow to walk through pages', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transfers = []

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.IDENTITY_TOP_UP,
          gas_used: 22
        })
        transfer = await fixtures.transfer(knex, {
          amount: 1000,
          recipient: identity.identifier,
          sender: null,
          state_transition_hash: transaction.hash
        })
        transfers.push({ transfer, transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transfers?page=2&limit=7`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 7)
      assert.equal(body.pagination.total, transfers.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 7)

      const expectedTransfers = transfers
        .sort((a, b) => a.block.height - b.block.height)
        .slice(7, 14)
        .map((_transfer) => ({
          amount: String(_transfer.transfer.amount),
          sender: _transfer.transfer.sender,
          recipient: _transfer.transfer.recipient,
          timestamp: _transfer.block.timestamp.toISOString(),
          txHash: _transfer.transfer.state_transition_hash,
          type: StateTransitionEnum[_transfer.transaction.type],
          blockHash: _transfer.block.hash,
          gasUsed: _transfer.transaction.gas_used,
          status: _transfer.transaction.status,
          error: _transfer.transaction.error
        }))

      assert.deepEqual(body.resultSet, expectedTransfers)
    })

    it('should allow to walk through pages desc', async () => {
      block = await fixtures.block(knex, { height: 1 })
      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })
      transfers = []

      for (let i = 1; i < 31; i++) {
        block = await fixtures.block(knex, { height: i + 1 })
        transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          owner: identity.identifier,
          type: StateTransitionEnum.IDENTITY_TOP_UP,
          gas_used: 33
        })
        transfer = await fixtures.transfer(knex, {
          amount: 1000,
          recipient: identity.identifier,
          sender: null,
          state_transition_hash: transaction.hash
        })
        transfers.push({ transfer, transaction, block })
      }

      const { body } = await client.get(`/identity/${identity.identifier}/transfers?page=2&limit=7&order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.resultSet.length, 7)
      assert.equal(body.pagination.total, transfers.length)
      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 7)

      const expectedTransfers = transfers
        .sort((a, b) => b.block.height - a.block.height)
        .slice(7, 14)
        .map((_transfer) => ({
          amount: String(_transfer.transfer.amount),
          sender: _transfer.transfer.sender,
          recipient: _transfer.transfer.recipient,
          timestamp: _transfer.block.timestamp.toISOString(),
          txHash: _transfer.transfer.state_transition_hash,
          type: StateTransitionEnum[_transfer.transaction.type],
          blockHash: _transfer.block.hash,
          gasUsed: _transfer.transaction.gas_used,
          status: _transfer.transaction.status,
          error: _transfer.transaction.error
        }))

      assert.deepEqual(body.resultSet, expectedTransfers)
    })
  })

  describe('getIdentitiesHistorySeries()', async () => {
    let identities

    beforeEach(async () => {
      identities = []

      const block = await fixtures.block(knex, { timestamp: new Date(0) })
      const owner = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      identities.push({
        block,
        transaction: null,
        identity: owner
      })

      for (let i = 0; i < 30; i++) {
        const block = await fixtures.block(knex, {
          timestamp: new Date(new Date().getTime() - (27000000 - 900000 * i)),
          height: i + 2
        })

        const transaction = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          type: StateTransitionEnum.IDENTITY_CREATE,
          owner: owner.identifier,
          data: ''
        })
        const identity = await fixtures.identity(knex, {
          block_hash: block.hash,
          block_height: block.height,
          state_transition_hash: transaction.hash
        })

        identities.push({
          block,
          transaction,
          identity
        })
      }
    })

    it('should return default series set', async () => {
      const { body } = await client.get('/identities/history')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.length, 12)

      const [firstPeriod] = body.toReversed()
      const firstTimestamp = new Date(firstPeriod.timestamp)

      const expectedSeriesData = []

      for (let i = 0; i < body.length; i++) {
        const nextPeriod = firstTimestamp - 300000 * i
        const prevPeriod = firstTimestamp - 300000 * (i - 1)

        const registeredIdentities = identities.filter(identity =>
          new Date(identity.block.timestamp).getTime() <= prevPeriod
        ).sort((a, b) => a.block.timestamp - b.block.timestamp)

        expectedSeriesData.push({
          timestamp: new Date(nextPeriod).toISOString(),
          data: {
            registeredIdentities: registeredIdentities.length
          }
        })
      }

      assert.deepEqual(expectedSeriesData.reverse(), body)
    })

    it('should return default series set timespan 2H', async () => {
      const now = Date.now()
      const { body } = await client.get(`/identities/history?timestamp_start=${new Date(now - 3600000).toISOString()}&timestamp_end=${new Date(now + 3600000).toISOString()}&intervalsCount=5`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.length, 5)

      const [firstPeriod] = body.toReversed()
      const firstTimestamp = new Date(firstPeriod.timestamp)

      const expectedSeriesData = []

      for (let i = 0; i < body.length; i++) {
        const nextPeriod = firstTimestamp - 1440000 * i
        const prevPeriod = firstTimestamp - 1440000 * (i - 1)

        const registeredIdentities = identities.filter(identity =>
          new Date(identity.block.timestamp).getTime() <= prevPeriod
        ).sort((a, b) => a.block.timestamp - b.block.timestamp)

        expectedSeriesData.push({
          timestamp: new Date(nextPeriod).toISOString(),
          data: {
            registeredIdentities: registeredIdentities.length
          }
        })
      }

      assert.deepEqual(expectedSeriesData.reverse(), body)
    })

    it('should return default series set timespan 24h', async () => {
      const now = Date.now()
      const { body } = await client.get(`/identities/history?timestamp_start=${new Date(now - 43200000).toISOString()}&timestamp_end=${new Date(now + 43200000).toISOString()}&intervalsCount=5`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.length, 5)

      const [firstPeriod] = body.toReversed()
      const firstTimestamp = new Date(firstPeriod.timestamp)

      const expectedSeriesData = []

      for (let i = 0; i < body.length; i++) {
        const nextPeriod = firstTimestamp - 17280000 * i
        const prevPeriod = firstTimestamp - 17280000 * (i - 1)

        const registeredIdentities = identities.filter(identity =>
          new Date(identity.block.timestamp).getTime() <= prevPeriod
        ).sort((a, b) => a.block.timestamp - b.block.timestamp)

        expectedSeriesData.push({
          timestamp: new Date(nextPeriod).toISOString(),
          data: {
            registeredIdentities: registeredIdentities.length
          }
        })
      }

      assert.deepEqual(expectedSeriesData.reverse(), body)
    })

    it('should return default series set timespan 3d', async () => {
      const now = Date.now()
      const { body } = await client.get(`/identities/history?timestamp_start=${new Date(now - 129600000).toISOString()}&timestamp_end=${new Date(now + 129600000).toISOString()}&intervalsCount=5`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.length, 5)

      const [firstPeriod] = body.toReversed()
      const firstTimestamp = new Date(firstPeriod.timestamp)

      const expectedSeriesData = []

      for (let i = 0; i < body.length; i++) {
        const nextPeriod = firstTimestamp - 51840000 * i
        const prevPeriod = firstTimestamp - 51840000 * (i - 1)

        const registeredIdentities = identities.filter(identity =>
          new Date(identity.block.timestamp).getTime() <= prevPeriod
        ).sort((a, b) => a.block.timestamp - b.block.timestamp)

        expectedSeriesData.push({
          timestamp: new Date(nextPeriod).toISOString(),
          data: {
            registeredIdentities: registeredIdentities.length
          }
        })
      }

      assert.deepEqual(expectedSeriesData.reverse(), body)
    })

    it('should return default series set timespan 1w', async () => {
      const now = Date.now()
      const { body } = await client.get(`/identities/history?timestamp_start=${new Date(now - 302400000).toISOString()}&timestamp_end=${new Date(now + 302400000).toISOString()}&intervalsCount=5`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.length, 5)

      const [firstPeriod] = body.toReversed()
      const firstTimestamp = new Date(firstPeriod.timestamp)

      const expectedSeriesData = []

      for (let i = 0; i < body.length; i++) {
        const nextPeriod = firstTimestamp - 120960000 * i
        const prevPeriod = firstTimestamp - 120960000 * (i - 1)

        const registeredIdentities = identities.filter(identity =>
          new Date(identity.block.timestamp).getTime() <= prevPeriod
        ).sort((a, b) => a.block.timestamp - b.block.timestamp)

        expectedSeriesData.push({
          timestamp: new Date(nextPeriod).toISOString(),
          data: {
            registeredIdentities: registeredIdentities.length
          }
        })
      }

      assert.deepEqual(expectedSeriesData.reverse(), body)
    })
    it('should return series of 6 intervals timespan 3d', async () => {
      const start = new Date(new Date().getTime() - 86400000)
      const end = new Date()

      const { body } = await client.get(`/identities/history?timestamp_start=${start.toISOString()}&timestamp_end=${end.toISOString()}&intervalsCount=6`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.length, 6)

      const [firstPeriod] = body.toReversed()
      const firstTimestamp = new Date(firstPeriod.timestamp)

      const expectedSeriesData = []

      for (let i = 0; i < body.length; i++) {
        const nextPeriod = firstTimestamp - 14400000 * i
        const prevPeriod = firstTimestamp - 14400000 * (i - 1)

        const registeredIdentities = identities.filter(identity =>
          new Date(identity.block.timestamp).getTime() <= prevPeriod
        ).sort((a, b) => a.block.timestamp - b.block.timestamp)

        expectedSeriesData.push({
          timestamp: new Date(nextPeriod).toISOString(),
          data: {
            registeredIdentities: registeredIdentities.length
          }
        })
      }

      assert.deepEqual(expectedSeriesData.reverse(), body)
    })
  })

  describe('getActiveIdentities()', async () => {
    let activeIdentities
    let start
    let end

    before(() => {
      mock.method(DocumentsController.prototype, 'query', async () => [])
    })

    beforeEach(async () => {
      activeIdentities = []

      start = new Date('2025-01-01T00:00:00.000Z')
      end = new Date('2025-01-02T00:00:00.000Z')

      // owner k owns (k + 1) transitions inside the range
      // (1 from identity create + k extra transactions)
      for (let k = 1; k <= 5; k++) {
        const block = await fixtures.block(knex, {
          height: k,
          timestamp: new Date(start.getTime() + k * 60000)
        })
        const identity = await fixtures.identity(knex, {
          block_hash: block.hash,
          block_height: block.height
        })

        for (let j = 0; j < k; j++) {
          await fixtures.transaction(knex, {
            block_hash: block.hash,
            block_height: block.height,
            type: StateTransitionEnum.DATA_CONTRACT_CREATE,
            owner: identity.identifier,
            index: j
          })
        }

        activeIdentities.push({
          identifier: identity.identifier,
          transactionsCount: k + 1
        })
      }
    })

    it('should return active identities ordered by transactions count desc', async () => {
      const { body } = await client.get(`/identities/active?timestamp_start=${start.toISOString()}&timestamp_end=${end.toISOString()}&order=desc&page=1&limit=10`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.total, activeIdentities.length)
      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)

      const expectedIdentities = [...activeIdentities]
        .sort((a, b) => b.transactionsCount - a.transactionsCount)
        .map(identity => ({
          identifier: identity.identifier,
          transactionsCount: String(identity.transactionsCount),
          aliases: []
        }))

      assert.deepEqual(body.resultSet, expectedIdentities)
    })

    it('should return error for bad timestamp range', async () => {
      await client.get(`/identities/active?timestamp_start=${end.toISOString()}&timestamp_end=${start.toISOString()}`)
        .expect(400)
    })
  })
})
