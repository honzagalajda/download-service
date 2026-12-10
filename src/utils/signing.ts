import { createHmac, timingSafeEqual } from 'node:crypto'

const MAX_AGE_SECONDS = 300

const hmac = (key: string, message: string) => createHmac('sha256', key).update(message).digest('hex')

// Written as "within" so a non-numeric timestamp (NaN) is refused too.
const isSignatureFresh = (timestamp: string) => Math.abs(Date.now() / 1000 - Number(timestamp)) <= MAX_AGE_SECONDS

const isSignatureSame = (given: string, expected: string) => {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Hex HMAC-SHA256 of "<timestamp>.<METHOD> <path>.<body>", keyed with the secret's UTF-8 text (spec: Internal signing). */
export const createInternalSignature = (
  secret: string,
  timestamp: string,
  method: string,
  path: string,
  body: string,
) => hmac(secret, `${timestamp}.${method} ${path}.${body}`)

/** X-Timestamp and X-Signature for a call to the gateway; the secret itself is never sent. */
export const createSignedHeaders = (secret: string, method: string, path: string, body: string) => {
  const timestamp = String(Math.floor(Date.now() / 1000))
  return { 'X-Timestamp': timestamp, 'X-Signature': createInternalSignature(secret, timestamp, method, path, body) }
}

/** Checks X-Timestamp and X-Signature in constant time; timestamps over 300 s off are refused. */
export const isValidInternalSignature = (
  secret: string,
  timestamp: unknown,
  signature: unknown,
  method: string,
  path: string,
  body: string,
) =>
  typeof timestamp === 'string' &&
  typeof signature === 'string' &&
  isSignatureFresh(timestamp) &&
  isSignatureSame(signature, createInternalSignature(secret, timestamp, method, path, body))

/** Checks `X-VidKraken-Signature: t=<unix seconds>,v1=<hex>`, the HMAC-SHA256 of "<t>.<raw body>" keyed with the API key. */
export const isValidVidKrakenSignature = (apiKey: string, header: unknown, rawBody: string) => {
  if (typeof header !== 'string') return false
  const { t, v1 } = Object.fromEntries(header.split(',').map((part) => part.trim().split('=')))
  return Boolean(t && v1) && isSignatureFresh(t) && isSignatureSame(v1, hmac(apiKey, `${t}.${rawBody}`))
}
