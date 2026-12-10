import type { FastifyBaseLogger } from 'fastify'
import type { Config } from './config.ts'
import { createSignedHeaders } from './signing.ts'

export type DownloadResult = { status: 'done'; audio_url: string; title: string } | { status: 'failed'; error: string }

/** True when the gateway answered 2xx. */
export const reportToGateway = async (config: Config, log: FastifyBaseLogger, id: string, result: DownloadResult) => {
  const path = `/api/internal/downloads/${id}` // signed without GATEWAY_URL's /functions/v1, as the gateway sees it
  const body = JSON.stringify(result)
  const res = await fetch(`${config.gatewayUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...createSignedHeaders(config.internalSecret, 'POST', path, body) },
    body,
  }).catch((err) => {
    log.error(err, 'The gateway could not be reached')
    return null
  })
  if (res && !res.ok) log.error({ status: res.status, body: await res.text() }, 'The gateway refused the result')
  return Boolean(res?.ok)
}
