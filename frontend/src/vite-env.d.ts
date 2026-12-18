/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_STORAGE_BUCKET?: string;
  readonly VITE_MAX_UPLOAD_MB?: string;
  readonly VITE_ESPEAK_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
