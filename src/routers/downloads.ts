import type { FastifyPluginAsync } from 'fastify'
import type { Config } from '../utils/config.ts'
import { reportToGateway } from '../utils/gateway.ts'
import { readableError } from '../utils/messages.ts'
import { forbidden } from '../constants/schemas.ts'
import { isValidInternalSignature } from '../utils/signing.ts'

type Body = { separation_id: string; youtube_url: string }

const schema = {
  summary: 'Start downloading a separation’s audio (called by the gateway)',
  description:
    'Signed with INTERNAL_SECRET: X-Signature is the hex HMAC-SHA256 of `<X-Timestamp>.POST /downloads.<raw body>`. ' +
    'Asks VidKraken for an MP3. If VidKraken refuses, the service reports the failure to the gateway, then answers 202.',
  headers: {
    type: 'object',
    required: ['x-timestamp', 'x-signature'],
    properties: {
      'x-timestamp': { type: 'string', description: 'Unix seconds' },
      'x-signature': { type: 'string', description: 'Lowercase hex HMAC-SHA256' },
    },
  },
  body: {
    type: 'object',
    required: ['separation_id', 'youtube_url'],
    properties: {
      separation_id: { type: 'string', format: 'uuid' },
      youtube_url: { type: 'string', format: 'uri' },
    },
  },
  response: {
    202: { type: 'null', description: 'VidKraken accepted the job, or refused it and the gateway now knows.' },
    403: forbidden,
    502: { type: 'null', description: 'VidKraken refused, and the service could not tell the gateway.' },
  },
}

export const downloadsRouter: FastifyPluginAsync<Config> = async (app, config) => {
  app.post<{ Body: Body }>(
    '/downloads',
    {
      schema,
      async preValidation(req, reply) {
        const path = req.url.split('?')[0]
        const { 'x-timestamp': timestamp, 'x-signature': signature } = req.headers
        const signed = isValidInternalSignature(
          config.internalSecret,
          timestamp,
          signature,
          req.method,
          path,
          req.rawBody ?? '',
        )
        if (!signed) return reply.code(403).send({ error: 'Forbidden.' })
      },
    },
    async (req, reply) => {
      const { separation_id: id, youtube_url } = req.body
      const res = await fetch('https://vidkraken.com/api/v2/download', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.vidkrakenApiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': id,
        },
        body: JSON.stringify({
          url: youtube_url,
          format: 'audio-mp3',
          webhookUrl: `${config.publicUrl}/webhooks/vidkraken?separation_id=${id}`,
        }),
        signal: AbortSignal.timeout(30_000),
      }).catch((err) => {
        req.log.error(err, 'VidKraken could not be reached')
        return null
      })
      if (res?.ok) return reply.code(202).send()

      const refusal = await res?.json().catch(() => null)
      req.log.warn({ status: res?.status, refusal }, 'VidKraken refused the download')
      const error: string =
        refusal?.code === 'INVALID_REQUEST' && typeof refusal.error === 'string'
          ? refusal.error // VidKraken writes these for people, e.g. "Live on-going videos are not supported."
          : readableError(refusal?.code, 'The download could not start. Try again in a minute.')

      const reported = await reportToGateway(config, req.log, id, { status: 'failed', error })
      // If the gateway didn't get the failure, a non-2xx makes it fail the row itself.
      return reply.code(reported ? 202 : 502).send()
    },
  )
}
