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

For Cloudflare Builds, run `npm run build` from the repository root and deploy with `npx wrangler deploy`. The checked-in `frontend/.env.production` contains only the public Supabase URL and publishable browser key. Update these values when changing projects. Keep service-role and Redis secrets in Worker secrets.

## Cloudflare Workers AI

The Worker uses its `AI` binding and requires no local model installation or AI API key. Model IDs can be overridden with the `AI_CHAT_MODEL` and `AI_EMBED_MODEL` Wrangler variables. Defaults:

- Chat, summaries, and categorization: [`@cf/meta/llama-3.1-8b-instruct-fp8-fast`](https://developers.cloudflare.com/workers-ai/platform/pricing/).
- Embeddings: [`@cf/baai/bge-m3`](https://developers.cloudflare.com/workers-ai/models/bge-m3/), with 1024-dimensional output confirmed by the [BAAI model card](https://huggingface.co/BAAI/bge-m3) and enforced by the database schema and Worker.

BGE-M3 supports more than 100 languages. This documents model capability, not a verified Tamil quality score; live Tamil/English inference was not run during local checks.

The checked-in `wrangler.jsonc` defines the binding with `remote: true`. Run `npx wrangler login` and authorize the Cloudflare account before starting `npm run dev`. Local `wrangler dev` AI calls execute remotely and consume that account's Workers AI quota. Health reports the binding as configured, not verified online; availability is checked only when a model request is made.

Workers AI currently includes a free allocation of 10,000 Neurons per day. Usage beyond this allocation requires a Workers Paid plan and is billed; this project does not enable or upgrade a plan automatically. Some models require a paid plan. Review current [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [limits](https://developers.cloudflare.com/workers-ai/platform/limits/) before processing large collections.

AI inference failures and quota/rate-limit errors are surfaced to the caller. Semantic search falls back to authenticated keyword search when embeddings are unavailable. File management remains available without the AI binding.

Nimbryxa Support uses the same chat model through a separate `/api/support` endpoint. It receives only the support question and selected language; it does not authenticate, query storage, retrieve document chunks, or receive private file contents. Requests are limited to 10 per IP per configured API rate-limit window (60 seconds by default), in addition to the shared API limiter. When AI is unavailable, the support panel offers built-in English and Tamil help topics. No customer support contact channel is configured, so the UI does not show a contact link.

### Document search

Uploads with selectable PDF, TXT, or DOCX text are indexed automatically. Existing files are prepared in the background while the signed-in workspace is open. If Workers AI embeddings are unavailable, the Worker stores a separately labelled local lexical index for keyword search. If chat generation is unavailable, Ask My Files can show matching excerpts with sources.

The private file viewer includes **Document Studio**, **Ask this file**, and **Study**. Document Studio can summarize, explain, translate, or extract key points in English or Tamil. Ask this file reuses the authenticated file-scoped retrieval path, so it searches only the open file and returns available page references. Study can generate flashcards, quizzes, revision notes, or practice questions from indexed excerpts; **Save** downloads the generated set as a Markdown file on the user's device and does not add it to cloud storage. Model output is schema-validated where a structured study set is expected. These actions require indexed text and submit only the retrieved excerpts to the configured Cloudflare Workers AI binding; no additional AI provider is used. Current limits are 80 chunks for summaries and 60 for Studio/Study; long files may need page-batched processing for complete coverage.

Scanned PDF pages (up to 20 per file) and images can use the bundled Tesseract English/Tamil OCR in the browser. OCR is local to the user's browser; images may additionally be sent to the configured Workers AI vision binding for captions. Video indexing samples up to four frames from videos no longer than 20 minutes and stores timestamped captions. Audio transcription is not implemented, so video audio is not searched or summarized.

Duplicate detection checks the authenticated user's active file hashes before upload and leaves the decision to the user. The Activity view shows recorded workspace events. File version history, saved cloud study sets, password-protected sharing, annotations/highlights, resumable uploads, AI-generated document outlines, and audio transcription are not implemented yet. Folders and tags can be used to organize files; no automatic collection suggestions or cleanup/deletion are performed.

Trash offers restoration and permanent deletion with confirmation. Permanent deletion removes the storage object and its database record, including related chunks and share links.

### Embedding migration and re-indexing

Apply `20261219132500_workers_ai_embedding_versions.sql` manually. It adds the model and generation to file/chunk metadata. Existing vectors remain in the database with an untracked legacy marker; they are not mixed with Workers AI vectors or returned by semantic search. Keyword search continues to work for those documents.

After applying the migration, sign in to automatically prepare existing PDF, TXT, and DOCX files for search while the workspace is open. You can also open a file and choose **Re-index text**. A new vector generation becomes active only after every chunk is stored, so a failed re-index leaves the previous generation intact. Old generations are removed after activation. Do not change `AI_EMBED_MODEL` to a different embedding model without planning to re-index each desired file; equal vector dimensions do not make different model spaces compatible. Migrations are manual; do not apply them automatically to production.

## Optional Upstash rate limiting

Create an Upstash Redis database and copy its REST URL and token into `worker/.dev.vars` as `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Leave both empty to use the Worker’s local in-memory rate limiter. Configure both or neither; the Worker rejects a partial configuration. In deployment, store the token as a Wrangler secret and configure the REST URL as a Worker variable or secret.

## App downloads and native build preparation

The public download menu and dashboard **App Downloads** section read the latest public GitHub release and link only to validated installer assets. No native release is currently published, so Android, Windows, macOS, iPhone/iPad, and Linux correctly show **Coming soon** until real artifacts or store listings exist. Do not upload signing keys or service-role credentials to a release. The native app identifier `com.nimbryxa.ai` is a scaffold value; confirm that identifier is available and appropriate before publishing.

The web app is also a PWA. In production, `frontend/public/sw.js` caches only the manifest, favicon, and public app icons. It does not cache the app shell, API responses, authentication callbacks, shared downloads, or private files. On iPhone/iPad, use Safari's **Share → Add to Home Screen** when available.

Capacitor is configured for Android and iOS in `frontend/capacitor.config.ts`. Tauri is scaffolded for Windows, macOS, and Linux in `frontend/src-tauri/`; native icons are generated from the existing Nimbryxa app icon. These are build preparations, not released or signed apps.

### Before building a native app

Native clients must use a deployed Worker API. Set the public API origin at build time (it is not a secret):

```powershell
$env:VITE_API_BASE_URL = "https://<your-worker-or-app-domain>"
```

Add the deployed native WebView origins to the Worker `CORS_ORIGINS` variable. Configure and test Supabase email-verification return links for each native platform before distributing: the current callback is based on the running app origin, and the generated shells do not yet register or verify universal/app links or deep-link callbacks. Do not distribute native builds until verification returns to the correct app and successful sign-in, storage requests, and AI requests work from that app.

### Android

Install [Android Studio](https://developer.android.com/studio), a supported Android SDK, and the JDK version required by the generated Gradle project. See the [Capacitor environment setup](https://capacitorjs.com/docs/getting-started/environment-setup). From the repository root:

```powershell
npm run cap:add:android --workspace frontend
npm run cap:sync --workspace frontend
```

Open `frontend/android` in Android Studio, test the verification/deep-link flow on a device, then generate a signed APK for direct testing or a signed AAB for Google Play. Protect the upload keystore and passwords outside the repository. Google Play distribution also requires a Play Console listing and app-signing configuration.

### iPhone and iPad

Capacitor iOS builds require macOS, Xcode, and Apple signing credentials. See the [Capacitor environment setup](https://capacitorjs.com/docs/getting-started/environment-setup). On a Mac, add/sync the platform:

```sh
npm run cap:add:ios --workspace frontend
npm run cap:sync --workspace frontend
```

Open `frontend/ios` in Xcode, configure the verified app/universal-link callback and bundle signing, then archive for TestFlight or the App Store. iOS builds and signing cannot be completed on Windows.

### Windows, macOS, and Linux desktop

Tauri requires Rust and host-specific build tools; follow the official [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for Windows, macOS, or Linux. In PowerShell, with `VITE_API_BASE_URL` set as above:

```powershell
npm run tauri:build --workspace frontend
```

Build on each target operating system. Tauri produces Windows MSI/NSIS installers, macOS DMG packages, and Linux DEB/AppImage packages as supported by that host's toolchain. Windows distribution needs a code-signing certificate for trusted installers; macOS distribution needs Developer ID signing and notarization. Linux packages should be tested on their target distributions. Keep certificates and signing credentials out of Git and out of client-side `VITE_*` variables.

If the Worker uses a custom domain rather than `*.workers.dev`, add that exact origin to `connect-src` in `frontend/src-tauri/tauri.conf.json` as well as `CORS_ORIGINS` in the Worker deployment.

To publish downloads, attach the signed artifacts to a public GitHub release in this repository. The download UI discovers those files at runtime, shows the release version and size when available, and never constructs a fabricated installer URL. No store URLs are configured until official listings exist.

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


## Viewer and workspace tools

- Open a private file preview and select the notebook button for notes, suggested highlights, extracted-page navigation, text comparison, and version snapshots.
- Notes and highlights are stored in the current browser. They do not sync across devices. Text extraction uses the same supported formats and limits as indexing.
- Version history stores separate cloud files linked by a reserved version tag. Restoring creates a new version file and leaves existing links unchanged. Versions consume storage and appear in My files.
- Document Studio study sets can be downloaded as Markdown or added to the workspace.
- **Workspace tools** provides collections based on file tags, related-file search, an AI digest, duplicate and size review, and suggested renames from existing summaries. Collection changes update tags on the associated files.
- Uploads larger than 6 MB use Supabase resumable uploads. After an interruption, select the same file again in the same browser to resume while the upload URL is still valid. Cancel pauses the transfer. Small uploads use the existing standard upload flow.
- Video preview and sampled-frame indexing remain available. Audio transcription requires a separate transcription integration.
