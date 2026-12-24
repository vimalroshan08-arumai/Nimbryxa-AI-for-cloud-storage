import { FILE_ACCEPT, fileMimeType, isTextFormat } from "../../shared/fileFormats";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  ArrowDown,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Cloud,
  Copy,
  Database,
  Download,
  Ellipsis,
  FileImage,
  FileSearch,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Home,
  LoaderCircle,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Upload,
  X,
  RotateCcw,
  Pencil,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import PublicHome from "./components/PublicHome";
import AssistantDock from "./components/AssistantDock";
import DownloadDialog, { detectDownloadPlatform, type DownloadPlatform } from "./components/DownloadDialog";
import "./workspace-additions.css";
import {
  checkDuplicate,
  createFileRecord,
  createFolder,
  deleteFolder,
  updateFolder,
  createShare,
  fileTypeLabel,
  formatBytes,
  getConfiguredMaxUploadBytes,
  getAdminOverview,
  getFile,
  getStorageUsage,
  hasSupabaseConfig,
  indexFile,
  indexMediaFile,
  listFiles,
  listFolders,
  listShares,
  moveFile,
  renameFile,
  removeStorageObject,
  revokeShare,
  restoreFile,
  purgeFile,
  safeFileName,
  setFileCategory,
  setFavorite,
  setFileTags,
  signedFileUrl,
  suggestCategory,
  summarizeFile,
  supabase,
  trashFile,
  uploadStorageObject,
  writeActivity,
  getPublicShare,
  downloadPublicShare,
  type FileRecord,
  type FolderRecord,
  type ShareRecord,
  type StorageUsage,
  type AdminOverview,
} from "./lib/api";

const AIWorkspace = lazy(() => import("./components/AIWorkspace"));
const ActivityHistory = lazy(() => import("./components/ActivityHistory"));
const FilePreview = lazy(() => import("./components/FilePreview"));
const SpeechControls = lazy(() => import("./components/SpeechControls"));

type PageId = "dashboard" | "files" | "favorites" | "recent" | "shared" | "search" | "chat" | "trash" | "activity" | "settings" | "admin";
type DialogMode = "rename" | "move" | "share" | "folder" | null;
type Toast = { id: number; tone: "success" | "error" | "info"; message: string };
type UploadItem = { id: string; name: string; progress: number; status: "uploading" | "done" | "error"; message?: string };

const navigation: Array<{ label: string; items: Array<{ id: PageId; label: string; icon: typeof Home }> }> = [
  {
    label: "Workspace",
    items: [
      { id: "dashboard", label: "Home", icon: Home },
      { id: "files", label: "My files", icon: Folder },
      { id: "favorites", label: "Favorites", icon: Star },
      { id: "recent", label: "Recent", icon: Clock3 },
      { id: "activity", label: "Activity", icon: Activity },
      { id: "shared", label: "Shared links", icon: Share2 },
    ],
  },
  {
    label: "AI tools",
    items: [
      { id: "search", label: "AI Search", icon: FileSearch },
      { id: "chat", label: "Ask My Files", icon: MessageSquareText },
    ],
  },
  {
    label: "Archive",
    items: [{ id: "trash", label: "Trash", icon: Trash2 }],
  },
];

const pageCopy: Record<PageId, { title: string; description: string }> = {
  dashboard: { title: "Your files", description: "Folders and recent files, all in one place." },
  files: { title: "My files", description: "Browse and organize your private files." },
  favorites: { title: "Favorites", description: "Your starred files, ready to open." },
  recent: { title: "Recent", description: "Pick up where you left off." },
  activity: { title: "Activity", description: "Review recent changes in your workspace." },
  shared: { title: "Shared links", description: "Manage links you have created and revoke access at any time." },
  search: { title: "AI Search", description: "Find documents by name or meaning." },
  chat: { title: "Ask My Files", description: "Ask questions about your indexed documents." },
  trash: { title: "Trash", description: "Restore files or remove them permanently." },
  settings: { title: "Settings", description: "Manage your account and appearance." },
  admin: { title: "Admin overview", description: "Private, high-level service and usage totals." },
};

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function authRateLimitSeconds(error: unknown) {
  if (typeof error !== "object" || error === null) return null;
  const status = "status" in error && typeof error.status === "number" ? error.status : null;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  const message = messageOf(error, "");
  if (status !== 429 && !/rate.?limit/i.test(code) && !/rate.?limit|too many requests/i.test(message)) return null;
  const retryAfter = message.match(/(?:after|in)\s+(\d+)\s*seconds?/i);
  return Math.max(1, retryAfter ? Number(retryAfter[1]) : 60);
}

function authErrorMessage(error: unknown) {
  const message = messageOf(error, "Authentication failed. Please try again.");
  const name = error instanceof Error ? error.name : "";
  const cooldown = authRateLimitSeconds(error);
  if (cooldown) return `Too many authentication requests. Please try again in ${cooldown} seconds.`;
  if (name === "AuthRetryableFetchError" || /network|failed to fetch|fetch failed/i.test(message)) {
    return "Network error. Check your connection and try again.";
  }
  if (/already registered|already exists/i.test(message)) {
    return "If an account exists for this email, check your inbox or sign in.";
  }
  if (/invalid login credentials|invalid credentials/i.test(message)) {
    return "Email or password is incorrect.";
  }
  if (/email not confirmed/i.test(message)) {
    return "Please verify your email before signing in. Check your inbox or resend the verification email.";
  }
  if (/password.*(weak|short|at least|required|characters)|weak password/i.test(message)) {
    return "Password does not meet the Supabase Auth password requirements.";
  }
  return message;
}

function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function makeHash(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isIndexable(file: FileRecord | File) {
  const mimeType = "type" in file ? file.type : file.mime_type;
  return mimeType === "application/pdf" || isTextFormat(mimeType)
    || mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    || mimeType.startsWith("image/") || mimeType.startsWith("video/");
}

function isMedia(file: FileRecord | File) {
  const mimeType = "type" in file ? file.type : file.mime_type;
  return mimeType.startsWith("image/") || mimeType.startsWith("video/");
}

function fileIcon(file: FileRecord) {
  if (file.mime_type.startsWith("image/")) return <FileImage size={18} aria-hidden="true" />;
  if (file.mime_type === "application/pdf") return <FileText size={18} aria-hidden="true" />;
  return <FileText size={18} aria-hidden="true" />;
}

function LoadingMark({ label }: { label: string }) {
  return (
    <div className="page-loading" role="status">
      <LoaderCircle className="spin" size={20} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

function DialogFrame({ title, onClose, children, className = "" }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const initialFocus = panel?.querySelector<HTMLElement>(
      '[autofocus], .dialog-content input, .dialog-content select, .dialog-content button',
    ) ?? panel?.querySelector<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (initialFocus ?? panel)?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, []);

  return (
    <div
      className="dialog-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`dialog-panel ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={panelRef}
      >
        <header className="dialog-panel__header">
          <h2>{title}</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close dialog">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function AuthScreen({
  recovery,
  initialMode,
  returnAssistantOnAuth,
  verificationNotice,
  verificationError,
  verificationEmail: initialVerificationEmail,
  onRecoveryComplete,
  onSignupStart,
  onSignupFinish,
}: {
  recovery: boolean;
  initialMode: "login" | "register";
  returnAssistantOnAuth: boolean;
  verificationNotice: string;
  verificationError: string;
  verificationEmail: string;
  onRecoveryComplete: () => void;
  onSignupStart: () => void;
  onSignupFinish: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register" | "reset" | "verify">(recovery ? "reset" : initialMode);
  const [email, setEmail] = useState(initialVerificationEmail);
  const [verificationEmail, setVerificationEmail] = useState(initialVerificationEmail);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState(verificationError);
  const [notice, setNotice] = useState(verificationNotice);
  const submitInProgress = useRef(false);
  const resendInProgress = useRef(false);
  const googleSignInInProgress = useRef(false);
  const emailRedirectTo = `${window.location.origin}/auth/callback${returnAssistantOnAuth ? "?assistant=1" : ""}`;

  useEffect(() => {
    if (recovery) setMode("reset");
  }, [recovery]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  async function resendVerificationEmail() {
    if (!supabase || resendInProgress.current) return;
    if (resendCooldown > 0) {
      setNotice("We have already sent you a verification email. Please check your inbox.");
      return;
    }

    resendInProgress.current = true;
    setResending(true);
    setError("");
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: verificationEmail,
        options: { emailRedirectTo },
      });
      if (resendError) throw resendError;
      setResendCooldown(60);
      setNotice("Verification email sent. Check your inbox.");
    } catch (reason) {
      const cooldown = authRateLimitSeconds(reason);
      if (cooldown) setResendCooldown(cooldown);
      setError(authErrorMessage(reason));
    } finally {
      resendInProgress.current = false;
      setResending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    if (submitInProgress.current) return;
    submitInProgress.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    let signupStarted = false;
    try {
      if (mode === "reset" && recovery) {
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) throw updateError;
        onRecoveryComplete();
        setNotice("Password updated. You can now sign in with your new password.");
        setMode("login");
        setPassword("");
      } else if (mode === "reset") {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        });
        if (resetError) throw resetError;
        setNotice("If an account exists for that email, a reset link is on its way.");
      } else if (mode === "register") {
        onSignupStart();
        signupStarted = true;
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          await supabase.auth.signOut({ scope: "local" });
          setError("Email verification is not enabled. Turn on Confirm Email in Supabase Auth before creating accounts.");
          return;
        }
        setVerificationEmail(email);
        setPassword("");
        setMode("verify");
        setResendCooldown(60);
        setNotice("Check your email to verify your account.");
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) {
          if (/email not confirmed/i.test(messageOf(signInError, ""))) {
            setVerificationEmail(email);
            setPassword("");
            setMode("verify");
            setResendCooldown(0);
            setNotice("Please verify your email before signing in. Check your inbox.");
            return;
          }
          throw signInError;
        }
      }
    } catch (reason) {
      if (mode === "register" && /already registered|already exists/i.test(messageOf(reason, ""))) {
        setVerificationEmail(email);
        setPassword("");
        setMode("verify");
        setResendCooldown(60);
        setNotice("Check your email to verify your account.");
        return;
      }
      setError(authErrorMessage(reason));
    } finally {
      if (signupStarted) onSignupFinish();
      submitInProgress.current = false;
      setBusy(false);
    }
  }

  async function continueWithGoogle() {
    if (!supabase || googleSignInInProgress.current || busy) return;
    googleSignInInProgress.current = true;
    setGoogleBusy(true);
    setError("");
    setNotice("");
    try {
      const redirectTo = new URL("/", window.location.origin);
      if (returnAssistantOnAuth) redirectTo.searchParams.set("assistant", "1");
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectTo.toString(),
          queryParams: { prompt: "select_account" },
        },
      });
      if (oauthError) throw oauthError;
    } catch (reason) {
      setError(authErrorMessage(reason));
      googleSignInInProgress.current = false;
      setGoogleBusy(false);
    }
  }

  const verificationView = mode === "verify";

  return (
    <main className="auth-page">
      <section className="auth-story">
        <a className="brand brand--auth" href="/" aria-label="Nimbryxa AI home">
          <img className="brand-logo" src="/brand/logo-horizontal-dark.svg" alt="Nimbryxa AI" />
        </a>
        <div className="auth-story__copy">
          <h1>Your documents.<br /><span>Your intelligence.</span></h1>
          <p>Private cloud storage with AI search and document tools that work in your language.</p>
        </div>
        <div className="auth-story__foot">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>Your files stay private. AI is optional and owner-configured.</span>
        </div>
      </section>
      <section className="auth-form-wrap">
        <div className="auth-form">
          <h2>{verificationView ? "Check your email" : mode === "register" ? "Create your account" : mode === "reset" ? "Reset your password" : "Welcome back"}</h2>
          <p>{verificationView ? "One more step to secure your account." : mode === "register" ? "Start with a secure personal workspace." : mode === "reset" ? "Choose a new password for your account." : "Sign in to continue to your files."}</p>
          {verificationView ? (
            <div className="auth-verification">
              <p className="inline-notice inline-notice--success" role="status">{notice || "Check your email to verify your account."}</p>
              <p className="auth-verification__email">{verificationEmail}</p>
              <p className="muted-copy">We have already sent you a verification email. Please check your inbox.</p>
              {error && <p className="inline-notice inline-notice--error" role="alert">{error}</p>}
              <button
                className="button button--primary button--wide"
                type="button"
                onClick={() => void resendVerificationEmail()}
                disabled={resending || resendCooldown > 0}
              >
                {resending && <LoaderCircle className="spin" size={16} />}
                {resendCooldown > 0 ? `Resend verification email (${resendCooldown}s)` : "Resend verification email"}
              </button>
            </div>
          ) : (
            <>
            {mode === "login" && !recovery && (
              <>
                <button
                  className="button button--google button--wide"
                  type="button"
                  onClick={() => void continueWithGoogle()}
                  disabled={googleBusy || busy}
                  aria-label="Continue with Google"
                >
                  {googleBusy ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : (
                    <svg className="button--google__icon" viewBox="0 0 18 18" aria-hidden="true">
                      <path fill="#4285F4" d="M17.64 9.2c0-.57-.05-1.12-.15-1.65H9v3.12h4.84a4.14 4.14 0 0 1-1.8 2.72v2.27h2.92c1.71-1.57 2.68-3.88 2.68-6.46Z" />
                      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.16l-2.92-2.27c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.34A9 9 0 0 0 9 18Z" />
                      <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.69 9c0-.6.1-1.18.28-1.72V4.94H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.06l3.01-2.34Z" />
                      <path fill="#EA4335" d="M9 3.57c1.32 0 2.5.45 3.43 1.35l2.57-2.57A8.6 8.6 0 0 0 9 0a9 9 0 0 0-8.04 4.94l3.01 2.34C4.68 5.15 6.66 3.57 9 3.57Z" />
                    </svg>
                  )}
                  <span>{googleBusy ? "Connecting to Google…" : "Continue with Google"}</span>
                </button>
                <div className="auth-form__divider" aria-hidden="true"><span>or continue with email</span></div>
              </>
            )}
            <form onSubmit={(event) => void submit(event)}>
              {mode !== "reset" || !recovery ? (
                <label className="form-field">
                  <span>Email address</span>
                  <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
                </label>
              ) : null}
              {mode !== "reset" || recovery ? (
                <label className="form-field">
                  <span>{recovery ? "New password" : "Password"}</span>
                  <input
                    type="password"
                    autoComplete={recovery || mode === "register" ? "new-password" : "current-password"}
                    minLength={8}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <small>Use at least 8 characters.</small>
                </label>
              ) : null}
              {error && <p className="inline-notice inline-notice--error" role="alert">{error}</p>}
              {notice && <p className="inline-notice inline-notice--success" role="status">{notice}</p>}
              <button className="button button--primary button--wide" type="submit" disabled={busy || googleBusy}>
                {busy && <LoaderCircle className="spin" size={16} />}
                {mode === "register" ? "Create account" : mode === "reset" ? recovery ? "Update password" : "Send reset link" : "Sign in"}
              </button>
            </form>
            </>
          )}
          {!recovery && (
            <div className="auth-form__links">
              {mode === "login" ? (
                <>
                  <button type="button" onClick={() => { setMode("reset"); setError(""); setNotice(""); }}>Forgot password?</button>
                  <span>New here? <button type="button" onClick={() => { setMode("register"); setError(""); setNotice(""); }}>Create an account</button></span>
                </>
              ) : (
                <button type="button" onClick={() => { setMode("login"); setEmail(verificationView ? verificationEmail : email); setError(""); setNotice(""); }}>Back to sign in</button>
              )}
            </div>
          )}
        </div>
        <p className="auth-legal">By continuing, you agree to use this workspace responsibly. Your files are private by default.</p>
      </section>
    </main>
  );
}

function SetupScreen() {
  return (
    <main className="setup-page">
      <div className="setup-card">
        <div className="brand">
          <><img className="brand-logo brand-logo--dark" src="/brand/logo-horizontal-dark.svg" alt="Nimbryxa AI" /><img className="brand-logo brand-logo--light" src="/brand/logo-horizontal-light.svg" alt="Nimbryxa AI" /></>
        </div>
        <h1>Connect your private workspace.</h1>
        <p>Authentication and private file storage need Supabase project settings before the dashboard can open.</p>
        <ol>
          <li>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> to <code>frontend/.env.local</code>.</li>
          <li>Set the matching Worker URL and private Storage bucket name.</li>
          <li>Restart the Vite dev server and reload this page.</li>
        </ol>
        <p className="muted-copy">No service-role key belongs in frontend environment variables.</p>
      </div>
    </main>
  );
}

function NewMenu({ onUpload, onCreateFolder, className = "" }: {
  onUpload: () => void;
  onCreateFolder: () => void;
  className?: string;
}) {
  return (
    <details className={`new-menu ${className}`}>
      <summary className="button button--primary" title="Create or upload files">
        <Plus size={16} aria-hidden="true" />
        <span>New</span>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="new-menu__items">
        <button type="button" onClick={(event) => {
          event.currentTarget.closest("details")?.removeAttribute("open");
          onUpload();
        }}>
          <Upload size={15} aria-hidden="true" /> Upload files
        </button>
        <button type="button" onClick={(event) => {
          event.currentTarget.closest("details")?.removeAttribute("open");
          onCreateFolder();
        }}>
          <FolderPlus size={15} aria-hidden="true" /> Create folder
        </button>
      </div>
    </details>
  );
}

function Sidebar({ page, setPage, open, onClose, collapsed, onToggleCollapsed, filesAssistantMinimized, onRestoreFilesAssistant, theme, toggleTheme, usage, trashCount, userEmail, isAdmin, onSignOut, onDownload, onUpload, onCreateFolder, onStorageOverview }: {
  page: PageId;
  setPage: (page: PageId) => void;
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  filesAssistantMinimized: boolean;
  onRestoreFilesAssistant: () => void;
  theme: "dark" | "light";
  toggleTheme: () => void;
  usage: StorageUsage | null;
  trashCount: number | null;
  userEmail: string;
  isAdmin: boolean;
  onSignOut: () => void;
  onDownload: () => void;
  onUpload: () => void;
  onCreateFolder: () => void;
  onStorageOverview: () => void;
}) {
  const initials = userEmail.slice(0, 1).toUpperCase() || "U";
  const sidebarRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const sidebar = sidebarRef.current;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusable = () => sidebar?.querySelectorAll<HTMLElement>(focusableSelector) ?? [];
    (focusable()[0] ?? sidebar)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !sidebar) return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        sidebar.focus();
        return;
      }
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
    };
  }, [open]);

  return (
    <>
      {open && <button className="sidebar-backdrop" type="button" aria-label="Close navigation" onClick={onClose} />}
      <aside
        id="primary-navigation"
        ref={sidebarRef}
        className={`sidebar ${open ? "sidebar--open" : ""} ${collapsed ? "sidebar--collapsed" : ""}`}
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label="Main navigation"
        tabIndex={open ? -1 : undefined}
      >
        <div className="sidebar__top">
          <a className="brand" href="/" aria-label="Nimbryxa AI overview" onClick={(event) => { event.preventDefault(); setPage("dashboard"); onClose(); }}>
            <img className="brand-logo brand-logo--dark" src="/brand/logo-wordmark-dark.svg" alt="Nimbryxa AI" />
            <img className="brand-logo brand-logo--light" src="/brand/logo-wordmark-light.svg" alt="Nimbryxa AI" />
            <img className="brand-logo-icon brand-logo-icon--dark" src="/brand/logo-icon-dark.svg" alt="" aria-hidden="true" />
            <img className="brand-logo-icon brand-logo-icon--light" src="/brand/logo-icon-light.svg" alt="" aria-hidden="true" />
          </a>
          <div className="sidebar__controls">
            <button className="icon-button sidebar__collapse" type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-controls="primary-navigation" aria-expanded={!collapsed} onClick={onToggleCollapsed}>
              {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
            </button>
            <button className="icon-button sidebar__close" type="button" aria-label="Close navigation" onClick={onClose}>
              <PanelLeftClose size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        <NewMenu
          className="sidebar__new"
          onUpload={onUpload}
          onCreateFolder={onCreateFolder}
        />
        <nav className="sidebar__nav">
          {navigation.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-group__label">{group.label}</p>
              {group.items.map(({ id, label, icon: Icon }) => (
                <button
                  className={`nav-link ${page === id ? "nav-link--active" : ""}`}
                  type="button"
                  key={id}
                  aria-label={collapsed ? label : undefined}
                  title={collapsed ? label : undefined}
                  aria-current={page === id ? "page" : undefined}
                  onClick={() => { setPage(id); onClose(); }}
                >
                  <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>{label}</span>
                  {id === "trash" && trashCount !== null && trashCount > 0 && <span className="nav-link__hint">{trashCount}</span>}
                </button>
              ))}
            </div>
          ))}
          {isAdmin && (
            <div className="nav-group">
              <p className="nav-group__label">Administration</p>
              <button className={`nav-link ${page === "admin" ? "nav-link--active" : ""}`} type="button" aria-label={collapsed ? "Admin overview" : undefined} title={collapsed ? "Admin overview" : undefined} aria-current={page === "admin" ? "page" : undefined} onClick={() => { setPage("admin"); onClose(); }}>
                <ShieldCheck size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>Admin overview</span>
              </button>
            </div>
          )}
        </nav>
        <div className="sidebar__bottom">
          {filesAssistantMinimized && (
            <button className="sidebar-assistant-restore" type="button" data-assistant-restore aria-label="Open Ask My Files assistant" onClick={onRestoreFilesAssistant}>
              <Sparkles size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>Ask My Files</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )}
          <button
            className="sidebar-storage"
            type="button"
            onClick={onStorageOverview}
            aria-label="Open storage overview"
            title={collapsed ? `Storage overview: ${usage ? `${formatBytes(usage.storage_bytes)} of ${formatBytes(usage.storage_limit_bytes)} used` : "usage unavailable"}` : undefined}
          >
            <span className="sidebar-storage__label"><HardDrive size={15} aria-hidden="true" /><span>Storage</span></span>
            <strong>{usage ? `${formatBytes(usage.storage_bytes)} of ${formatBytes(usage.storage_limit_bytes)}` : "—"}</strong>
            {usage ? (
              <span className="sidebar-storage__meter" aria-hidden="true">
                <span style={{ width: `${Math.min(100, usage.storage_bytes / usage.storage_limit_bytes * 100)}%` }} />
              </span>
            ) : null}
            <span>{usage ? "Storage overview" : "Usage unavailable"}</span>
          </button>
          <button className="nav-link" type="button" aria-label={collapsed ? `Switch to ${theme === "dark" ? "light" : "dark"} theme` : undefined} title={collapsed ? `Switch to ${theme === "dark" ? "light" : "dark"} theme` : undefined} onClick={toggleTheme}>
            {theme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            <span>Switch to {theme === "dark" ? "light" : "dark"} theme</span>
          </button>
          <button className={`nav-link ${page === "settings" ? "nav-link--active" : ""}`} type="button" aria-label={collapsed ? "Settings" : undefined} title={collapsed ? "Settings" : undefined} aria-current={page === "settings" ? "page" : undefined} onClick={() => { setPage("settings"); onClose(); }}>
            <Settings size={17} aria-hidden="true" /><span>Settings</span>
          </button>
          <details className="sidebar-profile">
            <summary className="sidebar-account" aria-label="Open profile menu">
              <span className="account-avatar" aria-hidden="true">{initials}</span>
              <span className="sidebar-account__email" title={userEmail}>{userEmail}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <div className="sidebar-profile__menu">
              <button type="button" onClick={() => { onDownload(); onClose(); }}>
                <Download size={15} aria-hidden="true" /><span>Download Nimbryxa AI</span>
              </button>
              <button type="button" onClick={() => { setPage("settings"); onClose(); }}>
                <Settings size={15} aria-hidden="true" /><span>Settings</span>
              </button>
              <button type="button" onClick={onSignOut}>
                <LogOut size={15} aria-hidden="true" /><span>Sign out</span>
              </button>
            </div>
          </details>
        </div>
      </aside>
    </>
  );
}

function FileTable({ files, onPreview, onInspect, onRename, onMove, onShare, onTrash, onRestore, onPurge, onDownload, onFavorite, selectedIds, onSelect, onUpload, onCreateFolder, emptyTitle, emptyMessage, viewMode = "list" }: {
  files: FileRecord[];
  onPreview: (file: FileRecord) => void;
  onInspect: (file: FileRecord) => void;
  onRename: (file: FileRecord) => void;
  onMove: (file: FileRecord) => void;
  onShare: (file: FileRecord) => void;
  onTrash: (file: FileRecord) => void;
  onRestore: (file: FileRecord) => void;
  onPurge: (file: FileRecord) => void;
  onDownload: (file: FileRecord) => void;
  onFavorite: (file: FileRecord) => void;
  selectedIds?: Set<string>;
  onSelect?: (id: string) => void;
  onUpload?: () => void;
  onCreateFolder?: () => void;
  emptyTitle?: string;
  emptyMessage?: string;
  viewMode?: "list" | "grid";
}) {
  if (!files.length) {
    return (
      <div className="empty-state file-empty">
        <FolderOpen size={28} aria-hidden="true" />
        <h3>{emptyTitle ?? "No files here yet"}</h3>
        <p>{emptyMessage ?? "Files in this view will appear here."}</p>
        {(onUpload || onCreateFolder) && (
          <div className="empty-state__actions">
            {onUpload && <button className="button button--primary" type="button" onClick={onUpload}><Upload size={15} aria-hidden="true" /> Upload files</button>}
            {onCreateFolder && <button className="button button--secondary" type="button" onClick={onCreateFolder}><FolderPlus size={15} aria-hidden="true" /> Create folder</button>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`file-list file-list--${viewMode}`}>
      {viewMode === "list" && (
        <div className="file-list__head">
          <span>Name</span><span>Type</span><span>Size</span><span>Modified</span><span className="sr-only">Actions</span>
        </div>
      )}
      {files.map((file) => (
        <article className={`file-row ${viewMode === "grid" ? "file-row--card" : ""}`} data-type={fileTypeLabel(file.mime_type)} key={file.id}>
          <div className="file-row__name">
            {onSelect && <input type="checkbox" aria-label={`Select ${file.name}`} checked={selectedIds?.has(file.id) ?? false} onChange={() => onSelect(file.id)} />}
            <button className="file-type-icon" type="button" onClick={() => onPreview(file)} aria-label={`Preview ${file.name}`}>
              {fileIcon(file)}
            </button>
            <button className="file-name-button" type="button" onClick={() => onPreview(file)} title={file.name}>
              <strong>{file.name}</strong>
              <span>{file.category || file.folder_id ? file.category || "In a folder" : "Unfiled"}</span>
            </button>
          </div>
          <span className="file-row__type">{fileTypeLabel(file.mime_type)}</span>
          <span className="file-row__size">{formatBytes(file.size_bytes)}</span>
          <span className="file-row__date">{displayDate(file.updated_at)}</span>
          <details className="file-actions">
            <summary aria-label={`Actions for ${file.name}`}><Ellipsis size={18} aria-hidden="true" /></summary>
            <div className="file-actions__menu">
              <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onPreview(file); }}>Preview</button>
              <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onDownload(file); }}><Download size={14} /> Download</button>
              <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onInspect(file); }}>File details & AI</button>
              {file.deleted_at ? (
                <>
                  <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onRestore(file); }}><RotateCcw size={14} /> Restore</button>
                  <button type="button" className="file-actions__danger" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onPurge(file); }}><Trash2 size={14} /> Delete permanently</button>
                </>
              ) : (
                <>
                  <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onFavorite(file); }}><Star size={14} fill={file.is_favorite ? "currentColor" : "none"} /> {file.is_favorite ? "Remove from favorites" : "Add to favorites"}</button>
                  <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onRename(file); }}><Pencil size={14} /> Rename</button>
                  <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onMove(file); }}><FolderPlus size={14} /> Move to folder</button>
                  <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onShare(file); }}><Share2 size={14} /> Create share link</button>
                  <button type="button" className="file-actions__danger" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onTrash(file); }}><Trash2 size={14} /> Move to trash</button>
                </>
              )}
            </div>
          </details>
        </article>
      ))}
    </div>
  );
}

function FolderGrid({ folders, selectedId, onSelect, onManage }: {
  folders: FolderRecord[];
  selectedId: string;
  onSelect: (folder: FolderRecord) => void;
  onManage?: (folder: FolderRecord) => void;
}) {
  if (!folders.length) return null;
  return (
    <div className="folder-grid" aria-label="Folders">
      {folders.map((folder) => {
        const selected = selectedId === folder.id;
        return (
          <div className="folder-card-wrap" key={folder.id}>
          <button
            className={`folder-card ${selected ? "folder-card--selected" : ""}`}
            type="button"
            aria-pressed={selected}
            aria-label={`${selected ? "Clear filter for" : "Open"} folder ${folder.name}`}
            onClick={() => onSelect(folder)}
          >
            <Folder size={18} aria-hidden="true" />
            <span className="folder-card__name">{folder.name}</span>
            {selected ? <span className="folder-card__current">Current</span> : <ChevronRight size={15} aria-hidden="true" />}
          </button>
          {onManage && <button className="icon-button" type="button" aria-label={`Manage folder ${folder.name}`} onClick={() => onManage(folder)}><Pencil size={15} /></button>}
          </div>
        );
      })}
    </div>
  );
}

function folderIsInside(id: string, ancestor: string, folders: FolderRecord[]): boolean {
  const seen = new Set<string>();
  let current: string | null | undefined = id;
  while (current && !seen.has(current)) {
    if (current === ancestor) return true;
    seen.add(current);
    current = folders.find((folder) => folder.id === current)?.parent_id;
  }
  return false;
}

function UploadQueue({ uploads }: { uploads: UploadItem[] }) {
  if (!uploads.length) return null;
  return (
    <div className="upload-queue" aria-live="polite">
      {uploads.slice(0, 3).map((item) => (
        <div className="upload-queue__item" key={item.id}>
          <div className="upload-queue__line">
            <span>{item.name}</span>
            {item.status === "uploading" ? <span>{item.progress}%</span> : item.status === "done" ? <Check size={14} /> : <AlertCircle size={14} />}
          </div>
          {item.status === "uploading" && <div className="upload-progress"><span style={{ width: `${item.progress}%` }} /></div>}
          {item.message && <small>{item.message}</small>}
        </div>
      ))}
    </div>
  );
}

function AccountWorkspace({ session, initialAssistantOpen = false }: {
  session: Session;
  initialAssistantOpen?: boolean;
}) {
  const [page, setPage] = useState<PageId>("dashboard");
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      return localStorage.getItem("nimbryxa-theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem("nimbryxa-sidebar-collapsed") === "true"; } catch { return false; }
  });
  const [filesAssistantMinimized, setFilesAssistantMinimized] = useState(false);
  const [activeAssistant, setActiveAssistant] = useState<"files" | "support" | null>(() => initialAssistantOpen ? "files" : null);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [shares, setShares] = useState<ShareRecord[]>([]);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [storageOverviewOpen, setStorageOverviewOpen] = useState(false);
  const [adminOverview, setAdminOverview] = useState<AdminOverview | null>(null);
  const [adminAccess, setAdminAccess] = useState<"unknown" | "owner" | "mfa-required" | "none">("unknown");
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState("");
  const [adminMfaCode, setAdminMfaCode] = useState("");
  const [adminMfaError, setAdminMfaError] = useState("");
  const [adminMfaBusy, setAdminMfaBusy] = useState(false);
  const [mfaSetup, setMfaSetup] = useState<{ factorId: string; secret: string; qrCode: string } | null>(null);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [mfaSetupCode, setMfaSetupCode] = useState("");
  const [mfaSetupError, setMfaSetupError] = useState("");
  const [mfaSetupBusy, setMfaSetupBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [fileTags, setFileTagsInput] = useState("");
  const [tagsBusy, setTagsBusy] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [sortMode, setSortMode] = useState<"updated" | "name" | "size">("updated");
  const [dialog, setDialog] = useState<DialogMode>(null);
  const [dialogFile, setDialogFile] = useState<FileRecord | null>(null);
  const [formValue, setFormValue] = useState("");
  const [moveFolderId, setMoveFolderId] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [shareResult, setShareResult] = useState<{ id: string; url: string; expires_at: string } | null>(null);
  const [shareExpiryDays, setShareExpiryDays] = useState(7);
  const [shareLimit, setShareLimit] = useState("unlimited");
  const [customLimit, setCustomLimit] = useState("3");
  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null);
  const [previewPage, setPreviewPage] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkFolder, setBulkFolder] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [editingFolder, setEditingFolder] = useState<FolderRecord | null>(null);
  const [folderName, setFolderName] = useState("");
  const [folderParent, setFolderParent] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [inspectedFile, setInspectedFile] = useState<FileRecord | null>(null);
  const [summary, setSummary] = useState("");
  const [summaryMode, setSummaryMode] = useState<"short" | "detailed">("short");
  const [summaryLanguage, setSummaryLanguage] = useState<"en" | "ta">("en");
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [categorySuggestion, setCategorySuggestion] = useState<{ category: string; folder: string | null } | null>(null);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [indexBusy, setIndexBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloadPlatform, setDownloadPlatform] = useState<DownloadPlatform>(detectDownloadPlatform);
  const uploadInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const token = session.access_token;

  const isTrash = page === "trash";
  const isFavorites = page === "favorites";
  const folderTrail = useMemo(() => {
    const trail: FolderRecord[] = [];
    let id: string | null | undefined = folderFilter;
    while (id && !trail.some((folder) => folder.id === id)) {
      const folder = folders.find((item) => item.id === id);
      if (!folder) break;
      trail.unshift(folder);
      id = folder.parent_id;
    }
    return trail;
  }, [folderFilter, folders]);
  useEffect(() => { setSelectedIds(new Set()); setBulkFolder(""); }, [page, folderFilter, debouncedQuery, tagFilter]);
  useEffect(() => { if (page !== "files") { setTagFilter(""); setTagDraft(""); } }, [page]);
  useEffect(() => { if (page !== "files" && page !== "dashboard") setFolderFilter(""); }, [page]);

  function openDownloads(platform: DownloadPlatform = detectDownloadPlatform()) {
    setDownloadPlatform(platform);
    setDownloadsOpen(true);
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) notify("error", `Sign out failed: ${error.message}`);
  }

  const notify = useCallback((tone: Toast["tone"], message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, tone, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5500);
  }, []);

  // Backfill existing documents while the signed-in workspace is open.
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        let cursor: string | undefined;
        let indexed = 0;
        let failed = 0;
        do {
          const page = await listFiles(token, { cursor, limit: 50, signal: controller.signal });
          for (const file of page.items) {
            if (controller.signal.aborted) return;
            if (!isIndexable(file) || ["queued", "processing", "failed"].includes(file.indexing_status ?? "") || (file.indexed_at && (file.indexing_pipeline_version ?? 1) >= 2 && file.embedding_model && file.embedding_model !== "local:lexical-v1" && file.embedding_model !== "legacy:untracked")) continue;
            if (indexed === 0 && failed === 0) notify("info", "Preparing documents for search in the background.");
            try {
              const url = await signedFileUrl(file);
              const response = await fetch(url, { signal: controller.signal });
              if (!response.ok) throw new Error("Could not download the document.");
              const blob = await response.blob();
              const localFile = new File([blob], file.name, { type: file.mime_type });
              let queued = false;
              if (isMedia(localFile)) {
                const { prepareMediaIndex } = await import("./lib/mediaIndex");
                const { frames, text } = await prepareMediaIndex(localFile);
                if (controller.signal.aborted) continue;
                queued = Boolean((await indexMediaFile(token, file.id, frames, text)).queued);
              } else {
                const { extractDocumentPages } = await import("./lib/documentText");
                const pages = await extractDocumentPages(localFile);
                if (!pages.length || controller.signal.aborted) continue;
                queued = Boolean((await indexFile(token, file.id, pages)).queued);
              }
              indexed += 1;
              if (!controller.signal.aborted) {
                setFiles((current) => current.map((item) => item.id === file.id
                  ? { ...item, ...(queued ? { indexing_status: "queued" as const } : { indexed_at: new Date().toISOString() }) } : item));
              }
            } catch (error) {
              if (!controller.signal.aborted) {
                failed += 1;
                console.warn("Background document indexing failed", error);
              }
            }
          }
          cursor = page.nextCursor ?? undefined;
        } while (cursor && !controller.signal.aborted);
        if (!controller.signal.aborted && (indexed || failed)) {
          notify(failed ? "info" : "success", `Search preparation submitted. ${indexed} files, ${failed} failed.`);
        }
      })().catch((error: unknown) => {
        if (!controller.signal.aborted) console.warn("Background indexing could not list files", error);
      });
    }, 1500);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [token, notify]);
  const refreshFiles = useCallback(async () => {
    const result = await listFiles(token, {
      trash: isTrash,
      favorites: isFavorites,
      tag: tagFilter || undefined,
      folderId: folderFilter || undefined,
      search: debouncedQuery || undefined,
    });
    setFiles(result.items);
    setCursor(result.nextCursor);
    setListError("");
    return result;
  }, [debouncedQuery, folderFilter, isTrash, isFavorites, tagFilter, token]);

  const hasProcessingFiles = files.some((file) => file.indexing_status === "queued" || file.indexing_status === "processing");
  useEffect(() => {
    if (!hasProcessingFiles) return;
    const timer = window.setInterval(() => {
      void refreshFiles().then((result) => {
        setInspectedFile((current) => current ? result.items.find((file) => file.id === current.id) ?? current : null);
      }).catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [hasProcessingFiles, refreshFiles]);

  const refreshOverview = useCallback(async () => {
    if (!supabase) return;
    const [folderResult, shareResult, usageResult] = await Promise.allSettled([
      listFolders(token),
      listShares(token),
      getStorageUsage(token),
    ]);
    if (folderResult.status === "fulfilled") setFolders(folderResult.value.items);
    else notify("error", `Folders could not be loaded: ${messageOf(folderResult.reason, "request failed")}`);
    if (shareResult.status === "fulfilled") {
      setShares(shareResult.value.items);
    } else {
      notify("error", `Shared links could not be loaded: ${messageOf(shareResult.reason, "request failed")}`);
    }
    if (usageResult.status === "fulfilled") setUsage(usageResult.value);
    else setUsage(null);
  }, [notify, token]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("nimbryxa-theme", theme);
    } catch {
      // Theme persistence is optional in private browsing.
    }
  }, [theme]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [query]);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setListError("");
    void listFiles(token, {
      trash: isTrash,
      favorites: isFavorites,
      tag: tagFilter || undefined,
      folderId: folderFilter || undefined,
      search: debouncedQuery || undefined,
      signal: controller.signal,
    })
      .then((result) => {
        if (!active) return;
        setFiles(result.items);
        setCursor(result.nextCursor);
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        setListError(messageOf(error, "Files could not be loaded."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [debouncedQuery, folderFilter, isTrash, isFavorites, tagFilter, token]);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  const loadAdminOverview = useCallback(async () => {
    setAdminLoading(true);
    setAdminError("");
    try {
      const result = await getAdminOverview(token);
      setAdminOverview(result);
      setAdminAccess("owner");
    } catch (error) {
      setAdminOverview(null);
      if (typeof error === "object" && error !== null && "status" in error && error.status === 403) {
        if (/MFA verification is required/i.test(messageOf(error, ""))) setAdminAccess("mfa-required");
        else setAdminAccess("none");
      } else {
        setAdminAccess("unknown");
        setAdminError(messageOf(error, "Admin overview could not be loaded."));
      }
    } finally {
      setAdminLoading(false);
    }
  }, [token]);

  useEffect(() => { void loadAdminOverview(); }, [loadAdminOverview]);

  useEffect(() => {
    if (page !== "settings" || !supabase) return;
    let active = true;
    void supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (active) setMfaEnabled(!error && data.totp.some((factor) => factor.status === "verified"));
    }).catch(() => { if (active) setMfaEnabled(false); });
    return () => { active = false; };
  }, [page, session.user.id]);

  async function beginMfaSetup() {
    if (!supabase) return;
    setMfaSetupBusy(true);
    setMfaSetupError("");
    try {
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Nimbryxa AI" });
      if (error) throw error;
      setMfaSetup({ factorId: data.id, secret: data.totp.secret, qrCode: data.totp.qr_code });
    } catch (error) {
      setMfaSetupError(messageOf(error, "Could not start authenticator setup."));
    } finally {
      setMfaSetupBusy(false);
    }
  }

  async function verifyMfaSetup() {
    if (!supabase || !mfaSetup) return;
    setMfaSetupBusy(true);
    setMfaSetupError("");
    try {
      const challenge = await supabase.auth.mfa.challenge({ factorId: mfaSetup.factorId });
      if (challenge.error) throw challenge.error;
      const verified = await supabase.auth.mfa.verify({
        factorId: mfaSetup.factorId,
        challengeId: challenge.data.id,
        code: mfaSetupCode.replace(/\s/g, ""),
      });
      if (verified.error) throw verified.error;
      setMfaSetup(null);
      setMfaEnabled(true);
      setMfaSetupCode("");
      notify("success", "Authenticator verified. Admin access now requires a fresh MFA check.");
      const freshToken = (await supabase.auth.getSession()).data.session?.access_token;
      if (freshToken) {
        try {
          const result = await getAdminOverview(freshToken);
          setAdminOverview(result);
          setAdminAccess("owner");
        } catch (error) {
          setAdminOverview(null);
          if (typeof error === "object" && error !== null && "status" in error && error.status === 403) setAdminAccess("none");
        }
      }
    } catch (error) {
      setMfaSetupError(messageOf(error, "The authenticator code could not be verified."));
    } finally {
      setMfaSetupBusy(false);
    }
  }

  async function verifyAdminMfa() {
    if (!supabase) return;
    setAdminMfaBusy(true);
    setAdminMfaError("");
    try {
      const factors = await supabase.auth.mfa.listFactors();
      if (factors.error) throw factors.error;
      const factor = factors.data.totp.find((item) => item.status === "verified");
      if (!factor) {
        setAdminMfaError("Set up your authenticator in Settings first.");
        return;
      }
      const challenge = await supabase.auth.mfa.challenge({ factorId: factor.id });
      if (challenge.error) throw challenge.error;
      const verified = await supabase.auth.mfa.verify({
        factorId: factor.id,
        challengeId: challenge.data.id,
        code: adminMfaCode.replace(/\s/g, ""),
      });
      if (verified.error) throw verified.error;
      setAdminMfaCode("");
      const freshToken = (await supabase.auth.getSession()).data.session?.access_token;
      if (!freshToken) throw new Error("Your verified session could not be refreshed. Sign in again.");
      const result = await getAdminOverview(freshToken);
      setAdminOverview(result);
      setAdminAccess("owner");
    } catch (error) {
      setAdminMfaError(messageOf(error, "The authenticator code could not be verified."));
    } finally {
      setAdminMfaBusy(false);
    }
  }

  const sortedFiles = useMemo(() => {
    const copy = [...files];
    if (page === "recent" || sortMode === "updated") {
      return copy.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
    }
    if (sortMode === "name") return copy.sort((a, b) => a.name.localeCompare(b.name));
    return copy.sort((a, b) => b.size_bytes - a.size_bytes);
  }, [files, page, sortMode]);

  const pageFiles = page === "dashboard" ? sortedFiles.slice(0, 6) : sortedFiles;

  async function writeLog(action: string, fileId: string | null, details: Record<string, unknown> = {}) {
    try {
      await writeActivity(session, action, fileId, details);
    } catch (error) {
      notify("info", `Change saved, but activity could not be recorded: ${messageOf(error, "request failed")}`);
    }
  }

  async function runBulk(action: "favorite" | "move" | "trash" | "restore" | "purge") {
    if (bulkBusy || !selectedIds.size || (action === "move" && !bulkFolder)) return;
    if (action === "purge" && !window.confirm("Permanently delete the selected files? This cannot be undone.")) return;
    if (action === "trash" && !window.confirm("Move the selected files to Trash?")) return;
    const selected = files.filter((file) => selectedIds.has(file.id));
    const failed = new Set<string>();
    setBulkBusy(true);
    try {
      for (const file of selected) {
        try {
          if (action === "favorite") await setFavorite(token, file.id, true);
          if (action === "move") await moveFile(token, file.id, bulkFolder === "root" ? null : bulkFolder);
          if (action === "trash") await trashFile(token, file.id);
          if (action === "restore") await restoreFile(token, file.id);
          if (action === "purge") await purgeFile(token, file.id);
          if (action !== "favorite") await writeLog(action === "purge" ? "permanent_delete" : action, file.id);
        } catch {
          failed.add(file.id);
        }
      }
      setSelectedIds(failed);
      await refreshFiles();
      await refreshOverview();
      notify(failed.size ? "info" : "success", `${selected.length - failed.size} completed, ${failed.size} failed.`);
    } catch (error) {
      notify("error", messageOf(error, "The file list could not be refreshed."));
    } finally {
      setBulkBusy(false);
    }
  }

  async function loadMore() {
    if (!cursor || moreLoading) return;
    setMoreLoading(true);
    try {
      const result = await listFiles(token, {
        cursor,
        trash: isTrash,
        favorites: isFavorites,
        tag: tagFilter || undefined,
        folderId: folderFilter || undefined,
        search: debouncedQuery || undefined,
      });
      setFiles((current) => [...current, ...result.items]);
      setCursor(result.nextCursor);
    } catch (error) {
      notify("error", `More files could not be loaded: ${messageOf(error, "request failed")}`);
    } finally {
      setMoreLoading(false);
    }
  }

  function openDialog(mode: Exclude<DialogMode, null>, file: FileRecord | null = null) {
    setDialog(mode);
    setDialogFile(file);
    setFormValue(file?.name ?? "");
    setMoveFolderId(file?.folder_id ?? "");
    setShareExpiryDays(7);
    setShareLimit("unlimited");
    setCustomLimit("3");
    setShareResult(null);
  }

  function closeDialog() {
    setDialog(null);
    setDialogFile(null);
    setShareResult(null);
  }

  async function submitDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDialogBusy(true);
    try {
      if (dialog === "folder") {
        await createFolder(token, formValue.trim(), folderFilter || null);
        notify("success", `Folder “${formValue.trim()}” created.`);
        await refreshOverview();
      } else if (dialog === "rename" && dialogFile) {
        await renameFile(token, dialogFile.id, formValue.trim());
        notify("success", "File renamed.");
        await writeLog("rename", dialogFile.id, { name: formValue.trim() });
        await refreshFiles();
      } else if (dialog === "move" && dialogFile) {
        await moveFile(token, dialogFile.id, moveFolderId || null);
        notify("success", "File moved.");
        await writeLog("move", dialogFile.id, { folder_id: moveFolderId || null });
        await refreshFiles();
      }
      if (dialog !== "share") closeDialog();
    } catch (error) {
      notify("error", messageOf(error, "That change could not be saved."));
    } finally {
      setDialogBusy(false);
    }
  }

  function manageFolder(folder: FolderRecord) {
    setEditingFolder(folder);
    setFolderName(folder.name);
    setFolderParent(folder.parent_id ?? "");
  }

  async function saveFolder(remove = false) {
    if (!editingFolder || folderBusy || (!remove && !folderName.trim())) return;
    if (remove && !window.confirm("Delete this empty folder?")) return;
    setFolderBusy(true);
    try {
      if (remove) {
        await deleteFolder(token, editingFolder.id);
        if (folderFilter === editingFolder.id) setFolderFilter(editingFolder.parent_id ?? "");
      } else {
        await updateFolder(token, editingFolder.id, { name: folderName.trim(), parent_id: folderParent || null });
      }
      setEditingFolder(null);
      await refreshOverview();
      notify("success", remove ? "Folder deleted." : "Folder updated.");
    } catch (error) {
      notify("error", messageOf(error, "Folder could not be updated. Only empty folders can be deleted."));
    } finally {
      setFolderBusy(false);
    }
  }

  async function createShareLink() {
    if (!dialogFile) return;
    const limit = shareLimit === "unlimited" ? null : Number(shareLimit === "custom" ? customLimit : shareLimit);
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 1_000_000)) {
      notify("error", "Enter a whole-number download limit between 1 and 1,000,000.");
      return;
    }
    setDialogBusy(true);
    try {
      const result = await createShare(token, dialogFile.id, shareExpiryDays, limit);
      const url = new URL(`/share/${encodeURIComponent(result.token)}`, window.location.origin).toString();
      setShareResult({ id: result.id, url, expires_at: result.expires_at });
      await writeLog("share", dialogFile.id, { expires_at: result.expires_at });
      await refreshOverview();
    } catch (error) {
      notify("error", messageOf(error, "A share link could not be created."));
    } finally {
      setDialogBusy(false);
    }
  }

  async function handleFileAction(action: "rename" | "move" | "trash" | "restore" | "purge" | "share" | "preview" | "inspect", file: FileRecord) {
    if (action === "rename" || action === "move" || action === "share") {
      openDialog(action, file);
      return;
    }
    if (action === "preview") {
      setPreviewPage(null);
      setPreviewFile(file);
      return;
    }
    if (action === "inspect") {
      setInspectedFile(file);
      setFileTagsInput((file.tags ?? []).join(", "));
      setSummary(file.summary_short ?? "");
      setSummaryMode("short");
      setSummaryError("");
      setCategorySuggestion(null);
      return;
    }
    if (action === "purge") {
      if (!window.confirm(`Permanently delete “${file.name}”? This cannot be undone.`)) return;
      try {
        await purgeFile(token, file.id);
        notify("success", "File permanently deleted.");
        await writeLog("permanent_delete", file.id);
        await refreshFiles();
        await refreshOverview();
      } catch (error) {
        notify("error", messageOf(error, "The file could not be permanently deleted."));
      }
      return;
    }
    if (action === "trash") {
      if (!window.confirm(`Move “${file.name}” to Trash? You can restore it later.`)) return;
      try {
        await trashFile(token, file.id);
        notify("success", "File moved to Trash.");
        await writeLog("trash", file.id);
        await refreshFiles();
        await refreshOverview();
      } catch (error) {
        notify("error", messageOf(error, "The file could not be moved to Trash."));
      }
    } else {
      try {
        await restoreFile(token, file.id);
        notify("success", "File restored.");
        await writeLog("restore", file.id);
        await refreshFiles();
        await refreshOverview();
      } catch (error) {
        notify("error", messageOf(error, "The file could not be restored."));
      }
    }
  }

  async function openSource(id: string, pageNumber: number | null) {
    try {
      const { file } = await getFile(token, id);
      setPreviewPage(pageNumber);
      setPreviewFile(file);
    } catch (error) {
      notify("error", messageOf(error, "This source file is no longer available."));
    }
  }

  async function saveTags() {
    if (!inspectedFile || tagsBusy) return;
    setTagsBusy(true);
    try {
      const tags = fileTags.split(",").map((tag) => tag.trim()).filter(Boolean);
      const { file } = await setFileTags(token, inspectedFile.id, tags);
      setInspectedFile(file);
      setFileTagsInput((file.tags ?? []).join(", "));
      setFiles((current) => current.map((item) => item.id === file.id ? file : item));
      notify("success", "Tags saved.");
    } catch (error) {
      notify("error", messageOf(error, "Tags could not be saved."));
    } finally {
      setTagsBusy(false);
    }
  }

  async function downloadFile(file: FileRecord) {
    try {
      const url = await signedFileUrl(file, true);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file.name;
      anchor.rel = "noreferrer";
      anchor.click();
    } catch (error) {
      notify("error", messageOf(error, "A private download link could not be created."));
    }
  }

  async function generateSummary(mode: "short" | "detailed") {
    if (!inspectedFile) return;
    setSummaryBusy(true);
    setSummaryError("");
    setSummaryMode(mode);
    try {
      const result = await summarizeFile(token, inspectedFile.id, mode, summaryLanguage);
      setSummary(result.summary);
      setInspectedFile((current) => current ? {
        ...current,
        ...(mode === "short" ? { summary_short: result.summary } : { summary_detailed: result.summary }),
      } : current);
    } catch (error) {
      setSummaryError(messageOf(error, "Summary generation is unavailable."));
    } finally {
      setSummaryBusy(false);
    }
  }

  async function generateCategory() {
    if (!inspectedFile) return;
    setCategoryBusy(true);
    try {
      const result = await suggestCategory(token, inspectedFile.id);
      setCategorySuggestion({ category: result.category, folder: result.folder_suggestion });
    } catch (error) {
      notify("error", messageOf(error, "Category suggestions are unavailable."));
    } finally {
      setCategoryBusy(false);
    }
  }

  async function acceptCategory() {
    if (!inspectedFile || !categorySuggestion) return;
    try {
      const result = await setFileCategory(token, inspectedFile.id, categorySuggestion.category);
      setInspectedFile(result.file);
      setFiles((current) => current.map((file) => file.id === result.file.id ? result.file : file));
      notify("success", `Category set to ${categorySuggestion.category}.`);
      setCategorySuggestion(null);
    } catch (error) {
      notify("error", messageOf(error, "The category could not be saved."));
    }
  }

  async function indexDocument(file: FileRecord) {
    setIndexBusy(true);
    try {
      const url = await signedFileUrl(file);
      const response = await fetch(url);
      if (!response.ok) throw new Error("The private file could not be downloaded for indexing.");
      const blob = await response.blob();
      const localFile = new File([blob], file.name, { type: file.mime_type });
      let result: { indexed: number; cached: boolean; queued?: boolean; mode?: "keyword" };
      if (isMedia(file)) {
        const { prepareMediaIndex } = await import("./lib/mediaIndex");
        const { frames, text } = await prepareMediaIndex(localFile);
        result = await indexMediaFile(token, file.id, frames, text);
      } else {
        const { extractDocumentPages } = await import("./lib/documentText");
        const pages = await extractDocumentPages(localFile);
        if (!pages.length) {
          throw new Error(file.mime_type === "application/pdf"
            ? "No selectable PDF text was found. Scanned PDFs need OCR before indexing."
            : "This document contains no text to index.");
        }
        result = await indexFile(token, file.id, pages);
      }
      notify("success", result.queued ? "Indexing queued." : result.cached ? "This file is already indexed for this version." : result.mode === "keyword" ? "File content indexed for keyword search." : "File content indexed for AI search.");
      const refreshed = await refreshFiles();
      const updatedFile = refreshed.items.find((item) => item.id === file.id);
      if (updatedFile) setInspectedFile(updatedFile);
    } catch (error) {
      notify("error", messageOf(error, "Document indexing failed."));
    } finally {
      setIndexBusy(false);
    }
  }

  async function handleUploads(fileList: FileList | null) {
    if (!fileList?.length) return;
    const candidates = Array.from(fileList);
    let storageBytes = usage?.storage_bytes;
    for (const file of candidates) {
      const id = crypto.randomUUID();
      const updateUpload = (patch: Partial<UploadItem>) => {
        setUploads((current) => {
          const exists = current.some((item) => item.id === id);
          if (!exists) return [...current, { id, name: file.name, progress: 0, status: "uploading", ...patch }];
          return current.map((item) => item.id === id ? { ...item, ...patch } : item);
        });
      };
      if (file.size > getConfiguredMaxUploadBytes()) {
        updateUpload({ status: "error", message: `Exceeds ${formatBytes(getConfiguredMaxUploadBytes())} upload limit.` });
        notify("error", `${file.name} exceeds the configured upload limit.`);
        continue;
      }
      if (usage && storageBytes !== undefined && file.size > usage.storage_limit_bytes - storageBytes) {
        updateUpload({ status: "error", message: "Not enough storage space. Permanently delete files in Trash to free space." });
        notify("error", `${file.name} exceeds the remaining storage space. Permanently delete files in Trash to free space.`);
        continue;
      }
      const mimeType = fileMimeType(file.name, file.type);
      if (!mimeType) {
        updateUpload({ status: "error", message: "Unsupported file type." });
        notify("error", `${file.name} is not a supported file type.`);
        continue;
      }
      const uploadFile = file.type === mimeType ? file : new File([file], file.name, { type: mimeType });
      try {
        updateUpload({ status: "uploading" });
        const sha256 = makeHash(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
        const duplicate = await checkDuplicate(token, sha256);
        if (duplicate.duplicate && !window.confirm(
          `“${file.name}” matches the existing file “${duplicate.duplicate.name}”. Store another copy anyway?`,
        )) {
          updateUpload({ status: "error", message: "Skipped: duplicate file." });
          continue;
        }
        const storagePath = `${session.user.id}/${crypto.randomUUID()}/${safeFileName(file.name)}`;
        let objectStored = false;
        try {
          await uploadStorageObject(session, uploadFile, storagePath, (progress) => updateUpload({ progress, status: "uploading" }));
          objectStored = true;
          const created = await createFileRecord(token, {
            name: file.name,
            storage_path: storagePath,
            mime_type: mimeType,
            size_bytes: file.size,
            sha256,
            folder_id: folderFilter || null,
          });
          updateUpload({ progress: 100, status: "done", message: "Stored securely." });
          await writeLog("upload", created.file.id, { name: file.name, size_bytes: file.size });
          if (storageBytes !== undefined) {
            storageBytes += file.size;
            setUsage((current) => current ? { ...current, storage_bytes: current.storage_bytes + file.size, file_count: current.file_count + 1 } : current);
          }
          if (isIndexable(uploadFile)) {
            try {
              let result: { indexed: number; cached: boolean; queued?: boolean; mode?: "keyword" } | undefined;
              if (isMedia(uploadFile)) {
                const { prepareMediaIndex } = await import("./lib/mediaIndex");
                const { frames, text } = await prepareMediaIndex(uploadFile);
                result = await indexMediaFile(token, created.file.id, frames, text);
              } else {
                const { extractDocumentPages } = await import("./lib/documentText");
                const pages = await extractDocumentPages(uploadFile);
                if (pages.length) result = await indexFile(token, created.file.id, pages);
              }
              if (result) {
                updateUpload({ message: result.queued ? "Stored securely. AI indexing queued." : result.mode === "keyword" ? "Stored and indexed for keyword search." : "Stored and indexed for AI." });
              } else {
                updateUpload({ message: "Stored. No selectable text found; scanned PDFs need OCR." });
              }
            } catch (error) {
              updateUpload({ message: `Stored. AI indexing failed: ${messageOf(error, "unavailable")}` });
            }
          }
        } catch (error) {
          if (objectStored) {
            await removeStorageObject(storagePath).catch(() => undefined);
          }
          throw error;
        }
      } catch (error) {
        updateUpload({ status: "error", message: messageOf(error, "Upload failed.") });
        notify("error", `${file.name}: ${messageOf(error, "upload failed")}`);
      }
    }
    try {
      await refreshFiles();
      await refreshOverview();
    } catch (error) {
      notify("error", `Upload finished, but the file list could not refresh: ${messageOf(error, "request failed")}`);
    }
  }

  async function revokeLink(share: ShareRecord) {
    if (!window.confirm(`Revoke the shared link for “${share.files?.name ?? "this file"}”?`)) return;
    try {
      await revokeShare(token, share.id);
      notify("success", "Share link revoked.");
      await refreshOverview();
    } catch (error) {
      notify("error", messageOf(error, "The share link could not be revoked."));
    }
  }

  async function copyShareLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      notify("success", "Share link copied.");
    } catch {
      notify("error", "Could not copy the link. Select and copy it manually.");
    }
  }

  function hasFiles(event: DragEvent<HTMLDivElement>) {
    return Array.from(event.dataTransfer.types).includes("Files");
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setIsDraggingFiles(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDraggingFiles(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setIsDraggingFiles(false);
    void handleUploads(event.dataTransfer.files);
  }

  const fileActions = {
    onFavorite: (file: FileRecord) => {
      void setFavorite(token, file.id, !file.is_favorite).then(({ file: updated }) => {
        setFiles((current) => isFavorites && !updated.is_favorite
          ? current.filter((item) => item.id !== updated.id)
          : current.map((item) => item.id === updated.id ? updated : item));
        notify("success", updated.is_favorite ? "Added to favorites." : "Removed from favorites.");
      }).catch((error: unknown) => notify("error", messageOf(error, "Favorite could not be saved.")));
    },
    onPreview: (file: FileRecord) => void handleFileAction("preview", file),
    onInspect: (file: FileRecord) => void handleFileAction("inspect", file),
    onRename: (file: FileRecord) => void handleFileAction("rename", file),
    onMove: (file: FileRecord) => void handleFileAction("move", file),
    onShare: (file: FileRecord) => void handleFileAction("share", file),
    onTrash: (file: FileRecord) => void handleFileAction("trash", file),
    onRestore: (file: FileRecord) => void handleFileAction("restore", file),
    onPurge: (file: FileRecord) => void handleFileAction("purge", file),
    onDownload: (file: FileRecord) => void downloadFile(file),
  };

  const titleCopy = pageCopy[page];

  return (
    <div
      className={`app-shell ${sidebarCollapsed ? "app-shell--sidebar-collapsed" : ""}`}
      onDragEnter={handleDragEnter}
      onDragOver={(event) => { if (hasFiles(event)) event.preventDefault(); }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Sidebar
        page={page}
        setPage={setPage}
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((current) => {
          const next = !current;
          try { localStorage.setItem("nimbryxa-sidebar-collapsed", String(next)); } catch { /* Sidebar preference is optional. */ }
          return next;
        })}
        filesAssistantMinimized={filesAssistantMinimized}
        onRestoreFilesAssistant={() => { setFilesAssistantMinimized(false); setActiveAssistant("files"); setMobileNavOpen(false); }}
        theme={theme}
        toggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")}
        usage={usage}
        trashCount={usage?.trash_count ?? null}
        userEmail={session.user.email ?? "Account"}
        isAdmin={adminOverview !== null || adminAccess === "mfa-required"}
        onSignOut={() => void signOut()}
        onDownload={() => openDownloads()}
        onUpload={() => {
          setMobileNavOpen(false);
          uploadInput.current?.click();
        }}
        onCreateFolder={() => {
          setMobileNavOpen(false);
          openDialog("folder");
        }}
        onStorageOverview={() => {
          setMobileNavOpen(false);
          setStorageOverviewOpen(true);
        }}
      />
      <div className="workspace">
        <header className="topbar">
          <button className="icon-button topbar__menu" type="button" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation" aria-controls="primary-navigation" aria-expanded={mobileNavOpen}>
            <Menu size={19} aria-hidden="true" />
          </button>
          <form
            className="global-search"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              setPage("files");
            }}
          >
            <Search size={17} aria-hidden="true" />
            <label htmlFor="global-file-search" className="sr-only">Search file names</label>
            <input
              ref={searchInput}
              id="global-file-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => setPage((current) => current === "dashboard" ? "files" : current)}
              placeholder="Search files by name…"
              autoComplete="off"
            />
            <button
              className="global-search__semantic"
              type="button"
              aria-label="Search document content with AI"
              title="Search document content with AI"
              onClick={() => setPage("search")}
            >
              <FileSearch size={16} aria-hidden="true" />
            </button>
            <kbd>Ctrl K</kbd>
          </form>
          <div className="topbar__actions">
            <button className="button button--primary topbar__upload" type="button" aria-label="Upload files" onClick={() => uploadInput.current?.click()}>
              <Upload size={16} aria-hidden="true" /><span>Upload</span>
            </button>
            <input
              ref={uploadInput}
              className="sr-only"
              type="file"
              multiple
              accept={FILE_ACCEPT}
              onChange={(event) => {
                void handleUploads(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
            />
          </div>
        </header>

        <main className="main-content" id="main-content" tabIndex={-1}>
          <div className="page-heading">
            <div>
              <h1>{titleCopy.title}</h1>
              <p>{titleCopy.description}</p>
            </div>
            <div className="page-heading__actions">
              {page === "files" && (
                <button className="button button--secondary" type="button" onClick={() => openDialog("folder")}>
                  <FolderPlus size={16} aria-hidden="true" /> Create folder
                </button>
              )}
            </div>
          </div>

          <UploadQueue uploads={uploads.filter((item) => item.status === "uploading" || item.status === "error")} />

          {page === "dashboard" && folders.length > 0 && (
            <section className="folder-section">
              <div className="section-heading">
                <div><h2>Folders</h2><p>{folderFilter ? "Choose a folder or clear the current filter." : "Your folders, ready when you need them."}</p></div>
                {page === "dashboard" && (
                  <button className="text-button" type="button" onClick={() => setPage("files")}>Browse all <ChevronRight size={15} aria-hidden="true" /></button>
                )}
              </div>
              <FolderGrid
                folders={folders.filter((folder) => !folder.parent_id)}
                selectedId={folderFilter}
                onManage={manageFolder}
                onSelect={(folder) => {
                  setFolderFilter(folder.id);
                  setQuery("");
                  setPage("files");
                }}
              />
            </section>
          )}

          {page === "dashboard" && (
            <section className="section-block recent-files">
              <div className="section-heading">
                <div><h2>Recently updated</h2><p>Your latest files, sorted by modified date.</p></div>
                <div className="recent-files__actions">
                  <div className="view-switch" role="group" aria-label="File layout">
                    <button type="button" aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}>List</button>
                    <button type="button" aria-pressed={viewMode === "grid"} onClick={() => setViewMode("grid")}>Grid</button>
                  </div>
                  <button className="text-button" type="button" onClick={() => setPage("files")}>View all <ChevronRight size={15} aria-hidden="true" /></button>
                </div>
              </div>
              {loading ? <LoadingMark label="Loading your files…" /> : listError ? (
                <div className="inline-notice inline-notice--error" role="alert">{listError} <button type="button" onClick={() => void refreshFiles()}>Retry</button></div>
              ) : (
                <FileTable
                  files={pageFiles}
                  {...fileActions}
                  viewMode={viewMode}
                  emptyTitle="Your workspace is ready"
                  emptyMessage="Upload a file to find, organize, and understand it here."
                  onUpload={() => uploadInput.current?.click()}
                  onCreateFolder={() => openDialog("folder")}
                />
              )}
            </section>
          )}

          {(page === "files" || page === "favorites" || page === "recent" || page === "trash") && (
            <section className="file-browser section-block">
              {page === "files" && folders.length > 0 && (
                <div className="file-browser__folders">
                  <div className="section-heading">
                    <div><h2>Folders</h2><p>Choose a folder to filter your files.</p></div>
                  </div>
                  <nav className="folder-breadcrumbs" aria-label="Folder path">
                    <button type="button" className="text-button" onClick={() => setFolderFilter("")}>All files</button>
                    {folderTrail.map((folder) => <span key={folder.id}><ChevronRight size={14} aria-hidden="true" />
                      <button type="button" className="text-button" onClick={() => setFolderFilter(folder.id)}>{folder.name}</button>
                    </span>)}
                  </nav>
                  <FolderGrid
                    folders={folders.filter((folder) => (folder.parent_id ?? "") === folderFilter)}
                    selectedId={folderFilter}
                    onManage={manageFolder}
                    onSelect={(folder) => {
                      setFolderFilter(folder.id);
                      setQuery("");
                    }}
                  />
                </div>
              )}
              <div className="file-toolbar">
                <div className="file-toolbar__filters">
                  {page === "files" && (
                    <label className="select-control">
                      <span className="sr-only">Filter by folder</span>
                      <Folder size={15} aria-hidden="true" />
                      <select value={folderFilter} onChange={(event) => setFolderFilter(event.target.value)}>
                        <option value="">All folders</option>
                        {folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.name}</option>)}
                      </select>
                      <ChevronDown size={14} aria-hidden="true" />
                    </label>
                  )}
                  {page === "trash" && <span className="muted-copy">Deleted files remain restorable until permanently removed.</span>}
                  {page === "files" && <form className="select-control" onSubmit={(event) => { event.preventDefault(); setTagFilter(tagDraft.trim().toLowerCase()); }}>
                    <input aria-label="Filter by tag" placeholder="Filter by tag" maxLength={40} value={tagDraft} onChange={(event) => setTagDraft(event.target.value)} />
                    <button type="submit">Apply</button>
                    {tagFilter && <button type="button" onClick={() => { setTagFilter(""); setTagDraft(""); }}>Clear</button>}
                  </form>}
                  {page !== "trash" && (
                    <label className="select-control">
                      <span className="sr-only">Sort files</span>
                      <ArrowDown size={15} aria-hidden="true" />
                      <select value={sortMode} onChange={(event) => setSortMode(event.target.value as typeof sortMode)}>
                        <option value="updated">Recently updated</option><option value="name">Name</option><option value="size">Largest</option>
                      </select>
                      <ChevronDown size={14} aria-hidden="true" />
                    </label>
                  )}
                </div>
                <div className="view-switch" role="group" aria-label="File layout">
                  <button type="button" aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}>List</button>
                  <button type="button" aria-pressed={viewMode === "grid"} onClick={() => setViewMode("grid")}>Grid</button>
                </div>
              </div>
              {files.length > 0 && (
                <div className="file-toolbar" aria-label="Bulk file actions">
                  <label><input type="checkbox" checked={files.every((file) => selectedIds.has(file.id))} disabled={bulkBusy}
                    onChange={(event) => setSelectedIds(event.target.checked ? new Set(files.map((file) => file.id)) : new Set())} /> Select visible</label>
                  {selectedIds.size > 0 && <>
                    <span>{selectedIds.size} selected</span>
                    {isTrash ? <>
                      <button className="button button--secondary" type="button" disabled={bulkBusy} onClick={() => void runBulk("restore")}>Restore</button>
                      <button className="button button--secondary" type="button" disabled={bulkBusy} onClick={() => void runBulk("purge")}>Delete permanently</button>
                    </> : <>
                      <button className="button button--secondary" type="button" disabled={bulkBusy} onClick={() => void runBulk("favorite")}>Favorite</button>
                      <select aria-label="Bulk move destination" value={bulkFolder} disabled={bulkBusy} onChange={(event) => setBulkFolder(event.target.value)}>
                        <option value="">Choose folder</option><option value="root">Root</option>
                        {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                      </select>
                      <button className="button button--secondary" type="button" disabled={bulkBusy || !bulkFolder} onClick={() => void runBulk("move")}>Move</button>
                      <button className="button button--secondary" type="button" disabled={bulkBusy} onClick={() => void runBulk("trash")}>Move to trash</button>
                    </>}
                    <button type="button" disabled={bulkBusy} onClick={() => setSelectedIds(new Set())}>Clear</button>
                  </>}
                </div>
              )}
              {loading ? <LoadingMark label="Loading files…" /> : listError ? (
                <div className="inline-notice inline-notice--error" role="alert">{listError}<button type="button" onClick={() => void refreshFiles()}>Retry</button></div>
              ) : (
                <FileTable
                  files={sortedFiles}
                  {...fileActions}
                  selectedIds={selectedIds}
                  onSelect={(id) => setSelectedIds((current) => {
                    const next = new Set(current);
                    if (next.has(id)) next.delete(id); else next.add(id);
                    return next;
                  })}
                  viewMode={viewMode}
                  emptyTitle={page === "trash" ? "Trash is empty" : page === "favorites" ? "No favorites yet" : page === "recent" ? "No recent files" : "No files yet"}
                  emptyMessage={page === "trash" ? "Files you move to trash will be available to restore here." : page === "favorites" ? "Add files to favorites from their actions menu." : "Upload a file to see it in this view."}
                  onUpload={page === "trash" || page === "favorites" ? undefined : () => uploadInput.current?.click()}
                  onCreateFolder={page === "files" ? () => openDialog("folder") : undefined}
                />
              )}
              {cursor && !loading && (
                <button className="button button--secondary load-more" type="button" onClick={() => void loadMore()} disabled={moreLoading}>
                  {moreLoading && <LoaderCircle className="spin" size={16} />} Load more
                </button>
              )}
            </section>
          )}

          {page === "shared" && (
            <section className="section-block">
              <div className="section-heading"><div><h2>Share links</h2><p>Anyone with a link can download only the shared file.</p></div></div>
              {shares.length ? (
                <div className="share-list">
                  {shares.map((share) => {
                    const expired = Date.parse(share.expires_at) <= Date.now();
                    const limited = share.max_downloads !== null && share.download_count >= share.max_downloads;
                    const active = !share.revoked_at && !expired && !limited;
                    return (
                      <article className="share-row" key={share.id}>
                        <span className="share-row__icon"><Share2 size={18} /></span>
                        <span className="share-row__name"><strong>{share.files?.name ?? "Unavailable file"}</strong><small>Created {displayDate(share.created_at)} · Expires {displayDate(share.expires_at)}</small><small>{share.download_count} downloads · {share.max_downloads === null ? "Unlimited" : `Maximum ${share.max_downloads}`}</small></span>
                        <span className={`status-chip ${active ? "status-chip--ok" : "status-chip--muted"}`}>{active ? "ACTIVE" : share.revoked_at ? "REVOKED" : expired ? "EXPIRED" : "LIMIT REACHED"}</span>
                        {!share.revoked_at && <button className="button button--danger-quiet" type="button" onClick={() => void revokeLink(share)}>Revoke</button>}
                      </article>
                    );
                  })}
                </div>
              ) : <div className="empty-state"><Share2 size={24} /><h3>No shared links</h3><p>Create a read-only link from any file’s action menu.</p></div>}
            </section>
          )}

          {page === "activity" && <Suspense fallback={<LoadingMark label="Loading activity…" />}><ActivityHistory userId={session.user.id} /></Suspense>}
          {(page === "search" || page === "chat") && (
            <Suspense fallback={<LoadingMark label="Loading AI workspace…" />}>
              <AIWorkspace token={token} mode={page} initialQuery={page === "search" ? query : ""} onOpenSource={(id, pageNumber) => void openSource(id, pageNumber)} />
            </Suspense>
          )}

          {page === "settings" && (
            <div className="settings-layout">
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>Appearance</h2><p>Set a theme for this browser.</p></div></div>
                <div className="settings-line"><div><strong>Color theme</strong><small>Your choice is stored only on this device.</small></div><div className="theme-chooser"><button className={theme === "dark" ? "is-selected" : ""} type="button" onClick={() => setTheme("dark")}><Moon size={15} /> Dark</button><button className={theme === "light" ? "is-selected" : ""} type="button" onClick={() => setTheme("light")}><Sun size={15} /> Light</button></div></div>
              </section>
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>Workspace</h2><p>Your files and account stay private to your signed-in account.</p></div><ShieldCheck size={17} /></div>
              </section>
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>Sign-in security</h2><p>Use an authenticator app for a second verification step.</p></div><ShieldCheck size={17} /></div>
                {!mfaSetup ? (
                  <div className="settings-line">
                    <div><strong>Authenticator app</strong><small>{mfaEnabled ? "An authenticator is verified on this account." : adminAccess === "mfa-required" || adminOverview ? "Required to open the owner admin dashboard." : "Adds a second factor to your account."}</small></div>
                    <button className="button button--secondary" type="button" onClick={() => void beginMfaSetup()} disabled={mfaSetupBusy || mfaEnabled}>
                      {mfaSetupBusy && <LoaderCircle className="spin" size={15} />} {mfaEnabled ? "Authenticator enabled" : "Set up authenticator"}
                    </button>
                  </div>
                ) : (
                  <div className="mfa-setup">
                    <p>Scan this QR code with an authenticator app, or enter the setup key manually. Keep the key private.</p>
                    <img src={mfaSetup.qrCode.startsWith("data:") ? mfaSetup.qrCode : `data:image/svg+xml,${encodeURIComponent(mfaSetup.qrCode)}`} alt="Authenticator setup QR code" />
                    <label className="form-field"><span>Manual setup key</span><code>{mfaSetup.secret}</code></label>
                    <form onSubmit={(event) => { event.preventDefault(); void verifyMfaSetup(); }}>
                      <label className="form-field"><span>6-digit authenticator code</span><input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} value={mfaSetupCode} onChange={(event) => setMfaSetupCode(event.target.value.replace(/\D/g, "").slice(0, 6))} required /></label>
                      <button className="button button--primary" type="submit" disabled={mfaSetupBusy || mfaSetupCode.length !== 6}>{mfaSetupBusy && <LoaderCircle className="spin" size={15} />} Verify and enable</button>
                    </form>
                  </div>
                )}
                {mfaSetupError && <p className="inline-notice inline-notice--error" role="alert">{mfaSetupError}</p>}
              </section>
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>Account</h2><p>Manage the account currently signed in.</p></div></div>
                <div className="settings-line"><div><strong>{session.user.email}</strong></div><button className="button button--secondary" type="button" onClick={() => void signOut()}><LogOut size={15} /> Sign out</button></div>
              </section>
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>App Downloads</h2><p>Check published installers or install the web app.</p></div><Download size={17} aria-hidden="true" /></div>
                <div className="settings-line">
                  <div><strong>Download Nimbryxa AI</strong><small>Windows, macOS, Android, iPhone / iPad, Linux, and browser install.</small></div>
                  <button className="button button--secondary" type="button" onClick={() => openDownloads()}>
                    <Download size={15} aria-hidden="true" /> View downloads
                  </button>
                </div>
              </section>
            </div>
          )}

          {page === "admin" && (
            <section className="admin-overview">
              {adminLoading && <LoadingMark label="Checking admin access…" />}
              {!adminLoading && adminOverview && (
                <>
                  <div className="section-heading admin-overview__heading">
                    <div><h2>Workspace totals</h2><p>Aggregated counts only; this view never exposes user emails or file contents.</p></div>
                    <button className="button button--secondary" type="button" onClick={() => void loadAdminOverview()}><Activity size={15} /> Refresh</button>
                  </div>
                  <div className="admin-metrics">
                    <article className="settings-section"><span>Accounts</span><strong>{adminOverview.total_users.toLocaleString()}</strong></article>
                    <article className="settings-section"><span>Active files</span><strong>{adminOverview.active_files.toLocaleString()}</strong></article>
                    <article className="settings-section"><span>In trash</span><strong>{adminOverview.trashed_files.toLocaleString()}</strong></article>
                    <article className="settings-section"><span>Indexed files</span><strong>{adminOverview.indexed_files.toLocaleString()}</strong></article>
                    <article className="settings-section"><span>Active share links</span><strong>{adminOverview.active_share_links.toLocaleString()}</strong></article>
                    <article className="settings-section"><span>Stored data</span><strong>{formatBytes(adminOverview.storage_bytes)}</strong></article>
                  </div>
                  <section className="section-block settings-section admin-services">
                    <div className="section-heading"><div><h2>Service status</h2><p>Operational details visible to the owner only.</p></div><ShieldCheck size={17} /></div>
                    <div className="settings-service"><Cloud size={17} /><span><strong>Worker API</strong><small>Serving requests</small></span><span className="status-chip status-chip--ok">ONLINE</span></div>
                    <div className="settings-service"><Sparkles size={17} /><span><strong>Workers AI</strong><small>Optional file intelligence service</small></span><span className="status-chip status-chip--muted">{adminOverview.services.aiConfigured ? "CONFIGURED" : "DISABLED"}</span></div>
                    <div className="settings-service"><Database size={17} /><span><strong>Distributed rate limiting</strong><small>Upstash Redis configuration</small></span><span className="status-chip status-chip--muted">{adminOverview.services.rateLimiting ? "ENABLED" : "NOT CONFIGURED"}</span></div>
                  </section>
                </>
              )}
              {!adminLoading && !adminOverview && adminAccess === "mfa-required" && (
                <section className="section-block settings-section admin-mfa-challenge">
                  <div className="section-heading"><div><h2>Verify it’s you</h2><p>Enter the current code from your verified authenticator app to open the owner dashboard.</p></div><ShieldCheck size={18} /></div>
                  <form onSubmit={(event) => { event.preventDefault(); void verifyAdminMfa(); }}>
                    <label className="form-field"><span>6-digit authenticator code</span><input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} value={adminMfaCode} onChange={(event) => setAdminMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))} required /></label>
                    <button className="button button--primary" type="submit" disabled={adminMfaBusy || adminMfaCode.length !== 6}>{adminMfaBusy && <LoaderCircle className="spin" size={15} />} Verify and continue</button>
                  </form>
                  <button className="text-button" type="button" onClick={() => setPage("settings")}>Set up or manage your authenticator in Settings</button>
                  {adminMfaError && <p className="inline-notice inline-notice--error" role="alert">{adminMfaError}</p>}
                </section>
              )}
              {!adminLoading && !adminOverview && (
                <div className="inline-notice inline-notice--error" role="alert">
                  {adminError || "Admin access is restricted to the configured owner account with a verified MFA session."}
                  {adminError && <button type="button" onClick={() => void loadAdminOverview()}>Retry</button>}
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      <div className="toast-stack" aria-live="polite" aria-relevant="additions">
        {toasts.map((toast) => (
          <div className={`toast toast--${toast.tone}`} key={toast.id} role={toast.tone === "error" ? "alert" : "status"}>
            {toast.tone === "success" ? <Check size={16} /> : toast.tone === "error" ? <AlertCircle size={16} /> : <Activity size={16} />}
            <span>{toast.message}</span>
            <button type="button" onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))} aria-label="Dismiss notification"><X size={15} /></button>
          </div>
        ))}
      </div>

      {dialog && (
        <DialogFrame title={dialog === "folder" ? "Create a folder" : dialog === "rename" ? "Rename file" : dialog === "move" ? "Move file" : "Create secure share link"} onClose={closeDialog}>
          {dialog === "share" ? (
            <div className="dialog-content">
              <p>Create a read-only download link for <strong>{dialogFile?.name}</strong>. The link expires automatically.</p>
              {shareResult ? (
                <div className="share-result">
                  <label><span>PRIVATE SHARE URL</span><input readOnly value={shareResult.url} onFocus={(event) => event.currentTarget.select()} /></label>
                  <p>Expires {displayDate(shareResult.expires_at)}. Revoke it from Shared links at any time.</p>
                  <button className="button button--primary button--wide" type="button" onClick={() => void copyShareLink(shareResult.url)}><Copy size={16} /> Copy link</button>
                </div>
              ) : (
                <div className="dialog-actions">
                  <label className="form-field share-expiry"><span>Link expires after</span><select value={shareExpiryDays} onChange={(event) => setShareExpiryDays(Number(event.target.value))}><option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option></select></label>
                  <label className="form-field"><span>Maximum downloads</span><select value={shareLimit} onChange={(event) => setShareLimit(event.target.value)}>
                    <option value="1">1 download</option><option value="2">2 downloads</option><option value="5">5 downloads</option>
                    <option value="10">10 downloads</option><option value="custom">Custom limit</option><option value="unlimited">Unlimited</option>
                  </select></label>
                  {shareLimit === "custom" && <label className="form-field"><span>Custom download limit</span><input type="number" min={1} max={1000000} step={1} value={customLimit} onChange={(event) => setCustomLimit(event.target.value)} /></label>}
                  <p className="muted-copy">{shareLimit === "unlimited" ? "Unlimited downloads" : `Maximum ${shareLimit === "custom" ? customLimit || "?" : shareLimit} downloads`}. Limits apply to Download; visible previews can still be copied or saved.</p>
                  <button className="button button--primary" type="button" onClick={() => void createShareLink()} disabled={dialogBusy}>
                    {dialogBusy && <LoaderCircle className="spin" size={16} />} Generate link
                  </button>
                </div>
              )}
            </div>
          ) : (
            <form className="dialog-content" onSubmit={(event) => void submitDialog(event)}>
              {dialog === "move" ? (
                <label className="form-field"><span>Destination folder</span><select value={moveFolderId} onChange={(event) => setMoveFolderId(event.target.value)}><option value="">Root (no folder)</option>{folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></label>
              ) : (
                <label className="form-field"><span>{dialog === "folder" ? "Folder name" : "New file name"}</span><input value={formValue} onChange={(event) => setFormValue(event.target.value)} maxLength={120} required autoFocus /></label>
              )}
              <div className="dialog-actions">
                <button className="button button--secondary" type="button" onClick={closeDialog}>Cancel</button>
                <button className="button button--primary" type="submit" disabled={dialogBusy || (dialog !== "move" && !formValue.trim())}>
                  {dialogBusy && <LoaderCircle className="spin" size={16} />}
                  {dialog === "folder" ? "Create folder" : dialog === "move" ? "Move file" : "Save name"}
                </button>
              </div>
            </form>
          )}
        </DialogFrame>
      )}

      {editingFolder && (
        <DialogFrame title="Manage folder" onClose={() => setEditingFolder(null)}>
          <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); void saveFolder(); }}>
            <label className="form-field"><span>Folder name</span><input required maxLength={80} value={folderName} onChange={(event) => setFolderName(event.target.value)} /></label>
            <label className="form-field"><span>Parent folder</span><select value={folderParent} onChange={(event) => setFolderParent(event.target.value)}>
              <option value="">Root</option>
              {folders.filter((folder) => !folderIsInside(folder.id, editingFolder.id, folders))
                .map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select></label>
            <div className="dialog-actions">
              <button className="button button--secondary" type="button" disabled={folderBusy} onClick={() => void saveFolder(true)}>Delete empty folder</button>
              <button className="button button--primary" type="submit" disabled={folderBusy || !folderName.trim()}>Save folder</button>
            </div>
          </form>
        </DialogFrame>
      )}
      {storageOverviewOpen && usage && (
        <DialogFrame title="Storage overview" className="storage-overview-dialog" onClose={() => setStorageOverviewOpen(false)}>
          <div className="dialog-content storage-overview">
            <p>Your private workspace has {formatBytes(usage.storage_limit_bytes)} of storage. Files in Trash still use space until permanently deleted.</p>
            <div
              className="storage-overview__meter"
              role="progressbar"
              aria-label="Storage used"
              aria-valuemin={0}
              aria-valuemax={usage.storage_limit_bytes}
              aria-valuenow={Math.min(usage.storage_bytes, usage.storage_limit_bytes)}
              aria-valuetext={`${formatBytes(usage.storage_bytes)} of ${formatBytes(usage.storage_limit_bytes)} used`}
            >
              <span style={{ width: `${Math.min(100, usage.storage_bytes / usage.storage_limit_bytes * 100)}%` }} />
            </div>
            <dl className="storage-overview__facts">
              <div><dt>Used</dt><dd>{formatBytes(usage.storage_bytes)}</dd></div>
              <div><dt>Available</dt><dd>{formatBytes(Math.max(0, usage.storage_limit_bytes - usage.storage_bytes))}</dd></div>
              <div><dt>Storage limit</dt><dd>{formatBytes(usage.storage_limit_bytes)}</dd></div>
            </dl>
            {usage.trash_count ? (
              <button
                className="button button--secondary storage-overview__trash"
                type="button"
                onClick={() => {
                  setStorageOverviewOpen(false);
                  setPage("trash");
                }}
              >
                <Trash2 size={15} aria-hidden="true" /> Review Trash
              </button>
            ) : null}
          </div>
        </DialogFrame>
      )}

      {previewFile && (
        <DialogFrame title={`Preview ${previewFile.name}`} onClose={() => setPreviewFile(null)} className="dialog-panel--preview">
          <Suspense fallback={<LoadingMark label="Loading preview…" />}>
            <FilePreview file={previewFile} initialPage={previewPage} onClose={() => setPreviewFile(null)} />
          </Suspense>
        </DialogFrame>
      )}

      {inspectedFile && (
        <DialogFrame title={`Details for ${inspectedFile.name}`} onClose={() => setInspectedFile(null)} className="dialog-panel--details">
          <div className="detail-panel">
            <div className="detail-file-heading">
              <span className="file-type-icon file-type-icon--large">{fileIcon(inspectedFile)}</span>
              <div><strong>{inspectedFile.name}</strong><span>{fileTypeLabel(inspectedFile.mime_type)} · {formatBytes(inspectedFile.size_bytes)}</span></div>
              <button className="icon-button" type="button" aria-label="Download file" onClick={() => void downloadFile(inspectedFile)}><Download size={17} /></button>
            </div>
            <div className="detail-facts">
              <div><span>CREATED</span><strong>{displayDate(inspectedFile.created_at)}</strong></div>
              <div><span>UPDATED</span><strong>{displayDate(inspectedFile.updated_at)}</strong></div>
              <div><span>AI INDEX</span><strong>{inspectedFile.indexing_status === "queued" ? "Queued" : inspectedFile.indexing_status === "processing" ? "Processing" : inspectedFile.indexing_status === "failed" ? "Failed" : inspectedFile.indexed_at ? "Ready" : "Not indexed"}</strong></div>
              <div><span>CATEGORY</span><strong>{inspectedFile.category || "Uncategorized"}</strong></div>
            </div>
            <div className="detail-actions">
              <button className="button button--secondary" type="button" onClick={() => void generateCategory()} disabled={categoryBusy}>
                {categoryBusy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />} Suggest category
              </button>
              {isIndexable(inspectedFile) && (
                <button className="button button--secondary" type="button" onClick={() => void indexDocument(inspectedFile)} disabled={indexBusy}>
                  {indexBusy ? <LoaderCircle className="spin" size={15} /> : <FileSearch size={15} />} {inspectedFile.indexed_at ? "Refresh AI index" : "Index for AI"}
                </button>
              )}
            </div>
            <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); void saveTags(); }}>
              <label className="form-field"><span>Tags, separated by commas</span><input value={fileTags} maxLength={409} onChange={(event) => setFileTagsInput(event.target.value)} /></label>
              <button className="button button--secondary" type="submit" disabled={tagsBusy}>Save tags</button>
            </form>
            {categorySuggestion && (
              <div className="suggestion-row">
                <span>Suggested: <strong>{categorySuggestion.category}</strong>{categorySuggestion.folder && <> · folder <strong>{categorySuggestion.folder}</strong></>}</span>
                <button className="button button--secondary" type="button" onClick={() => void acceptCategory()}><Check size={14} /> Apply category</button>
              </div>
            )}
            <section className="summary-section">
              <div className="summary-section__heading"><h3>AI summary</h3><label className="language-select"><span className="sr-only">Summary language</span><select value={summaryLanguage} onChange={(event) => setSummaryLanguage(event.target.value as "en" | "ta")}><option value="en">English</option><option value="ta">தமிழ்</option></select></label></div>
              <div className="summary-actions">
                <button className={`text-button ${summaryMode === "short" ? "is-active" : ""}`} type="button" onClick={() => void generateSummary("short")} disabled={summaryBusy}>Short</button>
                <button className={`text-button ${summaryMode === "detailed" ? "is-active" : ""}`} type="button" onClick={() => void generateSummary("detailed")} disabled={summaryBusy}>Detailed</button>
                {summaryBusy && <LoaderCircle className="spin" size={15} />}
              </div>
              {summaryError && <p className="inline-notice inline-notice--error" role="alert">{summaryError}</p>}
              {summary ? <p className="summary-copy">{summary}</p> : !summaryBusy && <p className="muted-copy">Generate a summary from indexed file content, including image descriptions and sampled video frames.</p>}
              {summary && (
                <Suspense fallback={null}><SpeechControls text={summary} language={summaryLanguage} /></Suspense>
              )}
            </section>
          </div>
        </DialogFrame>
      )}
      <AssistantDock
        token={token}
        onOpenSource={(id, pageNumber) => void openSource(id, pageNumber)}
        initiallyOpen={initialAssistantOpen}
        active={activeAssistant}
        onActiveChange={setActiveAssistant}
        filesMinimized={filesAssistantMinimized}
        onMinimizeFiles={() => setFilesAssistantMinimized(true)}
        onRestoreFiles={() => setFilesAssistantMinimized(false)}
      />
      <DownloadDialog open={downloadsOpen} initialPlatform={downloadPlatform} onClose={() => setDownloadsOpen(false)} />
      {isDraggingFiles && (
        <div className="drop-overlay" aria-live="polite">
          <div className="drop-overlay__panel">
            <Upload size={24} aria-hidden="true" />
            <strong>Drop files to upload</strong>
            <span>Files will be added to your private workspace.</span>
          </div>
        </div>
      )}
    </div>
  );
}

function SharedDownload({ token }: { token: string }) {
  const [share, setShare] = useState<Awaited<ReturnType<typeof import("./lib/api").getPublicShare>> | null>(null);
  const [error, setError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(true);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const downloading = useRef(false);
  const [downloadError, setDownloadError] = useState("");
  const sharedFile = useMemo(() => share ? { name: share.name, mime_type: share.mime_type } : null, [share]);
  const remaining = share && share.max_downloads !== null ? Math.max(0, share.max_downloads - share.download_count) : null;
  const downloadInfo = share ? `Expires ${displayDate(share.expires_at)} · ${remaining === null ? "Unlimited downloads" : `${remaining} of ${share.max_downloads} downloads remaining`}` : "";

  async function download() {
    if (!share || downloading.current || remaining === 0) return;
    downloading.current = true;
    setDownloadBusy(true);
    setDownloadError("");
    try {
      const blob = await downloadPublicShare(token);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = share.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (reason) {
      setDownloadError(messageOf(reason, "The download could not be completed."));
    } finally {
      // A started attempt may have been counted even if the network failed.
      await getPublicShare(token).then(setShare).catch(() => undefined);
      downloading.current = false;
      setDownloadBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    void getPublicShare(token)
      .then((result) => { if (active) setShare(result); })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason, "This link is invalid or expired.")); });
    return () => { active = false; };
  }, [token]);

  return (
    <main className={`shared-download ${share && previewOpen ? "shared-download--preview" : ""}`}>
      <div className="shared-download__brand"><><img className="brand-logo brand-logo--dark" src="/brand/logo-horizontal-dark.svg" alt="Nimbryxa AI" /><img className="brand-logo brand-logo--light" src="/brand/logo-horizontal-light.svg" alt="Nimbryxa AI" /></></div>
      {share && previewOpen ? (
        <section className="shared-download__preview" aria-label={`Preview of ${share.name}`}>
          <Suspense fallback={<LoadingMark label="Loading file preview…" />}>
            <FilePreview
              file={sharedFile!}
              sourceUrl={share.preview_url}
              onDownload={() => void download()}
              downloadDisabled={downloadBusy || remaining === 0}
              downloadInfo={downloadInfo}
              onClose={() => setPreviewOpen(false)}
            />
          </Suspense>
          {remaining === 0 && <p className="muted-copy" role="status">Download limit reached. Request a new link from the owner.</p>}
          {downloadError && <p className="inline-notice inline-notice--error" role="alert">{downloadError}</p>}
          <p className="muted-copy">Download limits apply to the Download action. Visible previews can still be saved or copied.</p>
        </section>
      ) : (
        <section className="shared-download__card">
          <span className={`shared-download__icon ${share ? "" : "shared-download__icon--error"}`}>{share ? <FileText size={26} /> : error ? <AlertCircle size={26} /> : <LoaderCircle className="spin" size={24} />}</span>
          <h1>{share ? "A file was shared with you." : error ? "This link is unavailable." : "Checking secure link…"}</h1>
          {share ? (
            <>
              <p className="shared-download__name">{share.name}</p>
              <p className="muted-copy">Read-only access · Expires {displayDate(share.expires_at)}</p>
              <button className="button button--secondary button--wide" type="button" onClick={() => setPreviewOpen(true)}>Open preview</button>
              <p className="muted-copy">{downloadInfo}</p>
              <button className="button button--primary button--wide" type="button" disabled={downloadBusy || remaining === 0} onClick={() => void download()}><Download size={16} /> Download file</button>
              {remaining === 0 && <p role="status">Download limit reached. Request a new link from the owner.</p>}
              {downloadError && <p role="alert">{downloadError}</p>}
            </>
          ) : error ? <p className="inline-notice inline-notice--error" role="alert">{error}</p> : <p className="muted-copy">Validating the share token…</p>}
        </section>
      )}
      <p className="shared-download__foot">Nimbryxa secure sharing · Links can be revoked by their owner.</p>
    </main>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register" | null>(() => {
    if (window.location.pathname === "/auth/callback") return "login";
    const requestedMode = new URLSearchParams(window.location.search).get("auth");
    return requestedMode === "register" || requestedMode === "login" ? requestedMode : null;
  });
  const [assistantReturn, setAssistantReturn] = useState(
    () => new URLSearchParams(window.location.search).get("assistant") === "1",
  );
  const [verificationNotice, setVerificationNotice] = useState("");
  const [verificationError, setVerificationError] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");
  const signupInProgress = useRef(false);
  const shareToken = useMemo(() => {
    const match = window.location.pathname.match(/^\/share\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]) : null;
  }, []);
  const isVerificationCallback = useRef(window.location.pathname === "/auth/callback");

  function openAuthScreen(mode: "login" | "register", returnToAssistant = false) {
    setAuthMode(mode);
    setAssistantReturn(returnToAssistant);
    const params = new URLSearchParams({ auth: mode });
    if (returnToAssistant) params.set("assistant", "1");
    window.history.replaceState(window.history.state, "", `/?${params.toString()}`);
  }

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    const authClient = supabase;
    let active = true;
    let verificationCallbackFinished = false;
    const finishVerificationCallback = async (candidate: Session | null) => {
      if (verificationCallbackFinished || !active) return;
      verificationCallbackFinished = true;
      const isVerified = Boolean(candidate?.user.email_confirmed_at || candidate?.user.confirmed_at);
      const email = isVerified ? candidate?.user.email ?? "" : "";
      let cleanupFailed = false;
      try {
        const { error: signOutError } = await authClient.auth.signOut({ scope: "local" });
        cleanupFailed = Boolean(signOutError);
      } catch {
        cleanupFailed = true;
      }
      if (!active) return;
      setSession(null);
      setRecovery(false);
      setAuthMode("login");
      if (isVerified) {
        setVerificationEmail(email);
        setVerificationNotice("Email verified successfully. Please sign in.");
        setVerificationError(cleanupFailed
          ? "Your email is verified, but the temporary browser session could not be fully cleared. Please reload before signing in."
          : "");
      } else {
        setVerificationNotice("");
        setVerificationError("Verification link is invalid or expired. Request a new verification email and try again.");
      }
      window.history.replaceState(window.history.state, "", `${window.location.origin}/`);
      isVerificationCallback.current = false;
      setAuthReady(true);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (isVerificationCallback.current) {
        if (nextSession) window.setTimeout(() => { void finishVerificationCallback(nextSession); }, 0);
        return;
      }
      if (signupInProgress.current && nextSession) return;
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_IN") {
        setAuthMode(null);
        window.history.replaceState(window.history.state, "", "/");
      }
      if (event === "SIGNED_OUT") {
        setRecovery(false);
        setAuthMode(null);
        setAssistantReturn(false);
        window.history.replaceState(window.history.state, "", "/");
      }
      setAuthReady(true);
    });

    if (isVerificationCallback.current) {
      const params = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const callbackError = params.get("error_code") || params.get("error") || hashParams.get("error_code") || hashParams.get("error");
      if (callbackError) {
        void finishVerificationCallback(null);
      } else {
        void authClient.auth.getSession()
          .then(({ data, error }) => {
            if (!active) return;
            if (error) void finishVerificationCallback(null);
            else void finishVerificationCallback(data.session);
          })
          .catch(() => { void finishVerificationCallback(null); });
      }
    } else {
      void supabase.auth.getSession().then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("Could not restore Supabase session.", error);
        setSession(data.session);
        if (data.session) {
          setAuthMode(null);
          window.history.replaceState(window.history.state, "", "/");
        }
        setAuthReady(true);
      });
    }

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  if (shareToken) return <><SharedDownload token={shareToken} /><AssistantDock /></>;
  if (isVerificationCallback.current && !authReady) return <main className="auth-loading"><LoadingMark label="Verifying your email…" /></main>;
  if (!authReady) return <main className="auth-loading"><LoadingMark label="Connecting to your account…" /></main>;
  if (!session && !hasSupabaseConfig && authMode) return <><SetupScreen /><AssistantDock /></>;
  if (!session && !authMode) return (
    <>
      <PublicHome
        onGetStarted={() => openAuthScreen("register")}
        onSignIn={() => openAuthScreen("login")}
        onOpenAssistant={() => openAuthScreen("login", true)}
      />
      <AssistantDock />
    </>
  );
  if (!session) return (
    <>
      <AuthScreen
        recovery={recovery}
        initialMode={authMode ?? "login"}
        returnAssistantOnAuth={assistantReturn}
        verificationNotice={verificationNotice}
        verificationError={verificationError}
        verificationEmail={verificationEmail}
        onRecoveryComplete={() => setRecovery(false)}
        onSignupStart={() => { signupInProgress.current = true; }}
        onSignupFinish={() => {
          signupInProgress.current = false;
          setSession(null);
        }}
      />
      <AssistantDock />
    </>
  );
  if (recovery) return (
    <>
      <AuthScreen
        recovery
        initialMode="login"
        returnAssistantOnAuth={assistantReturn}
        verificationNotice={verificationNotice}
        verificationError={verificationError}
        verificationEmail={verificationEmail}
        onRecoveryComplete={() => setRecovery(false)}
        onSignupStart={() => { signupInProgress.current = true; }}
        onSignupFinish={() => {
          signupInProgress.current = false;
          setSession(null);
        }}
      />
      <AssistantDock />
    </>
  );
  return <AccountWorkspace session={session} initialAssistantOpen={assistantReturn} />;
}
