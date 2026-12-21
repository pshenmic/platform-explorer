const Fastify = require('fastify')
const metricsPlugin = require('fastify-metrics')
const cors = require('@fastify/cors')
const rateLimit = require('@fastify/rate-limit')
const schemaTypes = require('./schemas')
const Routes = require('./routes')
const ServiceNotAvailableError = require('./errors/ServiceNotAvailableError')
const MainController = require('./controllers/MainController')
const EpochController = require('./controllers/EpochController')
const TransactionsController = require('./controllers/TransactionsController')
const BlocksController = require('./controllers/BlocksController')
const DocumentsController = require('./controllers/DocumentsController')
const IdentitiesController = require('./controllers/IdentitiesController')
const DataContractsController = require('./controllers/DataContractsController')
const ValidatorsController = require('./controllers/ValidatorsController')
const { getKnex } = require('./utils')
const QuorumsService = require('./services/QuorumsService')
const BlocksDAO = require('./dao/BlocksDAO')
const RateController = require('./controllers/RateController')
const MasternodeVotesController = require('./controllers/MasternodeVotesController')
const ContestedResourcesController = require('./controllers/ContestedResourcesController')
const TokensController = require('./controllers/TokensController')
const PlatformAddressesController = require('./controllers/PlatformAddressesController')
const { DashPlatformSDK } = require('dash-platform-sdk')
const { DashPlatformShielded } = require('dash-platform-shielded')

function errorHandler (err, req, reply) {
  if (err instanceof ServiceNotAvailableError) {
    return reply.status(503).send({ error: 'tenderdash/dashcore backend is not available' })
  }

  if (err?.constructor?.name === 'InvalidStateTransitionError') {
    const [error] = err.getErrors()
    const { code, message } = error

    return reply.status(500).send({ error: message, code })
  }

  // the rate-limit plugin signals via a thrown error carrying its own status
  if (err.statusCode === 429) {
    return reply.status(429).send({ error: err.message })
  }

  console.error(err)
  reply.status(500)

  reply.send({ error: err.message })
}

let knex
let fastify
let quorumsService

module.exports = {
  start: async () => {
    const sdk = new DashPlatformSDK({
      grpc: {
        poolLimit: 5,
        dapiUrl: (process.env.DAPI_URL ?? 'http://127.0.0.1:1443').split(',')
      },
      network: process.env.NETWORK ?? 'testnet',
      shielded: new DashPlatformShielded()
    })

    // haproxy appends the client IP to X-Forwarded-For; trust only that hop
    // so per-IP limits key on the real client, not the proxy
    fastify = Fastify({ trustProxy: 1 })

    await fastify.register(cors, {
      // put your options here
    })

    // per-route limits only: routes opt in via config.rateLimit
    await fastify.register(rateLimit, { global: false })

    await fastify.register(metricsPlugin, {
      endpoint: '/metrics'
    })

    schemaTypes.forEach(schema => fastify.addSchema(schema))

    knex = getKnex()

    await knex.raw('select 1+1')

    quorumsService = new QuorumsService()

    const mainController = new MainController(knex, sdk, quorumsService)
    const epochController = new EpochController(knex, sdk)
    const blocksController = new BlocksController(knex, sdk, quorumsService)
    const transactionsController = new TransactionsController(knex, sdk)
    const dataContractsController = new DataContractsController(knex, sdk)
    const documentsController = new DocumentsController(knex, sdk)
    const identitiesController = new IdentitiesController(knex, sdk)
    const validatorsController = new ValidatorsController(knex, sdk, quorumsService)
    const rateController = new RateController()
    const masternodeVotesController = new MasternodeVotesController(knex, sdk)
    const contestedResourcesController = new ContestedResourcesController(knex, sdk)
    const tokensController = new TokensController(knex, sdk)
    const platformAddressesController = new PlatformAddressesController(knex, sdk)

    Routes({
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
    })

    fastify.setErrorHandler(errorHandler)

    // eslint-disable-next-line no-new
    new fastify.metrics.client.Gauge({
      name: 'platform_explorer_api_block_height',
      help: 'The latest block height in the API',
      async collect () {
        const blockDAO = new BlocksDAO(knex)
        const { resultSet: [block] } = await blockDAO.getBlocks(1, 1, 'desc')

        this.set(block.header.height)
      }
    })

    await fastify.ready()

    quorumsService.start()

    return fastify
  },
  stop: async () => {
    console.log('Server stopped')

    quorumsService.stop()
    await fastify.close()
    await knex.destroy()
  },
  listen: async (server) => {
    server.listen({
      host: '0.0.0.0',
      port: 3005,
      listenTextResolver: (address) => console.log(`Platform Explorer API listening on ${address}`)
    })
  }
}
