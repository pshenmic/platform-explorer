const { describe, it, before, after, mock } = require('node:test')
const assert = require('node:assert').strict
const supertest = require('supertest')
const server = require('../../src/server')
const fixtures = require('../utils/fixtures')
const mockDocumentsQuery = require('../utils/mockDocumentsQuery')
const { getKnex } = require('../../src/utils')
const BatchEnum = require('../../src/enums/BatchEnum')
const { IdentifierWASM, TokenConfigurationWASM } = require('pshenmic-dpp')
const { DocumentsController } = require('dash-platform-sdk/src/documents')
const { TokensController } = require('dash-platform-sdk/src/tokens')
const { DataContractsController } = require('dash-platform-sdk/src/dataContracts')

describe('Tokens', () => {
  let app
  let client
  let knex

  let identity
  let identities
  let block
  let dataContract
  let tokens

  let aliasTimestamp

  before(async () => {
    tokens = []
    identities = []

    aliasTimestamp = new Date()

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

    await fixtures.cleanup(knex)

    block = await fixtures.block(knex)

    identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

    dataContract = await fixtures.dataContract(knex, {
      owner: identity.identifier
    })

    for (let i = 0; i < 30; i++) {
      let tokenTransition

      const stateTransition = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        data: 'AAABB/ElAIxLgoxYzc+KXVe7+xw3ml3m11Rozv7zfz4qlh8BAAAAAAEBAAABAXGZ8faEBMhuz2DZy5Ou8xj6DysI5Z/9F2ve9DFU/95rAAEKd2l0aGRyYXdhbBYHEgtkZXNjcmlwdGlvbhKAV2l0aGRyYXdhbCBkb2N1bWVudCB0byB0cmFjayB1bmRlcmx5aW5nIHdpdGhkcmF3YWwgdHJhbnNhY3Rpb25zLiBXaXRoZHJhd2FscyBzaG91bGQgYmUgY3JlYXRlZCB3aXRoIElkZW50aXR5V2l0aGRyYXdhbFRyYW5zaXRpb24SF2NyZWF0aW9uUmVzdHJpY3Rpb25Nb2RlAwQSBHR5cGUSBm9iamVjdBIHaW5kaWNlcxUEFgMSBG5hbWUSDmlkZW50aXR5U3RhdHVzEgpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgZzdGF0dXMSA2FzYxYBEgokY3JlYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSDmlkZW50aXR5UmVjZW50Egpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MWARIGc3RhdHVzEgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSB3Bvb2xpbmcSCnByb3BlcnRpZXMVBBYBEgZzdGF0dXMSA2FzYxYBEgdwb29saW5nEgNhc2MWARIOY29yZUZlZVBlckJ5dGUSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSC3RyYW5zYWN0aW9uEgpwcm9wZXJ0aWVzFQIWARIGc3RhdHVzEgNhc2MWARIQdHJhbnNhY3Rpb25JbmRleBIDYXNjEgZ1bmlxdWUTABIKcHJvcGVydGllcxYHEhB0cmFuc2FjdGlvbkluZGV4FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEnlTZXF1ZW50aWFsIGluZGV4IG9mIGFzc2V0IHVubG9jayAod2l0aGRyYXdhbCkgdHJhbnNhY3Rpb24uIFBvcHVsYXRlZCB3aGVuIGEgd2l0aGRyYXdhbCBwb29sZWQgaW50byB3aXRoZHJhd2FsIHRyYW5zYWN0aW9uEgdtaW5pbXVtAwISCHBvc2l0aW9uAwASFXRyYW5zYWN0aW9uU2lnbkhlaWdodBYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhIvVGhlIENvcmUgaGVpZ2h0IG9uIHdoaWNoIHRyYW5zYWN0aW9uIHdhcyBzaWduZWQSB21pbmltdW0DAhIIcG9zaXRpb24DAhIGYW1vdW50FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEhpUaGUgYW1vdW50IHRvIGJlIHdpdGhkcmF3bhIHbWluaW11bQP7B9ASCHBvc2l0aW9uAwQSDmNvcmVGZWVQZXJCeXRlFgUSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uElBUaGlzIGlzIHRoZSBmZWUgdGhhdCB5b3UgYXJlIHdpbGxpbmcgdG8gc3BlbmQgZm9yIHRoaXMgdHJhbnNhY3Rpb24gaW4gRHVmZnMvQnl0ZRIHbWluaW11bQMCEgdtYXhpbXVtA/0AAAAB/////hIIcG9zaXRpb24DBhIHcG9vbGluZxYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhJOVGhpcyBpbmRpY2F0ZWQgdGhlIGxldmVsIGF0IHdoaWNoIFBsYXRmb3JtIHNob3VsZCB0cnkgdG8gcG9vbCB0aGlzIHRyYW5zYWN0aW9uEgRlbnVtFQMDAAMCAwQSCHBvc2l0aW9uAwgSDG91dHB1dFNjcmlwdBYFEgR0eXBlEgVhcnJheRIJYnl0ZUFycmF5EwESCG1pbkl0ZW1zAy4SCG1heEl0ZW1zAzISCHBvc2l0aW9uAwoSBnN0YXR1cxYEEgR0eXBlEgdpbnRlZ2VyEgRlbnVtFQUDAAMCAwQDBgMIEgtkZXNjcmlwdGlvbhJDMCAtIFBlbmRpbmcsIDEgLSBTaWduZWQsIDIgLSBCcm9hZGNhc3RlZCwgMyAtIENvbXBsZXRlLCA0IC0gRXhwaXJlZBIIcG9zaXRpb24DDBIUYWRkaXRpb25hbFByb3BlcnRpZXMTABIIcmVxdWlyZWQVBxIKJGNyZWF0ZWRBdBIKJHVwZGF0ZWRBdBIGYW1vdW50Eg5jb3JlRmVlUGVyQnl0ZRIHcG9vbGluZxIMb3V0cHV0U2NyaXB0EgZzdGF0dXMAAAAAAAAAAQAAAAECZW4AAQV0b2tlbgZ0b2tlbnMBAAAAAQEBAQAAAQEBAQEBAAAAAAABAQEAAAAAAAEBAQAAAAAAAQEBAQAAAAEBAQAAAAEBAQAAAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAABBG5vdGUAABIAAkEgb0tBVP6C6SuQ546sZq7bRYDt4+gShWY4ajVH4eKUwbYWblZRoVKYmQbfdoqy5wUIlOeBPMM43jYQ/BdmvOeiEQ==',
        type: 0,
        gas_used: 1111,
        owner: identity.identifier
      })

      const token = await fixtures.token(knex, {
        position: 29,
        owner: identity.identifier,
        identifier: 'BZZUT4W8mPvH7bs7hCu3FtQVaKeZEtLbNHC2kESvNoEv',
        data_contract_id: dataContract.id,
        decimals: i,
        base_supply: (i + 1) * 1000,
        state_transition_hash: stateTransition?.hash,
        name: `test${i}`
      })

      if (i > 15) {
        tokenTransition = await fixtures.tokeTransition(knex, {
          token_identifier: token.identifier,
          owner: identity.identifier,
          action: 8,
          state_transition_hash: stateTransition?.hash,
          token_contract_position: token.position,
          data_contract_id: dataContract.id
        })
      }

      tokens.push({ token, stateTransition, tokenTransition, dataContract })
    }

    for (let i = 0; i < 5; i++) {
      const stateTransition = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        data:
          i % 2 === 0
            ? 'AgG5BZwAg32+HPkczu8vW/+JvgoxqyypH+IC1KWlLtXX+AEBCgAACwDzGOdLDmuMO+LzhxqoUD27hy0iOXXmTgtqUBfkbuocK1qATLyeQ7SGhaPaequ9LTc28gNTVAJVI/372kNoKvmPAAEBBAH9AAABF2WS4AAC/QAAAEXZZLgACv0AAABJG9vEAPwF9eEA/QAAAAJUC+QAAAABQR8uWDXdK0f/ZYsZPfKK3JTUJqEZs1zMPY6OVbzRQ2nDoyggK6X0sUpl3fOkf0v1sAyYDKiDp0LLyqJECrIPg4VS'
            : 'AgH0Z0dWPzi+nB/g9cz0JvDSstQcBxUflSKbAKmE+PjyJAEBCgAAAgAJZIbY2wo/Shtxo0mIuagf9Ro+X89oUbKos8GVbeY0uFYAWtls/LUGnuwod79+fX4OQgW8rj/Az8rO4twC5kZnAAEACgABBUEfVJP/Rc/YDMRnDXAlU1bDHHGmBIWjCyx3LfnMSeaMZLokSZt6hRsN7cxVL6O9t5n2PoXZ46VYnUXSeeNkNJuzLg==',
        type: 0,
        gas_used: 1111,
        owner: identity.identifier
      })

      const token = await fixtures.token(knex, {
        position: 29,
        identifier: 'BZZUT4W8mPvH7bs7hCu3FtQVaKeZEtLbNHC2kESvNoEv',
        owner: identity.identifier,
        data_contract_id: dataContract.id,
        decimals: i,
        base_supply: (i + 1) * 1000,
        state_transition_hash: stateTransition?.hash
      })

      const tokenTransition = await fixtures.tokeTransition(knex, {
        token_identifier: token.identifier,
        owner: identity.identifier,
        action: 10,
        state_transition_hash: stateTransition?.hash,
        token_contract_position: token.position,
        data_contract_id: dataContract.id
      })

      tokens.push({ token, stateTransition, tokenTransition, dataContract })
    }

    for (let i = 0; i < 5; i++) {
      const identity = await fixtures.identity(knex, {
        block_hash: block.hash,
        block_height: block.height
      })

      const stateTransition = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        data:
          i % 2 === 0
            ? 'AgG5BZwAg32+HPkczu8vW/+JvgoxqyypH+IC1KWlLtXX+AEBCgAACwDzGOdLDmuMO+LzhxqoUD27hy0iOXXmTgtqUBfkbuocK1qATLyeQ7SGhaPaequ9LTc28gNTVAJVI/372kNoKvmPAAEBBAH9AAABF2WS4AAC/QAAAEXZZLgACv0AAABJG9vEAPwF9eEA/QAAAAJUC+QAAAABQR8uWDXdK0f/ZYsZPfKK3JTUJqEZs1zMPY6OVbzRQ2nDoyggK6X0sUpl3fOkf0v1sAyYDKiDp0LLyqJECrIPg4VS'
            : 'AgH0Z0dWPzi+nB/g9cz0JvDSstQcBxUflSKbAKmE+PjyJAEBCgAAAgAJZIbY2wo/Shtxo0mIuagf9Ro+X89oUbKos8GVbeY0uFYAWtls/LUGnuwod79+fX4OQgW8rj/Az8rO4twC5kZnAAEACgABBUEfVJP/Rc/YDMRnDXAlU1bDHHGmBIWjCyx3LfnMSeaMZLokSZt6hRsN7cxVL6O9t5n2PoXZ46VYnUXSeeNkNJuzLg==',
        type: 0,
        gas_used: 1111,
        owner: identity.identifier
      })

      const token = await fixtures.token(knex, {
        position: 29,
        identifier: 'BZZUT4W8mPvH7bs7hCu3FtQVaKeZEtLbNHC2kESvNoEv',
        owner: identity.identifier,
        data_contract_id: dataContract.id,
        decimals: i,
        base_supply: (i + 1) * 1000,
        state_transition_hash: stateTransition?.hash,
        name: `token${i}`
      })

      const tokenTransition = await fixtures.tokeTransition(knex, {
        token_identifier: token.identifier,
        owner: identity.identifier,
        action: 10,
        state_transition_hash: stateTransition?.hash,
        token_contract_position: token.position,
        data_contract_id: dataContract.id
      })

      identities.push(identity)
      tokens.push({ token, stateTransition, tokenTransition, dataContract })
    }

    mock.method(TokensController.prototype, 'getIdentityTokensBalances', async () => null)
  })

  after(async () => {
    await knex.destroy()
    await server.stop()
  })

  describe('getTokens()', () => {
    it('should return default tokens set', async () => {
      const { body } = await client.get('/tokens')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, tokens.length)

      const expectedTokens = tokens
        .sort((a, b) => a.id - b.id)
        .slice(0, 10)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set with order desc', async () => {
      const { body } = await client.get('/tokens?order=desc')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, tokens.length)

      const expectedTokens = tokens
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 10)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set with order desc and custom limit', async () => {
      const { body } = await client.get('/tokens?order=desc&limit=3')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 3)
      assert.equal(body.pagination.total, tokens.length)

      const expectedTokens = tokens
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 3)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set with order desc and custom limit and pagination', async () => {
      const { body } = await client.get('/tokens?order=desc&limit=11&page=2')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 11)
      assert.equal(body.pagination.total, tokens.length)

      const expectedTokens = tokens
        .sort((a, b) => b.token.id - a.token.id)
        .slice(11, 22)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set with order desc and custom limit and filter by owner', async () => {
      const { body } = await client.get(`/tokens?order=desc&limit=11&page=1&owner=${identities[0].identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 11)
      assert.equal(body.pagination.total, 1)

      const expectedTokens = tokens
        .filter(({ token }) => token.owner === identities[0].identifier)
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 11)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set with order desc and custom limit with pagination and filter by owner', async () => {
      const { body } = await client.get(`/tokens?order=desc&limit=11&page=2&owner=${identity.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 11)
      assert.equal(body.pagination.total, 35)

      const expectedTokens = tokens
        .filter(({ token }) => token.owner === identity.identifier)
        .sort((a, b) => b.token.id - a.token.id)
        .slice(11, 22)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set with order desc and custom limit with pagination and filter by owner, position', async () => {
      const { body } = await client.get(`/tokens?order=desc&limit=11&page=2&owner=${identity.identifier}&position=29`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 11)
      assert.equal(body.pagination.total, 35)

      const expectedTokens = tokens
        .filter(({ token }) => token.owner === identity.identifier)
        .filter(({ token }) => token.position === 29)
        .sort((a, b) => b.token.id - a.token.id)
        .slice(11, 22)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set with order desc and custom limit and filter by owner, position, contract_id', async () => {
      const { body } = await client.get(`/tokens?order=desc&limit=11&page=1&owner=${identities[0].identifier}&position=29&contract_id=${dataContract.identifier}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 11)
      assert.equal(body.pagination.total, 1)

      const expectedTokens = tokens
        .filter(({ token }) => token.owner === identities[0].identifier)
        .filter(({ token }) => token.position === 29)
        .filter(({ token }) => token.data_contract_id === dataContract.id)
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 11)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set filter by name with order desc', async () => {
      const { body } = await client.get('/tokens?order=desc&limit=10&page=1&token_name=token')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, 5)

      const expectedTokens = tokens
        .filter(({ token }) => token.name?.includes('token'))
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 10)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return tokens set filter by incorrect case name with order desc', async () => {
      const { body } = await client.get('/tokens?order=desc&limit=10&page=1&token_name=TOKEN')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, 5)

      const expectedTokens = tokens
        .filter(({ token }) => token.name?.includes('token'))
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 10)
        .map(({ token }) => ({
          identifier: token.identifier,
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
          mainGroup: null,
          position: 29,
          description: null,
          changeMaxSupply: true,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalGasUsed: null,
          totalTransitionsCount: null,
          decimals: 1000,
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
          preProgrammedDistribution: null,
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })
  })

  describe('getTokenByIdentifier()', () => {
    let token

    before(async () => {
      const stateTransition = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        data: 'AAABB/ElAIxLgoxYzc+KXVe7+xw3ml3m11Rozv7zfz4qlh8BAAAAAAEBAAABAXGZ8faEBMhuz2DZy5Ou8xj6DysI5Z/9F2ve9DFU/95rAAEKd2l0aGRyYXdhbBYHEgtkZXNjcmlwdGlvbhKAV2l0aGRyYXdhbCBkb2N1bWVudCB0byB0cmFjayB1bmRlcmx5aW5nIHdpdGhkcmF3YWwgdHJhbnNhY3Rpb25zLiBXaXRoZHJhd2FscyBzaG91bGQgYmUgY3JlYXRlZCB3aXRoIElkZW50aXR5V2l0aGRyYXdhbFRyYW5zaXRpb24SF2NyZWF0aW9uUmVzdHJpY3Rpb25Nb2RlAwQSBHR5cGUSBm9iamVjdBIHaW5kaWNlcxUEFgMSBG5hbWUSDmlkZW50aXR5U3RhdHVzEgpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgZzdGF0dXMSA2FzYxYBEgokY3JlYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSDmlkZW50aXR5UmVjZW50Egpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MWARIGc3RhdHVzEgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSB3Bvb2xpbmcSCnByb3BlcnRpZXMVBBYBEgZzdGF0dXMSA2FzYxYBEgdwb29saW5nEgNhc2MWARIOY29yZUZlZVBlckJ5dGUSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSC3RyYW5zYWN0aW9uEgpwcm9wZXJ0aWVzFQIWARIGc3RhdHVzEgNhc2MWARIQdHJhbnNhY3Rpb25JbmRleBIDYXNjEgZ1bmlxdWUTABIKcHJvcGVydGllcxYHEhB0cmFuc2FjdGlvbkluZGV4FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEnlTZXF1ZW50aWFsIGluZGV4IG9mIGFzc2V0IHVubG9jayAod2l0aGRyYXdhbCkgdHJhbnNhY3Rpb24uIFBvcHVsYXRlZCB3aGVuIGEgd2l0aGRyYXdhbCBwb29sZWQgaW50byB3aXRoZHJhd2FsIHRyYW5zYWN0aW9uEgdtaW5pbXVtAwISCHBvc2l0aW9uAwASFXRyYW5zYWN0aW9uU2lnbkhlaWdodBYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhIvVGhlIENvcmUgaGVpZ2h0IG9uIHdoaWNoIHRyYW5zYWN0aW9uIHdhcyBzaWduZWQSB21pbmltdW0DAhIIcG9zaXRpb24DAhIGYW1vdW50FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEhpUaGUgYW1vdW50IHRvIGJlIHdpdGhkcmF3bhIHbWluaW11bQP7B9ASCHBvc2l0aW9uAwQSDmNvcmVGZWVQZXJCeXRlFgUSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uElBUaGlzIGlzIHRoZSBmZWUgdGhhdCB5b3UgYXJlIHdpbGxpbmcgdG8gc3BlbmQgZm9yIHRoaXMgdHJhbnNhY3Rpb24gaW4gRHVmZnMvQnl0ZRIHbWluaW11bQMCEgdtYXhpbXVtA/0AAAAB/////hIIcG9zaXRpb24DBhIHcG9vbGluZxYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhJOVGhpcyBpbmRpY2F0ZWQgdGhlIGxldmVsIGF0IHdoaWNoIFBsYXRmb3JtIHNob3VsZCB0cnkgdG8gcG9vbCB0aGlzIHRyYW5zYWN0aW9uEgRlbnVtFQMDAAMCAwQSCHBvc2l0aW9uAwgSDG91dHB1dFNjcmlwdBYFEgR0eXBlEgVhcnJheRIJYnl0ZUFycmF5EwESCG1pbkl0ZW1zAy4SCG1heEl0ZW1zAzISCHBvc2l0aW9uAwoSBnN0YXR1cxYEEgR0eXBlEgdpbnRlZ2VyEgRlbnVtFQUDAAMCAwQDBgMIEgtkZXNjcmlwdGlvbhJDMCAtIFBlbmRpbmcsIDEgLSBTaWduZWQsIDIgLSBCcm9hZGNhc3RlZCwgMyAtIENvbXBsZXRlLCA0IC0gRXhwaXJlZBIIcG9zaXRpb24DDBIUYWRkaXRpb25hbFByb3BlcnRpZXMTABIIcmVxdWlyZWQVBxIKJGNyZWF0ZWRBdBIKJHVwZGF0ZWRBdBIGYW1vdW50Eg5jb3JlRmVlUGVyQnl0ZRIHcG9vbGluZxIMb3V0cHV0U2NyaXB0EgZzdGF0dXMAAAAAAAAAAQAAAAECZW4AAQV0b2tlbgZ0b2tlbnMBAAAAAQEBAQAAAQEBAQEBAAAAAAABAQEAAAAAAAEBAQAAAAAAAQEBAQAAAAEBAQAAAAEBAQAAAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAABBG5vdGUAABIAAkEgb0tBVP6C6SuQ546sZq7bRYDt4+gShWY4ajVH4eKUwbYWblZRoVKYmQbfdoqy5wUIlOeBPMM43jYQ/BdmvOeiEQ==',
        type: 0,
        gas_used: 1111,
        owner: identity.identifier
      })

      token = await fixtures.token(knex, {
        position: 30,
        owner: identity.identifier,
        identifier: '8xapVbQzGxiA6o3t1mJ3e2eVthFphZEmTL5bWZ7jQ2nB',
        data_contract_id: dataContract.id,
        decimals: 1000,
        base_supply: 1000 * 1000,
        state_transition_hash: stateTransition?.hash,
        name: 'test_000'
      })
    })

    it('should return token by id', async () => {
      mock.method(DataContractsController.prototype, 'getDataContractByIdentifier', async () => ({
        ownerId: new IdentifierWASM('11111111111111111111111111111111'),
        id: new IdentifierWASM('9YmVyhsWkijVksa3gfgdegW8dQkJ864HQKPwdkRfGTP'),
        tokens: [
          {
            position: 30,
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

      const { body } = await client.get(`/token/${token.identifier}`)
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
        position: 30,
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

      assert.deepEqual(body, expectedToken)
    })

    it('should return token by id with single price', async () => {
      const stateTransition = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        data: 'AgH0Z0dWPzi+nB/g9cz0JvDSstQcBxUflSKbAKmE+PjyJAEBCgAAAgAJZIbY2wo/Shtxo0mIuagf9Ro+X89oUbKos8GVbeY0uFYAWtls/LUGnuwod79+fX4OQgW8rj/Az8rO4twC5kZnAAEACgABBUEfVJP/Rc/YDMRnDXAlU1bDHHGmBIWjCyx3LfnMSeaMZLokSZt6hRsN7cxVL6O9t5n2PoXZ46VYnUXSeeNkNJuzLg==',
        type: 0,
        gas_used: 1111,
        owner: identity.identifier
      })
      await fixtures.tokeTransition(knex, {
        token_identifier: token.identifier,
        owner: identity.identifier,
        action: 10,
        state_transition_hash: stateTransition?.hash,
        token_contract_position: token.position,
        data_contract_id: dataContract.id
      })

      const { body } = await client.get(`/token/${token.identifier}`)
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
        position: 30,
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
        totalGasUsed: 1111,
        mainGroup: null,
        totalTransitionsCount: 1,
        decimals: 1000,
        totalFreezeTransitionsCount: 0,
        totalBurnTransitionsCount: 0,
        price: '10',
        prices: null,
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
        }

      }

      assert.deepEqual(body, expectedToken)
    })

    it('should return token by id with multi price', async () => {
      const stateTransition = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        data: 'AgG5BZwAg32+HPkczu8vW/+JvgoxqyypH+IC1KWlLtXX+AEBCgAACwDzGOdLDmuMO+LzhxqoUD27hy0iOXXmTgtqUBfkbuocK1qATLyeQ7SGhaPaequ9LTc28gNTVAJVI/372kNoKvmPAAEBBAH9AAABF2WS4AAC/QAAAEXZZLgACv0AAABJG9vEAPwF9eEA/QAAAAJUC+QAAAABQR8uWDXdK0f/ZYsZPfKK3JTUJqEZs1zMPY6OVbzRQ2nDoyggK6X0sUpl3fOkf0v1sAyYDKiDp0LLyqJECrIPg4VS',
        type: 0,
        gas_used: 1111,
        owner: identity.identifier
      })
      await fixtures.tokeTransition(knex, {
        token_identifier: token.identifier,
        owner: identity.identifier,
        action: 10,
        state_transition_hash: stateTransition?.hash,
        token_contract_position: token.position,
        data_contract_id: dataContract.id
      })

      const { body } = await client.get(`/token/${token.identifier}`)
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
        position: 30,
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
        totalGasUsed: 2222,
        mainGroup: null,
        totalTransitionsCount: 2,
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
        prices: [
          {
            amount: '1',
            price: '1200000000000'
          },
          {
            amount: '2',
            price: '300000000000'
          },
          {
            amount: '10',
            price: '314000000000'
          },
          {
            amount: '100000000',
            price: '10000000000'
          }
        ]
      }

      assert.deepEqual(body, expectedToken)
    })

    it('should return token by id with transition', async () => {
      const { body } = await client.get(`/token/${token.identifier}`)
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
        position: 30,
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
        totalGasUsed: 2222,
        mainGroup: null,
        totalTransitionsCount: 2,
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
        prices: [
          {
            amount: '1',
            price: '1200000000000'
          },
          {
            amount: '2',
            price: '300000000000'
          },
          {
            amount: '10',
            price: '314000000000'
          },
          {
            amount: '100000000',
            price: '10000000000'
          }
        ]
      }

      assert.deepEqual(body, expectedToken)
    })

    it('should return token by id with transition and pre programmed distribution', async () => {
      mock.method(DataContractsController.prototype, 'getDataContractByIdentifier', async () => ({
        ownerId: new IdentifierWASM('11111111111111111111111111111111'),
        id: new IdentifierWASM('9YmVyhsWkijVksa3gfgdegW8dQkJ864HQKPwdkRfGTP'),
        tokens: [
          {
            position: 30,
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
                preProgrammedDistribution: {
                  distributions: {
                    1752571480493: {
                      AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW: 1n
                    },
                    1752571110493: {
                      AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW: 10n
                    }
                  }
                }
              },
              mainGroup: undefined
            }
          }
        ]
      }))

      const { body } = await client.get(`/token/${token.identifier}`)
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
        position: 30,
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
        totalGasUsed: 2222,
        mainGroup: null,
        totalTransitionsCount: 2,
        decimals: 1000,
        totalFreezeTransitionsCount: 0,
        totalBurnTransitionsCount: 0,
        perpetualDistribution: null,
        preProgrammedDistribution: [
          {
            out: [
              {
                identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                tokenAmount: '1'
              }
            ],
            timestamp: '2025-07-15T09:24:40.493Z'
          },
          {
            out: [
              {
                identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                tokenAmount: '10'
              }
            ],
            timestamp: '2025-07-15T09:18:30.493Z'
          }
        ],
        price: null,
        prices: [
          {
            amount: '1',
            price: '1200000000000'
          },
          {
            amount: '2',
            price: '300000000000'
          },
          {
            amount: '10',
            price: '314000000000'
          },
          {
            amount: '100000000',
            price: '10000000000'
          }
        ]
      }

      assert.deepEqual(body, expectedToken)
    })

    it('should return 404 on not found', async () => {
      await client.get('/token/444444446WCPE4h1AFPQBJ4Rje6TfZw8kiBzkSAzvmCL')
        .expect(404)
        .expect('Content-Type', 'application/json; charset=utf-8')
    })
  })

  describe('getTokensByName()', () => {
    before(async () => {
      // created by the getTokenByIdentifier() fixtures, matched by name as well
      tokens.push({ token: await knex('tokens').where('name', 'test_000').first() })

      // the tokens matched by name sit at positions 29 and 30 of the same contract
      const getDataContractByIdentifier = DataContractsController.prototype.getDataContractByIdentifier

      mock.method(DataContractsController.prototype, 'getDataContractByIdentifier', async (identifier) => {
        const dataContract = await getDataContractByIdentifier(identifier)

        return { ...dataContract, tokens: [29, 30].map(position => ({ ...dataContract.tokens[0], position })) }
      })
    })

    it('should return default list of tokens with name', async () => {
      const { body } = await client.get('/tokens/test/info')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, 31)

      const expectedTokens = tokens
        .filter(({ token }) => token.name?.includes('test'))
        .sort((a, b) => a.token.id - b.token.id)
        .slice(0, 10)
        .map(({ token }) => ({
          identifier: TokenConfigurationWASM.calculateTokenId(new IdentifierWASM('9YmVyhsWkijVksa3gfgdegW8dQkJ864HQKPwdkRfGTP'), token.position).base58(),
          position: token.position,
          timestamp: block.timestamp.toISOString(),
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
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          price: null,
          prices: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return default list of tokens with name with order desc', async () => {
      const { body } = await client.get('/tokens/test/info?order=desc')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, 31)

      const expectedTokens = tokens
        .filter(({ token }) => token.name?.includes('test'))
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 10)
        .map(({ token }) => ({
          identifier: TokenConfigurationWASM.calculateTokenId(new IdentifierWASM('9YmVyhsWkijVksa3gfgdegW8dQkJ864HQKPwdkRfGTP'), token.position).base58(),
          position: token.position,
          timestamp: block.timestamp.toISOString(),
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
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          price: null,
          prices: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return default list of tokens with name with order desc and custom page size', async () => {
      const { body } = await client.get('/tokens/test/info?order=desc&limit=11')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 11)
      assert.equal(body.pagination.total, 31)

      const expectedTokens = tokens
        .filter(({ token }) => token.name?.includes('test'))
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 11)
        .map(({ token }) => ({
          identifier: TokenConfigurationWASM.calculateTokenId(new IdentifierWASM('9YmVyhsWkijVksa3gfgdegW8dQkJ864HQKPwdkRfGTP'), token.position).base58(),
          position: token.position,
          timestamp: block.timestamp.toISOString(),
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
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          price: null,
          prices: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should return default list of tokens with name with order desc and custom page size and page number', async () => {
      const { body } = await client.get('/tokens/test/info?order=desc&limit=11&page=2')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 11)
      assert.equal(body.pagination.total, 31)

      const expectedTokens = tokens
        .filter(({ token }) => token.name?.includes('test'))
        .sort((a, b) => b.token.id - a.token.id)
        .slice(11, 22)
        .map(({ token }) => ({
          identifier: TokenConfigurationWASM.calculateTokenId(new IdentifierWASM('9YmVyhsWkijVksa3gfgdegW8dQkJ864HQKPwdkRfGTP'), token.position).base58(),
          position: token.position,
          timestamp: block.timestamp.toISOString(),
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
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          price: null,
          prices: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })
  })

  describe('getTokenTransitions()', () => {
    let token
    let tokenTransitions

    before(async () => {
      await fixtures.cleanup(knex)

      block = await fixtures.block(knex)

      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      const stateTransition = await fixtures.transaction(knex, {
        block_hash: block.hash,
        block_height: block.height,
        data: 'AAABB/ElAIxLgoxYzc+KXVe7+xw3ml3m11Rozv7zfz4qlh8BAAAAAAEBAAABAXGZ8faEBMhuz2DZy5Ou8xj6DysI5Z/9F2ve9DFU/95rAAEKd2l0aGRyYXdhbBYHEgtkZXNjcmlwdGlvbhKAV2l0aGRyYXdhbCBkb2N1bWVudCB0byB0cmFjayB1bmRlcmx5aW5nIHdpdGhkcmF3YWwgdHJhbnNhY3Rpb25zLiBXaXRoZHJhd2FscyBzaG91bGQgYmUgY3JlYXRlZCB3aXRoIElkZW50aXR5V2l0aGRyYXdhbFRyYW5zaXRpb24SF2NyZWF0aW9uUmVzdHJpY3Rpb25Nb2RlAwQSBHR5cGUSBm9iamVjdBIHaW5kaWNlcxUEFgMSBG5hbWUSDmlkZW50aXR5U3RhdHVzEgpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgZzdGF0dXMSA2FzYxYBEgokY3JlYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSDmlkZW50aXR5UmVjZW50Egpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MWARIGc3RhdHVzEgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSB3Bvb2xpbmcSCnByb3BlcnRpZXMVBBYBEgZzdGF0dXMSA2FzYxYBEgdwb29saW5nEgNhc2MWARIOY29yZUZlZVBlckJ5dGUSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSC3RyYW5zYWN0aW9uEgpwcm9wZXJ0aWVzFQIWARIGc3RhdHVzEgNhc2MWARIQdHJhbnNhY3Rpb25JbmRleBIDYXNjEgZ1bmlxdWUTABIKcHJvcGVydGllcxYHEhB0cmFuc2FjdGlvbkluZGV4FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEnlTZXF1ZW50aWFsIGluZGV4IG9mIGFzc2V0IHVubG9jayAod2l0aGRyYXdhbCkgdHJhbnNhY3Rpb24uIFBvcHVsYXRlZCB3aGVuIGEgd2l0aGRyYXdhbCBwb29sZWQgaW50byB3aXRoZHJhd2FsIHRyYW5zYWN0aW9uEgdtaW5pbXVtAwISCHBvc2l0aW9uAwASFXRyYW5zYWN0aW9uU2lnbkhlaWdodBYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhIvVGhlIENvcmUgaGVpZ2h0IG9uIHdoaWNoIHRyYW5zYWN0aW9uIHdhcyBzaWduZWQSB21pbmltdW0DAhIIcG9zaXRpb24DAhIGYW1vdW50FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEhpUaGUgYW1vdW50IHRvIGJlIHdpdGhkcmF3bhIHbWluaW11bQP7B9ASCHBvc2l0aW9uAwQSDmNvcmVGZWVQZXJCeXRlFgUSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uElBUaGlzIGlzIHRoZSBmZWUgdGhhdCB5b3UgYXJlIHdpbGxpbmcgdG8gc3BlbmQgZm9yIHRoaXMgdHJhbnNhY3Rpb24gaW4gRHVmZnMvQnl0ZRIHbWluaW11bQMCEgdtYXhpbXVtA/0AAAAB/////hIIcG9zaXRpb24DBhIHcG9vbGluZxYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhJOVGhpcyBpbmRpY2F0ZWQgdGhlIGxldmVsIGF0IHdoaWNoIFBsYXRmb3JtIHNob3VsZCB0cnkgdG8gcG9vbCB0aGlzIHRyYW5zYWN0aW9uEgRlbnVtFQMDAAMCAwQSCHBvc2l0aW9uAwgSDG91dHB1dFNjcmlwdBYFEgR0eXBlEgVhcnJheRIJYnl0ZUFycmF5EwESCG1pbkl0ZW1zAy4SCG1heEl0ZW1zAzISCHBvc2l0aW9uAwoSBnN0YXR1cxYEEgR0eXBlEgdpbnRlZ2VyEgRlbnVtFQUDAAMCAwQDBgMIEgtkZXNjcmlwdGlvbhJDMCAtIFBlbmRpbmcsIDEgLSBTaWduZWQsIDIgLSBCcm9hZGNhc3RlZCwgMyAtIENvbXBsZXRlLCA0IC0gRXhwaXJlZBIIcG9zaXRpb24DDBIUYWRkaXRpb25hbFByb3BlcnRpZXMTABIIcmVxdWlyZWQVBxIKJGNyZWF0ZWRBdBIKJHVwZGF0ZWRBdBIGYW1vdW50Eg5jb3JlRmVlUGVyQnl0ZRIHcG9vbGluZxIMb3V0cHV0U2NyaXB0EgZzdGF0dXMAAAAAAAAAAQAAAAECZW4AAQV0b2tlbgZ0b2tlbnMBAAAAAQEBAQAAAQEBAQEBAAAAAAABAQEAAAAAAAEBAQAAAAAAAQEBAQAAAAEBAQAAAAEBAQAAAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAABBG5vdGUAABIAAkEgb0tBVP6C6SuQ546sZq7bRYDt4+gShWY4ajVH4eKUwbYWblZRoVKYmQbfdoqy5wUIlOeBPMM43jYQ/BdmvOeiEQ==',
        type: 0,
        gas_used: 1111,
        owner: identity.identifier
      })

      const dataContract = await fixtures.dataContract(knex, {
        owner: identity.identifier
      })

      token = await fixtures.token(knex, {
        position: 30,
        owner: identity.identifier,
        identifier: '8xapVbQzGxiA6o3t1mJ3e2eVthFphZEmTL5bWZ7jQ2nB',
        data_contract_id: dataContract.id,
        decimals: 1000,
        base_supply: 1000 * 1000,
        state_transition_hash: stateTransition?.hash,
        name: 'test_000'
      })

      tokenTransitions = []

      for (let i = 0; i < 15; i++) {
        const stateTransition = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          data: 'AAABB/ElAIxLgoxYzc+KXVe7+xw3ml3m11Rozv7zfz4qlh8BAAAAAAEBAAABAXGZ8faEBMhuz2DZy5Ou8xj6DysI5Z/9F2ve9DFU/95rAAEKd2l0aGRyYXdhbBYHEgtkZXNjcmlwdGlvbhKAV2l0aGRyYXdhbCBkb2N1bWVudCB0byB0cmFjayB1bmRlcmx5aW5nIHdpdGhkcmF3YWwgdHJhbnNhY3Rpb25zLiBXaXRoZHJhd2FscyBzaG91bGQgYmUgY3JlYXRlZCB3aXRoIElkZW50aXR5V2l0aGRyYXdhbFRyYW5zaXRpb24SF2NyZWF0aW9uUmVzdHJpY3Rpb25Nb2RlAwQSBHR5cGUSBm9iamVjdBIHaW5kaWNlcxUEFgMSBG5hbWUSDmlkZW50aXR5U3RhdHVzEgpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgZzdGF0dXMSA2FzYxYBEgokY3JlYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSDmlkZW50aXR5UmVjZW50Egpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MWARIGc3RhdHVzEgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSB3Bvb2xpbmcSCnByb3BlcnRpZXMVBBYBEgZzdGF0dXMSA2FzYxYBEgdwb29saW5nEgNhc2MWARIOY29yZUZlZVBlckJ5dGUSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSC3RyYW5zYWN0aW9uEgpwcm9wZXJ0aWVzFQIWARIGc3RhdHVzEgNhc2MWARIQdHJhbnNhY3Rpb25JbmRleBIDYXNjEgZ1bmlxdWUTABIKcHJvcGVydGllcxYHEhB0cmFuc2FjdGlvbkluZGV4FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEnlTZXF1ZW50aWFsIGluZGV4IG9mIGFzc2V0IHVubG9jayAod2l0aGRyYXdhbCkgdHJhbnNhY3Rpb24uIFBvcHVsYXRlZCB3aGVuIGEgd2l0aGRyYXdhbCBwb29sZWQgaW50byB3aXRoZHJhd2FsIHRyYW5zYWN0aW9uEgdtaW5pbXVtAwISCHBvc2l0aW9uAwASFXRyYW5zYWN0aW9uU2lnbkhlaWdodBYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhIvVGhlIENvcmUgaGVpZ2h0IG9uIHdoaWNoIHRyYW5zYWN0aW9uIHdhcyBzaWduZWQSB21pbmltdW0DAhIIcG9zaXRpb24DAhIGYW1vdW50FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEhpUaGUgYW1vdW50IHRvIGJlIHdpdGhkcmF3bhIHbWluaW11bQP7B9ASCHBvc2l0aW9uAwQSDmNvcmVGZWVQZXJCeXRlFgUSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uElBUaGlzIGlzIHRoZSBmZWUgdGhhdCB5b3UgYXJlIHdpbGxpbmcgdG8gc3BlbmQgZm9yIHRoaXMgdHJhbnNhY3Rpb24gaW4gRHVmZnMvQnl0ZRIHbWluaW11bQMCEgdtYXhpbXVtA/0AAAAB/////hIIcG9zaXRpb24DBhIHcG9vbGluZxYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhJOVGhpcyBpbmRpY2F0ZWQgdGhlIGxldmVsIGF0IHdoaWNoIFBsYXRmb3JtIHNob3VsZCB0cnkgdG8gcG9vbCB0aGlzIHRyYW5zYWN0aW9uEgRlbnVtFQMDAAMCAwQSCHBvc2l0aW9uAwgSDG91dHB1dFNjcmlwdBYFEgR0eXBlEgVhcnJheRIJYnl0ZUFycmF5EwESCG1pbkl0ZW1zAy4SCG1heEl0ZW1zAzISCHBvc2l0aW9uAwoSBnN0YXR1cxYEEgR0eXBlEgdpbnRlZ2VyEgRlbnVtFQUDAAMCAwQDBgMIEgtkZXNjcmlwdGlvbhJDMCAtIFBlbmRpbmcsIDEgLSBTaWduZWQsIDIgLSBCcm9hZGNhc3RlZCwgMyAtIENvbXBsZXRlLCA0IC0gRXhwaXJlZBIIcG9zaXRpb24DDBIUYWRkaXRpb25hbFByb3BlcnRpZXMTABIIcmVxdWlyZWQVBxIKJGNyZWF0ZWRBdBIKJHVwZGF0ZWRBdBIGYW1vdW50Eg5jb3JlRmVlUGVyQnl0ZRIHcG9vbGluZxIMb3V0cHV0U2NyaXB0EgZzdGF0dXMAAAAAAAAAAQAAAAECZW4AAQV0b2tlbgZ0b2tlbnMBAAAAAQEBAQAAAQEBAQEBAAAAAAABAQEAAAAAAAEBAQAAAAAAAQEBAQAAAAEBAQAAAAEBAQAAAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAABBG5vdGUAABIAAkEgb0tBVP6C6SuQ546sZq7bRYDt4+gShWY4ajVH4eKUwbYWblZRoVKYmQbfdoqy5wUIlOeBPMM43jYQ/BdmvOeiEQ==',
          type: 0,
          gas_used: 1111,
          owner: identity.identifier
        })

        const tokenTransition = await fixtures.tokeTransition(knex, {
          token_identifier: token.identifier,
          owner: identity.identifier,
          action: i % 2 === 0 ? 9 : 6,
          amount: i * 100,
          state_transition_hash: stateTransition?.hash,
          token_contract_position: token.position,
          data_contract_id: dataContract.id
        })

        tokenTransitions.push({ tokenTransition, stateTransition })
      }
    })

    it('should allow to get default token transitions list', async () => {
      const { body } = await client.get(`/token/${token.identifier}/transitions`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, tokenTransitions.length)

      const expectedTransitions =
        tokenTransitions
          .slice(0, 10)
          .map(({ tokenTransition }) => ({
            amount: String(tokenTransition.amount ?? 0),
            recipient: tokenTransition.recipient,
            owner: {
              identifier: tokenTransition.owner,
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
            action: BatchEnum[tokenTransition.action + 6],
            stateTransitionHash: tokenTransition.state_transition_hash,
            timestamp: block.timestamp.toISOString(),
            publicNote: null
          }))

      assert.deepEqual(body.resultSet, expectedTransitions)
    })

    it('should allow to get default token transitions list with order desc', async () => {
      const { body } = await client.get(`/token/${token.identifier}/transitions?order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, tokenTransitions.length)

      const expectedTransitions =
        tokenTransitions
          .sort((a, b) => b.tokenTransition.id - a.tokenTransition.id)
          .slice(0, 10)
          .map(({ tokenTransition }) => ({
            amount: String(tokenTransition.amount ?? 0),
            recipient: tokenTransition.recipient,
            owner: {
              identifier: tokenTransition.owner,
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
            action: BatchEnum[tokenTransition.action + 6],
            stateTransitionHash: tokenTransition.state_transition_hash,
            timestamp: block.timestamp.toISOString(),
            publicNote: null
          }))

      assert.deepEqual(body.resultSet, expectedTransitions)
    })

    it('should allow to get default token transitions list with order desc and custom limit', async () => {
      const { body } = await client.get(`/token/${token.identifier}/transitions?order=desc&limit=7`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 7)
      assert.equal(body.pagination.total, tokenTransitions.length)

      const expectedTransitions =
        tokenTransitions
          .sort((a, b) => b.tokenTransition.id - a.tokenTransition.id)
          .slice(0, 7)
          .map(({ tokenTransition }) => ({
            amount: String(tokenTransition.amount ?? 0),
            recipient: tokenTransition.recipient,
            owner: {
              identifier: tokenTransition.owner,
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
            action: BatchEnum[tokenTransition.action + 6],
            stateTransitionHash: tokenTransition.state_transition_hash,
            timestamp: block.timestamp.toISOString(),
            publicNote: null
          }))

      assert.deepEqual(body.resultSet, expectedTransitions)
    })

    it('should allow to get default token transitions list with order desc and custom limit and custom page', async () => {
      const { body } = await client.get(`/token/${token.identifier}/transitions?order=desc&limit=7&page=2`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 7)
      assert.equal(body.pagination.total, tokenTransitions.length)

      const expectedTransitions =
        tokenTransitions
          .sort((a, b) => b.tokenTransition.id - a.tokenTransition.id)
          .slice(7, 14)
          .map(({ tokenTransition }) => ({
            amount: String(tokenTransition.amount ?? 0),
            recipient: tokenTransition.recipient,
            owner: {
              identifier: tokenTransition.owner,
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
            action: BatchEnum[tokenTransition.action + 6],
            stateTransitionHash: tokenTransition.state_transition_hash,
            timestamp: block.timestamp.toISOString(),
            publicNote: null
          }))

      assert.deepEqual(body.resultSet, expectedTransitions)
    })
  }, 'getTokenTransitions()')

  describe('getTokensByIdentity()', () => {
    let dataContracts

    before(async () => {
      dataContracts = []

      await fixtures.cleanup(knex)

      block = await fixtures.block(knex)

      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      for (let i = 0; i < 30; i++) {
        const stateTransition = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          data: 'AAABB/ElAIxLgoxYzc+KXVe7+xw3ml3m11Rozv7zfz4qlh8BAAAAAAEBAAABAXGZ8faEBMhuz2DZy5Ou8xj6DysI5Z/9F2ve9DFU/95rAAEKd2l0aGRyYXdhbBYHEgtkZXNjcmlwdGlvbhKAV2l0aGRyYXdhbCBkb2N1bWVudCB0byB0cmFjayB1bmRlcmx5aW5nIHdpdGhkcmF3YWwgdHJhbnNhY3Rpb25zLiBXaXRoZHJhd2FscyBzaG91bGQgYmUgY3JlYXRlZCB3aXRoIElkZW50aXR5V2l0aGRyYXdhbFRyYW5zaXRpb24SF2NyZWF0aW9uUmVzdHJpY3Rpb25Nb2RlAwQSBHR5cGUSBm9iamVjdBIHaW5kaWNlcxUEFgMSBG5hbWUSDmlkZW50aXR5U3RhdHVzEgpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgZzdGF0dXMSA2FzYxYBEgokY3JlYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSDmlkZW50aXR5UmVjZW50Egpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MWARIGc3RhdHVzEgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSB3Bvb2xpbmcSCnByb3BlcnRpZXMVBBYBEgZzdGF0dXMSA2FzYxYBEgdwb29saW5nEgNhc2MWARIOY29yZUZlZVBlckJ5dGUSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSC3RyYW5zYWN0aW9uEgpwcm9wZXJ0aWVzFQIWARIGc3RhdHVzEgNhc2MWARIQdHJhbnNhY3Rpb25JbmRleBIDYXNjEgZ1bmlxdWUTABIKcHJvcGVydGllcxYHEhB0cmFuc2FjdGlvbkluZGV4FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEnlTZXF1ZW50aWFsIGluZGV4IG9mIGFzc2V0IHVubG9jayAod2l0aGRyYXdhbCkgdHJhbnNhY3Rpb24uIFBvcHVsYXRlZCB3aGVuIGEgd2l0aGRyYXdhbCBwb29sZWQgaW50byB3aXRoZHJhd2FsIHRyYW5zYWN0aW9uEgdtaW5pbXVtAwISCHBvc2l0aW9uAwASFXRyYW5zYWN0aW9uU2lnbkhlaWdodBYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhIvVGhlIENvcmUgaGVpZ2h0IG9uIHdoaWNoIHRyYW5zYWN0aW9uIHdhcyBzaWduZWQSB21pbmltdW0DAhIIcG9zaXRpb24DAhIGYW1vdW50FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEhpUaGUgYW1vdW50IHRvIGJlIHdpdGhkcmF3bhIHbWluaW11bQP7B9ASCHBvc2l0aW9uAwQSDmNvcmVGZWVQZXJCeXRlFgUSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uElBUaGlzIGlzIHRoZSBmZWUgdGhhdCB5b3UgYXJlIHdpbGxpbmcgdG8gc3BlbmQgZm9yIHRoaXMgdHJhbnNhY3Rpb24gaW4gRHVmZnMvQnl0ZRIHbWluaW11bQMCEgdtYXhpbXVtA/0AAAAB/////hIIcG9zaXRpb24DBhIHcG9vbGluZxYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhJOVGhpcyBpbmRpY2F0ZWQgdGhlIGxldmVsIGF0IHdoaWNoIFBsYXRmb3JtIHNob3VsZCB0cnkgdG8gcG9vbCB0aGlzIHRyYW5zYWN0aW9uEgRlbnVtFQMDAAMCAwQSCHBvc2l0aW9uAwgSDG91dHB1dFNjcmlwdBYFEgR0eXBlEgVhcnJheRIJYnl0ZUFycmF5EwESCG1pbkl0ZW1zAy4SCG1heEl0ZW1zAzISCHBvc2l0aW9uAwoSBnN0YXR1cxYEEgR0eXBlEgdpbnRlZ2VyEgRlbnVtFQUDAAMCAwQDBgMIEgtkZXNjcmlwdGlvbhJDMCAtIFBlbmRpbmcsIDEgLSBTaWduZWQsIDIgLSBCcm9hZGNhc3RlZCwgMyAtIENvbXBsZXRlLCA0IC0gRXhwaXJlZBIIcG9zaXRpb24DDBIUYWRkaXRpb25hbFByb3BlcnRpZXMTABIIcmVxdWlyZWQVBxIKJGNyZWF0ZWRBdBIKJHVwZGF0ZWRBdBIGYW1vdW50Eg5jb3JlRmVlUGVyQnl0ZRIHcG9vbGluZxIMb3V0cHV0U2NyaXB0EgZzdGF0dXMAAAAAAAAAAQAAAAECZW4AAQV0b2tlbgZ0b2tlbnMBAAAAAQEBAQAAAQEBAQEBAAAAAAABAQEAAAAAAAEBAQAAAAAAAQEBAQAAAAEBAQAAAAEBAQAAAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAABBG5vdGUAABIAAkEgb0tBVP6C6SuQ546sZq7bRYDt4+gShWY4ajVH4eKUwbYWblZRoVKYmQbfdoqy5wUIlOeBPMM43jYQ/BdmvOeiEQ==',
          type: 0,
          gas_used: 1111,
          owner: identity.identifier
        })

        const dataContract = await fixtures.dataContract(knex, {
          owner: identity.identifier
        })

        const token = await fixtures.token(knex, {
          position: 30,
          owner: identity.identifier,
          data_contract_id: dataContract.id,
          decimals: i,
          base_supply: (i + 1) * 1000,
          state_transition_hash: stateTransition?.hash
        })

        dataContracts.push({ dataContract, token })
      }
    })

    it('should allow to get default list of tokens for identity', async () => {
      const { body } = await client.get(`/identity/${identity.identifier}/tokens`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, 30)

      const expectedTokens = dataContracts
        .sort((a, b) => a.token.id - b.token.id)
        .slice(0, 10)
        .map(({ token, dataContract }) => ({
          identifier: '8xapVbQzGxiA6o3t1mJ3e2eVthFphZEmTL5bWZ7jQ2nB',
          position: 30,
          description: null,
          localizations: {
            en: {
              pluralForm: 'tests',
              shouldCapitalize: true,
              singularForm: 'test'
            }
          },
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
          mainGroup: null,
          decimals: 1000,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalTransitionsCount: null,
          totalGasUsed: null,
          balance: null,
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should allow to get list of tokens for identity with custom limit', async () => {
      const { body } = await client.get(`/identity/${identity.identifier}/tokens?limit=5`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 5)
      assert.equal(body.pagination.total, 30)

      const expectedTokens = dataContracts
        .sort((a, b) => a.token.id - b.token.id)
        .slice(0, 5)
        .map(({ token, dataContract }) => ({
          identifier: '8xapVbQzGxiA6o3t1mJ3e2eVthFphZEmTL5bWZ7jQ2nB',
          position: 30,
          description: null,
          localizations: {
            en: {
              pluralForm: 'tests',
              shouldCapitalize: true,
              singularForm: 'test'
            }
          },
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
          mainGroup: null,
          decimals: 1000,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalTransitionsCount: null,
          totalGasUsed: null,
          balance: null,
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should allow to get list of tokens for identity with custom limit and order desc', async () => {
      const { body } = await client.get(`/identity/${identity.identifier}/tokens?limit=5&order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 5)
      assert.equal(body.pagination.total, 30)

      const expectedTokens = dataContracts
        .sort((a, b) => b.token.id - a.token.id)
        .slice(0, 5)
        .map(({ token, dataContract }) => ({
          identifier: '8xapVbQzGxiA6o3t1mJ3e2eVthFphZEmTL5bWZ7jQ2nB',
          position: 30,
          description: null,
          localizations: {
            en: {
              pluralForm: 'tests',
              shouldCapitalize: true,
              singularForm: 'test'
            }
          },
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
          mainGroup: null,
          decimals: 1000,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalTransitionsCount: null,
          totalGasUsed: null,
          balance: null,
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })

    it('should allow to get list of tokens for identity with custom limit, page and order desc', async () => {
      const { body } = await client.get(`/identity/${identity.identifier}/tokens?limit=7&order=desc&page=2`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 7)
      assert.equal(body.pagination.total, 30)

      const expectedTokens = dataContracts
        .sort((a, b) => b.token.id - a.token.id)
        .slice(7, 14)
        .map(({ token, dataContract }) => ({
          identifier: '8xapVbQzGxiA6o3t1mJ3e2eVthFphZEmTL5bWZ7jQ2nB',
          position: 30,
          description: null,
          localizations: {
            en: {
              pluralForm: 'tests',
              shouldCapitalize: true,
              singularForm: 'test'
            }
          },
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
          mainGroup: null,
          decimals: 1000,
          timestamp: null,
          totalBurnTransitionsCount: null,
          totalFreezeTransitionsCount: null,
          totalTransitionsCount: null,
          totalGasUsed: null,
          balance: null,
          perpetualDistribution: null,
          preProgrammedDistribution: [
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '1'
                }
              ],
              timestamp: '2025-07-15T09:24:40.493Z'
            },
            {
              out: [
                {
                  identifier: 'AQV2G2Egvqk8jwDBAcpngjKYcwAkck8Cecs5AjYJxfvW',
                  tokenAmount: '10'
                }
              ],
              timestamp: '2025-07-15T09:18:30.493Z'
            }
          ],
          prices: null,
          price: null
        }))

      assert.deepEqual(body.resultSet, expectedTokens)
    })
  })

  describe('getTokensTrends()', () => {
    before(async () => {
      tokens = []

      await fixtures.cleanup(knex)

      block = await fixtures.block(knex)

      identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

      dataContract = await fixtures.dataContract(knex, {
        owner: identity.identifier
      })

      for (let i = 0; i < 30; i++) {
        let tokenTransition

        block = await fixtures.block(knex, {
          timestamp: new Date(new Date().getTime() - 3600000 * (31 - i)),
          height: i + 2
        })

        const stateTransition = await fixtures.transaction(knex, {
          block_hash: block.hash,
          block_height: block.height,
          data: 'AAABB/ElAIxLgoxYzc+KXVe7+xw3ml3m11Rozv7zfz4qlh8BAAAAAAEBAAABAXGZ8faEBMhuz2DZy5Ou8xj6DysI5Z/9F2ve9DFU/95rAAEKd2l0aGRyYXdhbBYHEgtkZXNjcmlwdGlvbhKAV2l0aGRyYXdhbCBkb2N1bWVudCB0byB0cmFjayB1bmRlcmx5aW5nIHdpdGhkcmF3YWwgdHJhbnNhY3Rpb25zLiBXaXRoZHJhd2FscyBzaG91bGQgYmUgY3JlYXRlZCB3aXRoIElkZW50aXR5V2l0aGRyYXdhbFRyYW5zaXRpb24SF2NyZWF0aW9uUmVzdHJpY3Rpb25Nb2RlAwQSBHR5cGUSBm9iamVjdBIHaW5kaWNlcxUEFgMSBG5hbWUSDmlkZW50aXR5U3RhdHVzEgpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgZzdGF0dXMSA2FzYxYBEgokY3JlYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSDmlkZW50aXR5UmVjZW50Egpwcm9wZXJ0aWVzFQMWARIIJG93bmVySWQSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MWARIGc3RhdHVzEgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSB3Bvb2xpbmcSCnByb3BlcnRpZXMVBBYBEgZzdGF0dXMSA2FzYxYBEgdwb29saW5nEgNhc2MWARIOY29yZUZlZVBlckJ5dGUSA2FzYxYBEgokdXBkYXRlZEF0EgNhc2MSBnVuaXF1ZRMAFgMSBG5hbWUSC3RyYW5zYWN0aW9uEgpwcm9wZXJ0aWVzFQIWARIGc3RhdHVzEgNhc2MWARIQdHJhbnNhY3Rpb25JbmRleBIDYXNjEgZ1bmlxdWUTABIKcHJvcGVydGllcxYHEhB0cmFuc2FjdGlvbkluZGV4FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEnlTZXF1ZW50aWFsIGluZGV4IG9mIGFzc2V0IHVubG9jayAod2l0aGRyYXdhbCkgdHJhbnNhY3Rpb24uIFBvcHVsYXRlZCB3aGVuIGEgd2l0aGRyYXdhbCBwb29sZWQgaW50byB3aXRoZHJhd2FsIHRyYW5zYWN0aW9uEgdtaW5pbXVtAwISCHBvc2l0aW9uAwASFXRyYW5zYWN0aW9uU2lnbkhlaWdodBYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhIvVGhlIENvcmUgaGVpZ2h0IG9uIHdoaWNoIHRyYW5zYWN0aW9uIHdhcyBzaWduZWQSB21pbmltdW0DAhIIcG9zaXRpb24DAhIGYW1vdW50FgQSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uEhpUaGUgYW1vdW50IHRvIGJlIHdpdGhkcmF3bhIHbWluaW11bQP7B9ASCHBvc2l0aW9uAwQSDmNvcmVGZWVQZXJCeXRlFgUSBHR5cGUSB2ludGVnZXISC2Rlc2NyaXB0aW9uElBUaGlzIGlzIHRoZSBmZWUgdGhhdCB5b3UgYXJlIHdpbGxpbmcgdG8gc3BlbmQgZm9yIHRoaXMgdHJhbnNhY3Rpb24gaW4gRHVmZnMvQnl0ZRIHbWluaW11bQMCEgdtYXhpbXVtA/0AAAAB/////hIIcG9zaXRpb24DBhIHcG9vbGluZxYEEgR0eXBlEgdpbnRlZ2VyEgtkZXNjcmlwdGlvbhJOVGhpcyBpbmRpY2F0ZWQgdGhlIGxldmVsIGF0IHdoaWNoIFBsYXRmb3JtIHNob3VsZCB0cnkgdG8gcG9vbCB0aGlzIHRyYW5zYWN0aW9uEgRlbnVtFQMDAAMCAwQSCHBvc2l0aW9uAwgSDG91dHB1dFNjcmlwdBYFEgR0eXBlEgVhcnJheRIJYnl0ZUFycmF5EwESCG1pbkl0ZW1zAy4SCG1heEl0ZW1zAzISCHBvc2l0aW9uAwoSBnN0YXR1cxYEEgR0eXBlEgdpbnRlZ2VyEgRlbnVtFQUDAAMCAwQDBgMIEgtkZXNjcmlwdGlvbhJDMCAtIFBlbmRpbmcsIDEgLSBTaWduZWQsIDIgLSBCcm9hZGNhc3RlZCwgMyAtIENvbXBsZXRlLCA0IC0gRXhwaXJlZBIIcG9zaXRpb24DDBIUYWRkaXRpb25hbFByb3BlcnRpZXMTABIIcmVxdWlyZWQVBxIKJGNyZWF0ZWRBdBIKJHVwZGF0ZWRBdBIGYW1vdW50Eg5jb3JlRmVlUGVyQnl0ZRIHcG9vbGluZxIMb3V0cHV0U2NyaXB0EgZzdGF0dXMAAAAAAAAAAQAAAAECZW4AAQV0b2tlbgZ0b2tlbnMBAAAAAQEBAQAAAQEBAQEBAAAAAAABAQEAAAAAAAEBAQAAAAAAAQEBAQAAAAEBAQAAAAEBAQAAAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAAAAQEBAAABBG5vdGUAABIAAkEgb0tBVP6C6SuQ546sZq7bRYDt4+gShWY4ajVH4eKUwbYWblZRoVKYmQbfdoqy5wUIlOeBPMM43jYQ/BdmvOeiEQ==',
          type: 0,
          gas_used: 1111,
          owner: identity.identifier
        })

        const token = await fixtures.token(knex, {
          position: 30,
          owner: identity.identifier,
          data_contract_id: dataContract.id,
          decimals: i,
          base_supply: (i + 1) * 1000,
          state_transition_hash: stateTransition?.hash
        })

        const tokenTransitions = []

        for (let t = 0; t < (i + 1) * 2; t++) {
          tokenTransition = await fixtures.tokeTransition(knex, {
            token_identifier: token.identifier,
            owner: identity.identifier,
            action: 8,
            state_transition_hash: stateTransition?.hash,
            token_contract_position: token.position,
            data_contract_id: dataContract.id
          })
          tokenTransitions.push({ tokenTransition, stateTransition })
        }

        tokens.push({ token, stateTransition, tokenTransitions, block, holders: [identity] })
      }
    })

    it('Should allow to get default rating', async () => {
      const { body } = await client.get('/tokens/rating')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, tokens.length)
      assert.equal(body.resultSet.length, 10)

      const expected = tokens
        .map(({ token, tokenTransitions }) => ({
          localizations: {
            en: {
              pluralForm: 'tests',
              singularForm: 'test',
              shouldCapitalize: true
            }
          },
          tokenIdentifier: token.identifier,
          transitionCount: tokenTransitions.length
        }))
        .slice(0, 10)

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get default rating with custom limit ', async () => {
      const { body } = await client.get('/tokens/rating?limit=15')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 15)
      assert.equal(body.pagination.total, tokens.length)
      assert.equal(body.resultSet.length, 15)

      const expected = tokens
        .map(({ token, tokenTransitions }) => ({
          localizations: {
            en: {
              pluralForm: 'tests',
              singularForm: 'test',
              shouldCapitalize: true
            }
          },
          tokenIdentifier: token.identifier,
          transitionCount: tokenTransitions.length
        }))
        .slice(0, 15)

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get default rating with custom limit and page size', async () => {
      const { body } = await client.get('/tokens/rating?limit=7&page=3')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 3)
      assert.equal(body.pagination.limit, 7)
      assert.equal(body.pagination.total, tokens.length)
      assert.equal(body.resultSet.length, 7)

      const expected = tokens
        .map(({ token, tokenTransitions }) => ({
          localizations: {
            en: {
              pluralForm: 'tests',
              singularForm: 'test',
              shouldCapitalize: true
            }
          },
          tokenIdentifier: token.identifier,
          transitionCount: tokenTransitions.length
        }))
        .slice(14, 21)

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get default rating in order desc with custom limit and page size', async () => {
      const { body } = await client.get('/tokens/rating?limit=7&page=3&order=desc')
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 3)
      assert.equal(body.pagination.limit, 7)
      assert.equal(body.pagination.total, tokens.length)
      assert.equal(body.resultSet.length, 7)

      const expected = tokens
        .sort((a, b) => b.tokenTransitions.length - a.tokenTransitions.length)
        .map(({ token, tokenTransitions }) => ({
          localizations: {
            en: {
              pluralForm: 'tests',
              singularForm: 'test',
              shouldCapitalize: true
            }
          },
          tokenIdentifier: token.identifier,
          transitionCount: tokenTransitions.length
        }))
        .slice(14, 21)

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get default rating in order desc with custom limit and page size and time', async () => {
      const start = new Date(new Date().getTime() - 3600000 * 20)
      const end = new Date()

      const { body } = await client.get(`/tokens/rating?limit=4&page=2&order=desc&timestamp_start=${start.toISOString()}&timestamp_end=${end.toISOString()}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 4)
      assert.equal(body.pagination.total, tokens.length)
      assert.equal(body.resultSet.length, 4)

      const expected = tokens
        .sort((a, b) => b.tokenTransitions.length - a.tokenTransitions.length)
        .filter(({ block }) => block.timestamp.getTime() > start.getTime() && block.timestamp.getTime() < end.getTime())
        .slice(4, 8)
        .map(({ token, tokenTransitions }) => ({
          localizations: {
            en: {
              pluralForm: 'tests',
              singularForm: 'test',
              shouldCapitalize: true
            }
          },
          tokenIdentifier: token.identifier,
          transitionCount: tokenTransitions.length
        }))

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get rating without txs in order desc with custom limit', async () => {
      const start = new Date(new Date().getTime() + 3600000)
      const end = new Date(new Date().getTime() + 3600000 * 20)

      const { body } = await client.get(`/tokens/rating?limit=4&page=2&order=desc&timestamp_start=${start.toISOString()}&timestamp_end=${end.toISOString()}`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 4)
      assert.equal(body.pagination.total, tokens.length)

      const expected = tokens
        .sort((a, b) => b.token.id - a.token.id)
        .slice(4, 8)
        .map(({ token, tokenTransitions }) => ({
          localizations: {
            en: {
              pluralForm: 'tests',
              singularForm: 'test',
              shouldCapitalize: true
            }
          },
          tokenIdentifier: token.identifier,
          transitionCount: 0
        }))

      assert.deepEqual(body.resultSet, expected)
    })
  })

  describe('getTokensHolders()', () => {
    before(async () => {
      const [token] = tokens

      for (let i = 0; i < 30; i++) {
        identity = await fixtures.identity(knex, { block_hash: block.hash, block_height: block.height })

        const tokenTransition = await fixtures.tokeTransition(knex, {
          token_identifier: token.token.identifier,
          owner: identity.identifier,
          action: 8,
          state_transition_hash: token.stateTransition?.hash,
          token_contract_position: token.token.position,
          data_contract_id: dataContract.id
        })

        token.tokenTransitions.push(tokenTransition)

        token.holders.push(identity)
      }
      tokens[0] = token

      mock.method(TokensController.prototype, 'getIdentitiesTokenBalances', async (holders) =>
        holders.map(holder => ({
          identityId: new IdentifierWASM(holder),
          balance: 123n
        })))
    })

    it('Should allow to get default token holders list', async () => {
      const [{ token, holders }] = tokens

      const { body } = await client.get(`/token/${token.identifier}/holders`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 1)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, holders.length)
      assert.equal(body.resultSet.length, 10)

      const expected = holders
        .slice(0, 10)
        .map((holder) => ({
          balance: '123',
          holder: {
            identifier: holder.identifier,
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
        }))

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get token holders list with custom page', async () => {
      const [{ token, holders }] = tokens

      const { body } = await client.get(`/token/${token.identifier}/holders?page=2`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 10)
      assert.equal(body.pagination.total, holders.length)
      assert.equal(body.resultSet.length, 10)

      const expected = holders
        .slice(10, 20)
        .map((holder) => ({
          balance: '123',
          holder: {
            identifier: holder.identifier,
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
        }))

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get token holders list with custom page and custom limit', async () => {
      const [{ token, holders }] = tokens

      const { body } = await client.get(`/token/${token.identifier}/holders?page=2&limit=14`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 14)
      assert.equal(body.pagination.total, holders.length)
      assert.equal(body.resultSet.length, 14)

      const expected = holders
        .slice(14, 28)
        .map((holder) => ({
          balance: '123',
          holder: {
            identifier: holder.identifier,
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
        }))

      assert.deepEqual(body.resultSet, expected)
    })

    it('Should allow to get token holders list with custom page and custom limit order desc', async () => {
      const [{ token, holders }] = tokens

      const { body } = await client.get(`/token/${token.identifier}/holders?page=2&limit=14&order=desc`)
        .expect(200)
        .expect('Content-Type', 'application/json; charset=utf-8')

      assert.equal(body.pagination.page, 2)
      assert.equal(body.pagination.limit, 14)
      assert.equal(body.pagination.total, holders.length)
      assert.equal(body.resultSet.length, 14)

      const expected = holders
        .sort((a, b) => b.id - a.id)
        .slice(14, 28)
        .map((holder) => ({
          balance: '123',
          holder: {
            identifier: holder.identifier,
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
        }))

      assert.deepEqual(body.resultSet, expected)
    })
  })
})
