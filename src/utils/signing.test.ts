import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import { createInternalSignature, isValidInternalSignature, isValidVidKrakenSignature } from './signing.ts'

const SECRET = 'test-internal-secret'
const BODY = '{"separation_id":"0b6f3c2e-6f1a-4c55-9a51-2f7d0d1c9e11","youtube_url":"https://youtu.be/x"}'
const now = (offsetSeconds = 0) => String(Math.floor(Date.now() / 1000) + offsetSeconds)
const sign = (timestamp: string, secret = SECRET, body = BODY) =>
  createInternalSignature(secret, timestamp, 'POST', '/downloads', body)
const check = (timestamp: unknown, signature: unknown) =>
  isValidInternalSignature(SECRET, timestamp, signature, 'POST', '/downloads', BODY)

test('internal check accepts a fresh, correct signature', () => {
  const ts = now()
  assert.equal(check(ts, sign(ts)), true)
  const recent = now(-290)
  assert.equal(check(recent, sign(recent)), true)
  const soon = now(290)
  assert.equal(check(soon, sign(soon)), true)
})

test('internal check refuses a wrong signature', () => {
  const ts = now()
  assert.equal(check(ts, sign(ts, 'other-secret')), false)
  assert.equal(check(ts, sign(ts, SECRET, `${BODY} `)), false)
  assert.equal(check(ts, 'é'.repeat(64)), false)
})

test('internal check refuses missing headers', () => {
  const ts = now()
  assert.equal(check(undefined, sign(ts)), false)
  assert.equal(check(ts, undefined), false)
})

test('internal check refuses a timestamp more than 300 s old or ahead', () => {
  const old = now(-310)
  const ahead = now(310)
  assert.equal(check(old, sign(old)), false)
  assert.equal(check(ahead, sign(ahead)), false)
  assert.equal(check('soon', sign('soon')), false)
})

test('internal signing reproduces the spec test vector', () => {
  const signature = createInternalSignature(
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    '1733760000',
    'POST',
    '/api/internal/downloads/0b6f3c2e-6f1a-4c55-9a51-2f7d0d1c9e11',
    JSON.stringify({ status: 'done', audio_url: 'https://x/a.mp3', title: 'Café ☕' }),
  )
  assert.equal(signature, 'd4553088b4e83453cd939762397240d4a65419540e63f7802c9f30461aa2e230')
})

const API_KEY = 'vk_test_key'
const WEBHOOK_BODY = '{"jobId":"j1","status":"COMPLETED","downloadUrl":"https://cdn/a.mp3","title":"Café ☕"}'
// As VidKraken documents it: v1 = HMAC-SHA256(API key, "<t>.<raw body>").
const vidKrakenHeader = (t: string, key = API_KEY) =>
  `t=${t},v1=${createHmac('sha256', key).update(`${t}.${WEBHOOK_BODY}`).digest('hex')}`

test('VidKraken check accepts a fresh, correct signature', () => {
  assert.equal(isValidVidKrakenSignature(API_KEY, vidKrakenHeader(now()), WEBHOOK_BODY), true)
})

test('VidKraken check refuses a wrong signature', () => {
  assert.equal(isValidVidKrakenSignature(API_KEY, vidKrakenHeader(now(), 'other-key'), WEBHOOK_BODY), false)
  assert.equal(
    isValidVidKrakenSignature(API_KEY, vidKrakenHeader(now()), WEBHOOK_BODY.replace('a.mp3', 'b.mp3')),
    false,
  )
  assert.equal(isValidVidKrakenSignature(API_KEY, `t=${now()},v1=`, WEBHOOK_BODY), false)
  assert.equal(isValidVidKrakenSignature(API_KEY, 'nonsense', WEBHOOK_BODY), false)
})

test('VidKraken check refuses a missing signature', () => {
  assert.equal(isValidVidKrakenSignature(API_KEY, undefined, WEBHOOK_BODY), false)
})

test('VidKraken check refuses a signature more than 300 s old', () => {
  assert.equal(isValidVidKrakenSignature(API_KEY, vidKrakenHeader(now(-310)), WEBHOOK_BODY), false)
})
