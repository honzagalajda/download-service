export const forbidden = {
  description: 'The signature is missing or wrong, or its timestamp is more than 300 s off.',
  type: 'object',
  properties: { error: { type: 'string' } },
}
