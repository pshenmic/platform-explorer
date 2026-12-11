module.exports = class Alias {
  alias
  status
  contested
  timestamp
  txHash
  deleted
  tombstoned

  constructor (alias, status, contested, timestamp, txHash, deleted, tombstoned) {
    this.alias = alias ?? null
    this.status = status ?? null
    this.contested = contested ?? null
    this.timestamp = timestamp ?? null
    this.txHash = txHash ?? null
    this.deleted = deleted ?? null
    this.tombstoned = tombstoned ?? null
  }

  static fromObject ({ alias, status, contested, timestamp, txHash, deleted, tombstoned }) {
    return new Alias(alias, status, contested, timestamp, txHash, deleted, tombstoned)
  }
}
