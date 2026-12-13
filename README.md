# download-service

Separator's Node service for downloading the audio of YouTube videos. The gateway sends it a video URL, and it asks VidKraken for an MP3. When VidKraken's webhook arrives, the service reports `done` (with `audio_url` and `title`) or `failed` (with a readable error) back to the gateway.

It is a Fastify app written in TypeScript. Node runs the source directly using type stripping, so there is no build step. OpenAPI 3 docs are at `/docs`.

## Routes

| Route                                            | Caller          | What it does                                                                                                                    |
| ------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST /downloads` `{separation_id, youtube_url}` | gateway, signed | Asks VidKraken for an `audio-mp3` download, then answers `202`. If VidKraken refuses, it reports `failed` to the gateway first. |
| `POST /webhooks/vidkraken?separation_id=...`     | VidKraken       | Checks `X-VidKraken-Signature`, reports the result to the gateway, answers within 10 s.                                         |
| `GET /health`                                    | Render          | `{"ok": true}`                                                                                                                  |
| `GET /docs`                                      | people          | Swagger UI (`/docs/json` is the OpenAPI document)                                                                               |

## Environment variables

| Name                | Value                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VIDKRAKEN_API_KEY` | VidKraken API key. The service also uses it to check VidKraken's webhook signatures.                                                                                                             |
| `INTERNAL_SECRET`   | The same secret as the gateway's. Both sides sign their calls with it and never send the secret itself.                                                                                          |
| `GATEWAY_URL`       | `https://<project-ref>.supabase.co/functions/v1`, no trailing slash                                                                                                                              |
| `PUBLIC_URL`        | This service's public URL (e.g. a tunnel or a custom domain), no trailing slash. On Render it defaults to `RENDER_EXTERNAL_URL`, the `onrender.com` URL. VidKraken refuses `localhost` webhooks. |
| `PORT`              | Set by Render. Defaults to 3000.                                                                                                                                                                 |

## Run it locally

```sh
pnpm install
pnpm start
```

`pnpm start` reads the variables above from a `.env` file in the repo root and listens on port 3000.

## Render

- Runtime: Node (`engines` asks for 22.x)
- Build command: `pnpm install --frozen-lockfile`
- Start command: `pnpm start`
- Health check path: `/health`

## Checks

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

The tests fake VidKraken and the gateway, so they never call the real services.
