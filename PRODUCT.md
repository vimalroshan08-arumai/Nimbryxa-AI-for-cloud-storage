# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React, Vite, TypeScript, Tailwind CSS, Cloudflare Workers with Workers AI, Supabase Auth, private Supabase Storage, PostgreSQL with pgvector, optional Upstash Redis.

## Users

Individuals and small teams managing personal and work documents. They upload, find, understand, organize, and selectively share files from desktop or mobile browsers.

## Product Purpose

Nimbryxa AI stores files in private cloud storage and helps people search and understand them in English and Tamil. Success means everyday file management stays dependable even when optional AI or Redis services are unavailable.

## Positioning

Private file management paired with multilingual document tools running through Cloudflare Workers AI, without requiring local model installation.

## Operating Context

Users sign in, upload and organize documents, retrieve files with names or natural-language queries, review AI summaries and answers with file references, and optionally create revocable read-only share links.

## Capabilities and Constraints

- Authentication is provided by Supabase Auth; the Worker validates sessions and uses the user's JWT for row-level-secured database operations.
- Files are stored in a private Supabase Storage bucket. Browser uploads go directly to Storage; the Worker handles metadata and lightweight API operations.
- The database uses PostgreSQL RLS and pgvector. The embedding column is configured for 1024-dimensional BGE-M3 vectors.
- Chat, summaries, categorization, and embeddings use the Cloudflare Workers AI binding. Wrangler local development uses a remote binding and consumes the Cloudflare account's Workers AI quota.
- The database uses 1024-dimensional BGE-M3 vectors with per-model, per-generation metadata. Legacy untracked vectors are retained but are not used in semantic search until their files are re-indexed.
- Upstash Redis is optional. When unset, development uses a per-isolate in-memory limiter; production should configure Redis for shared rate limits.
- AI processing and text extraction are optional and must not block core file management. Scanned PDFs require OCR, which is not included.
- Browser speech synthesis is the default read-aloud mechanism. Available Tamil voices vary by device; an optional local eSpeak NG service may be configured.
- The starter supports bounded file sizes and cursor-paginated file metadata. It must not claim a storage quota or performance result without measurement.

## Brand Commitments

- Product name: Nimbryxa AI.
- Use a near-black and charcoal interface with amber as the primary accent, muted green for healthy states, and red for errors and warnings.
- Use condensed uppercase display type, monospaced data labels, fine panel borders, and restrained split-flap details; never use railway-specific copy or symbols.
- Default to the dark control-center theme. Keep an accessible light theme available with the same semantic colors and hierarchy.
- Keep private files and document text under user control; process AI text only through the configured Cloudflare Workers AI binding.

## Evidence on Hand

No client logo, production domain, customer evidence, or service credentials were supplied. Do not invent endorsements, usage metrics, storage quotas, or deployment claims.

## Product Principles

1. Keep file operations usable without AI.
2. Enforce ownership at the API, database, and storage boundaries.
3. Keep document processing explicit and show its current state.
4. Support English and Tamil without promising unavailable system voices.
5. Prefer responsive, accessible, low-resource interactions.

## Accessibility & Inclusion

Support keyboard navigation, visible focus, screen-reader labels, reduced motion, responsive layouts, and readable contrast. Offer buttons for every action that could otherwise depend on dragging or hover.
