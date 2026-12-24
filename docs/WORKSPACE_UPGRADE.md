# Workspace upgrade

## Setup

1. Review the new SQL files in `supabase/migrations`, including the previously unfinished durable-indexing migration.
2. Run `npx supabase db push --dry-run` against the intended linked project and review the listed migrations.
3. After backing up the database and confirming the target, run `npx supabase db push`.
4. Confirm the Worker has the `SUPABASE_SERVICE_ROLE_KEY` secret, the existing `AI` binding and the correct Supabase URL. Keep the service-role key in Worker secrets only.
5. Run `npm run typecheck`, `npm run test` and `npm run build`. Deploy using the existing `npm run deploy` script when ready. The Worker configuration includes a once-per-minute cron trigger.

The scheduled Worker polls the database for queued jobs and retries failures up to five attempts. It publishes a new index generation atomically. Failed jobs can be resubmitted from File details. Monitor Worker logs and the file's AI Index status after deployment.

## Processing limits

Plain text, Markdown and CSV files can be prepared by the scheduled Worker after upload. PDF, Office and media extraction still runs in the signed-in browser. Once extracted content is queued, embedding continues without the browser. Closing the browser before extraction can leave those files pending until the workspace is opened again.

OCR runs locally in the browser using bundled Tesseract English and Tamil models. Scanned PDF pages are limited to 20 per document, and extracted text is limited to 120,000 characters. Image OCR is limited to 20,000 characters. OCR accuracy depends on the scan and fonts. The browser downloads the OCR assets only when needed. The build copies them from installed packages.

Video indexing still samples visual frames. It does not transcribe audio. File version history, resumable uploads, password-protected shares and automatic Trash retention are not included in this upgrade.

## Rollout

Apply migrations before deploying the new Worker and frontend. Existing folders remain at the root. Existing files start with the previous indexing pipeline version and may be reprocessed when the workspace opens. Reindexing can use Workers AI resources. The database migrations have not been applied automatically.
