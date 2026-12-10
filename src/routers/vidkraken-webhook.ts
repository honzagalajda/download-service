import { setTimeout } from 'node:timers/promises'
import type { FastifyPluginAsync } from 'fastify'
import type { Config } from '../utils/config.ts'
import { type DownloadResult, reportToGateway } from '../utils/gateway.ts'
import { readableError } from '../utils/messages.ts'
import { forbidden } from '../constants/schemas.ts'
import { isValidVidKrakenSignature } from '../utils/signing.ts'

type Querystring = { separation_id: string }
type Body = { status: string; downloadUrl?: string; title?: string; errorCode?: string }

const schema = {
  summary: 'VidKraken’s download.finished webhook',
  description:
    'Checks X-VidKraken-Signature, `t=<unix seconds>,v1=<hex>`, where v1 is the HMAC-SHA256 of `<t>.<raw body>` ' +
    'keyed with the VidKraken API key. Then reports done (downloadUrl as audio_url, title) or failed (a readable ' +
    'error) to the gateway. It forwards repeated deliveries too, and the gateway ignores the duplicates.',
  headers: {
    type: 'object',
    required: ['x-vidkraken-signature'],
    properties: { 'x-vidkraken-signature': { type: 'string', description: '`t=<unix seconds>,v1=<hex>`' } },
  },
  querystring: {
    type: 'object',
    required: ['separation_id'],
    properties: { separation_id: { type: 'string', format: 'uuid' } },
  },
  body: {
    type: 'object',
    required: ['status'],
    properties: {
      status: { type: 'string', description: 'COMPLETED or FAILED' },
      downloadUrl: { type: 'string' },
      title: { type: 'string' },
      errorCode: { type: 'string', description: 'On FAILED, e.g. PRIVATE_VIDEO' },
    },
  },
  response: {
    200: { type: 'null', description: 'Acknowledged: the gateway has the result or is still handling it.' },
    403: forbidden,
    503: { type: 'null', description: 'The gateway is down or refused the result. VidKraken retries later.' },
  },
}

export const vidkrakenWebhookRouter: FastifyPluginAsync<Config> = async (app, config) => {
  app.post<{ Querystring: Querystring; Body: Body }>(
    '/webhooks/vidkraken',
    {
      schema,
      async preValidation(req, reply) {
        const signed = isValidVidKrakenSignature(
          config.vidkrakenApiKey,
          req.headers['x-vidkraken-signature'],
          req.rawBody ?? '',
        )
        if (!signed) return reply.code(403).send({ error: 'Forbidden.' })
      },
    },
    async (req, reply) => {
      const job = req.body
      // The webhook only fires on a final state, so anything but a usable COMPLETED is a failure.
      const result: DownloadResult =
        job.status === 'COMPLETED' && job.downloadUrl
          ? { status: 'done', audio_url: job.downloadUrl, title: job.title ?? '' }
          : { status: 'failed', error: readableError(job.errorCode, 'The download failed. Try again in a minute.') }
      // VidKraken retries (for about 4 h) unless it gets a 2xx within 15 s.
      // A slow gateway has already stored the result, so acknowledge it and let the call finish.
      const reported = await Promise.race([
        reportToGateway(config, req.log, req.query.separation_id, result),
        setTimeout(config.webhookAckMs ?? 10_000, 'still waiting', { ref: false }),
      ])
      return reply.code(reported === false ? 503 : 200).send()
    },
  )
}
