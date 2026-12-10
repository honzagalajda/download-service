export type Config = {
  vidkrakenApiKey: string
  internalSecret: string
  /** e.g. https://<ref>.supabase.co/functions/v1 */
  gatewayUrl: string
  /** This service's public URL, for VidKraken's webhook. */
  publicUrl: string
  logger?: boolean
  /** How long the webhook waits for the gateway before acknowledging anyway. */
  webhookAckMs?: number
}
