import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { afterEach, mock, test } from 'node:test'
import { buildApp } from './app.ts'

const config = {
  vidkrakenApiKey: 'vk_test_key',
  internalSecret: 'test-internal-secret',
  gatewayUrl: 'https://gw.test/functions/v1',
  publicUrl: 'https://dl.test',
}
const ID = '0b6f3c2e-6f1a-4c55-9a51-2f7d0d1c9e11'
const YOUTUBE_URL = 'https://youtu.be/dQw4w9WgXcQ'

const hmacHex = (key: string, message: string) => createHmac('sha256', key).update(message).digest('hex')
const nowSeconds = () => String(Math.floor(Date.now() / 1000))

type App = Awaited<ReturnType<typeof buildApp>>
type Call = { url: string; init: RequestInit }

/** Replaces fetch with fake VidKraken and gateway servers and records every call. */
const fakeNetwork = ({
  vidkraken = (): Response | Promise<Response> =>
    Response.json({ jobId: 'job1', title: 'Song', duration: 200, status: 'IN_QUEUE', message: 'queued' }),
  gateway = (): Response | Promise<Response> => Response.json({ ok: true }),
} = {}) => {
  const calls: Call[] = []
  mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    calls.push({ url: String(url), init })
    if (String(url).startsWith('https://vidkraken.com/')) return vidkraken()
    if (String(url).startsWith(config.gatewayUrl)) return gateway()
    throw new Error(`Unexpected fetch to ${url}`)
  })
  return {
    vidkrakenCalls: () => calls.filter((c) => c.url.startsWith('https://vidkraken.com/')),
    gatewayCalls: () => calls.filter((c) => c.url.startsWith(config.gatewayUrl)),
  }
}

afterEach(() => mock.restoreAll())

/** A POST signed the way the gateway signs it: "<ts>.POST <path without query>.<body>". */
const signedPost = (app: App, url: string, payload: unknown, signedPath = url) => {
  const body = JSON.stringify(payload)
  const timestamp = nowSeconds()
  return app.inject({
    method: 'POST',
    url,
    headers: {
      'content-type': 'application/json',
      'x-timestamp': timestamp,
      'x-signature': hmacHex(config.internalSecret, `${timestamp}.POST ${signedPath}.${body}`),
    },
    payload: body,
  })
}

test('POST /downloads refuses an unsigned call with 403 and calls nobody', async () => {
  const net = fakeNetwork()
  const app = await buildApp(config)
  const res = await app.inject({
    method: 'POST',
    url: '/downloads',
    payload: { separation_id: ID, youtube_url: YOUTUBE_URL },
  })
  assert.equal(res.statusCode, 403)
  assert.equal(net.vidkrakenCalls().length + net.gatewayCalls().length, 0)
})

test('POST /downloads refuses a body with constructor.prototype keys with 400 and calls nobody', async () => {
  const net = fakeNetwork()
  const app = await buildApp(config)
  const res = await signedPost(app, '/downloads', {
    separation_id: ID,
    youtube_url: YOUTUBE_URL,
    constructor: { prototype: { polluted: true } },
  })
  assert.equal(res.statusCode, 400)
  assert.equal(net.vidkrakenCalls().length + net.gatewayCalls().length, 0)
})

test('POST /downloads asks VidKraken for an mp3 with the webhook and idempotency key, then answers 202', async () => {
  const net = fakeNetwork()
  const app = await buildApp(config)
  const res = await signedPost(app, '/downloads', { separation_id: ID, youtube_url: YOUTUBE_URL })

  assert.equal(res.statusCode, 202)
  const [call] = net.vidkrakenCalls()
  assert.equal(call.url, 'https://vidkraken.com/api/v2/download')
  assert.equal(call.init.method, 'POST')
  assert.deepEqual(call.init.headers, {
    Authorization: 'Bearer vk_test_key',
    'Content-Type': 'application/json',
    'Idempotency-Key': ID,
  })
  assert.deepEqual(JSON.parse(String(call.init.body)), {
    url: YOUTUBE_URL,
    format: 'audio-mp3',
    webhookUrl: `https://dl.test/webhooks/vidkraken?separation_id=${ID}`,
  })
  assert.equal(net.gatewayCalls().length, 0)
})

test('POST /downloads signs the path without the query string', async () => {
  fakeNetwork()
  const app = await buildApp(config)
  const res = await signedPost(app, '/downloads?debug=1', { separation_id: ID, youtube_url: YOUTUBE_URL }, '/downloads')
  assert.equal(res.statusCode, 202)
})

/** Asserts the call went to the gateway's download callback, signed as the spec says, and returns its JSON body. */
const assertSignedGatewayCall = (call: Call, id: string) => {
  const path = `/api/internal/downloads/${id}`
  assert.equal(call.url, `https://gw.test/functions/v1${path}`)
  assert.equal(call.init.method, 'POST')
  const headers = call.init.headers as Record<string, string>
  assert.equal(headers['Content-Type'], 'application/json')
  const timestamp = headers['X-Timestamp']
  assert.match(timestamp, /^\d+$/)
  assert.ok(Math.abs(Number(timestamp) - Date.now() / 1000) < 5)
  const body = String(call.init.body)
  assert.equal(headers['X-Signature'], hmacHex(config.internalSecret, `${timestamp}.POST ${path}.${body}`))
  return JSON.parse(body)
}

test('POST /downloads reports a readable failure to the gateway when VidKraken refuses', async (t) => {
  const refusals: [Response | Error, string][] = [
    [
      Response.json({ error: 'Video not found.', code: 'VIDEO_NOT_FOUND' }, { status: 404 }),
      "This video wasn't found. It may be private or deleted.",
    ],
    [
      Response.json({ error: 'Live on-going videos are not supported.', code: 'INVALID_REQUEST' }, { status: 400 }),
      'Live on-going videos are not supported.',
    ],
    [
      Response.json({ error: 'Too many pending downloads (100).', code: 'TOO_MANY_PENDING' }, { status: 429 }),
      'The download could not start. Try again in a minute.',
    ],
    [new TypeError('fetch failed'), 'The download could not start. Try again in a minute.'],
  ]
  for (const [answer, message] of refusals) {
    await t.test(message, async () => {
      const net = fakeNetwork({
        vidkraken: () => (answer instanceof Error ? Promise.reject(answer) : answer),
      })
      const app = await buildApp(config)
      const res = await signedPost(app, '/downloads', { separation_id: ID, youtube_url: YOUTUBE_URL })

      assert.equal(res.statusCode, 202)
      const [call] = net.gatewayCalls()
      assert.deepEqual(assertSignedGatewayCall(call, ID), { status: 'failed', error: message })
    })
  }
})

test('POST /downloads answers 502 when neither VidKraken nor the gateway takes it, so the gateway fails the row', async () => {
  fakeNetwork({
    vidkraken: () => Response.json({ error: 'Down', code: 'UNAVAILABLE' }, { status: 503 }),
    gateway: () => Promise.reject(new TypeError('fetch failed')),
  })
  const app = await buildApp(config)
  const res = await signedPost(app, '/downloads', { separation_id: ID, youtube_url: YOUTUBE_URL })
  assert.equal(res.statusCode, 502)
})

const COMPLETED = {
  jobId: 'job1',
  status: 'COMPLETED',
  url: YOUTUBE_URL,
  format: 'audio-mp3',
  actualFormat: 'audio-mp3',
  language: null,
  downloadUrl: 'https://proxy.vidkraken.com/media/job1.mp3',
  title: 'Café ☕',
  duration: 213,
  fileSize: 8520000,
}

/** A webhook delivery signed the way VidKraken documents it. */
const vidkrakenPost = (app: App, payload: unknown, key = config.vidkrakenApiKey) => {
  const body = JSON.stringify(payload)
  const t = nowSeconds()
  return app.inject({
    method: 'POST',
    url: `/webhooks/vidkraken?separation_id=${ID}`,
    headers: {
      'content-type': 'application/json',
      'x-vidkraken-signature': `t=${t},v1=${hmacHex(key, `${t}.${body}`)}`,
    },
    payload: body,
  })
}

test('the webhook refuses a wrong or missing VidKraken signature with 403 and tells the gateway nothing', async () => {
  const net = fakeNetwork()
  const app = await buildApp(config)
  assert.equal((await vidkrakenPost(app, COMPLETED, 'wrong-key')).statusCode, 403)
  const unsigned = await app.inject({
    method: 'POST',
    url: `/webhooks/vidkraken?separation_id=${ID}`,
    payload: COMPLETED,
  })
  assert.equal(unsigned.statusCode, 403)
  assert.equal(net.gatewayCalls().length, 0)
})

test('a completed download is reported to the gateway as done with audio_url and title', async () => {
  const net = fakeNetwork()
  const app = await buildApp(config)
  const res = await vidkrakenPost(app, COMPLETED)

  assert.equal(res.statusCode, 200)
  const [call] = net.gatewayCalls()
  assert.deepEqual(assertSignedGatewayCall(call, ID), {
    status: 'done',
    audio_url: 'https://proxy.vidkraken.com/media/job1.mp3',
    title: 'Café ☕',
  })
})

test('a failed download is reported to the gateway with a readable error', async (t) => {
  const failed = { jobId: 'job1', status: 'FAILED', title: 'x', duration: 1, url: YOUTUBE_URL, format: 'audio-mp3' }
  const cases: [Record<string, unknown>, string][] = [
    [{ ...failed, errorCode: 'PRIVATE_VIDEO' }, 'This video is private.'],
    [{ ...failed, errorCode: 'AGE_RESTRICTED' }, 'This video is age-restricted.'],
    [{ ...failed, errorCode: 'NETWORK_ERROR' }, 'The download failed. Try again in a minute.'],
    [{ ...failed, errorCode: 'SOMETHING_NEW' }, 'The download failed. Try again in a minute.'],
    [failed, 'The download failed. Try again in a minute.'],
    [{ ...COMPLETED, downloadUrl: undefined }, 'The download failed. Try again in a minute.'],
  ]
  for (const [delivery, message] of cases) {
    await t.test(String(delivery.errorCode ?? delivery.status), async () => {
      const net = fakeNetwork()
      const app = await buildApp(config)
      assert.equal((await vidkrakenPost(app, delivery)).statusCode, 200)
      assert.deepEqual(assertSignedGatewayCall(net.gatewayCalls()[0], ID), { status: 'failed', error: message })
    })
  }
})

test('a repeated delivery is acknowledged again and forwarded again; the gateway treats it as a duplicate', async () => {
  let deliveries = 0
  const net = fakeNetwork({ gateway: () => Response.json(deliveries++ ? { ok: true, duplicate: true } : { ok: true }) })
  const app = await buildApp(config)
  assert.equal((await vidkrakenPost(app, COMPLETED)).statusCode, 200)
  assert.equal((await vidkrakenPost(app, COMPLETED)).statusCode, 200)
  assert.equal(net.gatewayCalls().length, 2)
})

test('the webhook answers 503 when the gateway is down or refuses, so VidKraken retries later', async (t) => {
  const outages: [string, () => Promise<Response>][] = [
    ['unreachable', () => Promise.reject(new TypeError('fetch failed'))],
    ['500', async () => Response.json({ error: 'Something went wrong. Try again.' }, { status: 500 })],
  ]
  for (const [name, gateway] of outages) {
    await t.test(name, async () => {
      fakeNetwork({ gateway })
      const app = await buildApp(config)
      assert.equal((await vidkrakenPost(app, COMPLETED)).statusCode, 503)
    })
  }
})

test('the webhook acknowledges a slow gateway before VidKraken gives up, and the report still completes', async () => {
  let reported!: () => void
  const gatewayDone = new Promise<void>((resolve) => (reported = resolve))
  const net = fakeNetwork({
    gateway: () =>
      new Promise((resolve) =>
        setTimeout(() => {
          resolve(Response.json({ ok: true }))
          reported()
        }, 300),
      ),
  })
  const app = await buildApp({ ...config, webhookAckMs: 50 })
  const started = Date.now()
  const res = await vidkrakenPost(app, COMPLETED)

  assert.equal(res.statusCode, 200)
  assert.ok(Date.now() - started < 250)
  await gatewayDone
  assert.equal(net.gatewayCalls().length, 1)
})

test('GET /health answers 200 for Render', async () => {
  const app = await buildApp(config)
  const res = await app.inject({ method: 'GET', url: '/health' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.json(), { ok: true })
})

test('/docs serves an OpenAPI 3 document with both routes', async () => {
  const app = await buildApp(config)
  const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json()
  assert.match(spec.openapi, /^3\./)
  assert.ok(spec.paths['/downloads'].post)
  assert.ok(spec.paths['/webhooks/vidkraken'].post)
  assert.ok((await app.inject({ method: 'GET', url: '/docs' })).statusCode < 400)
})
