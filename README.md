# Nimbryxa AI

Private cloud file storage with Supabase Auth and Storage, a Cloudflare Worker API and Workers AI, and browser speech.

## Requirements

- Node.js 20.19+ or 22.12+ (the project is tested with a current Node release)
- npm
- A Supabase project for authentication, PostgreSQL, and Storage
- A Cloudflare account with Workers AI available (AI calls use Cloudflare quota, including local development)
- Optional: an Upstash Redis REST database

## Local setup (Windows PowerShell)

From the repository root:

```powershell
if (-not (Test-Path frontend/.env.local)) { Copy-Item .env.example frontend/.env.local }
if (-not (Test-Path worker/.dev.vars)) { Copy-Item worker/.dev.vars.example worker/.dev.vars }
npm install
```

Edit `frontend/.env.local` and `worker/.dev.vars` with your own Supabase Project URL and publishable key. Set `SUPABASE_SERVICE_ROLE_KEY` only in `worker/.dev.vars`; it must never be placed in any `VITE_*` variable. The local files are ignored by Git.

Authenticate Wrangler so the remote Workers AI binding can be used locally:

```powershell
npx wrangler login
```

Local AI calls execute remotely and count against the Cloudflare account's Workers AI quota. Automated tests use mock bindings and do not call Cloudflare.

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
2. In **Authentication → Providers → Email**, keep **Confirm email** enabled. In **Authentication → URL Configuration**, set the Site URL to the deployed app origin and allow these local redirects:
   - `http://127.0.0.1:5173`
   - `http://127.0.0.1:5173/auth/callback`
   - `http://localhost:5173`
   - `http://localhost:5173/auth/callback`
   Add the production origin and its `/auth/callback` path too.
3. Apply all SQL migrations in `supabase/migrations/` in filename order using the Supabase SQL Editor. This is a manual step; local commands do not change a remote database.
4. The migration enables RLS on the application tables, creates a private `nimbryxa-files` bucket, and restricts Storage reads and uploads to each authenticated user's folder. Do not make this bucket public.
5. In `worker/.dev.vars`, set:
   - `SUPABASE_URL`: the project URL
   - `SUPABASE_PUBLISHABLE_KEY`: publishable key (legacy `anon` key is also accepted)
   - `SUPABASE_SERVICE_ROLE_KEY`: the project's secret key (legacy `service_role` key is accepted by the current Worker)
6. Use a storage path beginning with the authenticated user's UUID. The frontend and Worker already generate and validate paths this way.

Authentication uses email/password sign-up, email verification, password sign-in, password reset, and persisted browser sessions. Signup confirmation redirects to `/auth/callback`; the client clears the temporary verification session and returns to Sign In. Keep the **Confirm signup** email template's confirmation link as `{{ .ConfirmationURL }}`. Do not replace it with a one-time-code or passwordless sign-in flow.

For real users, configure custom SMTP in **Project Settings → Authentication → SMTP Settings** (or the current **Authentication → SMTP Settings** page). Supabase's built-in email provider is for low-volume testing and currently permits 2 emails per project per hour. Review **Authentication → Rate Limits** before launch. Supabase Auth applies a default 60-second per-user window to signup confirmation requests and 429 limits to Auth endpoints; the UI blocks repeat signup and resend requests and shows retry guidance when the server rate-limits a request.

Auth calls go directly from the browser to Supabase. They do not pass through the Cloudflare Worker or its optional Upstash limiter. Worker/Upstash limits protect `/api/*` requests separately and cannot change Supabase Auth email or sign-in limits.

## Cloudflare Workers AI

The Worker uses its `AI` binding and requires no local model installation or AI API key. Model IDs can be overridden with the `AI_CHAT_MODEL` and `AI_EMBED_MODEL` Wrangler variables. Defaults:

- Chat, summaries, and categorization: [`@cf/meta/llama-3.1-8b-instruct-fp8-fast`](https://developers.cloudflare.com/workers-ai/platform/pricing/).
- Embeddings: [`@cf/baai/bge-m3`](https://developers.cloudflare.com/workers-ai/models/bge-m3/), with 1024-dimensional output confirmed by the [BAAI model card](https://huggingface.co/BAAI/bge-m3) and enforced by the database schema and Worker.

BGE-M3 supports more than 100 languages. This documents model capability, not a verified Tamil quality score; live Tamil/English inference was not run during local checks.

The checked-in `worker/wrangler.jsonc` defines the binding with `remote: true`. Run `npx wrangler login` and authorize the Cloudflare account before starting `npm run dev`. Local `wrangler dev` AI calls execute remotely and consume that account's Workers AI quota. Health reports the binding as configured, not verified online; availability is checked only when a model request is made.

Workers AI currently includes a free allocation of 10,000 Neurons per day. Usage beyond this allocation requires a Workers Paid plan and is billed; this project does not enable or upgrade a plan automatically. Some models require a paid plan. Review current [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [limits](https://developers.cloudflare.com/workers-ai/platform/limits/) before processing large collections.

AI inference failures and quota/rate-limit errors are surfaced to the caller. Semantic search falls back to authenticated keyword search when embeddings are unavailable. File management remains available without the AI binding.

### Embedding migration and re-indexing

Apply `20261219132500_workers_ai_embedding_versions.sql` manually. It adds the model and generation to file/chunk metadata. Existing vectors remain in the database with an untracked legacy marker; they are not mixed with Workers AI vectors or returned by semantic search. Keyword search continues to work for those documents.

After applying the migration, sign in, open each indexed PDF or TXT file, and choose **Re-index text**. A new vector generation becomes active only after every chunk is stored, so a failed re-index leaves the previous generation intact. Old generations are removed after activation. Do not change `AI_EMBED_MODEL` to a different embedding model without planning to re-index each desired file; equal vector dimensions do not make different model spaces compatible. Migrations are manual; do not apply them automatically to production.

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

Workers AI requires no AI key or endpoint secret; inference uses the configured binding. You may set `AI_CHAT_MODEL` and `AI_EMBED_MODEL` as Worker variables. For Upstash, configure its URL and add `UPSTASH_REDIS_REST_TOKEN` with `npx wrangler secret put`.

Configure Supabase and Upstash deployment secrets explicitly with Wrangler; local config remains optional.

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

## Troubleshooting

- **Remote binding unavailable locally:** run `npx wrangler login`, confirm the account has Workers AI access, and restart `npm run dev`.
- **Model or quota error:** verify `AI_CHAT_MODEL`/`AI_EMBED_MODEL`, the account's current quota, and the model's plan requirements. The health endpoint does not execute inference.
- **Search is keyword-only:** check the AI binding and re-index files after applying the embedding-version migration.
- **Dimension error:** the configured embedding model must return 1024 values per text. Do not use a model with a different output dimension with this schema.
- **Tamil quality:** BGE-M3 supports multilingual embeddings, but answer quality depends on the chat model. Validate representative Tamil queries in your Cloudflare account before production use.
