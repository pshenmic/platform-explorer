process.env.EPOCH_CHANGE_TIME = 3600000
const { describe, it, before, beforeEach, after, mock } = require('node:test')
const assert = require('node:assert').strict
const supertest = require('supertest')
const server = require('../../src/server')
const fixtures = require('../utils/fixtures')
const mockDocumentsQuery = require('../utils/mockDocumentsQuery')
const StateTransitionEnum = require('../../src/enums/StateTransitionEnum')
const { getKnex } = require('../../src/utils')
const tenderdashRpc = require('../../src/tenderdashRpc')
const DashCoreRPC = require('../../src/dashcoreRpc')
const cache = require('../../src/cache')
const { IdentifierWASM, TokenConfigurationWASM, IdentityWASM } = require('pshenmic-dpp')
const BatchEnum = require('../../src/enums/BatchEnum')
const { IdentitiesController } = require('dash-platform-sdk/src/identities')
const { NodeController } = require('dash-platform-sdk/src/node')
const { ContestedResourcesController } = require('dash-platform-sdk/src/contestedResources')
const { DocumentsController } = require('dash-platform-sdk/src/documents')
const { TokensController } = require('dash-platform-sdk/src/tokens')
const { DataContractsController } = require('dash-platform-sdk/src/dataContracts')
const { PlatformAddressesController } = require('dash-platform-sdk/src/platformAddresses')

const genesisTime = new Date(0)
const blockDiffTime = 2 * 3600 * 1000

describe('Other routes', () => {
  let app
  let client
  let knex

  let block
  let blocks
  let identityTransaction
  let identity
  let identityAlias
  let dataContractTransaction
  let dataContract
  let documentTransaction
  let document
  let transactions
  let aliasTimestamp
  let token
  let platformAddress

  before(async () => {
    aliasTimestamp = new Date()

    // no-op so cached entries do not arm an eviction timer that keeps the test
    // process alive after the suite finishes
    mock.method(cache, 'set', () => {})

    mock.method(IdentitiesController.prototype, 'getIdentityBalance', async () => 0)
    mock.method(NodeController.prototype, 'totalCredits', async () => 0)
    mock.method(NodeController.prototype, 'getEpochsInfo', async () => [{
      number: 0,
      firstBlockHeight: 0,
      firstCoreBlockHeight: 0,
      startTime: 0,
      feeMultiplier: 0,
      nextEpoch: 0
    }])

    mock.method(ContestedResourcesController.prototype, 'getContestedResourceVoteState', async () => null)

    mock.method(IdentitiesController.prototype, 'getIdentityPublicKeys', async () => null)

    mock.method(NodeController.prototype, 'status', async () => null)

    mock.method(tenderdashRpc, 'getBlockByHeight', async () => ({
      block: {
        header: {
          time: new Date(0).toISOString()
        }
      }
    }))

    mock.method(DocumentsController.prototype, 'query', mockDocumentsQuery({
      properties: {
        label: 'alias',
        parentDomainName: 'dash',
        normalizedLabel: 'a11as'
      },
      id: new IdentifierWASM('AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW'),
      createdAt: BigInt(aliasTimestamp.getTime())
    }))

    mock.method(TokensController.prototype, 'getTokenTotalSupply', async () => ({
      totalSystemAmount: 1000,
      totalAggregatedAmountInUserAccounts: 1000
    }))
    mock.method(DataContractsController.prototype, 'getDataContractByIdentifier', async () => ({
      ownerId: new IdentifierWASM('11111111111111111111111111111111'),
      id: new IdentifierWASM('ALybvzfcCwMs7sinDwmtumw17NneuW7RgFtFHgjKmF3A'),
      tokens: [
        {
          position: 29,
          tokenConfiguration: {
            description: null,
            baseSupply: 1000n,
            maxSupply: 1010n,
            conventions: {
              decimals: 1000,
              localizations: {
                en: {
                  pluralForm: 'tests',
                  singularForm: 'test',
                  shouldCapitalize: true
                }
              }
            },
            manualMintingRules: {
              authorizedToMakeChange: {
                getTakerType: () => 'NoOne'
              }
            },
            manualBurningRules: {
              authorizedToMakeChange: {
                getTakerType: () => 'NoOne'
              }
            },
            freezeRules: {
              authorizedToMakeChange: {
                getTakerType: () => 'NoOne'
              }
            },
            unfreezeRules: {
              authorizedToMakeChange: {
                getTakerType: () => 'NoOne'
              }
            },
            destroyFrozenFundsRules: {
              authorizedToMakeChange: {
                getTakerType: () => 'NoOne'
              }
            },
            emergencyActionRules: {
              authorizedToMakeChange: {
                getTakerType: () => 'NoOne'
              }
            },
            distributionRules: {
              perpetualDistribution: {
                distributionType: {
                  getDistribution: () => ({
                    distributionType: 'BlockBasedDistribution',
                    interval: 100n,
                    function: {
                      getFunctionName: () => 'FixedAmount',
                      getFunctionValue: () => ({
                        amount: 100n
                      })
                    }
                  })
                },
                distributionRecipient: {
                  getType: () => 'ContractOwner',
                  getValue: () => undefined
                }

              }
            },
            mainGroup: undefined
          }
        }
      ]
    }))

    app = await server.start()
    client = supertest(app.server)

    knex = getKnex()
    blocks = []
    transactions = []

    await fixtures.cleanup(knex)

    // Prepare an identity with data contract and document
    // 3 tx in one block
    // for the search() test

    const identityIdentifier = fixtures.identifier()
    block = await fixtures.block(knex, { timestamp: new Date(genesisTime + blockDiffTime), height: 1 })
    blocks.push(block)

    identityTransaction = await fixtures.transaction(knex, {
      block_hash: block.hash,
      block_height: block.height,
      type: StateTransitionEnum.IDENTITY_CREATE,
      data: '',
      owner: identityIdentifier
    })
    identity = await fixtures.identity(knex, {
      identifier: identityIdentifier,
      block_height: block.height,
      state_transition_hash: identityTransaction.hash,
      block_hash: block.hash
    })

    identityAlias = await fixtures.identity_alias(knex, {
      alias: 'dpns.dash',
      identity,
      state_transition_hash: identityTransaction.hash
    })

    dataContractTransaction = await fixtures.transaction(knex, {
      block_hash: block.hash,
      block_height: block.height,
      type: StateTransitionEnum.DATA_CONTRACT_CREATE,
      owner: identity.identifier,
      index: 1
    })
    dataContract = await fixtures.dataContract(knex, {
      state_transition_hash: dataContractTransaction.hash,
      owner: identity.identifier,
      name: 'testContract',
      description: 'contract for test',
      keywords: ['dummy', 'contract']
    })

    documentTransaction = await fixtures.transaction(knex, {
      block_hash: block.hash,
      block_height: block.height,
      type: StateTransitionEnum.BATCH,
      owner: identity.identifier,
      data: 'AgAOCeQUD4t3d4EL5WxH8KtcvZvtHnc6vZ+f3y/memaf9wEAAABgCLhdmCbncK0httWF8BDx37Oz8q3GSSMpu++P3sGx1wIEbm90ZdpXZPiQJeml9oBjOQnbWPb39tNYLERTk/FarViCHJ8r8Jo86sqi8SuYeboiPVuMZsMQbv5Y7cURVW8x7pZ2QSsBB21lc3NhZ2USMFR1dG9yaWFsIENJIFRlc3QgQCBUaHUsIDA4IEF1ZyAyMDI0IDIwOjI1OjAzIEdNVAAAAUEfLtRrTrHXdpT9Pzp4PcNiKV13nnAYAqrl0w3KfWI8QR5f7TTen0N66ZUU7R7AoXV8kliIwVqpxiCVwChbh2XiYQ==',
      index: 2
    })
    document = await fixtures.document(knex, {
      identifier: '7TsrNHXDy14fYoRcoYjZHH14K4riMGU2VeHMwopG82DL',
      state_transition_hash: documentTransaction.hash,
      owner: identity.identifier,
      data_contract_id: dataContract.id
    })

    token = await fixtures.token(knex, {
      position: 29,
      owner: identity.identifier,
      identifier: 'BZZUT4W8mPvH7bs7hCu3FtQVaKeZEtLbNHC2kESvNoEv',
      data_contract_id: dataContract.id,
      decimals: 10,
      base_supply: 1000,
      name: 'test',
      state_transition_hash: dataContractTransaction?.hash
    })

    platformAddress = await fixtures.platformAddress(knex)

    transactions.push(identityTransaction.hash)
    transactions.push(dataContractTransaction.hash)
    transactions.push(documentTransaction.hash)

    // prepare for get status

    for (let i = 1; i < 10; i++) {
      const newBlock = await fixtures.block(knex, {
        height: i + 2,
        timestamp: new Date(block.timestamp.getTime() + blockDiffTime * i)
      })
      blocks.push(newBlock)
    }

    for (let i = 0; i < 48; i++) {
      const tmpBlock = await fixtures.block(knex, {
        timestamp: new Date(new Date().getTime() - 3600000 * i),
        height: i + 11
      })

      const transaction = await fixtures.transaction(knex, {
        block_height: tmpBlock.height,
        block_hash: tmpBlock.hash,
        type: 0,
        owner: identity.identifier,
        gas_used: 10000
      })

      transactions.push(transaction.hash)
      blocks.push(tmpBlock)
    }
  })

  // re-armed per test: a mock set once in before() is not in force for the later tests, and
  // any cached entry arms a VALIDATORS_CACHE_LIFE_INTERVAL (5 min) eviction timer that keeps
  // the test process alive long after the tests themselves have finished
  beforeEach(() => {
    mock.method(cache, 'set', () => {})
  })

  after(async () => {
    await server.stop()
    await knex.destroy()
  })

  describe('search()', async () => {
    it('should search block by hash', async () => {
      const { body } = await client.get(`/search?query=${block.hash}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedBlock = {
        header: {
          hash: block.hash,
          height: 1,
          timestamp: block.timestamp.toISOString(),
          blockVersion: block.block_version,
          appVersion: block.app_version,
          l1LockedHeight: block.l1_locked_height,
          validator: block.validator,
          totalGasUsed: 0,
          appHash: block.app_hash,
          quorumHash: block.quorum_hash
        },
        txs: [
          {
            base58Address: null,
            bech32mAddress: null,
            incoming: null,
            amount: null,
            batchType: null,
            hash: identityTransaction.hash,
            index: identityTransaction.index,
            blockHash: identityTransaction.block_hash,
            blockHeight: null,
            type: StateTransitionEnum[identityTransaction.type],
            data: '',
            timestamp: block.timestamp.toISOString(),
            gasUsed: 0,
            status: 'SUCCESS',
            error: null,
            owner: {
              identifier: identityTransaction.owner,
              aliases: [
                {
                  alias: 'alias.dash',
                  contested: true,
                  documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  deleted: false,
                  tombstoned: false,
                  status: 'ok',
                  timestamp: aliasTimestamp.toISOString()
                }
              ]
            }
          },
          {
            base58Address: null,
            bech32mAddress: null,
            incoming: null,
            amount: null,
            batchType: null,
            hash: dataContractTransaction.hash,
            index: dataContractTransaction.index,
            blockHash: dataContractTransaction.block_hash,
            blockHeight: null,
            type: StateTransitionEnum[dataContractTransaction.type],
            data: '{}',
            timestamp: block.timestamp.toISOString(),
            gasUsed: 0,
            status: 'SUCCESS',
            error: null,
            owner: {
              identifier: dataContractTransaction.owner,
              aliases: [
                {
                  alias: 'alias.dash',
                  contested: true,
                  documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  deleted: false,
                  tombstoned: false,
                  status: 'ok',
                  timestamp: aliasTimestamp.toISOString()
                }
              ]
            }
          },
          {
            base58Address: null,
            bech32mAddress: null,
            incoming: null,
            amount: null,
            batchType: null,
            hash: documentTransaction.hash,
            index: documentTransaction.index,
            blockHash: documentTransaction.block_hash,
            blockHeight: null,
            type: StateTransitionEnum[documentTransaction.type],
            data: documentTransaction.data,
            timestamp: block.timestamp.toISOString(),
            gasUsed: 0,
            status: 'SUCCESS',
            error: null,
            owner: {
              identifier: documentTransaction.owner,
              aliases: [
                {
                  alias: 'alias.dash',
                  contested: true,
                  documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  deleted: false,
                  tombstoned: false,
                  status: 'ok',
                  timestamp: aliasTimestamp.toISOString()
                }
              ]
            }
          }
        ]
      }

      assert.deepEqual({ blocks: [expectedBlock] }, body)
    })

    it('should search transaction by hash', async () => {
      const { body } = await client.get(`/search?query=${dataContractTransaction.hash}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedTransaction = {
        base58Address: null,
        bech32mAddress: null,
        incoming: null,
        amount: null,
        batchType: null,
        hash: dataContractTransaction.hash,
        index: dataContractTransaction.index,
        blockHash: dataContractTransaction.block_hash,
        blockHeight: block.height,
        type: StateTransitionEnum[dataContractTransaction.type],
        data: JSON.stringify(dataContractTransaction.data),
        timestamp: block.timestamp.toISOString(),
        gasUsed: dataContractTransaction.gas_used,
        status: dataContractTransaction.status,
        error: dataContractTransaction.error,
        owner: {
          identifier: dataContractTransaction.owner,
          aliases: [
            {
              alias: 'alias.dash',
              contested: true,
              documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
              deleted: false,
              tombstoned: false,
              status: 'ok',
              timestamp: aliasTimestamp.toISOString()
            }
          ]
        },
        shielded: null
      }

      assert.deepEqual({ transactions: [expectedTransaction] }, body)
    })

    it('should search block by height', async () => {
      const { body } = await client.get(`/search?query=${block.height}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedBlock = {
        header: {
          hash: block.hash,
          height: block.height,
          timestamp: block.timestamp.toISOString(),
          blockVersion: block.block_version,
          appVersion: block.app_version,
          l1LockedHeight: block.l1_locked_height,
          validator: block.validator,
          totalGasUsed: 0,
          appHash: block.app_hash,
          quorumHash: block.quorum_hash
        },
        txs: [identityTransaction.hash, dataContractTransaction.hash, documentTransaction.hash]
      }

      assert.deepEqual({ blocks: [expectedBlock] }, body)
    })

    it('should search by data contract', async () => {
      const { body } = await client.get(`/search?query=${dataContract.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedDataContract = {
        identifier: dataContract.identifier,
        name: dataContract.name,
        owner: {
          identifier: identity.identifier.trim(),
          aliases: [
            {
              alias: 'alias.dash',
              contested: true,
              documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
              deleted: false,
              tombstoned: false,
              status: 'ok',
              timestamp: aliasTimestamp.toISOString()
            }
          ]
        },
        schema: JSON.stringify(dataContract.schema),
        version: 0,
        txHash: dataContractTransaction.hash,
        timestamp: block.timestamp.toISOString(),
        isSystem: false,
        documentsCount: 1,
        keywords: dataContract.keywords ?? [],
        tokensCount: 1,
        averageGasUsed: 0,
        description: dataContract.description ?? null,
        identitiesInteracted: 1,
        totalGasUsed: 0,
        topIdentity: {
          identifier: identity.identifier.trim(),
          aliases: [
            {
              alias: 'alias.dash',
              contested: true,
              documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
              deleted: false,
              tombstoned: false,
              status: 'ok',
              timestamp: aliasTimestamp.toISOString()
            }
          ]
        },
        groups: null,
        tokens: [{
          identifier: TokenConfigurationWASM.calculateTokenId(dataContract.identifier, 29).base58(),
          position: 29,
          timestamp: null,
          description: null,
          localizations: {
            en: {
              pluralForm: 'tests',
              singularForm: 'test',
              shouldCapitalize: true
            }
          },
          baseSupply: '1000',
          totalSupply: '1000',
          maxSupply: '1010',
          owner: {
            identifier: identity.identifier,
            aliases: [
              {
                alias: 'alias.dash',
                status: 'ok',
                timestamp: aliasTimestamp.toISOString(),
                documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                deleted: false,
                tombstoned: false,
                contested: true
              }
            ]
          },
          mintable: false,
          burnable: false,
          freezable: false,
          unfreezable: false,
          destroyable: false,
          allowedEmergencyActions: false,
          dataContractIdentifier: dataContract.identifier,
          changeMaxSupply: true,
          totalGasUsed: null,
          mainGroup: null,
          totalTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalBurnTransitionsCount: null,
          decimals: 1000,
          perpetualDistribution: null,
          preProgrammedDistribution: null,
          price: null,
          prices: null
        }]
      }

      assert.deepEqual(body, { dataContracts: [expectedDataContract] })
    })

    it('should search by data contract name', async () => {
      const { body } = await client.get('/search?query=testContract')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedDataContract = {
        identifier: dataContract.identifier,
        name: dataContract.name,
        owner: identity.identifier.trim(),
        schema: JSON.stringify(dataContract.schema),
        version: 0,
        txHash: dataContractTransaction.hash,
        timestamp: block.timestamp.toISOString(),
        isSystem: false,
        documentsCount: 1,
        keywords: dataContract.keywords ?? [],
        tokensCount: 1,
        averageGasUsed: null,
        description: dataContract.description ?? null,
        identitiesInteracted: null,
        totalGasUsed: null,
        topIdentity: null,
        groups: null,
        tokens: null
      }

      assert.deepEqual({ dataContracts: [expectedDataContract] }, body)
    })

    it('should search by data contract description', async () => {
      const { body } = await client.get('/search?query=contract for test')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedDataContract = {
        identifier: dataContract.identifier,
        name: dataContract.name,
        owner: identity.identifier.trim(),
        schema: JSON.stringify(dataContract.schema),
        version: 0,
        txHash: dataContractTransaction.hash,
        timestamp: block.timestamp.toISOString(),
        isSystem: false,
        documentsCount: null,
        keywords: dataContract.keywords ?? [],
        tokensCount: null,
        averageGasUsed: null,
        description: dataContract.description ?? null,
        identitiesInteracted: null,
        totalGasUsed: null,
        topIdentity: null,
        groups: null,
        tokens: null
      }

      assert.deepEqual({ dataContracts: [expectedDataContract] }, body)
    })

    it('should search by data contract keyword', async () => {
      const { body } = await client.get('/search?query=dummy contract')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedDataContract = {
        identifier: dataContract.identifier,
        name: dataContract.name,
        owner: identity.identifier.trim(),
        schema: JSON.stringify(dataContract.schema),
        version: 0,
        txHash: dataContractTransaction.hash,
        timestamp: block.timestamp.toISOString(),
        isSystem: false,
        documentsCount: null,
        keywords: dataContract.keywords ?? [],
        tokensCount: null,
        averageGasUsed: null,
        description: dataContract.description ?? null,
        identitiesInteracted: null,
        totalGasUsed: null,
        topIdentity: null,
        groups: null,
        tokens: null
      }

      assert.deepEqual({ dataContracts: [expectedDataContract] }, body)
    })

    it('should search by document', async () => {
      const { body } = await client.get(`/search?query=${document.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedDataContract = {
        identifier: document.identifier,
        dataContractIdentifier: dataContract.identifier,
        revision: 1,
        txHash: document.state_transition_hash,
        deleted: document.deleted,
        data: JSON.stringify(document.data),
        timestamp: new Date(0).toISOString(),
        system: false,
        entropy: 'f09a3ceacaa2f12b9879ba223d5b8c66c3106efe58edc511556f31ee9676412b',
        prefundedVotingBalance: null,
        documentTypeName: document.document_type_name,
        transitionType: BatchEnum[0],
        owner: {
          identifier: document.owner,
          aliases: [
            {
              alias: 'alias.dash',
              contested: true,
              documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
              deleted: false,
              tombstoned: false,
              status: 'ok',
              timestamp: aliasTimestamp.toISOString()
            }
          ]
        },
        gasUsed: null,
        totalGasUsed: 0,
        price: null,
        identityContractNonce: null
      }

      assert.deepEqual({ documents: [expectedDataContract] }, body)
    })

    it('should search by identity DPNS', async () => {
      mock.method(IdentitiesController.prototype, 'getIdentityBalance', async () => 0)

      const { body } = await client.get(`/search?query=${identityAlias.alias}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedIdentity = [{
        identifier: identity.identifier,
        alias: identityAlias.alias,
        status: {
          alias: identityAlias.alias,
          contested: false,
          deleted: false,
          status: 'ok',
          timestamp: block.timestamp.toISOString(),
          tombstoned: false,
          txHash: identityTransaction.hash
        }
      }]

      assert.deepEqual({ identities: expectedIdentity }, body)
    })

    it('should return the same DPNS aliases for equivalent name prefixes', async (t) => {
      const aliases = ['Anton.dash', 'ant0nio.dash']
      t.after(() => knex('identity_aliases').whereIn('alias', aliases).delete())

      for (const alias of aliases) {
        await fixtures.identity_alias(knex, {
          alias,
          identity,
          state_transition_hash: identityTransaction.hash
        })
      }

      const { body: byName } = await client.get('/search?query=anton').expect(200)
      const { body: byNormalizedName } = await client.get('/search?query=ant0n').expect(200)

      assert.deepEqual(byNormalizedName, byName)
      assert.deepEqual(byName.identities.map(row => row.alias).sort(), aliases)

      const { body } = await client.get('/dpns/identity?dpns=ANT0N10.DASH').expect(200)
      assert.deepEqual(body.map(row => row.alias), ['ant0nio.dash'])
    })

    it('should search identity', async () => {
      const mockIdentity = new IdentityWASM('5DbLwAxGBzUzo81VewMUwn4b5P4bpv9FNFybi25XB5Bk')

      mockIdentity.revision = 123n

      mock.method(IdentitiesController.prototype, 'getIdentityBalance', async () => 0n)
      mock.method(IdentitiesController.prototype, 'getIdentityNonce', async () => 0n)
      mock.method(IdentitiesController.prototype, 'getIdentityByIdentifier', async () => mockIdentity)

      const { body } = await client.get(`/search?query=${identity.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedIdentity = {
        identifier: identity.identifier,
        revision: '123',
        nonce: '0',
        balance: '0',
        timestamp: block.timestamp.toISOString(),
        txHash: identityTransaction.hash,
        totalTxs: 51,
        totalTransfers: 0,
        totalDocuments: 1,
        totalDataContracts: 1,
        isSystem: false,
        owner: identity.identifier,
        aliases: [{
          alias: 'dpns.dash',
          contested: false,
          deleted: false,
          status: 'ok',
          timestamp: '1970-01-01T00:00:00.000Z',
          tombstoned: false,
          txHash: identityTransaction.hash
        }],
        totalGasSpent: 480000,
        averageGasSpent: 9412,
        totalTopUpsAmount: 0,
        totalWithdrawalsAmount: 0,
        lastWithdrawalHash: null,
        publicKeys: [],
        fundingCoreTx: null,
        lastWithdrawalTimestamp: null,
        totalTopUps: 0,
        totalWithdrawals: 0,
        type: 'regular'
      }

      assert.deepEqual(body, { identities: [expectedIdentity] })
    })

    it('should search platform address bech32m', async () => {
      mock.method(PlatformAddressesController.prototype, 'getAddressInfo', async () => {
        return {
          address: {
            toAddress: () => platformAddress.address,
            toBech32m: () => platformAddress.bech32m_address
          },
          nonce: 12,
          balance: BigInt(111111)
        }
      })

      const { body } = await client.get(`/search?query=${platformAddress.bech32m_address}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedAddress = {
        base58Address: platformAddress.address,
        bech32mAddress: platformAddress.bech32m_address,
        totalTxs: 0,
        incomingTxs: 0,
        outgoingTxs: 0,
        nonce: 12,
        balance: '111111',
        // an address with no transitions has moved zero credits, not an unknown amount
        totalIncomingAmount: '0',
        totalOutgoingAmount: '0'
      }

      assert.deepEqual(body, { platformAddresses: [expectedAddress] })
    })

    it('should search token', async () => {
      const { body } = await client.get(`/search?query=${token.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedToken = {
        localizations: {
          en: {
            pluralForm: 'tests',
            singularForm: 'test',
            shouldCapitalize: true
          }
        },
        identifier: token.identifier,
        position: 29,
        timestamp: block.timestamp.toISOString(),
        description: null,
        baseSupply: '1000',
        maxSupply: '1010',
        totalSupply: '1000',
        owner: {
          identifier: '11111111111111111111111111111111',
          aliases: [
            {
              alias: 'alias.dash',
              contested: true,
              documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
              deleted: false,
              tombstoned: false,
              status: 'ok',
              timestamp: aliasTimestamp.toISOString()
            }
          ]
        },
        mintable: false,
        burnable: false,
        freezable: false,
        unfreezable: false,
        destroyable: false,
        allowedEmergencyActions: false,
        dataContractIdentifier: dataContract.identifier,
        changeMaxSupply: true,
        totalGasUsed: 0,
        mainGroup: null,
        totalTransitionsCount: 0,
        decimals: 1000,
        totalFreezeTransitionsCount: 0,
        totalBurnTransitionsCount: 0,
        preProgrammedDistribution: null,
        perpetualDistribution: {
          functionName: 'FixedAmount',
          functionValue: {
            amount: '100'
          },
          interval: 100,
          recipientType: 'ContractOwner',
          recipientValue: null,
          type: 'BlockBasedDistribution'
        },
        price: null,
        prices: null
      }

      assert.deepEqual({ tokens: [expectedToken] }, body)
    })

    it('should search token by name', async () => {
      const { body } = await client.get('/search?query=test')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedToken = {
        localizations: {
          en: {
            pluralForm: 'tests',
            singularForm: 'test',
            shouldCapitalize: true
          }
        },
        identifier: token.identifier,
        position: 29,
        timestamp: block.timestamp.toISOString(),
        description: null,
        baseSupply: '1000',
        maxSupply: '1010',
        totalSupply: '1000',
        owner: {
          identifier: '11111111111111111111111111111111',
          aliases: [
            {
              alias: 'alias.dash',
              contested: true,
              documentId: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
              deleted: false,
              tombstoned: false,
              status: 'ok',
              timestamp: aliasTimestamp.toISOString()
            }
          ]
        },
        mintable: false,
        burnable: false,
        freezable: false,
        unfreezable: false,
        destroyable: false,
        allowedEmergencyActions: false,
        dataContractIdentifier: dataContract.identifier,
        changeMaxSupply: true,
        totalGasUsed: null,
        mainGroup: null,
        totalTransitionsCount: null,
        decimals: 1000,
        totalFreezeTransitionsCount: null,
        totalBurnTransitionsCount: null,
        preProgrammedDistribution: null,
        perpetualDistribution: {
          functionName: 'FixedAmount',
          functionValue: {
            amount: '100'
          },
          interval: 100,
          recipientType: 'ContractOwner',
          recipientValue: null,
          type: 'BlockBasedDistribution'
        },
        price: null,
        prices: null
      }

      const expectedDataContract = {
        identifier: dataContract.identifier,
        name: dataContract.name,
        owner: identity.identifier.trim(),
        schema: JSON.stringify(dataContract.schema),
        version: 0,
        txHash: dataContractTransaction.hash,
        timestamp: block.timestamp.toISOString(),
        isSystem: false,
        documentsCount: 1,
        keywords: dataContract.keywords ?? [],
        tokensCount: 1,
        averageGasUsed: null,
        description: dataContract.description ?? null,
        identitiesInteracted: null,
        totalGasUsed: null,
        topIdentity: null,
        groups: null,
        tokens: null
      }

      assert.deepEqual({ tokens: [expectedToken], dataContracts: [expectedDataContract] }, body)
    })
  })

  describe('getStatus()', async () => {
    it('should return status', async () => {
      const mockTDStatus = {
        version: 'v2.0.0',
        highestBlock: {
          height: 1337,
          hash: 'DEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEF',
          timestamp: new Date().toISOString()
        }
      }
      const mockDapiStatus = {
        version: {
          software: {
            tenderdash: '1.4.0',
            dapi: '1.5.1',
            drive: '1.6.2'
          },
          protocol: {
            tenderdash: {
              p2p: 10,
              block: 14
            },
            drive: {
              latest: 6,
              current: 10
            }
          }
        }
      }

      mock.reset()
      mock.method(NodeController.prototype, 'totalCredits', async () => 0)
      mock.method(NodeController.prototype, 'status', async () => null)
      mock.method(NodeController.prototype, 'getEpochsInfo', async () => [{
        number: 0,
        firstBlockHeight: 0,
        firstCoreBlockHeight: 0,
        startTime: 0,
        feeMultiplier: 0,
        nextEpoch: 0
      }])
      mock.method(tenderdashRpc, 'getStatus', async () => (mockTDStatus))
      mock.method(tenderdashRpc, 'getBlockByHeight', async () => ({
        block: {
          header: {
            time: new Date(0).toISOString()
          }
        }
      }))

      const { body } = await client.get('/status')
        // syncing
        .expect(503)
        .expect('Content-Type', 'application/json; charset=utf-8')

      const expectedStats = {
        epoch: {
          number: 0,
          firstBlockHeight: '0',
          firstCoreBlockHeight: 0,
          startTime: 0,
          feeMultiplier: '0',
          endTime: null,
          totalBlocksInEpoch: null,
          totalProcessingFees: null,
          totalDistributedStorageFees: null,
          totalCreatedStorageFees: null,
          coreBlockRewards: null,
          blockProposers: null
        },
        identitiesCount: 1,
        transactionsCount: 51,
        totalCredits: '0',
        totalCollectedFeesDay: 240000,
        transfersCount: 0,
        dataContractsCount: 1,
        documentsCount: 1,
        network: null,
        indexer: {
          status: 'syncing',
          syncProgress: (blocks.length) / mockTDStatus?.highestBlock?.height * 100
        },
        api: {
          version: require('../../package.json').version,
          block: {
            height: blocks.length,
            hash: blocks[blocks.length - 1].hash,
            timestamp: blocks[blocks.length - 1].timestamp.toISOString()
          }
        },
        tenderdash: {
          version: mockDapiStatus.version.tenderdashVersion ?? null,
          block: {
            height: mockTDStatus?.highestBlock?.height,
            hash: mockTDStatus?.highestBlock?.hash,
            timestamp: mockTDStatus?.highestBlock?.timestamp
          }
        },
        versions: {
          software: {
            dapi: mockDapiStatus.version.dapiVersion ?? null,
            drive: mockDapiStatus.version.driveVersion ?? null,
            tenderdash: mockDapiStatus.version.tenderdashVersion ?? null
          },
          protocol: {
            tenderdash: {
              p2p: mockDapiStatus.version.tenderdashP2pProtocol ?? null,
              block: mockDapiStatus.version.tenderdashBlockProtocol ?? null
            },
            drive: {
              latest: mockDapiStatus.version.driveLatestProtocol ?? null,
              current: mockDapiStatus.version.driveCurrentProtocol ?? null
            }
          }
        }
      }

      assert.deepEqual(body, expectedStats)
    })
  })

  describe('quorums()', async () => {
    const currentQuorumHash = '0'.repeat(63) + '1'
    const upcomingQuorumHash = '0'.repeat(63) + '2'

    const members = ['a'.repeat(64), 'b'.repeat(64)]

    before(() => {
      mock.method(tenderdashRpc, 'getValidators', async () => ({
        quorumHash: currentQuorumHash,
        quorumType: 6,
        validators: [{ pro_tx_hash: members[0].toUpperCase() }]
      }))

      mock.method(DashCoreRPC, 'getQuorumsListExtended', async () => ({
        llmq_25_67: [
          {
            [currentQuorumHash]: {
              creationHeight: 2,
              minedBlockHash: 'c'.repeat(64),
              numValidMembers: 1,
              healthRatio: '1.00'
            }
          },
          {
            [upcomingQuorumHash]: {
              creationHeight: 1,
              minedBlockHash: 'd'.repeat(64),
              numValidMembers: 1,
              healthRatio: '0.50'
            }
          }
        ]
      }))

      mock.method(DashCoreRPC, 'getQuorumInfo', async (quorumHash) => ({
        height: 1,
        type: 'llmq_25_67',
        quorumHash,
        quorumIndex: 0,
        minedBlock: 'c'.repeat(64),
        quorumPublicKey: 'e'.repeat(96),
        members: [{
          proTxHash: quorumHash.toUpperCase() === currentQuorumHash ? members[0] : members[1],
          valid: true
        }]
      }))
    })

    it('should return active platform quorums newest first, without members', async () => {
      const { body } = await client.get('/quorums')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.deepEqual(body, [
        {
          blockHeight: 1,
          creationHeight: 2,
          minedBlockHash: 'c'.repeat(64),
          numValidMembers: 1,
          healthRatio: '1.00',
          type: 'llmq_25_67',
          quorumHash: currentQuorumHash,
          quorumIndex: 0,
          quorumPublicKey: 'e'.repeat(96),
          previousConsecutiveDKGFailures: null,
          isCurrent: true
        },
        {
          blockHeight: 1,
          creationHeight: 1,
          minedBlockHash: 'd'.repeat(64),
          numValidMembers: 1,
          healthRatio: '0.50',
          type: 'llmq_25_67',
          quorumHash: upcomingQuorumHash,
          quorumIndex: 0,
          quorumPublicKey: 'e'.repeat(96),
          previousConsecutiveDKGFailures: null,
          isCurrent: false
        }
      ])
    })

    it('should return the quorum currently holding the validator set', async () => {
      const { body } = await client.get('/quorums/current')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.quorumHash, currentQuorumHash)
      assert.equal(body.isCurrent, true)
      assert.deepEqual(body.members, [{ proTxHash: members[0].toUpperCase(), valid: true }])
    })

    it('should return quorum by hash with its members', async () => {
      const { body } = await client.get(`/quorum/${upcomingQuorumHash}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.quorumHash, upcomingQuorumHash)
      assert.equal(body.isCurrent, false)
      assert.deepEqual(body.members, [{ proTxHash: members[1].toUpperCase(), valid: true }])
    })

    it('should return 404 for a quorum that is not active', async () => {
      await client.get(`/quorum/${'f'.repeat(64)}`)
        .expect(404)
        .expect('Content-Type', 'application/json; charset=utf-8')
    })
  })
})
