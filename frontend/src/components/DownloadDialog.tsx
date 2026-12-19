import { useEffect, useRef, useState } from "react";
import {
  Apple,
  Download,
  ExternalLink,
  FileDown,
  Laptop,
  Smartphone,
  X,
} from "lucide-react";
import "./DownloadDialog.css";

export type DownloadPlatform = "android" | "windows" | "macos" | "ios" | "linux" | "pwa";

type PlatformInfo = {
  id: DownloadPlatform;
  label: string;
  description: string;
  icon: typeof Smartphone;
  matches: (name: string) => boolean;
};

const platforms: PlatformInfo[] = [
  { id: "android", label: "Android", description: "APK or Google Play", icon: Smartphone, matches: (name) => /\.apk$/i.test(name) },
  { id: "windows", label: "Windows", description: "EXE or MSI installer", icon: Laptop, matches: (name) => /\.(exe|msi)$/i.test(name) },
  { id: "macos", label: "macOS", description: "DMG installer", icon: Apple, matches: (name) => /\.dmg$/i.test(name) },
  { id: "ios", label: "iPhone / iPad", description: "App Store or TestFlight", icon: Smartphone, matches: () => false },
  { id: "linux", label: "Linux", description: "AppImage or DEB package", icon: Laptop, matches: (name) => /\.(appimage|deb)$/i.test(name) },
  { id: "pwa", label: "Web app", description: "Install from your browser", icon: FileDown, matches: () => false },
];

type ReleaseAsset = { name: string; size: number | null; url: string };
type Release = { tag: string; pageUrl: string | null; assets: ReleaseAsset[] };
type ReleaseState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; release: Release | null };

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type PwaState = { available: boolean; installed: boolean };
let deferredInstallPrompt: InstallPromptEvent | null = null;
let pwaInstalled = false;
const pwaSubscribers = new Set<() => void>();

function notifyPwaSubscribers() {
  pwaSubscribers.forEach((subscriber) => subscriber());
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event as InstallPromptEvent;
    notifyPwaSubscribers();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    pwaInstalled = true;
    notifyPwaSubscribers();
  });
}

const releasesUrl = "https://api.github.com/repos/vimalroshan08-arumai/Nimbryxa-AI-for-cloud-storage/releases/latest";
const releasePath = "/vimalroshan08-arumai/Nimbryxa-AI-for-cloud-storage/releases/";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function trustedGithubUrl(value: unknown, allowedPath: (path: string) => boolean): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "github.com" || !allowedPath(url.pathname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function parseRelease(value: unknown): Release {
  if (!isRecord(value) || typeof value.tag_name !== "string" || !Array.isArray(value.assets)) {
    throw new Error("The release service returned an unexpected response.");
  }
  const assets = value.assets.flatMap((item): ReleaseAsset[] => {
    if (!isRecord(item) || typeof item.name !== "string") return [];
    const url = trustedGithubUrl(item.browser_download_url, (path) =>
      path.startsWith(`${releasePath}download/`));
    if (!url) return [];
    return [{
      name: item.name,
      size: typeof item.size === "number" && Number.isFinite(item.size) && item.size >= 0 ? item.size : null,
      url,
    }];
  });
  return {
    tag: value.tag_name,
    pageUrl: trustedGithubUrl(value.html_url, (path) => path.startsWith(releasePath)),
    assets,
  };
}

export function detectDownloadPlatform(): DownloadPlatform {
  if (typeof navigator === "undefined") return "windows";
  const agent = `${navigator.userAgent} ${navigator.platform}`.toLowerCase();
  if (/android/.test(agent)) return "android";
  if (/iphone|ipad|ipod/.test(agent) || (/macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return "ios";
  if (/win/.test(agent)) return "windows";
  if (/mac/.test(agent)) return "macos";
  if (/linux|x11/.test(agent)) return "linux";
  return "windows";
}

function formatSize(bytes: number | null): string | null {
  if (bytes === null) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

function usePwaState(): PwaState {
  const [state, setState] = useState<PwaState>({
    available: Boolean(deferredInstallPrompt),
    installed: pwaInstalled,
  });
  useEffect(() => {
    const update = () => setState({ available: Boolean(deferredInstallPrompt), installed: pwaInstalled });
    pwaSubscribers.add(update);
    update();
    return () => { pwaSubscribers.delete(update); };
  }, []);
  return state;
}

export default function DownloadDialog({
  open,
  initialPlatform,
  onClose,
}: {
  open: boolean;
  initialPlatform: DownloadPlatform;
  onClose: () => void;
}) {
  const [selectedPlatform, setSelectedPlatform] = useState(initialPlatform);
  const [releaseState, setReleaseState] = useState<ReleaseState>({ status: "loading" });
  const [retry, setRetry] = useState(0);
  const [pwaNotice, setPwaNotice] = useState("");
  const pwa = usePwaState();
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setSelectedPlatform(initialPlatform);
    setPwaNotice("");
  }, [open, initialPlatform]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setReleaseState({ status: "loading" });
    void fetch(releasesUrl, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    }).then(async (response) => {
      if (response.status === 404) {
        setReleaseState({ status: "ready", release: null });
        return;
      }
      if (!response.ok) throw new Error(`Release information is unavailable (HTTP ${response.status}).`);
      setReleaseState({ status: "ready", release: parseRelease(await response.json()) });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setReleaseState({
        status: "error",
        message: error instanceof Error ? error.message : "Release information could not be loaded.",
      });
    });
    return () => controller.abort();
  }, [open, retry]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusableSelector = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusable = () => dialog?.querySelectorAll<HTMLElement>(focusableSelector) ?? [];
    (focusable()[0] ?? dialog)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && document.activeElement === items[0]) {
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
      previousFocus?.focus();
    };
  }, [open]);

  if (!open) return null;

  const selected = platforms.find((platform) => platform.id === selectedPlatform) ?? platforms[0];
  const asset = releaseState.status === "ready" && releaseState.release
    ? releaseState.release.assets.find((item) => selected.matches(item.name)
      && (selected.id !== "linux" || /\.(appimage|deb)$/i.test(item.name)))
    : undefined;

  async function installPwa() {
    const prompt = deferredInstallPrompt;
    if (!prompt) return;
    deferredInstallPrompt = null;
    notifyPwaSubscribers();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      setPwaNotice(choice.outcome === "accepted" ? "Installation was accepted by your browser." : "Installation was cancelled.");
    } catch {
      setPwaNotice("Your browser could not start installation. Use its Install app or Add to Home Screen menu.");
    }
  }

  return (
    <div className="dialog-scrim download-scrim" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="dialog-panel download-dialog"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-dialog-title"
        tabIndex={-1}
      >
        <header className="download-dialog__header">
          <div>
            <p className="download-dialog__eyebrow">Nimbryxa AI apps</p>
            <h2 id="download-dialog-title">Download Nimbryxa AI</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close downloads" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <p className="download-dialog__intro">Choose a platform. Published files link directly to their verified GitHub release asset.</p>
        <div className="download-dialog__platforms" aria-label="Available platforms">
          {platforms.map(({ id, label, description, icon: Icon }) => (
            <button
              className={`download-platform ${selectedPlatform === id ? "is-selected" : ""}`}
              type="button"
              key={id}
              aria-pressed={selectedPlatform === id}
              onClick={() => { setSelectedPlatform(id); setPwaNotice(""); }}
            >
              <span className="download-platform__icon"><Icon size={18} aria-hidden="true" /></span>
              <span className="download-platform__copy"><strong>{label}</strong><small>{description}</small></span>
              {id === detectDownloadPlatform() && <span className="download-platform__badge">Your platform</span>}
            </button>
          ))}
        </div>
        <section className="download-dialog__detail" aria-live="polite">
          <div className="download-dialog__detail-heading">
            <div>
              <p className="download-dialog__eyebrow">{selected.label}</p>
              <h3>{selectedPlatform === "pwa" ? "Install the web app" : `${selected.label} download`}</h3>
            </div>
            {selectedPlatform !== "pwa" && releaseState.status === "ready" && releaseState.release && (
              <span className="download-dialog__version">{releaseState.release.tag}</span>
            )}
          </div>

          {selectedPlatform === "pwa" ? (
            <div className="download-dialog__availability">
              {pwa.installed ? (
                <p className="download-dialog__status">Nimbryxa AI is installed on this device.</p>
              ) : pwa.available ? (
                <>
                  <p>Your browser can install Nimbryxa AI as a web app.</p>
                  <button className="button button--primary" type="button" onClick={() => void installPwa()}>
                    <Download size={15} aria-hidden="true" /> Install web app
                  </button>
                </>
              ) : (
                <p>
                  {selectedPlatform === "pwa" && detectDownloadPlatform() === "ios"
                    ? "In Safari, use Share, then Add to Home Screen."
                    : "Use your browser’s Install app or Add to Home Screen menu when it is available."}
                </p>
              )}
              {pwaNotice && <p className="download-dialog__status" role="status">{pwaNotice}</p>}
              <p className="download-dialog__note">The installable web app uses this site. It does not cache private files or API responses.</p>
            </div>
          ) : releaseState.status === "loading" ? (
            <p className="download-dialog__status">Checking published releases…</p>
          ) : releaseState.status === "error" ? (
            <div className="download-dialog__availability">
              <p className="download-dialog__error" role="alert">{releaseState.message}</p>
              <button className="button button--secondary" type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button>
            </div>
          ) : asset && releaseState.release ? (
            <div className="download-dialog__availability">
              <a className="button button--primary download-dialog__download" href={asset.url} target="_blank" rel="noopener noreferrer">
                <Download size={16} aria-hidden="true" /> Download {asset.name}
              </a>
              <p className="download-dialog__meta">
                {releaseState.release.tag}
                {formatSize(asset.size) ? ` · ${formatSize(asset.size)}` : ""}
                {selectedPlatform === "macos" && /arm64|aarch64/i.test(asset.name) ? " · Apple silicon" : ""}
                {selectedPlatform === "macos" && /x64|x86_64/i.test(asset.name) ? " · Intel" : ""}
              </p>
              {releaseState.release.pageUrl && (
                <a className="download-dialog__release-link" href={releaseState.release.pageUrl} target="_blank" rel="noopener noreferrer">
                  View release notes <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
            </div>
          ) : (
            <div className="download-dialog__availability">
              <p className="download-dialog__coming-soon">Coming soon</p>
              <p>
                {releaseState.release
                  ? `There is no ${selected.description} artifact in the latest published release.`
                  : "No native app release has been published yet. Store links will appear here after publication."}
              </p>
            </div>
          )}
        </section>
      </section>
    </div>
  );
}
