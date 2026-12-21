const { describe, it } = require('node:test')
const assert = require('node:assert').strict
const { runExplorerTool } = require('../../src/ai/tools')

// verified against the live network and the indexer's stored pair
const BASE58 = 'yTdAgPuFgiByksqV1Hhwgxbw3EdJRKQBwb'
const BECH32M = 'tdash1kpgz9hk6tkn5zj3653s8qkjmk9439qkf0gt229dv'
const ID = 'H2pb35GtKpjLinncBYeMsXkdDYXCbsFzzVmssce6pSJ1'
const ID2 = '7cBLvT9A6nkU5jPoLak8o97rU4WrARr3xHv7ttFh9n64'

const mockDao = (calls = {}) => new Proxy({}, {
  get: (_, method) => async (...args) => {
    calls[method] = args
    return method === 'getEpochsInfo' ? [{ ok: method }] : { ok: method }
  }
})

const run = (args, calls) => runExplorerTool({ networkDAO: mockDao(calls) }, 'live_query', args)

describe('live_query', () => {
  it('should reject unknown kinds and unsafe keys', async () => {
    await assert.rejects(run({ kind: 'nope' }), /kind must be one of/)
    await assert.rejects(run({ kind: 'identity' }), /key must be/)
    await assert.rejects(run({ kind: 'identity', key: "x'; DROP TABLE blocks;--" }), /key must be/)
    await assert.rejects(run({ kind: 'name', key: 'a_b%' }), /key must be/)
  })

  it('should convert a base58 address to bech32m inside the tool', async () => {
    const calls = {}
    await run({ kind: 'address', key: BASE58 }, calls)
    assert.deepEqual(calls.getAddressInfo, [BECH32M])
  })

  it('should pass a bech32m address through and reject a broken checksum', async () => {
    const calls = {}
    await run({ kind: 'address', key: BECH32M }, calls)
    assert.deepEqual(calls.getAddressInfo, [BECH32M])
    await assert.rejects(run({ kind: 'address', key: BASE58.slice(0, -1) + 'c' }), /checksum mismatch/)
  })

  it('should validate document where clauses and pass them to the DAO', async () => {
    const calls = {}
    const where = [['records.identity', '=', 'ABC'], ['revision', '>', 1]]
    await run({ kind: 'documents', contract: 'CONTRACT', type_name: 'domain', where, order_by: [['revision', 'desc']], limit: 5 }, calls)
    assert.deepEqual(calls.queryDocuments, ['CONTRACT', 'domain', where, [['revision', 'desc']], 5])

    await assert.rejects(run({ kind: 'documents', contract: 'C', type_name: 't', where: [['x', 'in', ['a']]] }), /operator must be one of/)
    await assert.rejects(run({ kind: 'documents', contract: 'C', type_name: 't', where: [['x y', '=', 'a']] }), /plain column path/)
    await assert.rejects(run({ kind: 'documents', contract: 'C', type_name: 't', where: [['x', '=', "a';--"]] }), /where value/)
    await assert.rejects(run({ kind: 'documents', type_name: 't' }), /contract must be/)
  })

  it('should require a bounded tokens array for token_balances', async () => {
    const calls = {}
    await run({ kind: 'token_balances', key: ID, tokens: [ID, ID2] }, calls)
    assert.deepEqual(calls.getIdentityTokenBalances, [ID, [ID, ID2]])
    await assert.rejects(run({ kind: 'token_balances', key: ID }), /tokens must be an array/)
    await assert.rejects(run({ kind: 'token_balances', key: ID, tokens: ['a%'] }), /tokens\[\] must be/)
    await assert.rejects(run({ kind: 'token_balances', key: ID, tokens: ['T1'] }), /base58 identifier/)
  })

  it('should send alias and partial keys to the name lookup with an actionable error', async () => {
    await assert.rejects(run({ kind: 'identity_nonce', key: 'owl352' }), /lookup_object kind=name/)
    await assert.rejects(run({ kind: 'identity', key: 'owl352-testnet.dash' }), /base58 identifier/)
    await assert.rejects(run({ kind: 'name', key: 'owl352' }), /full domain/)
    await assert.rejects(run({ kind: 'identity_by_key', key: 'nothex' }), /64-char hex/)
    const calls = {}
    await run({ kind: 'identity_nonce', key: ID }, calls)
    assert.deepEqual(calls.getIdentityNonce, [ID])
  })

  it('should cap the epoch count and route keyless kinds', async () => {
    const calls = {}
    await run({ kind: 'epochs', count: 500 }, calls)
    assert.deepEqual(calls.getEpochsInfo, [10])
    await run({ kind: 'node_status' }, calls)
    assert.deepEqual(calls.getStatus, [])
    await run({ kind: 'shielded_pool' }, calls)
    assert.deepEqual(calls.getShieldedPoolState, [undefined])
  })
})
