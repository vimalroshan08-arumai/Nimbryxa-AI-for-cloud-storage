# Nimbryxa AI

Private cloud file storage with Supabase Auth and Storage, a Cloudflare Worker API, optional local Ollama AI, and browser speech.

## Requirements

- Node.js 20.19+ or 22.12+ (the project is tested with a current Node release)
- npm
- A Supabase project for authentication, PostgreSQL, and Storage
- Optional: Ollama and the models below
- Optional: an Upstash Redis REST database

## Local setup (Windows PowerShell)

From the repository root:

```powershell
if (-not (Test-Path frontend/.env.local)) { Copy-Item .env.example frontend/.env.local }
if (-not (Test-Path worker/.dev.vars)) { Copy-Item worker/.dev.vars.example worker/.dev.vars }
npm install
```

Edit `frontend/.env.local` and `worker/.dev.vars` with your own Supabase Project URL and publishable key. Set `SUPABASE_SERVICE_ROLE_KEY` only in `worker/.dev.vars`; it must never be placed in any `VITE_*` variable. The local files are ignored by Git.

Start both the Worker and frontend:

```powershell
npm run dev
```

Open `http://127.0.0.1:5173`. The Worker runs at `http://127.0.0.1:8787`. To run them separately, use `npm run dev:worker` and `npm run dev:frontend` in separate PowerShell windows.

The app remains usable for file management without AI or Redis. `VITE_API_BASE_URL` can remain empty; Vite proxies `/api` to the local Worker, and production uses same-origin API routes.

To run the optional speech fallback, install eSpeak NG and ensure `espeak-ng` is on `PATH`. Start `npm run espeak` in another terminal, then start the frontend with the loopback speech URL only in its development process:

```powershell
$env:VITE_ESPEAK_URL = "http://127.0.0.1:8790/speech"
npm run dev:frontend
Remove-Item Env:VITE_ESPEAK_URL
```

Browser speech is used by default; eSpeak stays on loopback. Do not bake its local URL into a production build.

## Supabase setup

1. Create a Supabase project and copy its Project URL and publishable key from the Dashboard's **Connect** dialog or **Project Settings → API Keys**.
2. In **Authentication → URL Configuration**, allow the local redirect URLs `http://127.0.0.1:5173` and `http://localhost:5173`.
3. Apply the SQL migration in `supabase/migrations/` using the Supabase SQL Editor. This is a manual step; local commands do not change a remote database.
4. The migration enables RLS on the application tables, creates a private `nimbryxa-files` bucket, and restricts Storage reads and uploads to each authenticated user's folder. Do not make this bucket public.
5. In `worker/.dev.vars`, set:
   - `SUPABASE_URL`: the project URL
   - `SUPABASE_PUBLISHABLE_KEY`: publishable key (legacy `anon` key is also accepted)
   - `SUPABASE_SERVICE_ROLE_KEY`: the project's secret key (legacy `service_role` key is accepted by the current Worker)
6. Use a storage path beginning with the authenticated user's UUID. The frontend and Worker already generate and validate paths this way.

Authentication uses Supabase email/password sign-up, sign-in, password reset, and persisted browser sessions. Supabase email confirmation and SMTP settings remain governed by your project's Auth settings.

## Optional local AI with Ollama

Install Ollama, then in PowerShell:

```powershell
ollama pull qwen2.5:3b
ollama pull bge-m3
ollama serve
```

Keep Ollama bound to loopback; do not expose port `11434` to the public internet. To enable it locally, set `AI_BASE_URL="http://127.0.0.1:11434"` and `AI_ALLOW_LOCAL_HTTP="true"` in `worker/.dev.vars`. Check connectivity with:

```powershell
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

The configured models must be present for chat and embeddings. Semantic search falls back to keyword search when embeddings are unavailable. AI errors do not disable file management. If `AI_BASE_URL` is blank, AI endpoints report that AI is not configured.

Deployed Workers cannot reach your computer's `localhost`. For deployed AI, set `AI_BASE_URL` to an explicitly configured authenticated HTTPS service and store its credential in the Worker secret `AI_API_KEY`. Never set a loopback URL for deployed AI. Do not send private document text to a service unless you have intentionally configured and trust it.

Local AI needs sufficient disk space for downloaded models and RAM for the selected models; the smaller chat model is a demo option, not a guarantee of fast responses.

## Optional Upstash rate limiting

Create an Upstash Redis database and copy its REST URL and token into `worker/.dev.vars` as `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Leave both empty to use the Worker’s local in-memory rate limiter. Configure both or neither; the Worker rejects a partial configuration. In deployment, store the token as a Wrangler secret and configure the REST URL as a Worker variable or secret.

## Deploying the Worker

Authenticate Wrangler:

```powershell
npx wrangler login
```

Set production credentials interactively so values do not enter shell history:

```powershell
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
```

For remote AI or Upstash, configure their URL/model variables in the Cloudflare dashboard and add `AI_API_KEY` and/or `UPSTASH_REDIS_REST_TOKEN` with `npx wrangler secret put`. Keep `AI_ALLOW_LOCAL_HTTP` unset or `false` in production.

The Wrangler config intentionally omits `secrets.required`: Wrangler filters local `.dev.vars` to only the declared names, which would prevent optional AI and Redis secrets from loading. Configure deployment secrets explicitly with Wrangler; local config remains optional.

Deploy only when you choose to:

```powershell
npm run deploy
```

`npm run deploy` builds the frontend and deploys the Worker; no deployment is performed by the setup or test commands.

## Checks

```powershell
npm run typecheck
npm run build
npm run test
```

The tests cover Worker health/configuration handling, speech controls, and the optional eSpeak HTTP server.
