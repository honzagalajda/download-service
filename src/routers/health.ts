import type { FastifyPluginAsync } from 'fastify'

const schema = {
  summary: 'Health check for Render',
  response: { 200: { type: 'object', properties: { ok: { type: 'boolean' } } } },
}

export const healthRouter: FastifyPluginAsync = async (app) => {
  app.get('/health', { schema }, async () => ({ ok: true }))
}
