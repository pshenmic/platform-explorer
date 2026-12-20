const { describe, it } = require('node:test')
const assert = require('node:assert').strict
const NetworkDAO = require('../../src/dao/NetworkDAO')
const constants = require('../../src/constants')

const identifier = value => ({ base58: () => value })

describe('NetworkDAO', () => {
  it('should project a live identity to plain JSON with DASH balance', async () => {
    const dao = new NetworkDAO({
      identities: {
        getIdentityByIdentifier: async () => ({ id: identifier('ID'), balance: 150000000000n, revision: 3n })
      }
    })

    assert.deepEqual(await dao.getIdentity('ID'), {
      identifier: 'ID', balance: '150000000000', balance_dash: 1.5, revision: 3
    })
  })

  it('should cap the document query limit and project documents', async () => {
    let receivedLimit
    const dao = new NetworkDAO({
      documents: {
        query: async (contract, type, where, orderBy, limit) => {
          receivedLimit = limit

          return [{
            id: identifier('DOC'), dataContractId: identifier('CONTRACT'), ownerId: identifier('OWNER'),
            revision: 2n, createdAt: 1700000000000n, properties: { name: 'x' }
          }]
        }
      }
    })

    const rows = await dao.queryDocuments('CONTRACT', 'type', [], [], 500)

    assert.equal(receivedLimit, constants.AI_SEARCH_MAX_ROWS)
    assert.deepEqual(rows, [{
      identifier: 'DOC', data_contract: 'CONTRACT', owner: 'OWNER', revision: 2,
      created_at: new Date(1700000000000).toISOString(), data: { name: 'x' }
    }])
  })

  it('should stringify token supply bigints', async () => {
    const dao = new NetworkDAO({
      tokens: {
        getTokenTotalSupply: async () => ({ tokenId: identifier('TOKEN'), totalSystemAmount: 1000n, totalAggregatedAmountInUserAccounts: 400n })
      }
    })

    assert.deepEqual(await dao.getTokenTotalSupply('TOKEN'), {
      token: 'TOKEN', total_system_amount: '1000', total_in_user_accounts: '400'
    })
  })

  it('should convert the live shielded pool state to DASH and pass a missing pool through as null', async () => {
    const dao = new NetworkDAO({
      shielded: { getShieldedPoolState: async token => token ? 200000000000n : undefined }
    })

    assert.deepEqual(await dao.getShieldedPoolState('TOKEN'), { pool_balance_dash: 2 })
    assert.equal(await dao.getShieldedPoolState(), null)
  })

  it('should project DPNS names through the house alias projection', async () => {
    const dao = new NetworkDAO({
      names: {
        searchByName: async () => [{
          properties: { label: 'alice', parentDomainName: 'dash', normalizedLabel: 'alice' },
          id: identifier('DOC'), createdAt: 1700000000000n
        }]
      }
    })

    const [alias] = await dao.searchNames('alice.dash')

    assert.equal(alias.alias, 'alice.dash')
    assert.equal(alias.documentId, 'DOC')
  })

  it('should stringify the address balance', async () => {
    const dao = new NetworkDAO({
      platformAddresses: { getAddressInfo: async () => ({ nonce: 1, balance: 50000000000n }) }
    })

    assert.deepEqual(await dao.getAddressInfo('ADDR'), { address: 'ADDR', nonce: 1, balance: '50000000000' })
  })
})
