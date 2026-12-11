module.exports = class MarketplaceName {
  identifier
  dataContractIdentifier
  name
  label
  normalizedLabel
  parentDomainName
  normalizedParentDomainName
  owner
  price
  txHash
  timestamp

  constructor (identifier, dataContractIdentifier, name, label, normalizedLabel, parentDomainName, normalizedParentDomainName, owner, price, txHash, timestamp) {
    this.identifier = identifier ? identifier.trim() : null
    this.dataContractIdentifier = dataContractIdentifier ? dataContractIdentifier.trim() : null
    this.name = name ?? null
    this.label = label ?? null
    this.normalizedLabel = normalizedLabel ?? null
    this.parentDomainName = parentDomainName ?? null
    this.normalizedParentDomainName = normalizedParentDomainName ?? null
    this.owner = owner ?? null
    this.price = price != null ? String(price) : null
    this.txHash = txHash ?? null
    this.timestamp = timestamp ?? null
  }

  // eslint-disable-next-line camelcase
  static fromRow ({ identifier, data_contract_identifier, data, owner, price, tx_hash, block_timestamp }) {
    return new MarketplaceName(
      identifier,
      data_contract_identifier,
      data?.label != null ? (data.parentDomainName ? `${data.label}.${data.parentDomainName}` : data.label) : null,
      data?.label,
      data?.normalizedLabel,
      data?.parentDomainName,
      data?.normalizedParentDomainName,
      owner,
      price,
      tx_hash,
      block_timestamp
    )
  }
}
