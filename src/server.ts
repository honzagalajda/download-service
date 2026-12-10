import { buildApp } from './app.ts'

const app = await buildApp({
  vidkrakenApiKey: process.env.VIDKRAKEN_API_KEY!,
  internalSecret: process.env.INTERNAL_SECRET!,
  gatewayUrl: process.env.GATEWAY_URL!,
  publicUrl: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL!,
  logger: true,
})
// Render sends traffic to PORT on all interfaces.
await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 3000) })
