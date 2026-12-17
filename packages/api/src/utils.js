const crypto = require('crypto')
const StateTransitionEnum = require('./enums/StateTransitionEnum')
const DocumentActionEnum = require('./enums/DocumentActionEnum')
const net = require('net')
const { TCP_CONNECT_TIMEOUT, NETWORK, DPNS_CONTRACT, DPNS_CONTRACT_CACHE_KEY, DAPI_DOCUMENTS_QUERY_LIMIT, BANNED_STATE_CACHE_KEY, PLATFORM_QUORUMS_CACHE_KEY, VALIDATORS_CACHE_LIFE_INTERVAL, PROTX_LIST_CACHE_KEY, PROTX_LIST_CACHE_LIFE_INTERVAL, CORE_BLOCK_HASH_CACHE_KEY, CORE_BLOCK_HASH_CACHE_MAX_ENTRIES, CORE_BLOCK_HASH_CACHE_LIFE_INTERVAL, CORE_NETWORK_CACHE_KEY, CORE_NETWORK_CACHE_LIFE_INTERVAL, DUFFS_PER_DASH, CORE_BLOCKS_PER_DAY, CORE_GENESIS_BLOCK_SUBSIDY, CORE_SUBSIDY_HALVING_INTERVAL, POOLS_ROOT_TREE, EPOCH_KEY_OFFSET } = require('./constants')
const DashCoreRPC = require('./dashcoreRpc')
const TenderdashRPC = require('./tenderdashRpc')
const Quorum = require('./models/Quorum')
const QuorumTypeEnum = require('./enums/QuorumTypeEnum')
const cache = require('./cache')
const { base58 } = require('@scure/base')
const Intervals = require('./enums/IntervalsEnum')
const Alias = require('./models/Alias')
const TokenTransitionEnum = require('./enums/TokenTransitionsEnum')
const {
  StateTransitionWASM,
  IdentityCreditTransferToAddressesTransitionWASM,
  BatchTransitionWASM,
  TokenConfigurationWASM,
  DataContractCreateTransitionWASM,
  IdentityCreateTransitionWASM,
  IdentityTopUpTransitionWASM,
  DataContractUpdateTransitionWASM,
  IdentityUpdateTransitionWASM,
  IdentityCreditTransferWASM,
  IdentityCreditWithdrawalTransitionWASM,
  MasternodeVoteTransitionWASM,
  IdentityCreateFromAddressesTransitionWASM,
  IdentityTopUpFromAddressesTransitionWASM,
  AddressFundsTransferTransitionWASM,
  AddressFundingFromAssetLockTransitionWASM,
  AddressCreditWithdrawalTransitionWASM,
  ShieldTransitionWASM,
  ShieldFromAssetLockTransitionWASM,
  ShieldedTransferTransitionWASM,
  UnshieldTransitionWASM,
  ShieldedWithdrawalTransitionWASM,
  IdentityCreateFromShieldedPoolTransitionWASM,
  ShieldFromIdentityTransitionWASM,
  IdentityTopUpFromShieldedPoolTransitionWASM,
  IdentityKeyLimitsUpdateTransitionWASM,
  ContractUserModerationTransitionWASM,
  ContractFeeClaimTransitionWASM,
  TokenShieldedTransferWithShieldedFeeTransitionWASM,
  TokenUnshieldWithShieldedFeeTransitionWASM,
  TokenPurchaseFromShieldedPoolTransitionWASM,
  PrivateDocumentCreateFromShieldedPoolTransitionWASM,
  IdentifierWASM
} = require('pshenmic-dpp')
const BatchEnum = require('./enums/BatchEnum')
const { ContestedStateResultType } = require('dash-platform-sdk/types')
const PreProgrammedDistribution = require('./models/PreProgrammedDistribution')
const Token = require('./models/Token')
const PerpetualDistribution = require('./models/PerpetualDistribution')
const Localization = require('./models/Localization')
const { Transaction } = require('dash-core-sdk/src/types/Transaction')
const { Script } = require('dash-core-sdk/src/types/Script')
const { LATEST_PLATFORM_VERSION } = require('dash-platform-sdk/src/constants')

const getKnex = () => {
  return require('knex')({
    client: 'pg',
    connection: {
      host: process.env.POSTGRES_HOST,
      port: process.env.POSTGRES_PORT,
      user: process.env.POSTGRES_USER,
      database: process.env.POSTGRES_DB,
      password: process.env.POSTGRES_PASS,
      ssl: process.env.POSTGRES_SSL ? { rejectUnauthorized: false } : false
    }
  })
}

const hash = (data) => {
  return crypto.createHash('sha1').update(data).digest('hex')
}

const convertToHomographSafeChars = (input) => {
  return input.toLowerCase().replace(/[oli]/g, (match) => {
    if (match === 'o') {
      return '0'
    }
    if (match === 'l' || match === 'i') {
      return '1'
    }
    return match
  })
}

/**
 * allows to get address from output script
 * @param {Buffer} script
 * @returns {String}
 */

const outputScriptToAddress = (script) => {
  const address = Script.fromBytes(new Uint8Array(script)).getAddress(NETWORK)
  return address ? address.toString() : null
}

const fetchTokenInfoByRows = async (rows, sdk) => {
  const owners = rows
    .filter(row => row.owner)
    .map(row => row.owner?.trim())

  const dataContractIdentifiers = [...new Set(rows.map(row => row.data_contract_identifier))]

  const [aliasDocuments, ...dataContracts] = await Promise.all([
    getAliasDocumentForIdentifiers(owners, sdk),
    ...dataContractIdentifiers.map(identifier => sdk.dataContracts.getDataContractByIdentifier(identifier))
  ])

  const dataContractsByIdentifier = Object.fromEntries(
    dataContractIdentifiers.map((identifier, i) => [identifier, dataContracts[i]])
  )

  const dataContractsWithTokens = await Promise.all(rows.map(async (row) => {
    const dataContract = dataContractsByIdentifier[row.data_contract_identifier]

    if (!dataContract) {
      return undefined
    }

    // a row stands for one token (or a list of them), not every token of its contract
    const positions = (row.tokens ?? [row]).map(({ position }) => Number(position))

    const tokenConfigs = dataContract.tokens
      .filter(tokenConfig => positions.includes(Number(tokenConfig.position)))

    return await Promise.all(tokenConfigs.map(async (tokenConfig) => {
      const tokenIdentifier = TokenConfigurationWASM.calculateTokenId(dataContract.id, Number(tokenConfig.position))

      const tokenTotalSupply = await sdk.tokens.getTokenTotalSupply(tokenIdentifier)

      const aliasDocument = row.owner ? aliasDocuments[row.owner?.trim()] : undefined

      const aliases = []

      if (aliasDocument) {
        aliases.push(getAliasFromDocument(aliasDocument))
      }

      const { perpetualDistribution, preProgrammedDistribution } = tokenConfig?.tokenConfiguration.distributionRules ?? {}

      let priceTx = null

      if (row.price_transition_data) {
        const decodedTx = await decodeStateTransition(row.price_transition_data)

        priceTx = decodedTx.transitions[0]
      }

      return Token.fromObject({
        identifier: tokenIdentifier.base58(),
        dataContractIdentifier: row.data_contract_identifier,
        owner: {
          identifier: dataContract.ownerId.base58(),
          aliases: aliases ?? []
        },
        price: priceTx?.price,
        prices: priceTx?.prices,
        timestamp: row.timestamp,
        totalGasUsed: Number(row.total_gas_used),
        totalTransitionsCount: Number(row.total_transitions_count),
        totalBurnTransitionsCount: Number(row.total_burn_transitions_count),
        totalFreezeTransitionsCount: Number(row.total_freeze_transitions_count),
        position: Number(tokenConfig.position),
        totalSupply: tokenTotalSupply?.totalSystemAmount.toString(),
        description: tokenConfig?.tokenConfiguration.description,
        localizations: tokenConfig?.tokenConfiguration.conventions?.localizations,
        decimals: tokenConfig?.tokenConfiguration.conventions?.decimals,
        baseSupply: tokenConfig?.tokenConfiguration.baseSupply.toString(),
        maxSupply: tokenConfig?.tokenConfiguration.maxSupply?.toString(),
        mintable: tokenConfig?.tokenConfiguration.manualMintingRules?.authorizedToMakeChange.getTakerType() !== 'NoOne',
        burnable: tokenConfig?.tokenConfiguration.manualBurningRules?.authorizedToMakeChange.getTakerType() !== 'NoOne',
        freezable: tokenConfig?.tokenConfiguration.freezeRules?.authorizedToMakeChange.getTakerType() !== 'NoOne',
        changeMaxSupply: tokenConfig?.tokenConfiguration.maxSupplyChangeRules?.authorizedToMakeChange.getTakerType() !== 'NoOne',
        unfreezable: tokenConfig?.tokenConfiguration.unfreezeRules?.authorizedToMakeChange.getTakerType() !== 'NoOne',
        destroyable: tokenConfig?.tokenConfiguration.destroyFrozenFundsRules?.authorizedToMakeChange.getTakerType() !== 'NoOne',
        allowedEmergencyActions: tokenConfig?.tokenConfiguration.emergencyActionRules?.authorizedToMakeChange.getTakerType() !== 'NoOne',
        mainGroup: tokenConfig?.tokenConfiguration.mainControlGroup,
        perpetualDistribution: perpetualDistribution ? PerpetualDistribution.fromWASMObject(perpetualDistribution) : null,
        preProgrammedDistribution: preProgrammedDistribution ? PreProgrammedDistribution.fromWASMObject(preProgrammedDistribution) : null
      })
    }))
  }))

  return dataContractsWithTokens.reduce((acc, contract) => contract ? [...acc, ...contract.filter((token) => token !== undefined)] : acc, [])
}

const getActionTakersValue = (actionTakers) => {
  const value = actionTakers
  return typeof value === 'number' ? value : value?.base58()
}

const changeControlRulesToObject = (rules) => rules
  ? {
      authorizedToMakeChange: {
        takerType: rules.authorizedToMakeChange.getTakerType(),
        taker: getActionTakersValue(rules.authorizedToMakeChange.getValue()) ?? null
      },
      adminActionTakers: {
        takerType: rules.adminActionTakers.getTakerType(),
        taker: getActionTakersValue(rules.adminActionTakers.getValue()) ?? null
      },
      changingAuthorizedActionTakersToNoOneAllowed: rules.changingAuthorizedActionTakersToNoOneAllowed,
      changingAdminActionTakersToNoOneAllowed: rules.changingAdminActionTakersToNoOneAllowed,
      selfChangingAdminActionTakersAllowed: rules.selfChangingAdminActionTakersAllowed
    }
  : null

const serializedActionsToArray = (actions) => actions.map((action) => ({
  nullifier: Buffer.from(action.nullifier).toString('hex'),
  rk: Buffer.from(action.rk).toString('hex'),
  cmx: Buffer.from(action.cmx).toString('hex'),
  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
  cvNet: Buffer.from(action.cvNet).toString('hex'),
  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
}))

const shieldedPaymentToObject = (payment) => payment
  ? {
      amount: payment.amount.toString(),
      actions: serializedActionsToArray(payment.actions),
      anchor: Buffer.from(payment.anchor).toString('hex'),
      proof: Buffer.from(payment.proof).toString('hex'),
      bindingsSignature: Buffer.from(payment.bindingsSignature).toString('hex')
    }
  : null

const tokenPaymentInfoToObject = (tokenPaymentInfo) => tokenPaymentInfo
  ? {
      paymentTokenContractId: tokenPaymentInfo.paymentTokenContractId?.base58() ?? null,
      tokenContractPosition: tokenPaymentInfo.tokenContractPosition,
      minimumTokenCost: tokenPaymentInfo.minimumTokenCost?.toString() ?? null,
      maximumTokenCost: tokenPaymentInfo.maximumTokenCost?.toString() ?? null,
      gasFeesPaidBy: tokenPaymentInfo.gasFeesPaidBy,
      shieldedPayment: shieldedPaymentToObject(tokenPaymentInfo.shieldedPayment)
    }
  : null

const actionFeeAgreementToObject = (agreement) => agreement
  ? {
      owner: agreement.owner.toString(),
      moderators: agreement.moderators.toString(),
      pricing: agreement.pricing,
      feeMultiplier: agreement.feeMultiplier
        ? {
            knownPermille: agreement.feeMultiplier.knownPermille.toString(),
            increaseTolerancePercent: agreement.feeMultiplier.increaseTolerancePercent
          }
        : null
    }
  : null

const tokensConfigToArray = (config, dataContractId) => {
  const tokensKeys = Object.keys(config)

  return tokensKeys.map((position) => {
    const token = config[position]
    const tokenPosition = token.position ?? Number(position)

    const tokenId = TokenConfigurationWASM.calculateTokenId(dataContractId, tokenPosition)

    const localizations = Object.keys(token.tokenConfiguration.conventions.localizations)
      .reduce((acc, localizationCode) => {
        return {
          [localizationCode]: Localization.fromObject(token.tokenConfiguration.conventions.localizations[localizationCode])
        }
      }, {})

    return {
      position: tokenPosition,
      tokenId: tokenId.base58(),
      conventions: {
        decimals: token.tokenConfiguration.conventions.decimals,
        localizations
      },
      conventionsChangeRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.conventionsChangeRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.conventionsChangeRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.conventionsChangeRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.conventionsChangeRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.conventionsChangeRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.conventionsChangeRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.conventionsChangeRules.selfChangingAdminActionTakersAllowed
      },
      baseSupply: token.tokenConfiguration.baseSupply.toString(),
      keepsHistory: {
        keepsTransferHistory: token.tokenConfiguration.keepsHistory.keepsTransferHistory,
        keepsFreezingHistory: token.tokenConfiguration.keepsHistory.keepsFreezingHistory,
        keepsMintingHistory: token.tokenConfiguration.keepsHistory.keepsMintingHistory,
        keepsBurningHistory: token.tokenConfiguration.keepsHistory.keepsBurningHistory,
        keepsDirectPricingHistory: token.tokenConfiguration.keepsHistory.keepsDirectPricingHistory,
        keepsDirectPurchaseHistory: token.tokenConfiguration.keepsHistory.keepsDirectPurchaseHistory
      },
      startAsPaused: token.tokenConfiguration.startAsPaused,
      isAllowedTransferToFrozenBalance: token.tokenConfiguration.isAllowedTransferToFrozenBalance,
      maxSupply: token.tokenConfiguration.maxSupply?.toString() ?? null,
      maxSupplyChangeRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.maxSupplyChangeRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.maxSupplyChangeRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.maxSupplyChangeRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.maxSupplyChangeRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.maxSupplyChangeRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.maxSupplyChangeRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.maxSupplyChangeRules.selfChangingAdminActionTakersAllowed
      },
      distributionRules: {
        perpetualDistribution: token.tokenConfiguration.distributionRules?.perpetualDistribution ? PerpetualDistribution.fromWASMObject(token.tokenConfiguration.distributionRules.perpetualDistribution) : null,
        preProgrammedDistribution: token.tokenConfiguration.distributionRules?.preProgrammedDistribution ? PreProgrammedDistribution.fromWASMObject(token.tokenConfiguration.distributionRules.preProgrammedDistribution) : null,
        newTokenDestinationIdentity: token.tokenConfiguration.distributionRules.newTokenDestinationIdentity?.base58() ?? null,
        mintingAllowChoosingDestination: token.tokenConfiguration.distributionRules.mintingAllowChoosingDestination
      },
      marketplaceRules: {
        tradeMode: token.tokenConfiguration.marketplaceRules.tradeMode.getValue(),
        tradeModeChangeRules: {
          authorizedToMakeChange: {
            takerType: token.tokenConfiguration.marketplaceRules.tradeModeChangeRules.authorizedToMakeChange.getTakerType(),
            taker: getActionTakersValue(token.tokenConfiguration.marketplaceRules.tradeModeChangeRules.authorizedToMakeChange.getValue()) ?? null
          },
          adminActionTakers: {
            takerType: token.tokenConfiguration.marketplaceRules.tradeModeChangeRules.adminActionTakers.getTakerType(),
            taker: getActionTakersValue(token.tokenConfiguration.marketplaceRules.tradeModeChangeRules.adminActionTakers.getValue()) ?? null
          },
          changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.marketplaceRules.tradeModeChangeRules.changingAuthorizedActionTakersToNoOneAllowed,
          changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.marketplaceRules.tradeModeChangeRules.changingAdminActionTakersToNoOneAllowed,
          selfChangingAdminActionTakersAllowed: token.tokenConfiguration.marketplaceRules.tradeModeChangeRules.selfChangingAdminActionTakersAllowed
        }
      },
      manualMintingRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.manualMintingRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.manualMintingRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.manualMintingRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.manualMintingRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.manualMintingRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.manualMintingRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.manualMintingRules.selfChangingAdminActionTakersAllowed
      },
      manualBurningRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.manualBurningRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.manualBurningRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.manualBurningRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.manualBurningRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.manualBurningRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.manualBurningRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.manualBurningRules.selfChangingAdminActionTakersAllowed
      },
      freezeRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.freezeRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.freezeRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.freezeRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.freezeRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.freezeRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.freezeRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.freezeRules.selfChangingAdminActionTakersAllowed
      },
      unfreezeRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.unfreezeRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.unfreezeRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.unfreezeRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.unfreezeRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.unfreezeRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.unfreezeRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.unfreezeRules.selfChangingAdminActionTakersAllowed
      },
      destroyFrozenFundsRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.destroyFrozenFundsRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.destroyFrozenFundsRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.destroyFrozenFundsRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.destroyFrozenFundsRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.destroyFrozenFundsRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.destroyFrozenFundsRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.destroyFrozenFundsRules.selfChangingAdminActionTakersAllowed
      },
      emergencyActionRules: {
        authorizedToMakeChange: {
          takerType: token.tokenConfiguration.emergencyActionRules.authorizedToMakeChange.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.emergencyActionRules.authorizedToMakeChange.getValue()) ?? null
        },
        adminActionTakers: {
          takerType: token.tokenConfiguration.emergencyActionRules.adminActionTakers.getTakerType(),
          taker: getActionTakersValue(token.tokenConfiguration.emergencyActionRules.adminActionTakers.getValue()) ?? null
        },
        changingAuthorizedActionTakersToNoOneAllowed: token.tokenConfiguration.emergencyActionRules.changingAuthorizedActionTakersToNoOneAllowed,
        changingAdminActionTakersToNoOneAllowed: token.tokenConfiguration.emergencyActionRules.changingAdminActionTakersToNoOneAllowed,
        selfChangingAdminActionTakersAllowed: token.tokenConfiguration.emergencyActionRules.selfChangingAdminActionTakersAllowed
      },
      mainControlGroupCanBeModified: {
        takerType: token.tokenConfiguration.mainControlGroupCanBeModified.getTakerType(),
        taker: getActionTakersValue(token.tokenConfiguration.mainControlGroupCanBeModified.getValue()) ?? null
      },
      mainControlGroup: token.tokenConfiguration.mainControlGroup ?? null,
      description: token.tokenConfiguration.description ?? null,
      hasShieldedPool: token.tokenConfiguration.hasShieldedPool,
      isTransferable: token.tokenConfiguration.isTransferable,
      minimumPoolNotesForOutgoing: token.tokenConfiguration.minimumPoolNotesForOutgoing?.toString() ?? null,
      minimumPoolNotesForOutgoingChangeRules: changeControlRulesToObject(token.tokenConfiguration.minimumPoolNotesForOutgoingChangeRules)
    }
  }, {})
}

const decodeStateTransition = async (base64) => {
  const stateTransition = StateTransitionWASM.fromBase64(base64)

  const decoded = {
    type: stateTransition.getActionTypeNumber(),
    typeString: StateTransitionEnum[stateTransition.getActionTypeNumber()]
  }

  switch (decoded.type) {
    case StateTransitionEnum.DATA_CONTRACT_CREATE: {
      const dataContractCreateTransition = DataContractCreateTransitionWASM.fromStateTransition(stateTransition)

      const dataContract = dataContractCreateTransition.getDataContract(LATEST_PLATFORM_VERSION)

      const dataContractConfig = dataContract.getConfig()

      decoded.internalConfig = {
        canBeDeleted: dataContractConfig.canBeDeleted,
        readonly: dataContractConfig.readonly,
        keepsHistory: dataContractConfig.keepsHistory,
        documentsKeepHistoryContractDefault: dataContractConfig.documentsKeepHistoryContractDefault,
        documentsMutableContractDefault: dataContractConfig.documentsMutableContractDefault,
        documentsCanBeDeletedContractDefault: dataContractConfig.documentsCanBeDeletedContractDefault,
        requiresIdentityDecryptionBoundedKey: dataContractConfig.requiresIdentityDecryptionBoundedKey ?? null,
        requiresIdentityEncryptionBoundedKey: dataContractConfig.requiresIdentityEncryptionBoundedKey ?? null,
        sizedIntegerTypes: dataContractConfig.sizedIntegerTypes ?? null
      }

      decoded.version = dataContract.version
      decoded.userFeeIncrease = stateTransition.userFeeIncrease
      decoded.identityNonce = String(dataContractCreateTransition.identityNonce)
      decoded.dataContractId = dataContract.id.base58()
      decoded.ownerId = dataContract.ownerId.base58()
      decoded.schema = dataContract.getSchemas()
      decoded.tokens = tokensConfigToArray(dataContract.tokens ?? {}, dataContract.id)
      decoded.signature = Buffer.from(stateTransition.signature).toString('hex')
      decoded.signaturePublicKeyId = stateTransition.signaturePublicKeyId
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      decoded.groups = dataContract.groups.map(({ position, group }) => ({
        position,
        members: group.members,
        requiredPower: group.requiredPower
      }))

      break
    }
    case StateTransitionEnum.BATCH: {
      const batch = BatchTransitionWASM.fromStateTransition(stateTransition)

      decoded.transitions = batch.transitions.map((batchedTransitions) => {
        const transition = batchedTransitions.toTransition()

        const transitionType = transition.idDocumentTransition()

        let out = {}

        switch (transitionType) {
          case false: {
            const tokenTransitionType = transition.getTransitionType()

            const tokenTransition = transition.getTransition()

            out = {
              action: BatchEnum[tokenTransitionType],
              tokenId: tokenTransition.base.tokenId.base58(),
              identityContractNonce: String(transition.identityContractNonce),
              tokenContractPosition: tokenTransition.base.tokenContractPosition,
              dataContractId: tokenTransition.base.dataContractId.base58(),
              historicalDocumentTypeName: transition.getHistoricalDocumentTypeName(),
              historicalDocumentId: transition.getHistoricalDocumentId(stateTransition.getOwnerId()).base58(),
              groupInfo: tokenTransition.base.usingGroupInfo
                ? {
                    groupContractPosition: tokenTransition.base.usingGroupInfo.groupContractPosition,
                    actionId: tokenTransition.base.usingGroupInfo.actionId.base58(),
                    actionIsProposer: tokenTransition.base.usingGroupInfo.actionIsProposer
                  }
                : null
            }

            switch (TokenTransitionEnum[tokenTransitionType]) {
              case TokenTransitionEnum.Burn: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.burnAmount = tokenTransition.burnAmount.toString()

                break
              }
              case TokenTransitionEnum.Mint: {
                out.issuedToIdentityId = tokenTransition.issuedToIdentityId?.base58() ?? null
                out.publicNote = tokenTransition.publicNote ?? null
                out.amount = tokenTransition.amount.toString()

                break
              }
              case TokenTransitionEnum.Transfer: {
                out.recipient = tokenTransition.recipientId.base58()
                out.amount = tokenTransition.amount.toString()
                out.publicNote = tokenTransition.publicNote ?? null

                break
              }
              case TokenTransitionEnum.Freeze: {
                out.frozenIdentityId = tokenTransition.frozenIdentityId.base58()
                out.publicNote = tokenTransition.publicNote ?? null

                break
              }
              case TokenTransitionEnum.Unfreeze: {
                out.frozenIdentityId = tokenTransition.frozenIdentityId.base58()
                out.publicNote = tokenTransition.publicNote ?? null

                break
              }
              case TokenTransitionEnum.DestroyFrozenFunds: {
                out.frozenIdentityId = tokenTransition.frozenIdentityId.base58()
                out.publicNote = tokenTransition.publicNote ?? null

                break
              }
              case TokenTransitionEnum.Claim: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.distributionType = tokenTransition.distributionType

                break
              }
              case TokenTransitionEnum.EmergencyAction: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.emergencyAction = tokenTransition.emergencyAction

                break
              }
              case TokenTransitionEnum.ConfigUpdate: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.itemName = tokenTransition.updateTokenConfigurationItem.getItemName()

                switch (out.itemName) {
                  case 'TokenConfigurationNoChange': {
                    out.itemValue = null
                    break
                  }
                  case 'Conventions': {
                    out.itemValue = {
                      decimals: tokenTransition.updateTokenConfigurationItem.getItem().decimals,
                      localizations: tokenTransition.updateTokenConfigurationItem.getItem().localizations
                    }
                    break
                  }
                  case 'ConventionsControlGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'ConventionsAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MaxSupply': {
                    out.itemValue = {
                      amount: tokenTransition.updateTokenConfigurationItem.getItem()?.toString() ?? null
                    }
                    break
                  }
                  case 'MaxSupplyControlGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MaxSupplyAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'PerpetualDistribution': {
                    out.itemValue = tokenTransition.updateTokenConfigurationItem.getItem()
                      ? {
                          distributionType: {
                            interval: tokenTransition.updateTokenConfigurationItem.getItem().distributionType.getDistribution().interval,
                            function: tokenTransition.updateTokenConfigurationItem.getItem().distributionType.getDistribution().function
                          },
                          distributionRecipient: {
                            type: tokenTransition.updateTokenConfigurationItem.getItem().distributionRecipient.getType(),
                            recipient: tokenTransition.updateTokenConfigurationItem.getItem().distributionRecipient.getValue()?.base58()
                          }
                        }
                      : null
                    break
                  }
                  case 'PerpetualDistributionControlGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'PerpetualDistributionAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'NewTokensDestinationIdentity': {
                    out.itemValue = {
                      identifier: tokenTransition.updateTokenConfigurationItem.getItem()?.base58() ?? null
                    }
                    break
                  }
                  case 'NewTokensDestinationIdentityControlGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'NewTokensDestinationIdentityAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MintingAllowChoosingDestination': {
                    out.itemValue = {
                      allowed: tokenTransition.updateTokenConfigurationItem.getItem()
                    }
                    break
                  }
                  case 'MintingAllowChoosingDestinationControlGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MintingAllowChoosingDestinationAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MinimumPoolNotesForOutgoing': {
                    out.itemValue = {
                      minimumPoolNotes: tokenTransition.updateTokenConfigurationItem.getItem()?.toString() ?? null
                    }
                    break
                  }
                  case 'MinimumPoolNotesForOutgoingControlGroup':
                  case 'MinimumPoolNotesForOutgoingAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'ManualMinting': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'ManualMintingAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'ManualBurning': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'ManualBurningAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'Freeze': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'FreezeAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'Unfreeze': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'UnfreezeAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'DestroyFrozenFunds': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'DestroyFrozenFundsAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'EmergencyAction': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'EmergencyActionAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MarketplaceTradeMode': {
                    out.itemValue = {
                      tradeMode: tokenTransition.updateTokenConfigurationItem.getItem().getValue()
                    }
                    break
                  }
                  case 'MarketplaceTradeModeControlGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MarketplaceTradeModeAdminGroup': {
                    const value = tokenTransition.updateTokenConfigurationItem.getItem().getValue()

                    out.itemValue = {
                      takerType: tokenTransition.updateTokenConfigurationItem.getItem().getTakerType(),
                      value: typeof value === 'number' ? value : value?.base58() ?? null
                    }
                    break
                  }
                  case 'MainControlGroup': {
                    out.itemValue = {
                      contractPosition: tokenTransition.updateTokenConfigurationItem.getItem() ?? null
                    }
                    break
                  }
                }

                break
              }
              case TokenTransitionEnum.DirectPurchase: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.totalAgreedPrice = tokenTransition.totalAgreedPrice.toString()
                out.amount = tokenTransition.tokenCount.toString()

                break
              }
              case TokenTransitionEnum.SetPriceForDirectPurchase: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.price = null
                out.prices = null

                if (tokenTransition.price) {
                  switch (tokenTransition.price.getScheduleType()) {
                    case 'SinglePrice': {
                      out.price = tokenTransition.price.getValue().toString()
                      break
                    }
                    case 'SetPrices': {
                      const prices = tokenTransition.price.getValue()
                      if (prices) {
                        const priceKeys = Object.keys(prices)

                        out.prices = priceKeys.map(key => ({ amount: key, price: prices[key].toString() }))
                      }
                    }
                  }
                }
                break
              }
              case TokenTransitionEnum.Shield: {
                out.amount = tokenTransition.amount.toString()
                out.actions = tokenTransition.actions.map((action) => ({
                  nullifier: Buffer.from(action.nullifier).toString('hex'),
                  rk: Buffer.from(action.rk).toString('hex'),
                  cmx: Buffer.from(action.cmx).toString('hex'),
                  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
                  cvNet: Buffer.from(action.cvNet).toString('hex'),
                  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
                }))
                out.anchor = Buffer.from(tokenTransition.anchor).toString('hex')
                out.proof = Buffer.from(tokenTransition.proof).toString('hex')
                out.bindingsSignature = Buffer.from(tokenTransition.bindingsSignature).toString('hex')

                break
              }
              case TokenTransitionEnum.Unshield: {
                out.recipient = tokenTransition.recipientId.base58()
                out.amount = tokenTransition.amount.toString()
                out.actions = tokenTransition.actions.map((action) => ({
                  nullifier: Buffer.from(action.nullifier).toString('hex'),
                  rk: Buffer.from(action.rk).toString('hex'),
                  cmx: Buffer.from(action.cmx).toString('hex'),
                  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
                  cvNet: Buffer.from(action.cvNet).toString('hex'),
                  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
                }))
                out.anchor = Buffer.from(tokenTransition.anchor).toString('hex')
                out.proof = Buffer.from(tokenTransition.proof).toString('hex')
                out.bindingsSignature = Buffer.from(tokenTransition.bindingsSignature).toString('hex')

                break
              }
              case TokenTransitionEnum.ShieldedTransfer: {
                out.actions = tokenTransition.actions.map((action) => ({
                  nullifier: Buffer.from(action.nullifier).toString('hex'),
                  rk: Buffer.from(action.rk).toString('hex'),
                  cmx: Buffer.from(action.cmx).toString('hex'),
                  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
                  cvNet: Buffer.from(action.cvNet).toString('hex'),
                  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
                }))
                out.anchor = Buffer.from(tokenTransition.anchor).toString('hex')
                out.proof = Buffer.from(tokenTransition.proof).toString('hex')
                out.bindingsSignature = Buffer.from(tokenTransition.bindingsSignature).toString('hex')

                break
              }
              case TokenTransitionEnum.MintToPool: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.amount = tokenTransition.amount.toString()
                out.actions = tokenTransition.actions.map((action) => ({
                  nullifier: Buffer.from(action.nullifier).toString('hex'),
                  rk: Buffer.from(action.rk).toString('hex'),
                  cmx: Buffer.from(action.cmx).toString('hex'),
                  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
                  cvNet: Buffer.from(action.cvNet).toString('hex'),
                  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
                }))
                out.anchor = Buffer.from(tokenTransition.anchor).toString('hex')
                out.proof = Buffer.from(tokenTransition.proof).toString('hex')
                out.bindingsSignature = Buffer.from(tokenTransition.bindingsSignature).toString('hex')

                break
              }
              case TokenTransitionEnum.BurnFromPool: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.burnAmount = tokenTransition.amount.toString()
                out.actions = tokenTransition.actions.map((action) => ({
                  nullifier: Buffer.from(action.nullifier).toString('hex'),
                  rk: Buffer.from(action.rk).toString('hex'),
                  cmx: Buffer.from(action.cmx).toString('hex'),
                  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
                  cvNet: Buffer.from(action.cvNet).toString('hex'),
                  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
                }))
                out.anchor = Buffer.from(tokenTransition.anchor).toString('hex')
                out.proof = Buffer.from(tokenTransition.proof).toString('hex')
                out.bindingsSignature = Buffer.from(tokenTransition.bindingsSignature).toString('hex')

                break
              }
              case TokenTransitionEnum.ClaimToPool: {
                out.publicNote = tokenTransition.publicNote ?? null
                out.distributionType = tokenTransition.distributionType
                out.claimUpTo = tokenTransition.claimUpTo?.toString() ?? null
                out.actions = tokenTransition.actions.map((action) => ({
                  nullifier: Buffer.from(action.nullifier).toString('hex'),
                  rk: Buffer.from(action.rk).toString('hex'),
                  cmx: Buffer.from(action.cmx).toString('hex'),
                  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
                  cvNet: Buffer.from(action.cvNet).toString('hex'),
                  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
                }))
                out.anchor = Buffer.from(tokenTransition.anchor).toString('hex')
                out.proof = Buffer.from(tokenTransition.proof).toString('hex')
                out.bindingsSignature = Buffer.from(tokenTransition.bindingsSignature).toString('hex')

                break
              }
              case TokenTransitionEnum.DirectPurchaseToPool: {
                out.totalAgreedPrice = tokenTransition.totalAgreedPrice.toString()
                out.amount = tokenTransition.tokenCount.toString()
                out.actions = tokenTransition.actions.map((action) => ({
                  nullifier: Buffer.from(action.nullifier).toString('hex'),
                  rk: Buffer.from(action.rk).toString('hex'),
                  cmx: Buffer.from(action.cmx).toString('hex'),
                  encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
                  cvNet: Buffer.from(action.cvNet).toString('hex'),
                  spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
                }))
                out.anchor = Buffer.from(tokenTransition.anchor).toString('hex')
                out.proof = Buffer.from(tokenTransition.proof).toString('hex')
                out.bindingsSignature = Buffer.from(tokenTransition.bindingsSignature).toString('hex')

                break
              }
            }
            break
          }
          case true: {
            out = {
              action: BatchEnum.fromDocumentAction(transition.actionTypeNumber),
              id: transition.id.base58(),
              dataContractId: transition.dataContractId.base58(),
              revision: String(transition.revision ?? 0),
              type: transition.documentTypeName,
              identityContractNonce: String(transition.identityContractNonce)
            }

            switch (transition.actionTypeNumber) {
              case DocumentActionEnum.Create: {
                const createTransition = transition.createTransition

                const prefundedVotingBalance = createTransition.prefundedVotingBalance

                out.entropy = Buffer.from(createTransition.entropy).toString('hex')

                out.data = createTransition.data
                out.prefundedVotingBalance = prefundedVotingBalance
                  ? {
                      [prefundedVotingBalance.indexName]: String(prefundedVotingBalance.credits)
                    }
                  : null

                out.tokenPaymentInfo = tokenPaymentInfoToObject(createTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(createTransition.base.actionFeeAgreement)

                break
              }
              case DocumentActionEnum.Replace: {
                const replaceTransition = transition.replaceTransition

                out.data = replaceTransition.data

                out.tokenPaymentInfo = tokenPaymentInfoToObject(replaceTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(replaceTransition.base.actionFeeAgreement)

                break
              }
              case DocumentActionEnum.Delete: {
                const deleteTransition = transition.deleteTransition

                out.tokenPaymentInfo = tokenPaymentInfoToObject(deleteTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(deleteTransition.base.actionFeeAgreement)

                break
              }
              case DocumentActionEnum.UpdatePrice: {
                const updatePriceTransition = transition.updatePriceTransition

                out.price = Number(updatePriceTransition.price)

                out.tokenPaymentInfo = tokenPaymentInfoToObject(updatePriceTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(updatePriceTransition.base.actionFeeAgreement)

                break
              }
              case DocumentActionEnum.Purchase: {
                const purchaseTransition = transition.purchaseTransition

                out.price = Number(purchaseTransition.price)

                out.tokenPaymentInfo = tokenPaymentInfoToObject(purchaseTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(purchaseTransition.base.actionFeeAgreement)

                break
              }
              case DocumentActionEnum.Transfer: {
                const transferTransition = transition.transferTransition

                out.receiverId = transferTransition.receiverId
                out.recipientId = transferTransition.recipientId.base58()

                out.tokenPaymentInfo = tokenPaymentInfoToObject(transferTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(transferTransition.base.actionFeeAgreement)

                break
              }
              case DocumentActionEnum.IndexOnlyDelete: {
                const indexOnlyDeleteTransition = transition.indexOnlyDeleteTransition

                out.data = indexOnlyDeleteTransition.data

                out.tokenPaymentInfo = tokenPaymentInfoToObject(indexOnlyDeleteTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(indexOnlyDeleteTransition.base.actionFeeAgreement)

                break
              }
              case DocumentActionEnum.Erase: {
                // an erase purges the retained history of an already deleted document, it
                // carries no data and no revision
                const eraseTransition = transition.eraseTransition

                out.tokenPaymentInfo = tokenPaymentInfoToObject(eraseTransition.base.tokenPaymentInfo)
                out.actionFeeAgreement = actionFeeAgreementToObject(eraseTransition.base.actionFeeAgreement)

                break
              }
            }
            break
          }
        }
        return out
      })

      decoded.userFeeIncrease = stateTransition.userFeeIncrease
      decoded.signature = Buffer.from(stateTransition.signature).toString('hex')
      decoded.signaturePublicKeyId = stateTransition.signaturePublicKeyId
      decoded.ownerId = stateTransition.getOwnerId().base58()
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_CREATE: {
      const identityCreateTransition = IdentityCreateTransitionWASM.fromStateTransition(stateTransition)

      const assetLockProof = identityCreateTransition.assetLock

      const decodedTransaction =
        assetLockProof.getLockType() === 'Instant'
          ? Transaction.fromBytes(new Uint8Array(Buffer.from(assetLockProof.getInstantLockProof().getTransaction())))
          : null

      decoded.assetLockProof = {
        coreChainLockedHeight: assetLockProof.getLockType() === 'Chain' ? assetLockProof.getChainLockProof().coreChainLockedHeight : null,
        type: assetLockProof.getLockType() === 'Instant' ? 'instantSend' : 'chainLock',
        instantLock: assetLockProof.getLockType() === 'Instant' ? Buffer.from(assetLockProof.getInstantLockProof().getInstantLockBytes()).toString('base64') : null,
        fundingAmount: decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis
          ? String(decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis)
          : null,
        fundingCoreTx: assetLockProof.getOutPoint().getTXID(),
        vout: assetLockProof.getOutPoint().getVOUT()
      }

      decoded.userFeeIncrease = stateTransition.userFeeIncrease
      decoded.identityId = stateTransition.getOwnerId().base58()
      decoded.signature = Buffer.from(stateTransition.signature ?? []).toString('hex') ?? null
      decoded.raw = stateTransition.hex()

      decoded.publicKeys = identityCreateTransition.publicKeys.map(key => {
        const { contractBounds } = key

        return {
          contractBounds: contractBounds
            ? {
                type: contractBounds.contractBoundsType ?? null,
                id: contractBounds.identifier.base58()
              }
            : null,
          id: key.keyId,
          keyType: key.keyType,
          data: Buffer.from(key.data).toString('hex'),
          publicKeyHash: Buffer.from(key.getHash()).toString('hex'),
          purpose: key.purpose,
          securityLevel: key.securityLevel,
          readOnly: key.readOnly,
          signature: Buffer.from(key.signature).toString('hex')
        }
      })

      break
    }
    case StateTransitionEnum.IDENTITY_TOP_UP: {
      const identityTopUpTransition = IdentityTopUpTransitionWASM.fromStateTransition(stateTransition)

      const assetLockProof = identityTopUpTransition.assetLockProof
      const output =
        assetLockProof.getLockType() === 'Instant'
          ? assetLockProof.getInstantLockProof().getOutput()
          : null

      const decodedTransaction =
        assetLockProof.getLockType() === 'Instant'
          ? Transaction.fromBytes(new Uint8Array(Buffer.from(assetLockProof.getInstantLockProof().getTransaction())))
          : null

      decoded.assetLockProof = {
        coreChainLockedHeight: assetLockProof.getLockType() === 'Chain' ? assetLockProof.getChainLockProof().coreChainLockedHeight : null,
        type: assetLockProof.getLockType() === 'Instant' ? 'instantSend' : 'chainLock',
        instantLock: assetLockProof.getLockType() === 'Instant' ? Buffer.from(assetLockProof.getInstantLockProof().getInstantLockBytes()).toString('base64') : null,
        fundingAmount: decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis
          ? String(decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis)
          : null,
        fundingCoreTx: assetLockProof.getOutPoint().getTXID(),
        vout: assetLockProof.getOutPoint().getVOUT()
      }

      decoded.identityId = stateTransition.getOwnerId().base58()
      decoded.amount = String(output.value * 1000n)
      decoded.signature = Buffer.from(stateTransition.signature ?? []).toString('hex') ?? null
      decoded.raw = stateTransition.hex()

      break
    }
    case StateTransitionEnum.DATA_CONTRACT_UPDATE: {
      const dataContractUpdateTransition = DataContractUpdateTransitionWASM.fromStateTransition(stateTransition)

      const dataContractConfig = dataContractUpdateTransition.getDataContract().getConfig()

      decoded.internalConfig = {
        canBeDeleted: dataContractConfig.canBeDeleted,
        readonly: dataContractConfig.readonly,
        keepsHistory: dataContractConfig.keepsHistory,
        documentsKeepHistoryContractDefault: dataContractConfig.documentsKeepHistoryContractDefault,
        documentsMutableContractDefault: dataContractConfig.documentsMutableContractDefault,
        documentsCanBeDeletedContractDefault: dataContractConfig.documentsCanBeDeletedContractDefault,
        requiresIdentityDecryptionBoundedKey: dataContractConfig.requiresIdentityDecryptionBoundedKey ?? null,
        requiresIdentityEncryptionBoundedKey: dataContractConfig.requiresIdentityEncryptionBoundedKey ?? null,
        sizedIntegerTypes: dataContractConfig.sizedIntegerTypes ?? null
      }

      decoded.identityContractNonce = dataContractUpdateTransition.identityContractNonce.toString()
      decoded.signaturePublicKeyId = stateTransition.signaturePublicKeyId
      decoded.signature = Buffer.from(stateTransition.signature).toString('hex')
      decoded.userFeeIncrease = stateTransition.userFeeIncrease
      decoded.ownerId = dataContractUpdateTransition.getDataContract().ownerId.base58()
      decoded.dataContractId = dataContractUpdateTransition.getDataContract().id.base58()
      decoded.schema = dataContractUpdateTransition.getDataContract().getSchemas()
      decoded.tokens = tokensConfigToArray(dataContractUpdateTransition.getDataContract().tokens ?? {}, dataContractUpdateTransition.getDataContract().id)
      decoded.version = dataContractUpdateTransition.getDataContract().version
      decoded.dataContractOwner = dataContractUpdateTransition.getDataContract().ownerId.base58()
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      decoded.groups = dataContractUpdateTransition.getDataContract().groups.map(({ position, group }) => ({
        position,
        members: group.members,
        requiredPower: group.requiredPower
      }))

      break
    }
    case StateTransitionEnum.IDENTITY_UPDATE: {
      const identityUpdateTransition = IdentityUpdateTransitionWASM.fromStateTransition(stateTransition)

      decoded.identityNonce = String(identityUpdateTransition.nonce)
      decoded.userFeeIncrease = identityUpdateTransition.userFeeIncrease
      decoded.identityId = identityUpdateTransition.identityIdentifier.base58()
      decoded.revision = String(identityUpdateTransition.revision)

      decoded.publicKeysToAdd = identityUpdateTransition.publicKeyIdsToAdd
        .map(key => {
          const { contractBounds } = key

          return {
            contractBounds: contractBounds
              ? {
                  type: contractBounds.contractBoundsType,
                  id: contractBounds.identifier.base58(),
                  typeName: contractBounds.documentTypeName
                }
              : null,
            id: key.keyId,
            type: key.keyType,
            data: Buffer.from(key.data).toString('hex'),
            publicKeyHash: Buffer.from(key.getHash()).toString('hex'),
            purpose: key.purpose,
            securityLevel: key.securityLevel,
            readOnly: key.readOnly,
            signature: Buffer.from(key.signature).toString('hex')
          }
        })
      decoded.publicKeyIdsToDisable = Array.from(identityUpdateTransition.publicKeyIdsToDisable ?? [])
      decoded.signature = Buffer.from(identityUpdateTransition.signature).toString('hex')
      decoded.signaturePublicKeyId = identityUpdateTransition.signaturePublicKeyId
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_CREDIT_TRANSFER: {
      const identityCreditTransferTransition = IdentityCreditTransferWASM.fromStateTransition(stateTransition)

      decoded.identityNonce = String(identityCreditTransferTransition.nonce)
      decoded.userFeeIncrease = identityCreditTransferTransition.userFeeIncrease
      decoded.senderId = identityCreditTransferTransition.senderId.base58()
      decoded.recipientId = identityCreditTransferTransition.recipientId.base58()
      decoded.amount = String(identityCreditTransferTransition.amount)
      decoded.signaturePublicKeyId = identityCreditTransferTransition.signaturePublicKeyId
      decoded.signature = Buffer.from(stateTransition.signature)?.toString('hex') ?? null
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_CREDIT_WITHDRAWAL: {
      const identityCreditWithdrawalTransition = IdentityCreditWithdrawalTransitionWASM.fromStateTransition(stateTransition)

      decoded.outputAddress = identityCreditWithdrawalTransition.outputScript
        ? outputScriptToAddress(Buffer.from(identityCreditWithdrawalTransition.outputScript.bytes()))
        : null

      decoded.userFeeIncrease = stateTransition.userFeeIncrease
      decoded.senderId = identityCreditWithdrawalTransition.identityId.base58()
      decoded.amount = String(identityCreditWithdrawalTransition.amount)
      decoded.outputScript = identityCreditWithdrawalTransition?.outputScript?.hex() ?? null
      decoded.coreFeePerByte = identityCreditWithdrawalTransition.coreFeePerByte
      decoded.signature = Buffer.from(stateTransition.signature ?? []).toString('hex') ?? null
      decoded.signaturePublicKeyId = stateTransition.signaturePublicKeyId
      decoded.pooling = identityCreditWithdrawalTransition.pooling
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')
      decoded.identityNonce = String(identityCreditWithdrawalTransition.nonce)

      break
    }
    case StateTransitionEnum.MASTERNODE_VOTE: {
      const masternodeVoteTransition = MasternodeVoteTransitionWASM.fromStateTransition(stateTransition)
      const vote = masternodeVoteTransition.vote

      // yes/no votes (protocol version 15) have no resource choice, their getter throws
      let yesNoChoice = null

      try {
        yesNoChoice = vote.yesNoChoice
      } catch (e) {
        yesNoChoice = null
      }

      if (yesNoChoice) {
        decoded.voteKind = 'yesNo'
        decoded.pollId = vote.pollId.base58()
        decoded.choice = yesNoChoice
      } else {
        const towardsIdentity = vote.resourceVoteChoice.getValue()?.base58()

        decoded.indexValues = vote.votePoll.indexValues
        decoded.contractId = vote.votePoll.contractId.base58()
        decoded.documentTypeName = vote.votePoll.documentTypeName
        decoded.indexName = vote.votePoll.indexName
        decoded.choice = `${vote.resourceVoteChoice.getType()}${towardsIdentity ? `(${towardsIdentity})` : ''}`
      }

      decoded.modifiedDataIds = masternodeVoteTransition.modifiedDataIds.map(identifier => identifier.base58())
      decoded.ownerId = stateTransition.getOwnerId().base58()
      decoded.signature = Buffer.from(stateTransition.signature ?? []).toString('hex') ?? null
      decoded.userFeeIncrease = stateTransition.userFeeIncrease
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')
      decoded.proTxHash = masternodeVoteTransition.proTxHash.hex()
      decoded.identityNonce = String(masternodeVoteTransition.nonce)

      break
    }
    case StateTransitionEnum.IDENTITY_CREDIT_TRANSFER_TO_ADDRESS: {
      const identityCreditTransferToAddress = IdentityCreditTransferToAddressesTransitionWASM.fromStateTransition(stateTransition)

      decoded.userFeeIncrease = identityCreditTransferToAddress.userFeeIncrease
      decoded.nonce = identityCreditTransferToAddress.nonce.toString()
      decoded.recipientAddresses = identityCreditTransferToAddress.recipientAddresses.map(({ address, credits }) => ({
        platformAddress: {
          base58: address.toAddress(NETWORK),
          bech32m: address.toBech32m(NETWORK)
        },
        amount: credits.toString()
      }))
      decoded.senderId = identityCreditTransferToAddress.identityId.base58()
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_CREATE_FROM_ADDRESSES: {
      const identityCreateFromAddresses = IdentityCreateFromAddressesTransitionWASM.fromStateTransition(stateTransition)

      decoded.userFeeIncrease = identityCreateFromAddresses.userFeeIncrease
      decoded.inputs = identityCreateFromAddresses.inputs.map((input) => ({
        platformAddress: {
          base58: input.address.toAddress(NETWORK),
          bech32m: input.address.toBech32m(NETWORK)
        },
        credits: input.credits.toString(),
        nonce: input.nonce.toString()
      }))
      decoded.output = identityCreateFromAddresses.output
        ? {
            platformAddress: {
              base58: identityCreateFromAddresses.output.address.toAddress(NETWORK),
              bech32m: identityCreateFromAddresses.output.address.toBech32m(NETWORK)
            },
            credits: identityCreateFromAddresses.output.credits.toString()
          }
        : null
      decoded.publicKeys = identityCreateFromAddresses.publicKeys.map(key => {
        const { contractBounds } = key

        return {
          contractBounds: contractBounds
            ? {
                type: contractBounds.contractBoundsType,
                id: contractBounds.identifier.base58(),
                typeName: contractBounds.documentTypeName
              }
            : null,
          id: key.keyId,
          type: key.keyType,
          data: Buffer.from(key.data).toString('hex'),
          publicKeyHash: Buffer.from(key.getHash()).toString('hex'),
          purpose: key.purpose,
          securityLevel: key.securityLevel,
          readOnly: key.readOnly,
          signature: Buffer.from(key.signature).toString('hex')
        }
      })
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_TOP_UP_FROM_ADDRESSES: {
      const identityTopUpFromAddresses = IdentityTopUpFromAddressesTransitionWASM.fromStateTransition(stateTransition)

      decoded.userFeeIncrease = identityTopUpFromAddresses.userFeeIncrease
      decoded.inputs = identityTopUpFromAddresses.inputs.map((input) => ({
        platformAddress: {
          base58: input.address.toAddress(NETWORK),
          bech32m: input.address.toBech32m(NETWORK)
        },
        credits: input.credits.toString(),
        nonce: input.nonce.toString()
      }))
      decoded.inputWitness = identityTopUpFromAddresses.inputWitness.map((input) => {
        const type = input.getType()
        const rawValue = input.getValue()
        const value = type === 'P2PKH'
          ? {
              signature: Buffer.from(rawValue.signature).toString('hex')
            }
          : {
              signatures: rawValue.signatures.map(sig => Buffer.from(sig).toString('hex')),
              redeemScript: Buffer.from(rawValue.redeemScript).toString('hex')
            }
        return {
          type: input.getType(),
          value
        }
      })
      decoded.output = identityTopUpFromAddresses.output
        ? {
            platformAddress: {
              base58: identityTopUpFromAddresses.output.address.toAddress(NETWORK),
              bech32m: identityTopUpFromAddresses.output.address.toBech32m(NETWORK)
            },
            credits: identityTopUpFromAddresses.output.credits.toString()
          }
        : null
      decoded.feeStrategy = identityTopUpFromAddresses.feeStrategy.map(step => ({
        type: step.getValueType(),
        value: step.getValue()
      }))
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.ADDRESS_FUNDS_TRANSFER: {
      const addressFundsTransferTransition = AddressFundsTransferTransitionWASM.fromStateTransition(stateTransition)

      decoded.userFeeIncrease = addressFundsTransferTransition.userFeeIncrease
      decoded.inputs = addressFundsTransferTransition.inputs.map((input) => ({
        platformAddress: {
          base58: input.address.toAddress(NETWORK),
          bech32m: input.address.toBech32m(NETWORK)
        },
        credits: input.credits.toString(),
        nonce: input.nonce.toString()
      }))
      decoded.inputWitness = addressFundsTransferTransition.inputWitness.map((input) => {
        const type = input.getType()
        const rawValue = input.getValue()
        const value = type === 'P2PKH'
          ? {
              signature: Buffer.from(rawValue.signature).toString('hex')
            }
          : {
              signatures: rawValue.signatures.map(sig => Buffer.from(sig).toString('hex')),
              redeemScript: Buffer.from(rawValue.redeemScript).toString('hex')
            }
        return {
          type: input.getType(),
          value
        }
      })
      decoded.outputs = addressFundsTransferTransition.outputs.map((output) => ({
        platformAddress: {
          base58: output.address.toAddress(NETWORK),
          bech32m: output.address.toBech32m(NETWORK)
        },
        credits: output.credits.toString()
      }))
      decoded.feeStrategy = addressFundsTransferTransition.feeStrategy.map(step => ({
        type: step.getValueType(),
        value: step.getValue()
      }))
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.ADDRESS_FUNDING_FROM_ASSET_LOCK: {
      const addressFundingFromAssetLockTransition = AddressFundingFromAssetLockTransitionWASM.fromStateTransition(stateTransition)

      const assetLockProof = addressFundingFromAssetLockTransition.assetLockProof

      const decodedTransaction =
        assetLockProof.getLockType() === 'Instant'
          ? Transaction.fromBytes(assetLockProof.getInstantLockProof().getTransaction())
          : null

      decoded.assetLockProof = {
        coreChainLockedHeight: assetLockProof.getLockType() === 'Chain' ? assetLockProof.getChainLockProof().coreChainLockedHeight : null,
        type: assetLockProof.getLockType() === 'Instant' ? 'instantSend' : 'chainLock',
        instantLock: assetLockProof.getLockType() === 'Instant' ? Buffer.from(assetLockProof.getInstantLockProof().getInstantLockBytes()).toString('base64') : null,
        fundingAmount: decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis
          ? String(decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis)
          : null,
        fundingCoreTx: assetLockProof.getOutPoint().getTXID(),
        vout: assetLockProof.getOutPoint().getVOUT()
      }

      decoded.userFeeIncrease = addressFundingFromAssetLockTransition.userFeeIncrease
      decoded.inputs = addressFundingFromAssetLockTransition.inputs.map((input) => ({
        platformAddress: {
          base58: input.address.toAddress(NETWORK),
          bech32m: input.address.toBech32m(NETWORK)
        },
        credits: input.credits.toString(),
        nonce: input.nonce.toString()
      }))
      decoded.inputWitness = addressFundingFromAssetLockTransition.inputWitness.map((input) => {
        const type = input.getType()
        const rawValue = input.getValue()
        const value = type === 'P2PKH'
          ? {
              signature: Buffer.from(rawValue.signature).toString('hex')
            }
          : {
              signatures: rawValue.signatures.map(sig => Buffer.from(sig).toString('hex')),
              redeemScript: Buffer.from(rawValue.redeemScript).toString('hex')
            }
        return {
          type: input.getType(),
          value
        }
      })
      decoded.outputs = addressFundingFromAssetLockTransition.outputs.map((output) => ({
        platformAddress: {
          base58: output.address.toAddress(NETWORK),
          bech32m: output.address.toBech32m(NETWORK)
        },
        credits: output.credits?.toString() ?? '0'
      }))
      decoded.feeStrategy = addressFundingFromAssetLockTransition.feeStrategy.map(step => ({
        type: step.getValueType(),
        value: step.getValue()
      }))
      decoded.signature = Buffer.from(addressFundingFromAssetLockTransition.signature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.ADDRESS_CREDIT_WITHDRAWAL: {
      const addressCreditWithdrawalTransition = AddressCreditWithdrawalTransitionWASM.fromStateTransition(stateTransition)

      decoded.userFeeIncrease = addressCreditWithdrawalTransition.userFeeIncrease
      decoded.inputs = addressCreditWithdrawalTransition.inputs.map((input) => ({
        platformAddress: {
          base58: input.address.toAddress(NETWORK),
          bech32m: input.address.toBech32m(NETWORK)
        },
        credits: input.credits.toString(),
        nonce: input.nonce.toString()
      }))
      decoded.inputWitness = addressCreditWithdrawalTransition.inputWitness.map((input) => {
        const type = input.getType()
        const rawValue = input.getValue()
        const value = type === 'P2PKH'
          ? {
              signature: Buffer.from(rawValue.signature).toString('hex')
            }
          : {
              signatures: rawValue.signatures.map(sig => Buffer.from(sig).toString('hex')),
              redeemScript: Buffer.from(rawValue.redeemScript).toString('hex')
            }
        return {
          type: input.getType(),
          value
        }
      })
      decoded.output = addressCreditWithdrawalTransition.output
        ? {
            platformAddress: {
              base58: addressCreditWithdrawalTransition.output.address.toAddress(NETWORK),
              bech32m: addressCreditWithdrawalTransition.output.address.toBech32m(NETWORK)
            },
            credits: addressCreditWithdrawalTransition.output.credits.toString()
          }
        : null
      decoded.feeStrategy = addressCreditWithdrawalTransition.feeStrategy.map(step => ({
        type: step.getValueType(),
        value: step.getValue()
      }))
      decoded.pooling = addressCreditWithdrawalTransition.pooling
      decoded.outputAddress = addressCreditWithdrawalTransition.outputScript
        ? outputScriptToAddress(Buffer.from(addressCreditWithdrawalTransition.outputScript.bytes()))
        : null
      decoded.outputScript = addressCreditWithdrawalTransition?.outputScript?.hex() ?? null

      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.SHIELD: {
      const shieldTransition = ShieldTransitionWASM.fromStateTransition(stateTransition)

      decoded.userFeeIncrease = shieldTransition.userFeeIncrease
      decoded.inputs = shieldTransition.inputs.map((input) => ({
        platformAddress: {
          base58: input.address.toAddress(NETWORK),
          bech32m: input.address.toBech32m(NETWORK)
        },
        credits: input.credits.toString(),
        nonce: input.nonce.toString()
      }))
      decoded.inputWitnesses = shieldTransition.inputWitnesses.map((input) => {
        const type = input.getType()
        const rawValue = input.getValue()
        const value = type === 'P2PKH'
          ? {
              signature: Buffer.from(rawValue.signature).toString('hex')
            }
          : {
              signatures: rawValue.signatures.map(sig => Buffer.from(sig).toString('hex')),
              redeemScript: Buffer.from(rawValue.redeemScript).toString('hex')
            }
        return {
          type,
          value
        }
      })
      decoded.actions = shieldTransition.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.amount = shieldTransition.amount.toString()
      decoded.anchor = Buffer.from(shieldTransition.anchor).toString('hex')
      decoded.proof = Buffer.from(shieldTransition.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(shieldTransition.bindingsSignature).toString('hex')
      decoded.feeStrategy = shieldTransition.feeStrategy.map(step => ({
        type: step.getValueType(),
        value: step.getValue()
      }))
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.SHIELDED_TRANSFER: {
      const shieldedTransferTransition = ShieldedTransferTransitionWASM.fromStateTransition(stateTransition)

      decoded.actions = shieldedTransferTransition.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.valueBalance = shieldedTransferTransition.valueBalance.toString()
      decoded.anchor = Buffer.from(shieldedTransferTransition.anchor).toString('hex')
      decoded.proof = Buffer.from(shieldedTransferTransition.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(shieldedTransferTransition.bindingsSignature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.UNSHIELD: {
      const unshieldTransition = UnshieldTransitionWASM.fromStateTransition(stateTransition)

      decoded.outputAddress = {
        platformAddress: {
          base58: unshieldTransition.outputAddress.toAddress(NETWORK),
          bech32m: unshieldTransition.outputAddress.toBech32m(NETWORK)
        }
      }
      decoded.actions = unshieldTransition.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.unshieldingAmount = unshieldTransition.unshieldingAmount.toString()
      decoded.anchor = Buffer.from(unshieldTransition.anchor).toString('hex')
      decoded.proof = Buffer.from(unshieldTransition.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(unshieldTransition.bindingsSignature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.SHIELD_FROM_ASSET_LOCK: {
      const shieldFromAssetLockTransition = ShieldFromAssetLockTransitionWASM.fromStateTransition(stateTransition)

      const assetLockProof = shieldFromAssetLockTransition.assetLockProof

      const decodedTransaction =
        assetLockProof.getLockType() === 'Instant'
          ? Transaction.fromBytes(assetLockProof.getInstantLockProof().getTransaction())
          : null

      decoded.assetLockProof = {
        coreChainLockedHeight: assetLockProof.getLockType() === 'Chain' ? assetLockProof.getChainLockProof().coreChainLockedHeight : null,
        type: assetLockProof.getLockType() === 'Instant' ? 'instantSend' : 'chainLock',
        instantLock: assetLockProof.getLockType() === 'Instant' ? Buffer.from(assetLockProof.getInstantLockProof().getInstantLockBytes()).toString('base64') : null,
        fundingAmount: decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis
          ? String(decodedTransaction?.outputs[assetLockProof.getOutPoint().getVOUT()].satoshis)
          : null,
        fundingCoreTx: assetLockProof.getOutPoint().getTXID(),
        vout: assetLockProof.getOutPoint().getVOUT()
      }

      decoded.actions = shieldFromAssetLockTransition.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.valueBalance = shieldFromAssetLockTransition.valueBalance.toString()
      decoded.anchor = Buffer.from(shieldFromAssetLockTransition.anchor).toString('hex')
      decoded.proof = Buffer.from(shieldFromAssetLockTransition.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(shieldFromAssetLockTransition.bindingsSignature).toString('hex')
      decoded.surplusOutput = shieldFromAssetLockTransition.surplusOutput
        ? {
            platformAddress: {
              base58: shieldFromAssetLockTransition.surplusOutput.toAddress(NETWORK),
              bech32m: shieldFromAssetLockTransition.surplusOutput.toBech32m(NETWORK)
            }
          }
        : null
      decoded.signature = Buffer.from(shieldFromAssetLockTransition.signature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.SHIELDED_WITHDRAWAL: {
      const shieldedWithdrawalTransition = ShieldedWithdrawalTransitionWASM.fromStateTransition(stateTransition)

      decoded.actions = shieldedWithdrawalTransition.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.unshieldingAmount = shieldedWithdrawalTransition.unshieldingAmount.toString()
      decoded.anchor = Buffer.from(shieldedWithdrawalTransition.anchor).toString('hex')
      decoded.proof = Buffer.from(shieldedWithdrawalTransition.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(shieldedWithdrawalTransition.bindingsSignature).toString('hex')
      decoded.coreFeePerByte = shieldedWithdrawalTransition.coreFeePerByte
      decoded.pooling = shieldedWithdrawalTransition.pooling
      decoded.outputAddress = shieldedWithdrawalTransition.outputScript
        ? outputScriptToAddress(Buffer.from(shieldedWithdrawalTransition.outputScript.bytes()))
        : null
      decoded.outputScript = shieldedWithdrawalTransition?.outputScript?.hex() ?? null
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_CREATE_FROM_SHIELDED_POOL: {
      const identityCreateFromShieldedPool = IdentityCreateFromShieldedPoolTransitionWASM.fromStateTransition(stateTransition)

      decoded.identityId = identityCreateFromShieldedPool.identityId.base58()
      decoded.denomination = identityCreateFromShieldedPool.denomination.toString()
      decoded.publicKeys = identityCreateFromShieldedPool.publicKeys.map(key => {
        const { contractBounds } = key

        return {
          contractBounds: contractBounds
            ? {
                type: contractBounds.contractBoundsType,
                id: contractBounds.identifier.base58(),
                typeName: contractBounds.documentTypeName
              }
            : null,
          id: key.keyId,
          type: key.keyType,
          data: Buffer.from(key.data).toString('hex'),
          publicKeyHash: Buffer.from(key.getHash()).toString('hex'),
          purpose: key.purpose,
          securityLevel: key.securityLevel,
          readOnly: key.readOnly,
          signature: Buffer.from(key.signature).toString('hex')
        }
      })
      decoded.actions = identityCreateFromShieldedPool.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.anchor = Buffer.from(identityCreateFromShieldedPool.anchor).toString('hex')
      decoded.proof = Buffer.from(identityCreateFromShieldedPool.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(identityCreateFromShieldedPool.bindingsSignature).toString('hex')
      decoded.sendToAddressOnCreationFailure = {
        platformAddress: {
          base58: identityCreateFromShieldedPool.sendToAddressOnCreationFailure.toAddress(NETWORK),
          bech32m: identityCreateFromShieldedPool.sendToAddressOnCreationFailure.toBech32m(NETWORK)
        }
      }
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.SHIELD_FROM_IDENTITY: {
      const shieldFromIdentityTransition = ShieldFromIdentityTransitionWASM.fromStateTransition(stateTransition)

      decoded.identityId = shieldFromIdentityTransition.identityId.base58()
      decoded.identityNonce = String(shieldFromIdentityTransition.nonce)
      decoded.userFeeIncrease = shieldFromIdentityTransition.userFeeIncrease
      decoded.amount = shieldFromIdentityTransition.amount.toString()
      decoded.actions = shieldFromIdentityTransition.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.anchor = Buffer.from(shieldFromIdentityTransition.anchor).toString('hex')
      decoded.proof = Buffer.from(shieldFromIdentityTransition.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(shieldFromIdentityTransition.bindingsSignature).toString('hex')
      decoded.signaturePublicKeyId = shieldFromIdentityTransition.signaturePublicKeyId
      decoded.signature = Buffer.from(shieldFromIdentityTransition.signature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_TOP_UP_FROM_SHIELDED_POOL: {
      const identityTopUpFromShieldedPool = IdentityTopUpFromShieldedPoolTransitionWASM.fromStateTransition(stateTransition)

      decoded.identityId = identityTopUpFromShieldedPool.identityId.base58()
      decoded.topUpAmount = identityTopUpFromShieldedPool.topUpAmount.toString()
      decoded.actions = identityTopUpFromShieldedPool.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.anchor = Buffer.from(identityTopUpFromShieldedPool.anchor).toString('hex')
      decoded.proof = Buffer.from(identityTopUpFromShieldedPool.proof).toString('hex')
      decoded.bindingsSignature = Buffer.from(identityTopUpFromShieldedPool.bindingsSignature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.IDENTITY_KEY_LIMITS_UPDATE: {
      const identityKeyLimitsUpdateTransition = IdentityKeyLimitsUpdateTransitionWASM.fromStateTransition(stateTransition)

      decoded.identityId = identityKeyLimitsUpdateTransition.identityId.base58()
      decoded.identityNonce = String(identityKeyLimitsUpdateTransition.nonce)
      decoded.userFeeIncrease = identityKeyLimitsUpdateTransition.userFeeIncrease
      decoded.keyId = identityKeyLimitsUpdateTransition.keyId
      decoded.totalBudget = identityKeyLimitsUpdateTransition.totalBudget?.toString() ?? null
      decoded.expiresAt = identityKeyLimitsUpdateTransition.expiresAt?.toString() ?? null
      decoded.signaturePublicKeyId = identityKeyLimitsUpdateTransition.signaturePublicKeyId
      decoded.signature = Buffer.from(identityKeyLimitsUpdateTransition.signature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.CONTRACT_USER_MODERATION: {
      const contractUserModerationTransition = ContractUserModerationTransitionWASM.fromStateTransition(stateTransition)

      const { action } = contractUserModerationTransition

      decoded.ownerId = contractUserModerationTransition.ownerId.base58()
      decoded.dataContractId = contractUserModerationTransition.dataContractId.base58()
      decoded.identityContractNonce = String(contractUserModerationTransition.identityContractNonce)
      decoded.userFeeIncrease = contractUserModerationTransition.userFeeIncrease
      decoded.action = {
        type: action.$type,
        identityId: action.identityId ? new IdentifierWASM(action.identityId).base58() : null,
        until: action.until !== undefined ? String(action.until) : null,
        documentTypeName: action.documentTypeName ?? null,
        documentId: action.documentId ? new IdentifierWASM(action.documentId).base58() : null,
        document: action.document ? Buffer.from(action.document).toString('hex') : null,
        fields: action.fields ?? null,
        reason: action.reason
          ? {
              code: action.reason.code ?? null,
              text: action.reason.text,
              documents: (action.reason.documents ?? []).map(document => ({
                documentTypeName: document.documentTypeName,
                documentId: new IdentifierWASM(document.documentId).base58()
              })),
              reasonDocumentId: action.reason.reasonDocumentId
                ? new IdentifierWASM(action.reason.reasonDocumentId).base58()
                : null
            }
          : null
      }
      decoded.signaturePublicKeyId = contractUserModerationTransition.signaturePublicKeyId
      decoded.signature = Buffer.from(contractUserModerationTransition.signature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.CONTRACT_FEE_CLAIM: {
      const contractFeeClaimTransition = ContractFeeClaimTransitionWASM.fromStateTransition(stateTransition)

      decoded.ownerId = contractFeeClaimTransition.ownerId.base58()
      decoded.dataContractId = contractFeeClaimTransition.dataContractId.base58()
      decoded.identityContractNonce = String(contractFeeClaimTransition.identityContractNonce)
      decoded.userFeeIncrease = contractFeeClaimTransition.userFeeIncrease
      decoded.pot = contractFeeClaimTransition.pot
      decoded.signaturePublicKeyId = contractFeeClaimTransition.signaturePublicKeyId
      decoded.signature = Buffer.from(contractFeeClaimTransition.signature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.TOKEN_SHIELDED_TRANSFER_WITH_SHIELDED_FEE: {
      const tokenShieldedTransferTransition = TokenShieldedTransferWithShieldedFeeTransitionWASM.fromStateTransition(stateTransition)

      decoded.dataContractId = tokenShieldedTransferTransition.dataContractId.base58()
      decoded.tokenContractPosition = tokenShieldedTransferTransition.tokenContractPosition
      decoded.tokenId = tokenShieldedTransferTransition.tokenId.base58()
      decoded.tokenActions = tokenShieldedTransferTransition.tokenActions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.tokenAnchor = Buffer.from(tokenShieldedTransferTransition.tokenAnchor).toString('hex')
      decoded.tokenProof = Buffer.from(tokenShieldedTransferTransition.tokenProof).toString('hex')
      decoded.tokenBindingSignature = Buffer.from(tokenShieldedTransferTransition.tokenBindingSignature).toString('hex')
      decoded.feeActions = tokenShieldedTransferTransition.feeActions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.feeAnchor = Buffer.from(tokenShieldedTransferTransition.feeAnchor).toString('hex')
      decoded.feeProof = Buffer.from(tokenShieldedTransferTransition.feeProof).toString('hex')
      decoded.feeBindingSignature = Buffer.from(tokenShieldedTransferTransition.feeBindingSignature).toString('hex')
      decoded.creditAmount = tokenShieldedTransferTransition.creditAmount.toString()
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.TOKEN_UNSHIELD_WITH_SHIELDED_FEE: {
      const tokenUnshieldTransition = TokenUnshieldWithShieldedFeeTransitionWASM.fromStateTransition(stateTransition)

      decoded.dataContractId = tokenUnshieldTransition.dataContractId.base58()
      decoded.tokenContractPosition = tokenUnshieldTransition.tokenContractPosition
      decoded.tokenId = tokenUnshieldTransition.tokenId.base58()
      decoded.recipientId = tokenUnshieldTransition.recipientId.base58()
      decoded.amount = tokenUnshieldTransition.amount.toString()
      decoded.tokenActions = tokenUnshieldTransition.tokenActions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.tokenAnchor = Buffer.from(tokenUnshieldTransition.tokenAnchor).toString('hex')
      decoded.tokenProof = Buffer.from(tokenUnshieldTransition.tokenProof).toString('hex')
      decoded.tokenBindingSignature = Buffer.from(tokenUnshieldTransition.tokenBindingSignature).toString('hex')
      decoded.feeActions = tokenUnshieldTransition.feeActions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.feeAnchor = Buffer.from(tokenUnshieldTransition.feeAnchor).toString('hex')
      decoded.feeProof = Buffer.from(tokenUnshieldTransition.feeProof).toString('hex')
      decoded.feeBindingSignature = Buffer.from(tokenUnshieldTransition.feeBindingSignature).toString('hex')
      decoded.creditAmount = tokenUnshieldTransition.creditAmount.toString()
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.TOKEN_PURCHASE_FROM_SHIELDED_POOL: {
      const tokenPurchaseTransition = TokenPurchaseFromShieldedPoolTransitionWASM.fromStateTransition(stateTransition)

      decoded.dataContractId = tokenPurchaseTransition.dataContractId.base58()
      decoded.tokenContractPosition = tokenPurchaseTransition.tokenContractPosition
      decoded.tokenId = tokenPurchaseTransition.tokenId.base58()
      decoded.amount = tokenPurchaseTransition.tokenCount.toString()
      decoded.totalAgreedPrice = tokenPurchaseTransition.totalAgreedPrice.toString()
      decoded.tokenActions = tokenPurchaseTransition.tokenActions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.tokenAnchor = Buffer.from(tokenPurchaseTransition.tokenAnchor).toString('hex')
      decoded.tokenProof = Buffer.from(tokenPurchaseTransition.tokenProof).toString('hex')
      decoded.tokenBindingSignature = Buffer.from(tokenPurchaseTransition.tokenBindingSignature).toString('hex')
      decoded.feeActions = tokenPurchaseTransition.feeActions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.feeAnchor = Buffer.from(tokenPurchaseTransition.feeAnchor).toString('hex')
      decoded.feeProof = Buffer.from(tokenPurchaseTransition.feeProof).toString('hex')
      decoded.feeBindingSignature = Buffer.from(tokenPurchaseTransition.feeBindingSignature).toString('hex')
      decoded.creditAmount = tokenPurchaseTransition.creditAmount.toString()
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    case StateTransitionEnum.PRIVATE_DOCUMENT_CREATE_FROM_SHIELDED_POOL: {
      const privateDocumentTransition = PrivateDocumentCreateFromShieldedPoolTransitionWASM.fromStateTransition(stateTransition)

      decoded.dataContractId = privateDocumentTransition.dataContractId.base58()
      decoded.documentTypeName = privateDocumentTransition.documentTypeName
      decoded.entryCount = privateDocumentTransition.entries.length
      decoded.valueBalance = privateDocumentTransition.valueBalance.toString()
      decoded.actions = privateDocumentTransition.actions.map((action) => ({
        nullifier: Buffer.from(action.nullifier).toString('hex'),
        rk: Buffer.from(action.rk).toString('hex'),
        cmx: Buffer.from(action.cmx).toString('hex'),
        encryptedNote: Buffer.from(action.encryptedNote).toString('hex'),
        cvNet: Buffer.from(action.cvNet).toString('hex'),
        spendAuthSig: Buffer.from(action.spendAuthSig).toString('hex')
      }))
      decoded.anchor = Buffer.from(privateDocumentTransition.anchor).toString('hex')
      decoded.proof = Buffer.from(privateDocumentTransition.proof).toString('hex')
      decoded.bindingSignature = Buffer.from(privateDocumentTransition.bindingsSignature).toString('hex')
      decoded.raw = Buffer.from(stateTransition.bytes()).toString('hex')

      break
    }
    default:
      throw new Error('Unknown state transition')
  }

  return decoded
}

const checkTcpConnect = (port, host) => {
  return new Promise((resolve, reject) => {
    let connection
    try {
      connection = net.createConnection(port, host)

      connection.setTimeout(TCP_CONNECT_TIMEOUT)

      connection.once('error', async (e) => {
        await connection.destroy()
        console.error(e)
        reject(e)
      })

      connection.once('connect', async () => {
        await connection.destroy()
        resolve('OK')
      })

      connection.once('timeout', async () => {
        await connection.destroy()
        resolve('ERR_CONNECTION_REFUSED')
      })
    } catch (e) {
      console.error(e)
      connection.destroy()
      reject(e)
    }
  })
}

// Resolves the final PoSeBanHeight of a validator that has left the masternode
// list by binary-searching for the last block it was still present (between its
// registration height and the chain tip) and reading the ban height there.
// A validator that has left the list can never re-enter it, so the result is
// immutable and cached permanently.
const getFinalPoSeBanHeight = async (proTxHash) => {
  const cacheKey = `${BANNED_STATE_CACHE_KEY}_${proTxHash}`

  const cached = cache.get(cacheKey)

  if (cached !== undefined) {
    return cached
  }

  let finalPoSeBanHeight

  try {
    // registration-block state gives the lower search bound (registeredHeight)
    const registrationInfo = await DashCoreRPC.getProTxInfo(proTxHash)

    const tip = await DashCoreRPC.getBlockCount()

    let low = registrationInfo?.state?.registeredHeight ?? 1
    let high = tip

    finalPoSeBanHeight = registrationInfo?.state?.PoSeBanHeight ?? -1

    while (low <= high) {
      const middle = Math.floor((low + high) / 2)

      const blockHash = await DashCoreRPC.getBlockHash(middle)
      const info = await DashCoreRPC.getProTxInfo(proTxHash, blockHash, false)

      if (info) {
        finalPoSeBanHeight = info.state.PoSeBanHeight
        low = middle + 1
      } else {
        high = middle - 1
      }
    }
  } catch (e) {
    // if the final state cannot be resolved, treat the validator as banned
    // rather than incorrectly listing it as active, and do not cache it
    console.error(e)
    return 0
  }

  cache.set(cacheKey, finalPoSeBanHeight)

  return finalPoSeBanHeight
}

// The cached Core block hashes from the oldest, the hashes never change but the blocks of every
// page would grow the cache without a bound
let coreBlockHashKeys = []
let oldestCoreBlockHashKey = 0

const getCoreBlockHash = async (height) => {
  if (!(height > 0)) {
    return null
  }

  const key = `${CORE_BLOCK_HASH_CACHE_KEY}_${height}`

  const cached = cache.get(key)

  if (cached) {
    return cached
  }

  const hash = await DashCoreRPC.getBlockHash(height)

  cache.set(key, hash, CORE_BLOCK_HASH_CACHE_LIFE_INTERVAL)

  coreBlockHashKeys.push(key)

  if (coreBlockHashKeys.length - oldestCoreBlockHashKey > CORE_BLOCK_HASH_CACHE_MAX_ENTRIES) {
    cache.delete(coreBlockHashKeys[oldestCoreBlockHashKey])

    oldestCoreBlockHashKey++
  }

  // drop the deleted keys from the queue once in a while
  if (oldestCoreBlockHashKey >= CORE_BLOCK_HASH_CACHE_MAX_ENTRIES) {
    coreBlockHashKeys = coreBlockHashKeys.slice(oldestCoreBlockHashKey)
    oldestCoreBlockHashKey = 0
  }

  return hash
}

const getCoreBlockTime = async (height) => {
  if (!(height > 0)) {
    return null
  }

  const { time } = await DashCoreRPC.getBlockStats(height, ['time'])

  return time * 1000
}

// The Core tip and the mean Core block interval of the last day
const getCoreNetworkInfo = async () => {
  const cached = cache.get(CORE_NETWORK_CACHE_KEY)

  if (cached) {
    return cached
  }

  const height = await DashCoreRPC.getBlockCount()

  const intervals = Math.min(CORE_BLOCKS_PER_DAY, height - 1)

  const [tipTime, startTime] = await Promise.all([
    getCoreBlockTime(height),
    intervals > 0 ? getCoreBlockTime(height - intervals) : null
  ])

  const coreNetworkInfo = {
    coreTipTime: tipTime !== null ? new Date(tipTime).toISOString() : null,
    coreBlockIntervalMs: startTime !== null ? Math.round((tipTime - startTime) / intervals) : null
  }

  cache.set(CORE_NETWORK_CACHE_KEY, coreNetworkInfo, CORE_NETWORK_CACHE_LIFE_INTERVAL)

  return coreNetworkInfo
}

// Gross Core payout per year in DASH of an enabled masternode of the type: the median
// of what the enabled masternodes of the type were paid in the Core blocks of the payments
const getCoreYieldPerYear = async (corePayments, type, masternodes) => {
  const enabled = masternodes
    .filter(masternode => masternode.type === type && masternode.state.PoSeBanHeight === -1)

  if (!corePayments || !enabled.length || corePayments.lastHeight <= corePayments.firstHeight) {
    return null
  }

  const amounts = enabled
    .map(({ proTxHash }) => corePayments.amounts.get(proTxHash.toUpperCase()) ?? 0)
    .sort((a, b) => a - b)

  const middle = Math.floor(amounts.length / 2)
  const amount = amounts.length % 2 ? amounts[middle] : (amounts[middle - 1] + amounts[middle]) / 2

  const [startTime, endTime] = await Promise.all([
    getCoreBlockTime(corePayments.firstHeight - 1),
    getCoreBlockTime(corePayments.lastHeight)
  ])

  return amount / DUFFS_PER_DASH * 365 * 86400000 / (endTime - startTime)
}

// Platform credits of the Core block subsidy of the Core blocks from fromHeight to toHeight
// (included), as Drive pays them to an epoch (rs-dpp epoch_core_reward_credits_for_distribution_v0)
const getCoreBlockRewards = (fromHeight, toHeight) => {
  if (fromHeight > toHeight) {
    return 0n
  }

  // Core starts a new reward year one block after the halving interval
  const previousFromHeight = Math.max(fromHeight - 1, 0)

  const startYear = Math.floor(previousFromHeight / CORE_SUBSIDY_HALVING_INTERVAL)
  const endYear = Math.floor(Math.max(toHeight - 1, 0) / CORE_SUBSIDY_HALVING_INTERVAL)

  let subsidy = CORE_GENESIS_BLOCK_SUBSIDY

  for (let year = 0; year < startYear; year++) {
    subsidy -= subsidy / 14n
  }

  let rewards = 0n

  for (let year = startYear; year <= endYear; year++) {
    const yearStartHeight = year === startYear ? previousFromHeight : year * CORE_SUBSIDY_HALVING_INTERVAL
    const yearEndHeight = year === endYear ? toHeight : (year + 1) * CORE_SUBSIDY_HALVING_INTERVAL

    rewards += BigInt(yearEndHeight - yearStartHeight) * subsidy
    subsidy -= subsidy / 14n
  }

  return rewards
}

// Platform reward of the proposer for the current epoch so far, as Drive would pay it if the
// epoch ended at the latest block: the epoch pool (processing fees, distributed storage fees and
// the Core block rewards since the epoch start) shared by proposed blocks, before masternode
// reward shares. null when the pool can't be read at a single block height
const getPendingEpochReward = async (sdk, proTxHash, epoch) => {
  // getPathElements(path, keys) returns the elements stored under the keys of the tree at the path:
  //
  //   [48] pools
  //   └── [epoch + 256, 2 bytes] epoch
  //       ├── 'p' processing fees (sum)
  //       ├── 's' storage fees (sum)
  //       └── 'm' proposers
  //           └── proTxHash: blocks proposed in the epoch (u64)
  const epochKey = Buffer.alloc(2)
  epochKey.writeUInt16BE(epoch.number + EPOCH_KEY_OFFSET)

  const epochPath = [Buffer.from([POOLS_ROOT_TREE]), epochKey]

  // the reads are separate requests, they are consistent only if no block was committed in between
  for (let attempt = 0; attempt < 3; attempt++) {
    const { chain, time } = await sdk.node.status()

    const [pools, proposers] = await Promise.all([
      // fees of the epoch
      sdk.node.getPathElements(epochPath, [Buffer.from('p'), Buffer.from('s')]),
      // blocks proposed by the validator
      sdk.node.getPathElements([...epochPath, Buffer.from('m')], [Buffer.from(proTxHash, 'hex')])
    ])

    const { chain: chainAfter } = await sdk.node.status()

    if (chain?.latestBlockHeight !== chainAfter?.latestBlockHeight) {
      continue
    }

    const pool = Object.fromEntries(pools.map(({ key, element }) => [Buffer.from(key).toString(), element?.sum]))

    const totalBlocks = Number(chain.latestBlockHeight) - Number(epoch.firstBlockHeight) + 1

    // the pool of a paid epoch is deleted, so it is missing when the epoch has changed
    if (pool.p === undefined || pool.s === undefined || !chain.coreChainLockedHeight || !(totalBlocks > 0)) {
      return null
    }

    // a proposer without blocks in the epoch has no entry
    const [proposer] = proposers

    const proposedBlocks = proposer?.element?.value
      ? Buffer.from(proposer.element.value).readBigUInt64BE()
      : 0n

    // Drive pays the epoch from the Core block after its first one
    const coreBlockRewards = getCoreBlockRewards(epoch.firstCoreBlockHeight + 1, chain.coreChainLockedHeight)

    const epochPool = pool.p + pool.s + coreBlockRewards

    const reward = epochPool * proposedBlocks / BigInt(totalBlocks)

    // income for the whole epoch if the validator keeps earning at the same rate until its end
    const elapsed = Number(time?.block) - Number(epoch.startTime)
    const duration = Number(epoch.endTime) - Number(epoch.startTime)

    const estimatedReward = elapsed > 0 && duration > 0
      ? (elapsed < duration ? reward * BigInt(duration) / BigInt(elapsed) : reward)
      : null

    return {
      epoch: epoch.number,
      blockHeight: Number(chain.latestBlockHeight),
      proposedBlocks: Number(proposedBlocks),
      totalBlocks,
      processingFees: String(pool.p),
      distributedStorageFees: String(pool.s),
      coreBlockRewards: String(coreBlockRewards),
      reward: String(reward),
      estimatedReward: estimatedReward !== null ? String(estimatedReward) : null
    }
  }

  return null
}

const getProTxList = async () => {
  const cached = cache.get(PROTX_LIST_CACHE_KEY)

  if (cached) {
    return cached
  }

  // the pending request is cached, so concurrent callers share it
  const masternodes = DashCoreRPC.getProTxList('registered', true)

  cache.set(PROTX_LIST_CACHE_KEY, masternodes, PROTX_LIST_CACHE_LIFE_INTERVAL)

  masternodes.catch(() => cache.delete(PROTX_LIST_CACHE_KEY))

  return await masternodes
}

// Position in the DIP3 payment queue, 1 means the next Core block: enabled masternodes ordered
// by the last paid (or revived, or registered) height, ProTx hash as the tie break
const blocksUntilCorePayment = (proTxHash, masternodes) => {
  const queue = masternodes
    .filter(masternode => masternode.state.PoSeBanHeight === -1)
    .map(({ proTxHash, state }) => {
      let paidHeight = state.lastPaidHeight

      if (state.PoSeRevivedHeight > paidHeight) {
        paidHeight = state.PoSeRevivedHeight
      } else if (paidHeight === 0) {
        paidHeight = state.registeredHeight
      }

      // Core compares the uint256 bytes, which are the displayed hex reversed
      return { proTxHash: proTxHash.toLowerCase(), paidHeight, order: Buffer.from(proTxHash, 'hex').reverse() }
    })
    .sort((a, b) => a.paidHeight - b.paidHeight || Buffer.compare(a.order, b.order))

  const position = queue.findIndex(masternode => masternode.proTxHash === proTxHash.toLowerCase())

  return position === -1 ? null : position + 1
}

let platformQuorumsStale = null
let platformQuorumsInflight = null

const buildPlatformQuorums = async () => {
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
  platformQuorumsStale = platformQuorums

  return platformQuorums
}

// Single-flight: concurrent callers share one rebuild instead of fanning out RPCs each.
// A failed rebuild drops the stale copy so callers stop serving old data and surface 503.
const refreshPlatformQuorums = () => {
  if (!platformQuorumsInflight) {
    platformQuorumsInflight = buildPlatformQuorums()
      .catch((e) => { platformQuorumsStale = null; throw e })
      .finally(() => { platformQuorumsInflight = null })
  }

  return platformQuorumsInflight
}

const getPlatformQuorums = async () => {
  const cached = cache.get(PLATFORM_QUORUMS_CACHE_KEY)

  if (cached) {
    return cached
  }

  // Serve the last good copy only while a rebuild is pending; once a rebuild fails
  // the copy is dropped (above) and the next request waits for fresh data or 503.
  if (platformQuorumsStale) {
    refreshPlatformQuorums().catch(() => {})

    return platformQuorumsStale
  }

  return refreshPlatformQuorums()
}

const buildProposerSchedule = (quorums, currentQuorumHash, lastProposer, lastHeight, count) => {
  const currentIndex = quorums.findIndex(quorum => quorum.quorumHash === currentQuorumHash)

  if (currentIndex === -1) {
    return null
  }

  const rotation = [...quorums.slice(currentIndex), ...quorums.slice(0, currentIndex)]

  const membersOf = (quorum) => (quorum.members ?? []).map(member => member.proTxHash).sort()

  let members = membersOf(rotation[0])
  let rotationIndex = 0
  // a proposer we cannot place starts the pass at the lowest proTxHash of the quorum
  let memberIndex = members.indexOf(lastProposer) + 1

  const proposers = []

  while (proposers.length < count) {
    if (memberIndex >= members.length) {
      rotationIndex += 1

      if (rotationIndex >= rotation.length) {
        break
      }

      members = membersOf(rotation[rotationIndex])
      memberIndex = 0

      continue
    }

    proposers.push({
      height: lastHeight + proposers.length + 1,
      proTxHash: members[memberIndex],
      quorumHash: rotation[rotationIndex].quorumHash
    })

    memberIndex += 1
  }

  return proposers
}

// Calculating period and calculate the period
// and find the interval with less than 2 periods
// and take the previous interval
const calculateInterval = (start, end) => {
  const intervalsInRFC = Object.keys(Intervals)

  const startTimestamp = start.getTime()
  const endTimestamp = end.getTime()

  const period = endTimestamp - startTimestamp

  return intervalsInRFC.reduce((previousValue, currentValue, currentIndex, array) => {
    const parts = period / Intervals[currentValue]

    if (parts < 4 && currentIndex > 0) {
      array.splice(intervalsInRFC.length)

      return previousValue
    } else if (parts <= 12 && currentIndex === 0) {
      array.splice(intervalsInRFC.length)

      return currentValue
    }

    return currentValue
  })
}

// https://github.com/wking/milliseconds-to-iso-8601-duration
const iso8601duration = function (milliseconds) {
  if (milliseconds === 0) {
    return 'P0D'
  }

  let offset = Math.floor(milliseconds)
  let days = 0

  if (offset < 0) {
    days = Math.floor(offset % 86400000)
    offset -= 86400000 * days
  }

  milliseconds = offset % 1000

  offset = Math.floor(offset / 1000)

  const seconds = offset % 60
  offset = Math.floor(offset / 60)

  const minutes = offset % 60
  offset = Math.floor(offset / 60)

  const hours = offset % 24

  days += Math.floor(offset / 24)

  const parts = ['P']

  if (days) {
    parts.push(days + 'D')
  }

  if (hours || minutes || seconds || milliseconds) {
    parts.push('T')
    if (hours) {
      parts.push(hours + 'H')
    }
    if (minutes) {
      parts.push(minutes + 'M')
    }
    if (seconds || milliseconds) {
      parts.push(seconds)
      if (milliseconds) {
        milliseconds = milliseconds.toString()
        while (milliseconds.length < 3) {
          milliseconds = '0' + milliseconds
        }
        parts.push('.' + milliseconds)
      }
      parts.push('S')
    }
  }
  return parts.join('')
}

const buildIndexBuffer = (name) => {
  const lengthBuffer = Buffer.alloc(1)
  lengthBuffer.writeUInt8(name.length, 0)

  return Buffer.concat(
    [
      Buffer.from('12', 'hex'),
      lengthBuffer,
      Buffer.from(name, 'ascii')
    ]
  )
}

const getAliasStateByVote = (aliasInfo, alias, identifier) => {
  let status = null

  const aliasFlags = {}

  if (alias.deleted != null) {
    aliasFlags.deleted = alias.deleted
  }

  if (alias.tombstoned != null) {
    aliasFlags.tombstoned = alias.tombstoned
  }

  if (alias.tombstoned) {
    return Alias.fromObject({
      alias: alias.alias ?? alias,
      status: 'tombstoned',
      contested: false,
      timestamp: alias.timestamp ? new Date(alias.timestamp) : null,
      txHash: alias.tx,
      ...aliasFlags
    })
  }

  if (alias.deleted) {
    return Alias.fromObject({
      alias: alias.alias ?? alias,
      status: 'deleted',
      contested: false,
      timestamp: alias.timestamp ? new Date(alias.timestamp) : null,
      txHash: alias.tx,
      ...aliasFlags
    })
  }

  if (aliasInfo.unknownState) {
    return Alias.fromObject({
      alias: alias.alias ?? alias,
      status: 'unknown',
      contested: true,
      timestamp: alias.timestamp ? new Date(alias.timestamp) : null,
      txHash: alias.tx,
      ...aliasFlags
    })
  }

  if (aliasInfo.contestedState === null) {
    return Alias.fromObject({
      alias: alias.alias,
      status: 'ok',
      contested: false,
      timestamp: alias.timestamp ? new Date(alias.timestamp) : null,
      txHash: alias.tx,
      ...aliasFlags
    })
  }

  const bs58Identifier = base58.encode(
    Buffer.from(aliasInfo.contestedState?.finishedVoteInfo?.wonByIdentityId?.bytes() ?? [], 'base64')
  )

  if (identifier === bs58Identifier) {
    status = 'ok'
  } else if (aliasInfo.contestedState?.finishedVoteInfo === undefined) {
    status = 'pending'
  } else {
    status = 'locked'
  }

  return Alias.fromObject({
    alias: alias.alias ?? alias,
    status,
    contested: true,
    timestamp: alias.timestamp ? new Date(alias.timestamp) : null,
    txHash: alias.tx,
    ...aliasFlags
  })
}

const getAliasFromDocument = (aliasDocument) => {
  const { label, parentDomainName, normalizedLabel } = aliasDocument.properties
  const documentId = aliasDocument.id
  const timestamp = new Date(Number(aliasDocument.createdAt))

  const alias = `${label}${parentDomainName ? '.' : ''}${parentDomainName}`

  return {
    alias,
    status: 'ok',
    timestamp,
    documentId: documentId.base58(),
    contested: /^[a-zA-Z01-]{3,19}$/.test(normalizedLabel),
    deleted: false,
    tombstoned: false
  }
}

const getDpnsContract = async (sdk) => {
  const cached = cache.get(DPNS_CONTRACT_CACHE_KEY)

  if (cached) {
    return cached
  }

  // the pending request is cached for the whole run, so concurrent callers share it
  const dataContract = sdk.dataContracts.getDataContractByIdentifier(DPNS_CONTRACT)

  cache.set(DPNS_CONTRACT_CACHE_KEY, dataContract)

  dataContract.catch(() => cache.delete(DPNS_CONTRACT_CACHE_KEY))

  return await dataContract
}

const getAliasInfo = async (aliasText, sdk) => {
  const [label, domain] = aliasText.split('.')

  const normalizedLabel = convertToHomographSafeChars(label ?? '')

  if (/^[a-zA-Z01-]{3,19}$/.test(normalizedLabel)) {
    const domainBuffer = buildIndexBuffer(domain)

    const labelBuffer = buildIndexBuffer(normalizedLabel)

    try {
      const contestedState = await sdk.contestedResources.getContestedResourceVoteState(
        await getDpnsContract(sdk),
        'domain',
        'parentNameAndLabel',
        [
          domainBuffer,
          labelBuffer
        ],
        ContestedStateResultType.DOCUMENTS_AND_VOTE_TALLY
      )

      return { alias: aliasText, contestedState }
    } catch (e) {
      if (e.message !== 'Vote state not found') {
        throw e
      }

      return { alias: aliasText, contestedState: null, unknownState: true }
    }
  }

  return { alias: aliasText, contestedState: null }
}

const sleep = (ms) => {
  return new Promise(resolve => setTimeout(resolve, ms))
}

const getAliasDocumentForIdentifier = async (identifier, sdk) => {
  const [alias] = await sdk.documents.query(DPNS_CONTRACT, 'domain', [['records.identity', '=', identifier]], [], 1)

  return alias
}

const getAliasDocumentForIdentifiers = async (identifiers, sdk) => {
  const identifiersWithoutDuplicates = identifiers.filter((item, pos) => identifiers.indexOf(item) === pos)

  if (identifiersWithoutDuplicates.length < 2) {
    const [identifier] = identifiersWithoutDuplicates

    return identifier ? { [identifier]: await getAliasDocumentForIdentifier(identifier, sdk) } : {}
  }

  const aliasDocuments = {}

  // one DPNS query per chunk instead of one per identifier, Drive caps both values and results at 100
  for (let i = 0; i < identifiersWithoutDuplicates.length; i += DAPI_DOCUMENTS_QUERY_LIMIT) {
    const chunk = identifiersWithoutDuplicates.slice(i, i + DAPI_DOCUMENTS_QUERY_LIMIT)

    const documents = await sdk.documents.query(
      DPNS_CONTRACT,
      'domain',
      [['records.identity', 'in', chunk.map(identifier => Buffer.from(new IdentifierWASM(identifier).bytes()))]],
      [['records.identity', 'asc']],
      DAPI_DOCUMENTS_QUERY_LIMIT
    )

    for (const document of documents) {
      const identifier = new IdentifierWASM(document.properties.records.identity).base58()

      aliasDocuments[identifier] = aliasDocuments[identifier] ?? document
    }

    // a full page may have cut off the identities sorted last
    if (documents.length === DAPI_DOCUMENTS_QUERY_LIMIT) {
      await Promise.all(chunk
        .filter(identifier => aliasDocuments[identifier] === undefined)
        .map(async identifier => {
          aliasDocuments[identifier] = await getAliasDocumentForIdentifier(identifier, sdk)
        }))
    }
  }

  return Object.fromEntries(identifiersWithoutDuplicates.map(identifier => [identifier, aliasDocuments[identifier]]))
}

// replace all wildcard characters to "safe" characters
const convertToSqlSafeString = (sql) => sql.replaceAll('_', '\\_').replaceAll('%', '\\%')

module.exports = {
  hash,
  decodeStateTransition,
  getKnex,
  sleep,
  checkTcpConnect,
  getCoreBlockHash,
  getCoreBlockTime,
  getCoreNetworkInfo,
  getCoreYieldPerYear,
  getCoreBlockRewards,
  getPendingEpochReward,
  getProTxList,
  blocksUntilCorePayment,
  getFinalPoSeBanHeight,
  getPlatformQuorums,
  buildProposerSchedule,
  calculateInterval,
  iso8601duration,
  getAliasInfo,
  getAliasStateByVote,
  buildIndexBuffer,
  outputScriptToAddress,
  getAliasFromDocument,
  fetchTokenInfoByRows,
  convertToHomographSafeChars,
  getAliasDocumentForIdentifiers,
  getAliasDocumentForIdentifier,
  convertToSqlSafeString
}
