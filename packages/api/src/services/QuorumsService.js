const DashCoreRPC = require('../dashcoreRpc')
const TenderdashRPC = require('../tenderdashRpc')
const Quorum = require('../models/Quorum')
const QuorumTypeEnum = require('../enums/QuorumTypeEnum')
const cache = require('../cache')
const { PLATFORM_QUORUMS_CACHE_KEY, VALIDATORS_CACHE_LIFE_INTERVAL } = require('../constants')

// Keeps the platform quorums cache warm in the background so reads stay fast even
// with unstable traffic. A read on a cold cache rebuilds on demand; a failed rebuild
// surfaces as 503 rather than serving stale data.
class QuorumsService {
  constructor () {
    this.timer = null
  }

  async build () {
    const { quorumHash: currentQuorumHash, quorumType } = await TenderdashRPC.getValidators()

    const quorumsList = await DashCoreRPC.getQuorumsListExtended()

    const quorums = await Promise.all(
      (quorumsList[QuorumTypeEnum[quorumType]] ?? []).map(async (quorumEntry) => {
        const [quorumHash] = Object.keys(quorumEntry)

        const quorumInfo = await DashCoreRPC.getQuorumInfo(quorumHash, quorumType)

        return Quorum.fromObject({
          ...quorumInfo,
          ...quorumEntry[quorumHash],
          quorumHash: quorumHash.toUpperCase(),
          members: (quorumInfo?.members ?? []).map(member => ({
            ...member,
            proTxHash: member.proTxHash.toUpperCase()
          })),
          isCurrent: quorumHash.toUpperCase() === currentQuorumHash?.toUpperCase()
        })
      })
    )

    const platformQuorums = {
      quorumType,
      currentQuorumHash: currentQuorumHash?.toUpperCase() ?? null,
      quorums: quorums.sort((a, b) => b.creationHeight - a.creationHeight)
    }

    cache.set(PLATFORM_QUORUMS_CACHE_KEY, platformQuorums, VALIDATORS_CACHE_LIFE_INTERVAL)

    return platformQuorums
  }

  async get () {
    const cached = cache.get(PLATFORM_QUORUMS_CACHE_KEY)

    if (cached) {
      return cached
    }

    return this.build()
  }

  start () {
    if (this.timer) {
      return
    }

    this.timer = setInterval(() => { this.build().catch(() => {}) }, VALIDATORS_CACHE_LIFE_INTERVAL)
    this.timer.unref()

    // warm immediately so the first request doesn't wait for the fan-out
    this.build().catch(() => {})
  }

  stop () {
    clearInterval(this.timer)
    this.timer = null
  }
}

module.exports = new QuorumsService()
