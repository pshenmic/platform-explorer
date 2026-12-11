export const TransactionTypesInfo = {
  DATA_CONTRACT_CREATE: {
    title: 'Data Contract Create',
    description:
      'Creates a new data contract. This contract defines the schema for storing data on the platform.',
    colorScheme: 'blue'
  },
  IDENTITY_CREATE: {
    title: 'Identity Create',
    description:
      'Creates a new decentralized identity (DID) to manage digital assets and make actions.',
    colorScheme: 'blue'
  },
  BATCH: {
    title: 'Batch',
    description:
      'Creates a new document or token transitions. It is used to make create, modify, delete other document or token actions on the platform.',
    colorScheme: 'gray'
  },
  IDENTITY_TOP_UP: {
    title: 'Identity Top Up',
    description: 'Adds credits to an existing decentralized identity (DID) balance.',
    colorScheme: 'emerald'
  },
  DATA_CONTRACT_UPDATE: {
    title: 'Data Contract Update',
    description:
      'Updates an existing data contract. Increments the version and updates the schema of the data contract',
    colorScheme: 'yellow'
  },
  IDENTITY_UPDATE: {
    title: 'Identity Update',
    description: 'Updates an identity by adding and removing associated public keys.',
    colorScheme: 'yellow'
  },
  IDENTITY_CREDIT_WITHDRAWAL: {
    title: 'Credit Withdrawal',
    description: 'Withdraws credits from the platform, converting them into Dash.',
    colorScheme: 'red'
  },
  IDENTITY_CREDIT_TRANSFER: {
    title: 'Credit Transfer',
    description: 'Transfers credits between identities or other network participants.',
    colorScheme: 'orange'
  },
  MASTERNODE_VOTE: {
    title: 'Masternode Vote',
    description: 'Votes on a contested resource or a decision proposal.',
    colorScheme: 'orange'
  },
  IDENTITY_CREDIT_TRANSFER_TO_ADDRESS: {
    title: 'Identity Credit Transfer To Addresses',
    description: 'Transfer credits from identity to Platform addresses',
    colorScheme: 'dimGray'
  },
  IDENTITY_CREATE_FROM_ADDRESSES: {
    title: 'Identity Create From Addresses',
    description: 'Create identity funded by Platform addresses',
    colorScheme: 'dimGray'
  },
  IDENTITY_TOP_UP_FROM_ADDRESSES: {
    title: 'Identity Top Up From Addresses',
    description: 'Top up identity using Platform address balances',
    colorScheme: 'dimGray'
  },
  ADDRESS_FUNDS_TRANSFER: {
    title: 'Address Funds Transfer',
    description: 'Transfer credits between Platform addresses',
    colorScheme: 'dimGray'
  },
  ADDRESS_FUNDING_FROM_ASSET_LOCK: {
    title: 'Address Funding From Asset Lock',
    description: 'Top up Platform address from asset lock',
    colorScheme: 'dimGray'
  },
  ADDRESS_CREDIT_WITHDRAWAL: {
    title: 'Address Credit Withdrawal',
    description: 'Withdraw credits from Platform addresses to Core (L1) Dash addresses',
    colorScheme: 'dimGray'
  },
  SHIELD: {
    title: 'Shield',
    description:
      'Moves credits from a transparent Platform address into the shielded (private) pool.',
    colorScheme: 'green'
  },
  SHIELDED_TRANSFER: {
    title: 'Shielded Transfer',
    description: 'Transfers value privately between shielded notes inside the shielded pool.',
    colorScheme: 'green'
  },
  UNSHIELD: {
    title: 'Unshield',
    description: 'Moves credits from the shielded pool back to a transparent Platform address.',
    colorScheme: 'green'
  },
  SHIELD_FROM_ASSET_LOCK: {
    title: 'Shield From Asset Lock',
    description: 'Funds the shielded pool directly from a Core (L1) asset lock proof.',
    colorScheme: 'green'
  },
  SHIELDED_WITHDRAWAL: {
    title: 'Shielded Withdrawal',
    description: 'Withdraws value from the shielded pool to a Core (L1) Dash address.',
    colorScheme: 'green'
  },
  IDENTITY_CREATE_FROM_SHIELDED_POOL: {
    title: 'Identity Create From Shielded Pool',
    description: 'Creates a new identity funded from the shielded (private) pool.',
    colorScheme: 'green'
  },
  SHIELD_FROM_IDENTITY: {
    title: 'Shield From Identity',
    description: 'Moves identity credits into the shielded pool.',
    colorScheme: 'green'
  },
  IDENTITY_TOP_UP_FROM_SHIELDED_POOL: {
    title: 'Identity Top Up From Shielded Pool',
    description: 'Funds an existing identity from the shielded pool.',
    colorScheme: 'green'
  },
  IDENTITY_KEY_LIMITS_UPDATE: {
    title: 'Identity Key Limits Update',
    description: 'Raises an authentication key’s total budget or extends its expiry.',
    colorScheme: 'yellow'
  },
  CONTRACT_USER_MODERATION: {
    title: 'Contract User Moderation',
    description: 'Moderates users or documents within a data contract.',
    colorScheme: 'orange'
  },
  CONTRACT_FEE_CLAIM: {
    title: 'Contract Fee Claim',
    description: 'Claims accumulated contract fees from an owner or moderators fee pot.',
    colorScheme: 'emerald'
  },
  TOKEN_SHIELDED_TRANSFER_WITH_SHIELDED_FEE: {
    title: 'Token Shielded Transfer With Shielded Fee',
    description: 'Transfers tokens privately and pays the fee from shielded credits.',
    colorScheme: 'green'
  },
  TOKEN_UNSHIELD_WITH_SHIELDED_FEE: {
    title: 'Token Unshield With Shielded Fee',
    description: 'Unshields tokens to an identity and pays the fee from shielded credits.',
    colorScheme: 'green'
  },
  PRIVATE_DOCUMENT_CREATE_FROM_SHIELDED_POOL: {
    title: 'Private Document Create',
    description: 'Creates private document entries using shielded credits.',
    colorScheme: 'green'
  },
  TOKEN_PURCHASE_FROM_SHIELDED_POOL: {
    title: 'Token Purchase From Shielded Pool',
    description: 'Purchases tokens using shielded credits.',
    colorScheme: 'green'
  }
}
