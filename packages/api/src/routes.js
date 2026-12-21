/**
 *
 * @param fastify {Fastify}
 * @param mainController {MainController}
 * @param epochController {EpochController}
 * @param blocksController {BlocksController}
 * @param transactionsController {TransactionsController}
 * @param dataContractsController {DataContractsController}
 * @param documentsController {DocumentsController}
 * @param identitiesController {IdentitiesContrtoller}
 * @param validatorsController {ValidatorsController}
 * @param rateController {RateController}
 * @param masternodeVotesController {MasternodeVotesController}
 * @param contestedResourcesController {ContestedResourcesController}
 * @param tokensController {TokensController}
 * @param platformAddressesController {PlatformAddressesController}
 */
module.exports = ({
  fastify,
  mainController,
  epochController,
  blocksController,
  transactionsController,
  dataContractsController,
  documentsController,
  identitiesController,
  validatorsController,
  rateController,
  masternodeVotesController,
  contestedResourcesController,
  tokensController,
  platformAddressesController
}) => {
  const routes = [
    {
      path: '/status',
      method: 'GET',
      handler: mainController.getStatus
    },
    {
      path: '/rate',
      method: 'GET',
      handler: rateController.getUSDRate
    },
    {
      path: '/epoch/:index',
      method: 'GET',
      handler: epochController.getEpochByIndex,
      schema: {
        params: {
          type: 'object',
          properties: {
            index: { type: ['number', 'null'], minimum: 0 }
          }
        }
      }
    },
    {
      path: '/epoch',
      method: 'GET',
      handler: epochController.getEpochByIndex
    },
    {
      path: '/block/:hash',
      method: 'GET',
      handler: blocksController.getBlockByHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/validator/:validator/blocks',
      method: 'GET',
      handler: blocksController.getBlocksByValidator,
      schema: {
        querystring: { $ref: 'paginationOptions#' },
        params: {
          type: 'object',
          properties: {
            validator: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/blocks',
      method: 'GET',
      handler: blocksController.getBlocks,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/blocks/proposerSchedule',
      method: 'GET',
      handler: blocksController.getProposerSchedule,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/blocks/avgBlockTime/history',
      method: 'GET',
      handler: blocksController.getAvgBlockTimeHistory,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions',
      method: 'GET',
      handler: transactionsController.getTransactions,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/transaction/:hash',
      method: 'GET',
      handler: transactionsController.getTransactionByHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/dataContracts',
      method: 'GET',
      handler: dataContractsController.getDataContracts,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/dataContract/:identifier',
      method: 'GET',
      handler: dataContractsController.getDataContractByIdentifier,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/dataContract/:identifier/transactions',
      method: 'GET',
      handler: dataContractsController.getDataContractTransactions,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/dataContract/:identifier/documents',
      method: 'GET',
      handler: documentsController.getDocumentsByDataContract,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/dataContract/:identifier/raw',
      method: 'GET',
      handler: dataContractsController.getRawDataContract,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/dataContracts/rating',
      method: 'GET',
      handler: dataContractsController.getDataContractTrends,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/dataContracts/active',
      method: 'GET',
      handler: dataContractsController.getActiveDataContracts,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/document/:identifier',
      method: 'GET',
      handler: documentsController.getDocumentByIdentifier,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: {
          type: 'object',
          properties: {
            document_type_name: { type: ['string', 'null'] },
            contract_id: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/document/:identifier/raw',
      method: 'GET',
      handler: documentsController.getRawDocumentByIdentifier,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: {
          type: 'object',
          required: ['document_type_name', 'contract_id'],
          properties: {
            document_type_name: { type: ['string', 'null'] },
            contract_id: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/document/:identifier/revisions',
      method: 'GET',
      handler: documentsController.getDocumentRevisions,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/contestedResource/:resourceValue',
      method: 'GET',
      handler: contestedResourcesController.getContestedResource,
      schema: {
        params: {
          type: 'object',
          properties: {
            resourceValue: { type: 'string' }
          }
        }
      }
    },
    {
      path: '/contestedResource/:resourceValue/votes',
      method: 'GET',
      handler: contestedResourcesController.getContestedResourceVotes,
      schema: {
        querystring: { $ref: 'paginationOptions#' },
        params: {
          type: 'object',
          properties: {
            resourceValue: { type: 'string' }
          }
        }
      }
    },
    {
      path: '/contestedResources',
      method: 'GET',
      handler: contestedResourcesController.getContestedResources,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/contestedResources/stats',
      method: 'GET',
      handler: contestedResourcesController.getContestedResourcesStatus
    },
    {
      path: '/identities',
      method: 'GET',
      handler: identitiesController.getIdentities,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/identity/:identifier',
      method: 'GET',
      handler: identitiesController.getIdentityByIdentifier,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/dpns/identity',
      method: 'GET',
      handler: identitiesController.getIdentityByDPNSName,
      schema: {
        querystring: {
          type: 'object',
          required: ['dpns'],
          properties: {
            dpns: {
              type: 'string',
              pattern: '^[A-Za-z0-9.-]+$'
            }
          }
        }
      }
    },
    {
      path: '/dpns/marketplace',
      method: 'GET',
      handler: documentsController.getMarketplaceNames,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/identity/:identifier/transactions',
      method: 'GET',
      handler: identitiesController.getTransactionsByIdentity,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/identity/:identifier/withdrawals',
      method: 'GET',
      handler: identitiesController.getWithdrawalsByIdentity,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/identity/:identifier/dataContracts',
      method: 'GET',
      handler: identitiesController.getDataContractsByIdentity,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/identity/:identifier/documents',
      method: 'GET',
      handler: identitiesController.getDocumentsByIdentity,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/identity/:identifier/transfers',
      method: 'GET',
      handler: identitiesController.getTransfersByIdentity,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/search',
      method: 'GET',
      handler: mainController.search,
      schema: {
        querystring: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              pattern: '^[A-Za-z0-9\\s.-]+$'
            }
          }
        }
      }
    },
    {
      path: '/assistant',
      method: 'POST',
      handler: mainController.assistant,
      config: {
        rateLimit: {
          max: 12,
          timeWindow: '1 minute'
        }
      },
      schema: {
        body: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', minLength: 1, maxLength: 1000 },
            // client-side dialogue history: final user/assistant turns only,
            // the browser owns storage and TTL expiry
            history: {
              type: 'array',
              maxItems: 20,
              items: {
                type: 'object',
                required: ['role', 'content'],
                additionalProperties: false,
                properties: {
                  role: { type: 'string', enum: ['user', 'assistant'] },
                  content: { type: 'string', minLength: 1, maxLength: 4000 }
                }
              }
            }
          }
        }
      }
    },
    {
      path: '/transaction/decode',
      method: 'POST',
      handler: transactionsController.decode,
      schema: {
        body: {
          type: 'object',
          required: ['base64'],
          properties: {
            base64: { type: 'string' }
          }
        }
      }
    },
    {
      path: '/transactions/history',
      method: 'GET',
      handler: transactionsController.getTransactionHistory,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions/gas/history',
      method: 'GET',
      handler: transactionsController.getGasHistory,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/validators',
      method: 'GET',
      handler: validatorsController.getValidators,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/validator/identity/:identifier',
      method: 'GET',
      handler: validatorsController.getValidatorByMasternodeIdentifier,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/validator/:hash/stats',
      method: 'GET',
      handler: validatorsController.getValidatorStatsByProTxHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        },
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/validator/:hash/rewards/stats',
      method: 'GET',
      handler: validatorsController.getValidatorRewardStatsByProTxHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        },
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/validator/:hash/income/stats',
      method: 'GET',
      handler: validatorsController.getValidatorIncomeStatsByProTxHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        },
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/validator/:hash/epochs/stats',
      method: 'GET',
      handler: validatorsController.getValidatorEpochStatsByProTxHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        },
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/validator/:hash/earnings',
      method: 'GET',
      handler: validatorsController.getValidatorEarningsByProTxHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        },
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/validator/:hash/quorums',
      method: 'GET',
      handler: validatorsController.getValidatorQuorumsByProTxHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/validator/:hash',
      method: 'GET',
      handler: validatorsController.getValidatorByProTxHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/masternodes/votes',
      method: 'GET',
      handler: masternodeVotesController.getMasternodeVotes,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/transaction/broadcast',
      method: 'POST',
      handler: transactionsController.broadcastTransaction,
      schema: {
        body: {
          type: 'object',
          properties: {
            base64: { type: 'string' },
            hex: { type: 'string' }
          }
        }
      }
    },
    {
      path: '/identity/:identifier/nonce',
      method: 'GET',
      handler: identitiesController.getIdentityNonce,
      schema: {
        querystring: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/identity/:identifier/contract/:data_contract_id/nonce',
      method: 'GET',
      handler: identitiesController.getIdentityContractNonce,
      schema: {
        querystring: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' },
            data_contract_id: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/tokens',
      method: 'GET',
      handler: tokensController.getTokens,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/token/:identifier',
      method: 'GET',
      handler: tokensController.getTokenByIdentifier,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/token/:identifier/transitions',
      method: 'GET',
      handler: tokensController.getTokenTransitions,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/token/:identifier/holders',
      method: 'GET',
      handler: tokensController.getTokenHolders,
      schema: {
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/tokens/:name/info',
      method: 'GET',
      handler: tokensController.getTokensByName,
      schema: {
        params: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              // minimal token name is 3 but for search by part name we use minimal length 1
              pattern: '^[A-Za-z0-9-]+$',
              minLength: 1,
              maxLength: 25
            }
          }
        },
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/tokens/rating',
      method: 'GET',
      handler: tokensController.getTokensTrends,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/identity/:identifier/tokens',
      method: 'GET',
      handler: tokensController.getTokensByIdentity,
      schema: {
        querystring: { $ref: 'paginationOptions#' },
        params: {
          type: 'object',
          properties: {
            identifier: { $ref: 'identifier#' }
          }
        }
      }
    },
    {
      path: '/quorum/info',
      method: 'GET',
      handler: mainController.getQuorumInfo,
      schema: {
        querystring: {
          type: 'object',
          properties: {
            quorumType: {
              type: 'number',
              enum: [
                1,
                2,
                3,
                4,
                5,
                6,
                100,
                101,
                102,
                103,
                104,
                105,
                106,
                107
              ]
            },
            quorumHash: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/quorums',
      method: 'GET',
      handler: mainController.getQuorums
    },
    {
      path: '/quorums/current',
      method: 'GET',
      handler: mainController.getCurrentQuorum
    },
    {
      path: '/quorum/:hash',
      method: 'GET',
      handler: mainController.getQuorumByHash,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/identities/history',
      method: 'GET',
      handler: identitiesController.getIdentitiesHistory,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/waitForStateTransitionResult/:hash',
      method: 'GET',
      handler: transactionsController.waitForStateTransitionResult,
      schema: {
        params: {
          type: 'object',
          properties: {
            hash: { $ref: 'hash#' }
          }
        }
      }
    },
    {
      path: '/platformAddress/:platform_address/info',
      method: 'GET',
      handler: platformAddressesController.getPlatformAddressInfo,
      schema: {
        params: {
          type: 'object',
          properties: {
            platform_address: {
              type: 'string',
              maxLength: 100,
              pattern: '^[A-Za-z0-9]+$'
            }
          }
        }
      }
    },
    {
      path: '/platformAddress/:platform_address/transitions',
      method: 'GET',
      handler: platformAddressesController.getPlatformAddressTransitions,
      schema: {
        querystring: { $ref: 'paginationOptions#' },
        params: {
          type: 'object',
          properties: {
            platform_address: {
              type: 'string',
              maxLength: 100,
              pattern: '^[A-Za-z0-9]+$'
            }
          }
        }
      }
    },
    {
      path: '/platformAddresses',
      method: 'GET',
      handler: platformAddressesController.getPlatformAddresses,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/platformAddresses/info',
      method: 'POST',
      handler: platformAddressesController.getPlatformAddressesInfo,
      schema: {
        body: { $ref: 'platformAddresses#' }
      }
    },
    {
      path: '/platformAddresses/transitions',
      method: 'POST',
      handler: platformAddressesController.getPlatformAddressesTransitions,
      schema: {
        querystring: { $ref: 'paginationOptions#' },
        body: { $ref: 'platformAddresses#' }
      }
    },
    {
      path: '/transactions/duplicates',
      method: 'GET',
      handler: transactionsController.getDuplicatedTransactions,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    },
    {
      path: '/transaction/verify',
      method: 'POST',
      handler: transactionsController.verifyTransaction,
      schema: {
        body: {
          type: 'object',
          properties: {
            base64: { type: 'string' },
            hex: { type: 'string' }
          }
        }
      }
    },
    {
      path: '/transactions/shield/history',
      method: 'GET',
      handler: transactionsController.getShieldHistorySeries,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions/unshield/history',
      method: 'GET',
      handler: transactionsController.getUnshieldHistorySeries,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions/input/history',
      method: 'GET',
      handler: transactionsController.getInputHistorySeries,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions/output/history',
      method: 'GET',
      handler: transactionsController.getOutputHistorySeries,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions/statistic',
      method: 'GET',
      handler: transactionsController.getTransactionStatistic,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions/shielded/statistic',
      method: 'GET',
      handler: transactionsController.getShieldedStatistic,
      schema: {
        querystring: { $ref: 'timeInterval#' }
      }
    },
    {
      path: '/transactions/shielded/pool',
      method: 'GET',
      handler: transactionsController.getShieldedPool
    },
    {
      path: '/identities/active',
      method: 'GET',
      handler: identitiesController.getActiveIdentities,
      schema: {
        querystring: { $ref: 'paginationOptions#' }
      }
    }
  ]

  routes.forEach(
    route =>
      fastify[route.method.toLowerCase()](
        route.path,
        { schema: route.schema ?? null, config: route.config },
        route.handler
      )
  )
}
