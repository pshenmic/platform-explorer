const TenderdashRPC = require('./tenderdashRpc')

let genesisTime

module.exports = {
  CONTESTED_RESOURCE_VOTE_DEADLINE: Number(process.env.CONTESTED_RESOURCE_VOTE_DEADLINE ?? 1209600000),
  WITHDRAWAL_CONTRACT_TYPE: 'withdrawal',
  EPOCH_CHANGE_TIME: Number(process.env.EPOCH_CHANGE_TIME),
  TCP_CONNECT_TIMEOUT: Number(process.env.TCP_CONNECT_TIMEOUT),
  VALIDATORS_CACHE_LIFE_INTERVAL: Number(process.env.VALIDATORS_CACHE_LIFE_INTERVAL ?? 300000),
  VALIDATORS_CACHE_KEY: 'validators',
  VALIDATORS_LIST_CACHE_KEY: 'validators_list',
  BANNED_STATE_CACHE_KEY: 'banned_state',
  PLATFORM_QUORUMS_CACHE_KEY: 'platform_quorums',
  PROTX_LIST_CACHE_KEY: 'protx_list',
  CORE_BLOCK_HASH_CACHE_KEY: 'core_block_hash',
  CORE_BLOCK_HASH_CACHE_MAX_ENTRIES: 100000,
  CORE_BLOCK_HASH_CACHE_LIFE_INTERVAL: 14 * 86400000,
  CORE_NETWORK_CACHE_KEY: 'core_network',
  CORE_NETWORK_CACHE_LIFE_INTERVAL: 60000,
  RATE_CACHE_KEY: 'rate',
  RATE_CACHE_LIFE_INTERVAL: 60000,
  DPNS_CONTRACT_CACHE_KEY: 'dpns_contract',
  // Core targets a block every 2.5 minutes
  CORE_BLOCKS_PER_DAY: 576,
  DUFFS_PER_DASH: 100000000,
  CREDITS_PER_DASH: 100000000000,
  CORE_GENESIS_BLOCK_SUBSIDY: 112500000000n,
  CORE_SUBSIDY_HALVING_INTERVAL: 210240,
  // GroveDB location of the epoch pools: the Pools root tree, epochs are keyed by
  // their index plus the offset as big endian u16
  POOLS_ROOT_TREE: 48,
  EPOCH_KEY_OFFSET: 256,
  PROTX_LIST_CACHE_LIFE_INTERVAL: 60000,
  DPNS_CONTRACT: 'GWRSAVFMjXx8HpQFaNJMqBV7MBgMK4br5UESsB4S31Ec',
  // Drive limit for both the values of an 'in' clause and the documents returned
  DAPI_DOCUMENTS_QUERY_LIMIT: 100,
  WITHDRAWAL_CONTRACT: '4fJLR2GYTPFdomuTVvNy3VRrvWgvkKPzqehEBpNf2nk6',
  NETWORK: process.env.NETWORK ?? 'testnet',
  GEOIP_DB_PATH: process.env.GEOIP_DB_PATH ?? 'geoip/dbip-city-ipv4.mmdb',
  PLATFORM_DOCS_INDEX_PATH: process.env.PLATFORM_DOCS_INDEX_PATH ?? 'platform-docs/index.json',
  PLATFORM_DOCS_BASE_URL: 'https://api.github.com/repos/dashpay/docs-platform',
  PLATFORM_DOCS_WEB_URL: 'https://docs.dash.org/projects/platform/en',
  // AI search: any OpenAI-compatible API, both key and endpoint come from env
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
  AI_SEARCH_MODEL: process.env.AI_SEARCH_MODEL ?? 'qwen3.7-plus',
  AI_SEARCH_MAX_ROUNDS: 10,
  AI_SEARCH_FORCE_ANSWER_ROUND: 8,
  AI_SEARCH_MAX_TOKENS: 4096,
  AI_SEARCH_MAX_ROWS: 100,
  AI_SEARCH_SQL_TIMEOUT_MS: 1500,
  get genesisTime () {
    if (!genesisTime || isNaN(genesisTime)) {
      return TenderdashRPC.getBlockByHeight(1).then((blockInfo) => {
        if (!blockInfo?.block?.header?.time) {
          throw new Error('Could not load genesis time')
        }
        genesisTime = new Date(blockInfo.block.header.time)
        return isNaN(genesisTime) ? null : genesisTime
      }).catch((e) => {
        console.error(e)
        throw new Error('Could not load genesis time')
      })
    }
    return genesisTime
  }
}
