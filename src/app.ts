import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import Fastify from 'fastify'
import { downloadsRouter } from './routers/downloads.ts'
import { healthRouter } from './routers/health.ts'
import { vidkrakenWebhookRouter } from './routers/vidkraken-webhook.ts'
import type { Config } from './utils/config.ts'

declare module 'fastify' {
  interface FastifyRequest {
    /** The JSON body exactly as received, for the signature checks. */
    rawBody?: string
  }
}

export const buildApp = async (config: Config) => {
  const app = Fastify({ logger: config.logger ?? false })

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'download-service',
        description: "Separator's download-service: downloads a YouTube video's audio through VidKraken.",
        version: '1.0.0',
      },
    },
  })
  await app.register(swaggerUi, { routePrefix: '/docs' })

  // Keeps Fastify's own JSON parsing (and its protections) but also stores the raw text.
  const parseJson = app.getDefaultJsonParser('error', 'error')
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body: string, done) => {
    req.rawBody = body
    parseJson(req, body, done)
  })

  app.register(healthRouter)
  app.register(downloadsRouter, config)
  app.register(vidkrakenWebhookRouter, config)

  return app
}
