import { createClient, type Session } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
const bucket = import.meta.env.VITE_STORAGE_BUCKET ?? "nimbryxa-files";

export const supabase =
  supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        auth: {
          autoRefreshToken: true,
          detectSessionInUrl: true,
          persistSession: true,
        },
      })
    : null;

export const hasSupabaseConfig = Boolean(supabase);

export interface FileRecord {
  id: string;
  name: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  folder_id: string | null;
  category: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  indexed_at: string | null;
  indexing_status?: "pending" | "queued" | "processing" | "completed" | "failed";
  indexing_attempts?: number;
  indexing_pipeline_version?: number;
  is_favorite?: boolean;
  tags?: string[];
  indexing_error?: string | null;
  embedding_model?: string | null;
  summary_short: string | null;
  summary_detailed: string | null;
  summary_language: string | null;
}

export interface FolderRecord {
  id: string;
  name: string;
  color: string;
  parent_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FilePage {
  items: FileRecord[];
  nextCursor: string | null;
}

export interface StorageUsage {
  file_count: number;
  storage_bytes: number;
  storage_limit_bytes: number;
  trash_count?: number;
  folder_count?: number;
  indexed_count?: number;
}

export interface ShareRecord {
  id: string;
  file_id: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  files: { name: string } | null;
  max_downloads: number | null;
  download_count: number;
}

export interface ActivityRecord {
  id: number;
  action: string;
  file_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface SearchResult {
  file_id: string;
  file_name: string;
  content: string;
  page_number: number | null;
  similarity?: number;
}

export type SearchScope = {
  folderId?: string;
  fileId?: string;
  kind?: "documents" | "images" | "videos";
  modifiedAfter?: string;
};

export type SupportLanguage = "en" | "ta";

export class RequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "RequestError";
  }
}

let sessionRefresh: Promise<string | null> | null = null;

async function refreshApiSession(previousToken: string): Promise<string | null> {
  if (!supabase) return null;
  if (!sessionRefresh) {
    const auth = supabase.auth;
    sessionRefresh = (async () => {
      const current = await auth.getSession();
      if (current.data.session?.access_token && current.data.session.access_token !== previousToken) {
        return current.data.session.access_token;
      }
      const { data, error } = await auth.refreshSession();
      if (error && (error.name === "AuthRetryableFetchError" || (error.status ?? 0) >= 500)) {
        throw new RequestError("Could not refresh your session. Please try again.", 502);
      }
      return data.session?.access_token ?? null;
    })().finally(() => { sessionRefresh = null; });
  }
  return sessionRefresh;
}

export async function requestJson<T>(
  path: string,
  token?: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers,
  });
  if (response.status === 401 && token && supabase) {
    const refreshedToken = await refreshApiSession(token);
    if (refreshedToken) {
      headers.set("Authorization", `Bearer ${refreshedToken}`);
      response = await fetch(`${apiBase}${path}`, { ...init, headers });
    }
    if (!refreshedToken || response.status === 401) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      throw new RequestError("Your session has expired. Please sign in again.", 401);
    }
  }
  if (response.status === 204) {
    if (!response.ok) throw new RequestError("The request could not be completed.", response.status);
    return undefined as T;
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: string }
    | T
    | null;
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : `The request failed (${response.status}).`;
    throw new RequestError(message, response.status);
  }
  if (payload === null) throw new RequestError("The server returned an empty response.", response.status);
  return payload as T;
}

export function listFiles(
  token: string,
  options: {
    cursor?: string;
    folderId?: string;
    search?: string;
    trash?: boolean;
    favorites?: boolean;
    tag?: string;
    signal?: AbortSignal;
    limit?: number;
  } = {},
): Promise<FilePage> {
  const params = new URLSearchParams({ limit: String(options.limit ?? 50) });
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.folderId) params.set("folder_id", options.folderId);
  if (options.search) params.set("search", options.search);
  if (options.trash) params.set("trash", "true");
  if (options.favorites) params.set("favorites", "true");
  if (options.tag) params.set("tag", options.tag);
  return requestJson(`/api/files?${params}`, token, { signal: options.signal });
}

export function listFolders(token: string): Promise<{ items: FolderRecord[] }> {
  return requestJson("/api/folders", token);
}

export function getFile(token: string, id: string): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${encodeURIComponent(id)}`, token);
}

export function setFavorite(token: string, id: string, isFavorite: boolean): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${encodeURIComponent(id)}`, token, {
    method: "PATCH", body: JSON.stringify({ is_favorite: isFavorite }),
  });
}

export function setFileTags(token: string, id: string, tags: string[]): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${encodeURIComponent(id)}`, token, {
    method: "PATCH", body: JSON.stringify({ tags }),
  });
}

export function listShares(token: string): Promise<{ items: ShareRecord[] }> {
  return requestJson("/api/share", token);
}

export async function getStorageUsage(token: string): Promise<StorageUsage> {
  const usage = await requestJson<StorageUsage>("/api/storage-usage", token);
  if (
    !usage ||
    !Number.isFinite(usage.file_count) ||
    !Number.isFinite(usage.storage_bytes) ||
    !Number.isFinite(usage.storage_limit_bytes) ||
    usage.storage_limit_bytes <= 0
  ) {
    throw new RequestError("Storage usage returned an invalid response.", 502);
  }
  return usage;
}

export interface AdminOverview {
  total_users: number;
  active_files: number;
  trashed_files: number;
  indexed_files: number;
  active_share_links: number;
  storage_bytes: number;
  services: { worker: "online"; aiConfigured: boolean; rateLimiting: boolean };
}

export function getAdminOverview(token: string): Promise<AdminOverview> {
  return requestJson("/api/admin/overview", token);
}

export async function askSupport(
  message: string,
  language: SupportLanguage,
): Promise<{ answer: string }> {
  const result = await requestJson<{ answer: string }>("/api/support", undefined, {
    method: "POST",
    body: JSON.stringify({ message, language }),
  });
  if (!result || typeof result.answer !== "string" || !result.answer.trim()) {
    throw new RequestError("The support assistant returned an empty answer.", 502);
  }
  return result;
}

export function createFolder(token: string, name: string, parentId: string | null = null): Promise<{ folder: FolderRecord }> {
  return requestJson("/api/folders", token, {
    method: "POST",
    body: JSON.stringify({ name, parent_id: parentId }),
  });
}

export function updateFolder(token: string, id: string, changes: { name: string; parent_id: string | null }): Promise<{ folder: FolderRecord }> {
  return requestJson(`/api/folders/${encodeURIComponent(id)}`, token, {
    method: "PATCH", body: JSON.stringify(changes),
  });
}

export function deleteFolder(token: string, id: string): Promise<void> {
  return requestJson(`/api/folders/${encodeURIComponent(id)}`, token, { method: "DELETE" });
}

export function renameFile(token: string, id: string, name: string): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function moveFile(
  token: string,
  id: string,
  folderId: string | null,
): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify({ folder_id: folderId }),
  });
}

export function setFileCategory(
  token: string,
  id: string,
  category: string,
): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify({ category }),
  });
}

export function trashFile(token: string, id: string): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${id}`, token, { method: "DELETE" });
}

export function purgeFile(token: string, id: string): Promise<{ deleted: boolean }> {
  return requestJson(`/api/files/${id}/purge`, token, { method: "POST" });
}

export function restoreFile(token: string, id: string): Promise<{ file: FileRecord }> {
  return requestJson(`/api/files/${id}/restore`, token, { method: "POST" });
}

export function checkDuplicate(token: string, sha256: string): Promise<{ duplicate: { id: string; name: string } | null }> {
  return requestJson("/api/files/duplicates", token, {
    method: "POST",
    body: JSON.stringify({ sha256 }),
  });
}

export function createFileRecord(
  token: string,
  file: {
    name: string;
    storage_path: string;
    mime_type: string;
    size_bytes: number;
    sha256: string;
    folder_id: string | null;
  },
): Promise<{ file: FileRecord }> {
  return requestJson("/api/files", token, {
    method: "POST",
    body: JSON.stringify(file),
  });
}

type IndexResult = { indexed: number; cached: boolean; queued?: boolean; mode?: "keyword" };

export function indexFile(
  token: string,
  id: string,
  pages: Array<{ text: string; page: number | null }>,
): Promise<IndexResult> {
  return requestJson(`/api/files/${id}/index`, token, {
    method: "POST",
    body: JSON.stringify({ pages }),
  });
}

export function indexMediaFile(
  token: string,
  id: string,
  frames: Array<{ dataUrl: string; seconds?: number }>,
  ocrText = "",
): Promise<IndexResult> {
  return requestJson(`/api/files/${id}/index-media`, token, {
    method: "POST",
    body: JSON.stringify({ frames, ocrText }),
  });
}

export function searchFiles(
  token: string,
  query: string,
  signal?: AbortSignal,
  scope?: SearchScope,
): Promise<{ results: SearchResult[]; semantic: boolean }> {
  return requestJson("/api/search", token, {
    method: "POST",
    body: JSON.stringify({ query, limit: 20, scope }),
    signal,
  });
}

export function summarizeFile(
  token: string,
  fileId: string,
  mode: "short" | "detailed",
  language: "en" | "ta",
): Promise<{ summary: string; cached: boolean; sources: Array<{ page_number: number | null }> }> {
  return requestJson("/api/summaries", token, {
    method: "POST",
    body: JSON.stringify({ file_id: fileId, mode, language }),
  });
}

export type FileStudioAction = "explain" | "translate" | "key-points" | "suggest-name";
export type StudyKind = "flashcards" | "quiz" | "revision-notes" | "practice-questions";
export type StudyMaterial = {
  title: string;
  items: Array<{
    prompt: string;
    answer: string;
    explanation: string;
    page_number: number | null;
  }>;
  sources: Array<{ page_number: number | null }>;
};

export function generateFileStudio(
  token: string,
  fileId: string,
  action: FileStudioAction,
  language: "en" | "ta",
): Promise<{ result: string; sources: Array<{ page_number: number | null }> }> {
  return requestJson(`/api/files/${encodeURIComponent(fileId)}/studio`, token, {
    method: "POST",
    body: JSON.stringify({ action, language }),
  });
}

export function createStudyMaterial(
  token: string,
  fileId: string,
  kind: StudyKind,
  language: "en" | "ta",
): Promise<StudyMaterial> {
  return requestJson(`/api/files/${encodeURIComponent(fileId)}/study`, token, {
    method: "POST",
    body: JSON.stringify({ kind, language }),
  });
}

export function askFiles(
  token: string,
  question: string,
  language: "en" | "ta",
  scope?: SearchScope,
): Promise<{
  answer: string;
  sources: Array<{
    index: number;
    file_id: string;
    file_name: string;
    page_number: number | null;
  }>;
}> {
  return requestJson("/api/chat", token, {
    method: "POST",
    body: JSON.stringify({ question, language, scope }),
  });
}

export function suggestCategory(token: string, fileId: string): Promise<{
  category: string;
  folder_suggestion: string | null;
}> {
  return requestJson(`/api/files/${fileId}/categorize`, token, { method: "POST" });
}

export function createShare(
  token: string,
  fileId: string,
  expiresInDays = 7,
  maxDownloads: number | null = null,
): Promise<{ id: string; token: string; expires_at: string }> {
  return requestJson("/api/share", token, {
    method: "POST",
    body: JSON.stringify({ file_id: fileId, expires_in: expiresInDays * 24 * 60 * 60, max_downloads: maxDownloads }),
  });
}

export function revokeShare(token: string, shareId: string): Promise<{ revoked: boolean }> {
  return requestJson(`/api/share/${shareId}`, token, { method: "DELETE" });
}

export function getPublicShare(token: string): Promise<{
  name: string;
  mime_type: string;
  expires_at: string;
  preview_url: string;
  max_downloads: number | null;
  download_count: number;
}> {
  return requestJson(`/api/share/${encodeURIComponent(token)}`);
}

export async function downloadPublicShare(token: string): Promise<Blob> {
  const response = await fetch(`${apiBase}/api/share/${encodeURIComponent(token)}/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_id: crypto.randomUUID() }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new RequestError(data?.error ?? "The download could not be started.", response.status);
  }
  return response.blob();
}

export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || "file";
}

export async function uploadResumableObject(
  session: Session, file: File, storagePath: string, hash: string,
  onProgress: (progress: number) => void, signal?: AbortSignal,
): Promise<string> {
  if (!supabaseUrl || !supabaseKey) throw new Error("Supabase Storage is not configured.");
  const { Upload } = await import("tus-js-client");
  const endpoint = new URL(supabaseUrl);
  if (/^[a-z0-9-]+\.supabase\.co$/i.test(endpoint.hostname)) {
    endpoint.hostname = endpoint.hostname.replace(".supabase.co", ".storage.supabase.co");
  }
  endpoint.pathname = "/storage/v1/upload/resumable";
  let actualPath = storagePath;
  let upload: InstanceType<typeof Upload>;
  const done = new Promise<void>((resolve, reject) => {
    upload = new Upload(file, {
      endpoint: endpoint.toString(),
      chunkSize: 6 * 1024 * 1024,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      fingerprint: async () => JSON.stringify(["nimbryxa", supabaseUrl, bucket, session.user.id, hash]),
      headers: { apikey: supabaseKey, "x-upsert": "false" },
      metadata: { bucketName: bucket, objectName: storagePath, contentType: file.type || "application/octet-stream", cacheControl: "3600" },
      onBeforeRequest: async request => {
        const current = await supabase?.auth.getSession();
        const accessToken = current?.data.session?.access_token ?? session.access_token;
        request.setHeader("Authorization", `Bearer ${accessToken}`);
      },
      onProgress: (sent, total) => onProgress(total ? Math.round(sent / total * 100) : 0),
      onSuccess: () => { onProgress(100); resolve(); },
      onError: reject,
    });
  });
  const previous = await upload!.findPreviousUploads();
  const resumable = previous.find(item => item.metadata.bucketName === bucket &&
    item.metadata.objectName?.startsWith(`${session.user.id}/`));
  if (resumable) {
    actualPath = resumable.metadata.objectName;
    upload!.resumeFromPreviousUpload(resumable);
  }
  if (signal?.aborted) throw new Error("Upload cancelled.");
  let rejectCancelled: (error: Error) => void = () => {};
  const cancelled = new Promise<never>((_, reject) => { rejectCancelled = reject; });
  const cancel = () => {
    void upload!.abort(false);
    rejectCancelled(new Error("Upload cancelled. Select the same file to resume."));
  };
  signal?.addEventListener("abort", cancel, { once: true });
  upload!.start();
  try {
    await Promise.race([done, cancelled]);
    return actualPath;
  } finally { signal?.removeEventListener("abort", cancel); }
}

export async function uploadStorageObject(
  session: Session,
  file: File,
  storagePath: string,
  onProgress: (progress: number) => void, signal?: AbortSignal,
): Promise<void> {
  if (!supabaseUrl || !supabaseKey) throw new Error("Supabase Storage is not configured.");
  const encodedPath = storagePath.split("/").map(encodeURIComponent).join("/");
  const url = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const cancel = () => xhr.abort();
    if (signal?.aborted) { reject(new Error("Upload cancelled.")); return; }
    signal?.addEventListener("abort", cancel, { once: true });
    xhr.addEventListener("loadend", () => signal?.removeEventListener("abort", cancel), { once: true });
    xhr.open("POST", url);
    xhr.setRequestHeader("apikey", supabaseKey);
    xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
        return;
      }
      const message = (() => {
        try {
          const result = JSON.parse(xhr.responseText) as { message?: string; error?: string };
          return result.message ?? result.error;
        } catch {
          return undefined;
        }
      })();
      if (message && /row-level security policy/i.test(message)) {
        reject(new Error("The upload was blocked by a storage limit or permission. Check Storage overview, and permanently delete files in Trash if space is full."));
        return;
      }
      reject(new Error(message ?? `Storage upload failed (${xhr.status}).`));
    });
    xhr.addEventListener("error", () => reject(new Error("Storage upload failed. Check your connection and retry.")));
    xhr.addEventListener("abort", () => reject(new Error("Storage upload was cancelled.")));
    xhr.send(file);
  });
}

export async function removeStorageObject(storagePath: string): Promise<void> {
  if (!supabase) throw new Error("Supabase Storage is not configured.");
  const { error } = await supabase.storage.from(bucket).remove([storagePath]);
  if (error) throw error;
}

export async function signedFileUrl(file: FileRecord, download = false): Promise<string> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const result = await supabase.storage
    .from(bucket)
    .createSignedUrl(file.storage_path, 300, download ? { download: file.name } : undefined);
  if (result.error) throw new Error(result.error.message);
  return result.data.signedUrl;
}

export function getConfiguredMaxUploadBytes(): number {
  const megabytes = Number(import.meta.env.VITE_MAX_UPLOAD_MB ?? 25);
  return Math.min(100, Math.max(1, Number.isFinite(megabytes) ? megabytes : 25)) * 1024 * 1024;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: index === 0 ? 0 : 1 }).format(value)} ${units[index]}`;
}

export function fileTypeLabel(mimeType: string): string {
  const labels: Record<string, string> = {
    "application/pdf": "PDF", "text/plain": "TEXT", "text/markdown": "MD", "text/csv": "CSV",
    "application/msword": "DOC", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
    "application/vnd.ms-powerpoint": "PPT", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
    "application/vnd.ms-excel": "XLS", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
    "image/jpeg": "JPG", "image/png": "PNG", "image/gif": "GIF", "image/webp": "WEBP",
    "image/bmp": "BMP", "image/avif": "AVIF", "image/tiff": "TIFF",
    "video/mp4": "MP4", "video/webm": "WEBM", "video/quicktime": "MOV", "video/x-m4v": "M4V",
  };
  return labels[mimeType] ?? "FILE";
}

export async function writeActivity(
  session: Session,
  action: string,
  fileId: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from("activity_logs").insert({
    user_id: session.user.id,
    action,
    file_id: fileId,
    details,
  });
  if (error) throw new Error(error.message);
}
