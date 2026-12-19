import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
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
  FolderPlus,
  HardDrive,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
  RotateCcw,
  Pencil,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import PublicHome from "./components/PublicHome";
import FloatingAssistant from "./components/FloatingAssistant";
import DownloadDialog, { detectDownloadPlatform, type DownloadPlatform } from "./components/DownloadDialog";
import {
  checkDuplicate,
  createFileRecord,
  createFolder,
  createShare,
  fileTypeLabel,
  formatBytes,
  getConfiguredMaxUploadBytes,
  getHealth,
  getStorageUsage,
  hasSupabaseConfig,
  indexFile,
  listFiles,
  listFolders,
  listShares,
  moveFile,
  renameFile,
  removeStorageObject,
  revokeShare,
  restoreFile,
  safeFileName,
  setFileCategory,
  signedFileUrl,
  suggestCategory,
  summarizeFile,
  supabase,
  trashFile,
  uploadStorageObject,
  writeActivity,
  getPublicShare,
  type ActivityRecord,
  type FileRecord,
  type FolderRecord,
  type ShareRecord,
  type StorageUsage,
} from "./lib/api";

const AIWorkspace = lazy(() => import("./components/AIWorkspace"));
const FilePreview = lazy(() => import("./components/FilePreview"));
const SpeechControls = lazy(() => import("./components/SpeechControls"));

type PageId = "dashboard" | "files" | "recent" | "shared" | "search" | "chat" | "trash" | "settings";
type DialogMode = "rename" | "move" | "share" | "folder" | null;
type Toast = { id: number; tone: "success" | "error" | "info"; message: string };
type UploadItem = { id: string; name: string; progress: number; status: "uploading" | "done" | "error"; message?: string };

const navigation: Array<{ label: string; items: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> }> = [
  {
    label: "WORKSPACE",
    items: [
      { id: "dashboard", label: "Overview", icon: LayoutDashboard },
      { id: "files", label: "All files", icon: Folder },
      { id: "recent", label: "Recent", icon: Clock3 },
      { id: "shared", label: "Shared links", icon: Share2 },
    ],
  },
  {
    label: "INTELLIGENCE",
    items: [
      { id: "search", label: "AI Search", icon: FileSearch },
      { id: "chat", label: "Ask My Files", icon: MessageSquareText },
    ],
  },
  {
    label: "ARCHIVE",
    items: [{ id: "trash", label: "Trash", icon: Trash2 }],
  },
];

const pageCopy: Record<PageId, { title: string; description: string }> = {
  dashboard: { title: "Your files", description: "Manage and find files in your private workspace." },
  files: { title: "All files", description: "Browse, organize and securely access your documents." },
  recent: { title: "Recent activity", description: "Files you have added or updated most recently." },
  shared: { title: "Shared links", description: "Manage read-only links and revoke access at any time." },
  search: { title: "AI Search", description: "Find documents by name or meaning." },
  chat: { title: "Ask My Files", description: "Ask questions about your indexed documents." },
  trash: { title: "Recently deleted", description: "Restore files or permanently remove them from your workspace." },
  settings: { title: "Workspace settings", description: "Manage your theme, account and service status." },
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

function displayTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown time"
    : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function makeHash(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isIndexable(file: FileRecord | File) {
  const mimeType = "type" in file ? file.type : file.mime_type;
  return mimeType === "application/pdf" || mimeType === "text/plain";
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
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState(verificationError);
  const [notice, setNotice] = useState(verificationNotice);
  const submitInProgress = useRef(false);
  const resendInProgress = useRef(false);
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
              <button className="button button--primary button--wide" type="submit" disabled={busy}>
                {busy && <LoaderCircle className="spin" size={16} />}
                {mode === "register" ? "Create account" : mode === "reset" ? recovery ? "Update password" : "Send reset link" : "Sign in"}
              </button>
            </form>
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

function Sidebar({ page, setPage, open, onClose, theme, toggleTheme, usage, trashCount, userEmail, onSignOut, onDownload }: {
  page: PageId;
  setPage: (page: PageId) => void;
  open: boolean;
  onClose: () => void;
  theme: "dark" | "light";
  toggleTheme: () => void;
  usage: StorageUsage | null;
  trashCount: number | null;
  userEmail: string;
  onSignOut: () => void;
  onDownload: () => void;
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
        className={`sidebar ${open ? "sidebar--open" : ""}`}
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label="Main navigation"
        tabIndex={open ? -1 : undefined}
      >
        <div className="sidebar__top">
          <a className="brand" href="/" aria-label="Nimbryxa AI overview" onClick={(event) => { event.preventDefault(); setPage("dashboard"); onClose(); }}>
            <img className="brand-logo" src="/brand/logo-horizontal-dark.svg" alt="Nimbryxa AI" />
          </a>
          <button className="icon-button sidebar__close" type="button" aria-label="Close navigation" onClick={onClose}>
            <PanelLeftClose size={18} aria-hidden="true" />
          </button>
        </div>
        <nav className="sidebar__nav">
          {navigation.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-group__label">{group.label}</p>
              {group.items.map(({ id, label, icon: Icon }) => (
                <button
                  className={`nav-link ${page === id ? "nav-link--active" : ""}`}
                  type="button"
                  key={id}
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
        </nav>
        <div className="sidebar__bottom">
          <div className="sidebar-storage">
            <div className="sidebar-storage__label"><HardDrive size={15} aria-hidden="true" /><span>Storage used</span></div>
            <strong>{usage ? formatBytes(usage.storage_bytes) : "—"}</strong>
            <span>{usage ? `${usage.file_count.toLocaleString()} active files` : "Usage unavailable"}</span>
          </div>
          <button className="nav-link" type="button" onClick={toggleTheme}>
            {theme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            <span>Switch to {theme === "dark" ? "light" : "dark"} theme</span>
          </button>
          <button className={`nav-link ${page === "settings" ? "nav-link--active" : ""}`} type="button" aria-current={page === "settings" ? "page" : undefined} onClick={() => { setPage("settings"); onClose(); }}>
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

function FileTable({ files, onPreview, onInspect, onRename, onMove, onShare, onTrash, onRestore, viewMode = "list" }: {
  files: FileRecord[];
  onPreview: (file: FileRecord) => void;
  onInspect: (file: FileRecord) => void;
  onRename: (file: FileRecord) => void;
  onMove: (file: FileRecord) => void;
  onShare: (file: FileRecord) => void;
  onTrash: (file: FileRecord) => void;
  onRestore: (file: FileRecord) => void;
  viewMode?: "list" | "grid";
}) {
  if (!files.length) {
    return (
      <div className="empty-state file-empty">
        <Folder size={28} aria-hidden="true" />
        <h3>No files here yet</h3>
        <p>Upload a PDF, text document or image to get started.</p>
      </div>
    );
  }

  return (
    <div className={`file-list file-list--${viewMode}`}>
      {viewMode === "list" && (
        <div className="file-list__head">
          <span>NAME</span><span>TYPE</span><span>SIZE</span><span>UPDATED</span><span className="sr-only">ACTIONS</span>
        </div>
      )}
      {files.map((file) => (
        <article className={`file-row ${viewMode === "grid" ? "file-row--card" : ""}`} key={file.id}>
          <div className="file-row__name">
            <button className="file-type-icon" type="button" onClick={() => onPreview(file)} aria-label={`Preview ${file.name}`}>
              {fileIcon(file)}
            </button>
            <button className="file-name-button" type="button" onClick={() => onInspect(file)} title={file.name}>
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
              <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onInspect(file); }}>File details & AI</button>
              {file.deleted_at ? (
                <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onRestore(file); }}><RotateCcw size={14} /> Restore</button>
              ) : (
                <>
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
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [shares, setShares] = useState<ShareRecord[]>([]);
  const [sharesLoaded, setSharesLoaded] = useState(false);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [health, setHealth] = useState<Awaited<ReturnType<typeof getHealth>> | null>(null);
  const [healthError, setHealthError] = useState("");
  const [activityError, setActivityError] = useState("");
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [sortMode, setSortMode] = useState<"updated" | "name" | "size">("updated");
  const [dialog, setDialog] = useState<DialogMode>(null);
  const [dialogFile, setDialogFile] = useState<FileRecord | null>(null);
  const [formValue, setFormValue] = useState("");
  const [moveFolderId, setMoveFolderId] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [shareResult, setShareResult] = useState<{ id: string; url: string; expires_at: string } | null>(null);
  const [shareExpiryDays, setShareExpiryDays] = useState(7);
  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null);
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

  const token = session.access_token;
  const isTrash = page === "trash";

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

  const refreshFiles = useCallback(async () => {
    const result = await listFiles(token, {
      trash: isTrash,
      folderId: folderFilter || undefined,
      search: debouncedQuery || undefined,
    });
    setFiles(result.items);
    setCursor(result.nextCursor);
    setListError("");
    return result;
  }, [debouncedQuery, folderFilter, isTrash, token]);

  const refreshOverview = useCallback(async () => {
    if (!supabase) return;
    const [folderResult, shareResult, usageResult, activityResult] = await Promise.allSettled([
      listFolders(token),
      listShares(token),
      getStorageUsage(token),
      supabase.from("activity_logs").select("id, action, file_id, details, created_at").order("created_at", { ascending: false }).limit(8),
    ]);
    if (folderResult.status === "fulfilled") setFolders(folderResult.value.items);
    else notify("error", `Folders could not be loaded: ${messageOf(folderResult.reason, "request failed")}`);
    if (shareResult.status === "fulfilled") {
      setShares(shareResult.value.items);
      setSharesLoaded(true);
    } else {
      setSharesLoaded(false);
      notify("error", `Shared links could not be loaded: ${messageOf(shareResult.reason, "request failed")}`);
    }
    if (usageResult.status === "fulfilled") setUsage(usageResult.value);
    else setUsage(null);
    if (activityResult.status === "fulfilled") {
      if (activityResult.value.error) {
        setActivityError(activityResult.value.error.message);
        setActivities([]);
      } else {
        setActivityError("");
        setActivities((activityResult.value.data ?? []) as ActivityRecord[]);
      }
    } else {
      setActivityError(messageOf(activityResult.reason, "Activity could not be loaded."));
      setActivities([]);
    }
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
  }, [debouncedQuery, folderFilter, isTrash, token]);

  useEffect(() => {
    void refreshOverview();
    void getHealth()
      .then((result) => {
        setHealth(result);
        setHealthError("");
      })
      .catch((error: unknown) => {
        setHealth(null);
        setHealthError(messageOf(error, "Worker health check failed."));
      });
  }, [refreshOverview]);

  const sortedFiles = useMemo(() => {
    const copy = [...files];
    if (page === "recent" || sortMode === "updated") {
      return copy.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
    }
    if (sortMode === "name") return copy.sort((a, b) => a.name.localeCompare(b.name));
    return copy.sort((a, b) => b.size_bytes - a.size_bytes);
  }, [files, page, sortMode]);

  const pageFiles = page === "dashboard" ? sortedFiles.slice(0, 6) : sortedFiles;
  const activeShares = shares.filter((share) => !share.revoked_at && Date.parse(share.expires_at) > Date.now());
  const breakdown = useMemo(() => {
    const groups = new Map<string, { bytes: number; count: number }>();
    for (const file of files) {
      const type = fileTypeLabel(file.mime_type);
      const group = groups.get(type) ?? { bytes: 0, count: 0 };
      group.bytes += file.size_bytes;
      group.count += 1;
      groups.set(type, group);
    }
    return [...groups.entries()].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 4);
  }, [files]);
  const breakdownBytes = breakdown.reduce((total, [, value]) => total + value.bytes, 0);

  async function writeLog(action: string, fileId: string | null, details: Record<string, unknown> = {}) {
    try {
      await writeActivity(session, action, fileId, details);
    } catch (error) {
      notify("info", `Change saved, but activity could not be recorded: ${messageOf(error, "request failed")}`);
    }
  }

  async function loadMore() {
    if (!cursor || moreLoading) return;
    setMoreLoading(true);
    try {
      const result = await listFiles(token, {
        cursor,
        trash: isTrash,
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
        await createFolder(token, formValue.trim());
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

  async function createShareLink() {
    if (!dialogFile) return;
    setDialogBusy(true);
    try {
      const result = await createShare(token, dialogFile.id, shareExpiryDays);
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

  async function handleFileAction(action: "rename" | "move" | "trash" | "restore" | "share" | "preview" | "inspect", file: FileRecord) {
    if (action === "rename" || action === "move" || action === "share") {
      openDialog(action, file);
      return;
    }
    if (action === "preview") {
      setPreviewFile(file);
      return;
    }
    if (action === "inspect") {
      setInspectedFile(file);
      setSummary(file.summary_short ?? "");
      setSummaryMode("short");
      setSummaryError("");
      setCategorySuggestion(null);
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
      const { extractDocumentPages } = await import("./lib/documentText");
      const pages = await extractDocumentPages(localFile);
      if (!pages.length) {
        throw new Error(file.mime_type === "application/pdf"
          ? "No selectable PDF text was found. Scanned PDFs need OCR before indexing."
          : "This document contains no text to index.");
      }
      const result = await indexFile(token, file.id, pages);
      notify("success", result.cached ? "Document text is already indexed for this version." : "Document text indexed for AI search.");
      await refreshFiles();
    } catch (error) {
      notify("error", messageOf(error, "Document indexing failed."));
    } finally {
      setIndexBusy(false);
    }
  }

  async function handleUploads(fileList: FileList | null) {
    if (!fileList?.length) return;
    const candidates = Array.from(fileList);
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
      if (!["application/pdf", "text/plain", "image/jpeg", "image/png", "image/webp", "image/gif", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(file.type)) {
        updateUpload({ status: "error", message: "Unsupported file type." });
        notify("error", `${file.name} is not a supported PDF, text or image file.`);
        continue;
      }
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
          await uploadStorageObject(session, file, storagePath, (progress) => updateUpload({ progress, status: "uploading" }));
          objectStored = true;
          const created = await createFileRecord(token, {
            name: file.name,
            storage_path: storagePath,
            mime_type: file.type || "application/octet-stream",
            size_bytes: file.size,
            sha256,
            folder_id: folderFilter || null,
          });
          updateUpload({ progress: 100, status: "done", message: "Stored securely." });
          await writeLog("upload", created.file.id, { name: file.name, size_bytes: file.size });
          if (isIndexable(file)) {
            try {
              const { extractDocumentPages } = await import("./lib/documentText");
              const pages = await extractDocumentPages(file);
              if (pages.length) {
                await indexFile(token, created.file.id, pages);
                updateUpload({ message: "Stored and indexed for AI." });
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

  const fileActions = {
    onPreview: (file: FileRecord) => void handleFileAction("preview", file),
    onInspect: (file: FileRecord) => void handleFileAction("inspect", file),
    onRename: (file: FileRecord) => void handleFileAction("rename", file),
    onMove: (file: FileRecord) => void handleFileAction("move", file),
    onShare: (file: FileRecord) => void handleFileAction("share", file),
    onTrash: (file: FileRecord) => void handleFileAction("trash", file),
    onRestore: (file: FileRecord) => void handleFileAction("restore", file),
  };

  const titleCopy = pageCopy[page];

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Sidebar
        page={page}
        setPage={setPage}
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        theme={theme}
        toggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")}
        usage={usage}
        trashCount={usage?.trash_count ?? null}
        userEmail={session.user.email ?? "Account"}
        onSignOut={() => void signOut()}
        onDownload={() => openDownloads()}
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
            <label htmlFor="global-file-search" className="sr-only">Search filenames</label>
            <input
              ref={searchInput}
              id="global-file-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => setPage((current) => current === "dashboard" ? "files" : current)}
              placeholder="Search filenames…"
              autoComplete="off"
            />
            <kbd>CTRL K</kbd>
          </form>
          <div className="topbar__actions">
            <span className={`service-dot ${health?.status === "ok" ? "service-dot--ok" : ""}`} title={healthError || (health?.status === "ok" ? "Worker online" : "Checking Worker")} />
            <span className="topbar__service-label">{health?.status === "ok" ? "SYSTEM ONLINE" : healthError ? "WORKER OFFLINE" : "CONNECTING"}</span>
            <button className="button button--primary topbar__upload" type="button" onClick={() => uploadInput.current?.click()}>
              <Upload size={15} aria-hidden="true" /><span>Upload</span>
            </button>
            <input
              ref={uploadInput}
              className="sr-only"
              type="file"
              multiple
              accept="application/pdf,text/plain,image/jpeg,image/png,image/webp,image/gif"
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
                  <FolderPlus size={16} aria-hidden="true" /> New folder
                </button>
              )}
              {page === "dashboard" && (
                <button className="button button--primary" type="button" onClick={() => uploadInput.current?.click()}>
                  <Plus size={16} aria-hidden="true" /> Add files
                </button>
              )}
            </div>
          </div>

          <UploadQueue uploads={uploads.filter((item) => item.status === "uploading" || item.status === "error")} />

          {page === "dashboard" && (
            <div className="dashboard-layout">
              <div className="dashboard-primary">
                <section className="welcome-panel">
                  <div className="welcome-panel__copy">
                    <h2><span className="split-flap-line">Search, summarize,</span><span className="split-flap-line">and ask about your files.</span></h2>
                    <p>Find documents by meaning, create summaries, and ask questions in English or Tamil.</p>
                    <button className="button button--primary" type="button" onClick={() => setPage("search")}>
                      <Sparkles size={16} aria-hidden="true" /> Search with AI <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="welcome-panel__mark" aria-hidden="true">
                    <div className="orbit orbit--one" /><div className="orbit orbit--two" />
                    <span><Cloud size={38} strokeWidth={1.1} /></span>
                  </div>
                </section>

                <section className="metrics-strip" aria-label="Workspace overview">
                  <div><span className="metric-label">ACTIVE FILES</span><strong>{usage ? usage.file_count.toLocaleString() : "—"}</strong><small>In your workspace</small></div>
                  <div><span className="metric-label">STORAGE USED</span><strong>{usage ? formatBytes(usage.storage_bytes) : "—"}</strong><small>Across active files</small></div>
                  <div><span className="metric-label">AI-INDEXED</span><strong>{usage && usage.indexed_count !== undefined ? usage.indexed_count.toLocaleString() : "—"}</strong><small>Workspace files</small></div>
                  <div><span className="metric-label">ACTIVE LINKS</span><strong>{sharesLoaded ? activeShares.length : "—"}</strong><small>Read-only shares</small></div>
                  <div><span className="metric-label">FOLDERS</span><strong>{usage && usage.folder_count !== undefined ? usage.folder_count.toLocaleString() : folders.length ? folders.length.toLocaleString() : "—"}</strong><small>Your workspace folders</small></div>
                </section>

                <section className="section-block">
                  <div className="section-heading">
                    <div><h2>Recently updated</h2><p>Latest files in your private workspace</p></div>
                    <button className="text-button" type="button" onClick={() => setPage("files")}>View all <ChevronRight size={15} /></button>
                  </div>
                  {loading ? <LoadingMark label="Loading your files…" /> : listError ? (
                    <div className="inline-notice inline-notice--error" role="alert">{listError} <button type="button" onClick={() => void refreshFiles()}>Retry</button></div>
                  ) : <FileTable files={pageFiles} {...fileActions} />}
                </section>

                {cursor && (
                  <button className="button button--secondary load-more" type="button" onClick={() => void loadMore()} disabled={moreLoading}>
                    {moreLoading && <LoaderCircle className="spin" size={16} />} Load more files
                  </button>
                )}

                <section className="section-block">
                  <div className="section-heading">
                    <div><h2>Workspace activity</h2><p>Recent changes recorded for your account</p></div>
                    <Activity size={17} aria-hidden="true" />
                  </div>
                  {activityError ? (
                    <p className="muted-copy">Activity log unavailable: {activityError}</p>
                  ) : activities.length ? (
                    <div className="activity-list">
                      {activities.slice(0, 5).map((activity) => (
                        <div className="activity-row" key={activity.id}>
                          <span className="activity-row__icon"><Activity size={15} aria-hidden="true" /></span>
                          <span><strong>{activity.action.replaceAll("_", " ")}</strong><small>{typeof activity.details?.name === "string" ? activity.details.name : "Workspace update"}</small></span>
                          <time dateTime={activity.created_at}>{displayTime(activity.created_at)}</time>
                        </div>
                      ))}
                    </div>
                  ) : <p className="muted-copy">No account activity has been recorded yet.</p>}
                </section>
              </div>

              <aside className="dashboard-rail" aria-label="Workspace status">
                <section className="rail-section rail-status">
                  <div className="rail-title"><h2>System status</h2><span className={`status-chip ${health?.status === "ok" ? "status-chip--ok" : "status-chip--warn"}`}>{health?.status === "ok" ? "CONNECTED" : "UNAVAILABLE"}</span></div>
                  <div className="status-line"><span><Cloud size={15} /> Worker API</span><strong>{health?.status === "ok" ? "Online" : "Offline"}</strong></div>
                  <div className="status-line"><span><Sparkles size={15} /> AI service</span><strong>{health ? health.aiConfigured ? "Configured · not probed" : "Unavailable" : "Unknown"}</strong></div>
                  <div className="status-line"><span><Database size={15} /> Redis</span><strong>{health ? health.redisRateLimit ? "Enabled" : "Optional" : "Unknown"}</strong></div>
                  {healthError && <p className="muted-copy">{healthError}</p>}
                  {!health?.aiConfigured && health && <p className="rail-note">File management stays available while AI is unavailable.</p>}
                </section>

                <section className="rail-section">
                  <div className="rail-title"><h2>File types</h2><span className="mono-label">{files.length} loaded page</span></div>
                  {breakdown.length ? (
                    <>
                      <div className="type-bar" aria-label="File type distribution">
                        {breakdown.map(([type, value], index) => (
                          <span key={type} className={`type-bar__segment type-bar__segment--${index}`} style={{ width: `${breakdownBytes ? (value.bytes / breakdownBytes) * 100 : 0}%` }} title={`${type}: ${value.count} files`} />
                        ))}
                      </div>
                      <div className="type-breakdown">
                        {breakdown.map(([type, value], index) => (
                          <div key={type}><span><i className={`type-dot type-dot--${index}`} />{type}</span><strong>{value.count}</strong></div>
                        ))}
                      </div>
                    </>
                  ) : <p className="muted-copy">File breakdown will appear after you add files.</p>}
                  <p className="rail-caption">Based on the currently loaded page of files.</p>
                </section>

                <section className="rail-section rail-ai">
                  <div className="rail-ai__icon"><Sparkles size={18} /></div>
                  <h2>Ask your files</h2>
                  <p>Get a source-backed answer from your indexed documents.</p>
                  <button className="button button--secondary button--wide" type="button" onClick={() => setPage("chat")}>
                    Open assistant <ChevronRight size={15} />
                  </button>
                </section>

                <section className="rail-section rail-secure">
                  <ShieldCheck size={17} aria-hidden="true" />
                  <p><strong>Private by default</strong><span>Files are stored in your private Supabase bucket.</span></p>
                </section>
              </aside>
            </div>
          )}

          {(page === "files" || page === "recent" || page === "trash") && (
            <section className="file-browser section-block">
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
              {loading ? <LoadingMark label="Loading files…" /> : listError ? (
                <div className="inline-notice inline-notice--error" role="alert">{listError}<button type="button" onClick={() => void refreshFiles()}>Retry</button></div>
              ) : (
                <FileTable files={page === "recent" ? sortedFiles : files} {...fileActions} viewMode={viewMode} />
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
                    const active = !share.revoked_at && Date.parse(share.expires_at) > Date.now();
                    return (
                      <article className="share-row" key={share.id}>
                        <span className="share-row__icon"><Share2 size={18} /></span>
                        <span className="share-row__name"><strong>{share.files?.name ?? "Unavailable file"}</strong><small>Created {displayDate(share.created_at)} · Expires {displayDate(share.expires_at)}</small></span>
                        <span className={`status-chip ${active ? "status-chip--ok" : "status-chip--muted"}`}>{active ? "ACTIVE" : share.revoked_at ? "REVOKED" : "EXPIRED"}</span>
                        {active && <button className="button button--danger-quiet" type="button" onClick={() => void revokeLink(share)}>Revoke</button>}
                      </article>
                    );
                  })}
                </div>
              ) : <div className="empty-state"><Share2 size={24} /><h3>No shared links</h3><p>Create a read-only link from any file’s action menu.</p></div>}
            </section>
          )}

          {(page === "search" || page === "chat") && (
            <Suspense fallback={<LoadingMark label="Loading AI workspace…" />}>
              <AIWorkspace token={token} mode={page} />
            </Suspense>
          )}

          {page === "settings" && (
            <div className="settings-layout">
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>Appearance</h2><p>Set a theme for this browser.</p></div></div>
                <div className="settings-line"><div><strong>Color theme</strong><small>Your choice is stored only on this device.</small></div><div className="theme-chooser"><button className={theme === "dark" ? "is-selected" : ""} type="button" onClick={() => setTheme("dark")}><Moon size={15} /> Dark</button><button className={theme === "light" ? "is-selected" : ""} type="button" onClick={() => setTheme("light")}><Sun size={15} /> Light</button></div></div>
              </section>
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>Services</h2><p>Availability reported by the Cloudflare Worker.</p></div><Activity size={17} /></div>
                <div className="settings-service"><Cloud size={17} /><span><strong>Worker API</strong><small>{healthError || (health?.status === "ok" ? "Connected" : "Not available")}</small></span><span className={`status-chip ${health?.status === "ok" ? "status-chip--ok" : "status-chip--warn"}`}>{health?.status === "ok" ? "ONLINE" : "OFFLINE"}</span></div>
                <div className="settings-service"><Sparkles size={17} /><span><strong>Workers AI</strong><small>{health?.aiConfigured ? "Binding configured; availability is checked when used." : "Optional · file management remains available"}</small></span><span className="status-chip status-chip--muted">{health ? health.aiConfigured ? "CONFIGURED" : "UNAVAILABLE" : "UNKNOWN"}</span></div>
                <div className="settings-service"><Database size={17} /><span><strong>Redis rate limiting</strong><small>Optional service, controlled by the Worker configuration.</small></span><span className="status-chip status-chip--muted">{health ? health.redisRateLimit ? "ENABLED" : "DISABLED" : "UNKNOWN"}</span></div>
              </section>
              <section className="section-block settings-section">
                <div className="section-heading"><div><h2>Account</h2><p>Signed in securely with Supabase Auth.</p></div></div>
                <div className="settings-line"><div><strong>{session.user.email}</strong><small>User ID · <code>{session.user.id}</code></small></div><button className="button button--secondary" type="button" onClick={() => void signOut()}><LogOut size={15} /> Sign out</button></div>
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
        </main>
        <footer className="workspace-footer">
          <span><ShieldCheck size={14} /> PRIVATE WORKSPACE</span>
          <span>AI processing uses the service configured for this project.</span>
          <button type="button" onClick={() => setPage("settings")}>Service settings <ChevronRight size={13} /></button>
        </footer>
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
                  <p className="muted-copy">Anyone with the URL can download the file until its expiry. Revoke access at any time.</p>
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

      {previewFile && (
        <DialogFrame title={`Preview ${previewFile.name}`} onClose={() => setPreviewFile(null)} className="dialog-panel--preview">
          <Suspense fallback={<LoadingMark label="Loading preview…" />}>
            <FilePreview file={previewFile} onClose={() => setPreviewFile(null)} />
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
              <div><span>AI INDEX</span><strong>{inspectedFile.indexed_at ? "Ready" : "Not indexed"}</strong></div>
              <div><span>CATEGORY</span><strong>{inspectedFile.category || "Uncategorized"}</strong></div>
            </div>
            <div className="detail-actions">
              <button className="button button--secondary" type="button" onClick={() => void generateCategory()} disabled={categoryBusy}>
                {categoryBusy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />} Suggest category
              </button>
              {isIndexable(inspectedFile) && (
                <button className="button button--secondary" type="button" onClick={() => void indexDocument(inspectedFile)} disabled={indexBusy}>
                  {indexBusy ? <LoaderCircle className="spin" size={15} /> : <FileSearch size={15} />} {inspectedFile.indexed_at ? "Re-index text" : "Index for AI"}
                </button>
              )}
            </div>
            {categorySuggestion && (
              <div className="suggestion-row">
                <span>Suggested: <strong>{categorySuggestion.category}</strong>{categorySuggestion.folder && <> · folder <strong>{categorySuggestion.folder}</strong></>}</span>
                <button className="button button--secondary" type="button" onClick={() => void acceptCategory()}><Check size={14} /> Apply category</button>
              </div>
            )}
            <section className="summary-section">
              <div className="summary-section__heading"><h3>Document summary</h3><label className="language-select"><span className="sr-only">Summary language</span><select value={summaryLanguage} onChange={(event) => setSummaryLanguage(event.target.value as "en" | "ta")}><option value="en">English</option><option value="ta">தமிழ்</option></select></label></div>
              <div className="summary-actions">
                <button className={`text-button ${summaryMode === "short" ? "is-active" : ""}`} type="button" onClick={() => void generateSummary("short")} disabled={summaryBusy}>Short</button>
                <button className={`text-button ${summaryMode === "detailed" ? "is-active" : ""}`} type="button" onClick={() => void generateSummary("detailed")} disabled={summaryBusy}>Detailed</button>
                {summaryBusy && <LoaderCircle className="spin" size={15} />}
              </div>
              {summaryError && <p className="inline-notice inline-notice--error" role="alert">{summaryError}</p>}
              {summary ? <p className="summary-copy">{summary}</p> : !summaryBusy && <p className="muted-copy">Generate a summary from indexed document text.</p>}
              {summary && (
                <Suspense fallback={null}><SpeechControls text={summary} language={summaryLanguage} /></Suspense>
              )}
            </section>
          </div>
        </DialogFrame>
      )}
      <FloatingAssistant token={token} initiallyOpen={initialAssistantOpen} />
      <DownloadDialog open={downloadsOpen} initialPlatform={downloadPlatform} onClose={() => setDownloadsOpen(false)} />
    </div>
  );
}

function SharedDownload({ token }: { token: string }) {
  const [share, setShare] = useState<Awaited<ReturnType<typeof import("./lib/api").getPublicShare>> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getPublicShare(token)
      .then((result) => { if (active) setShare(result); })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason, "This link is invalid or expired.")); });
    return () => { active = false; };
  }, [token]);

  return (
    <main className="shared-download">
      <div className="shared-download__brand"><><img className="brand-logo brand-logo--dark" src="/brand/logo-horizontal-dark.svg" alt="Nimbryxa AI" /><img className="brand-logo brand-logo--light" src="/brand/logo-horizontal-light.svg" alt="Nimbryxa AI" /></></div>
      <section className="shared-download__card">
        <span className={`shared-download__icon ${share ? "" : "shared-download__icon--error"}`}>{share ? <FileText size={26} /> : error ? <AlertCircle size={26} /> : <LoaderCircle className="spin" size={24} />}</span>
        <h1>{share ? "A file was shared with you." : error ? "This link is unavailable." : "Checking secure link…"}</h1>
        {share ? (
          <>
            <p className="shared-download__name">{share.name}</p>
            <p className="muted-copy">Read-only download · Expires {displayDate(share.expires_at)}</p>
            <a className="button button--primary button--wide" href={share.download_url} download={share.name}><Download size={16} /> Download file</a>
          </>
        ) : error ? <p className="inline-notice inline-notice--error">{error}</p> : <p className="muted-copy">Validating the share token…</p>}
      </section>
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

  if (shareToken) return <SharedDownload token={shareToken} />;
  if (isVerificationCallback.current && !authReady) return <main className="auth-loading"><LoadingMark label="Verifying your email…" /></main>;
  if (!authReady) return <main className="auth-loading"><LoadingMark label="Connecting to your account…" /></main>;
  if (!session && !hasSupabaseConfig && authMode) return <SetupScreen />;
  if (!session && !authMode) return (
    <PublicHome
      onGetStarted={() => openAuthScreen("register")}
      onSignIn={() => openAuthScreen("login")}
      onOpenAssistant={() => openAuthScreen("login", true)}
    />
  );
  if (!session) return (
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
  );
  if (recovery) return (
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
  );
  return <AccountWorkspace session={session} initialAssistantOpen={assistantReturn} />;
}
