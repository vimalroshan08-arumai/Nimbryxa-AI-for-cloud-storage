import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Clock3,
  Download,
  FileSearch,
  FileText,
  Folder,
  Home,
  FolderTree,
  Image,
  Menu,
  MessageSquareText,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  Volume2,
  X,
  type LucideIcon,
} from "lucide-react";
import DownloadDialog, { detectDownloadPlatform, type DownloadPlatform } from "./DownloadDialog";
import "./PublicHome.css";

type Props = {
  onGetStarted: () => void;
  onSignIn: () => void;
  onOpenAssistant: () => void;
};

const features: Array<{ title: string; description: string; icon: LucideIcon }> = [
  {
    title: "Keep files private",
    description: "Store documents in a private workspace tied to your account.",
    icon: ShieldCheck,
  },
  {
    title: "Find files by meaning",
    description: "Search indexed documents, image descriptions, and sampled video scenes in English or Tamil.",
    icon: FileSearch,
  },
  {
    title: "Ask My Files",
    description: "Get answers from indexed content, with source references when available.",
    icon: MessageSquareText,
  },
  {
    title: "Summarize supported files",
    description: "Create short or detailed summaries from indexed documents, images, and video scenes.",
    icon: FileText,
  },
  {
    title: "Review suggestions",
    description: "Choose whether to apply category and folder suggestions for your files.",
    icon: FolderTree,
  },
  {
    title: "Listen in English or Tamil",
    description: "Use available browser voices with play, pause, resume, stop, speed, and voice controls.",
    icon: Volume2,
  },
  {
    title: "Share read-only links",
    description: "Create expiring download links and revoke access from your workspace.",
    icon: Share2,
  },
  {
    title: "Preview and organize",
    description: "Create folders, rename and move items, and preview supported files.",
    icon: Image,
  },
];

const steps = [
  {
    title: "Create and verify your account",
    description: "Sign up with email and password, then verify your email before signing in.",
  },
  {
    title: "Upload and organize",
    description: "Add files to your private workspace and organize them into folders.",
  },
  {
    title: "Search, summarize, and ask",
    description: "Search indexed content, create summaries, and ask questions about your files.",
  },
];

const downloadOptions: Array<{ platform: DownloadPlatform; label: string }> = [
  { platform: "android", label: "Download for Android" },
  { platform: "windows", label: "Download for Windows" },
  { platform: "macos", label: "Download for macOS" },
  { platform: "ios", label: "Download for iPhone / iPad" },
  { platform: "linux", label: "Download for Linux" },
];

function DownloadMenu({ onSelect }: { onSelect: (platform: DownloadPlatform) => void }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const currentPlatform = detectDownloadPlatform();

  return (
    <details className="public-home__download-menu" ref={menuRef}>
      <summary><Download size={15} aria-hidden="true" /> Download App <ChevronDown size={14} aria-hidden="true" /></summary>
      <div className="public-home__download-options">
        {downloadOptions.map(({ platform, label }) => (
          <button type="button" key={platform} onClick={() => {
            if (menuRef.current) menuRef.current.open = false;
            onSelect(platform);
          }}>
            <span>{label}</span>
            {platform === currentPlatform && <small>Your platform</small>}
          </button>
        ))}
      </div>
    </details>
  );
}

function ProductPreview() {
  return (
    <div
      className="home-preview"
      role="img"
      aria-label="Sample workspace preview. It contains no user files or personal data."
    >
      <div className="home-preview__topline">
        <span className="home-preview__window-dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="home-preview__sample">Sample workspace</span>
      </div>
      <div className="home-preview__app">
        <aside className="home-preview__sidebar">
          <img src="/brand/logo-horizontal-dark.svg" alt="" />
          <div className="home-preview__nav-item home-preview__nav-item--active"><Home size={14} aria-hidden="true" />Home</div>
          <div className="home-preview__nav-item"><Folder size={14} aria-hidden="true" />My files</div>
          <div className="home-preview__nav-item"><Clock3 size={14} aria-hidden="true" />Recent</div>
          <div className="home-preview__nav-item"><Share2 size={14} aria-hidden="true" />Shared links</div>
          <div className="home-preview__nav-item"><FileSearch size={14} aria-hidden="true" />AI Search</div>
          <div className="home-preview__nav-item"><MessageSquareText size={14} aria-hidden="true" />Ask My Files</div>
          <div className="home-preview__nav-item"><Trash2 size={14} aria-hidden="true" />Trash</div>
        </aside>
        <div className="home-preview__workspace">
          <div className="home-preview__toolbar">
            <div className="home-preview__search"><FileSearch size={14} aria-hidden="true" />Search files</div>
            <span className="home-preview__upload"><Upload size={13} aria-hidden="true" />Upload</span>
          </div>
          <div className="home-preview__heading">
            <div>
              <h2>Your files</h2>
              <p>Folders and recent files, all in one place.</p>
            </div>
          </div>
          <div className="home-preview__content">
            <div className="home-preview__empty">
              <span className="home-preview__empty-icon"><Folder size={21} aria-hidden="true" /></span>
              <strong>Your workspace is ready</strong>
              <span>Upload your first file to get started.</span>
            </div>
            <div className="home-preview__ask">
              <div className="home-preview__ask-title"><MessageSquareText size={15} aria-hidden="true" /><strong>Ask My Files</strong></div>
              <p>Ask questions about your indexed files.</p>
              <div className="home-preview__ask-input"><span>Ask about your documents</span><ArrowRight size={14} aria-hidden="true" /></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PublicHome({ onGetStarted, onSignIn, onOpenAssistant }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloadPlatform, setDownloadPlatform] = useState<DownloadPlatform>(detectDownloadPlatform);

  useEffect(() => {
    document.documentElement.classList.add("public-home-scroll");
    return () => document.documentElement.classList.remove("public-home-scroll");
  }, []);

  function closeMenu() {
    setMenuOpen(false);
  }

  function openDownloads(platform: DownloadPlatform) {
    setDownloadPlatform(platform);
    setDownloadsOpen(true);
    closeMenu();
  }

  return (
    <>
    <div className="public-home">
      <a className="public-home__skip" href="#home-content">Skip to content</a>
      <header className="public-home__header">
        <div className="public-home__header-inner">
          <a className="public-home__brand" href="#top" aria-label="Nimbryxa AI home" onClick={closeMenu}>
            <img src="/brand/logo-horizontal-dark.svg" alt="Nimbryxa AI" />
          </a>
          <button
            className="public-home__menu-toggle"
            type="button"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-controls="public-home-navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
          <nav id="public-home-navigation" className={`public-home__nav ${menuOpen ? "is-open" : ""}`} aria-label="Main navigation">
            <a href="#features" onClick={closeMenu}>Features</a>
            <a href="#how-it-works" onClick={closeMenu}>How It Works</a>
            <a href="#assistant" onClick={closeMenu}>AI Assistant</a>
            <div className="public-home__mobile-actions">
              <DownloadMenu onSelect={openDownloads} />
              <button className="public-home__button public-home__button--secondary" type="button" onClick={() => { closeMenu(); onSignIn(); }}>Sign In</button>
              <button className="public-home__button public-home__button--primary" type="button" onClick={() => { closeMenu(); onGetStarted(); }}>Get Started</button>
            </div>
          </nav>
          <div className="public-home__header-actions">
            <DownloadMenu onSelect={openDownloads} />
            <button className="public-home__sign-in" type="button" onClick={onSignIn}>Sign In</button>
            <button className="public-home__button public-home__button--primary" type="button" onClick={onGetStarted}>Get Started</button>
          </div>
        </div>
      </header>

      <main id="home-content">
        <section className="public-home__hero" id="top" aria-labelledby="home-title">
          <div className="public-home__hero-inner">
            <div className="public-home__hero-copy">
              <h1 id="home-title">Your files, easier to find.</h1>
              <p className="public-home__lead">
                Keep documents in a private workspace. Search indexed content, create summaries, and ask questions in English or Tamil.
              </p>
              <div className="public-home__hero-actions">
                <button className="public-home__button public-home__button--primary public-home__button--large" type="button" onClick={onGetStarted}>
                  Get Started Free <ArrowRight size={17} aria-hidden="true" />
                </button>
                <button className="public-home__button public-home__button--secondary public-home__button--large" type="button" onClick={onSignIn}>Sign In</button>
              </div>
              <div className="public-home__hero-note"><ShieldCheck size={15} aria-hidden="true" /> Private by default</div>
            </div>
            <ProductPreview />
          </div>
        </section>

        <section className="public-home__section public-home__features" id="features" aria-labelledby="features-title">
          <div className="public-home__section-inner">
            <div className="public-home__section-heading">
              <h2 id="features-title">Your files, all in one place</h2>
              <p>Organize your workspace, then use document tools when you need them.</p>
            </div>
            <div className="public-home__feature-grid">
              {features.map(({ title, description, icon: Icon }) => (
                <article className="public-home__feature" key={title}>
                  <span className="public-home__feature-icon"><Icon size={20} strokeWidth={1.7} aria-hidden="true" /></span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="public-home__section public-home__steps" id="how-it-works" aria-labelledby="steps-title">
          <div className="public-home__section-inner">
            <div className="public-home__section-heading">
              <h2 id="steps-title">A simple way to get started</h2>
              <p>Bring your files together and find more ways to work with them.</p>
            </div>
            <div className="public-home__steps-grid">
              {steps.map(({ title, description }) => (
                <article className="public-home__step" key={title}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="public-home__section public-home__assistant" id="assistant" aria-labelledby="assistant-title">
          <div className="public-home__assistant-inner">
            <div className="public-home__assistant-copy">
              <h2 id="assistant-title">Ask My Files about your documents</h2>
              <p>Ask in English or Tamil. Answers are grounded in indexed content, with source references when available.</p>
              <div className="public-home__questions" aria-label="Example questions">
                <p>“Find my January project report”</p>
                <p lang="ta">“என்னுடைய project report எங்கே இருக்கு?”</p>
              </div>
              <button className="public-home__button public-home__button--primary" type="button" onClick={onOpenAssistant}>
                Open Ask My Files <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        <section className="public-home__close" aria-labelledby="close-title">
          <div className="public-home__close-inner">
            <div>
              <h2 id="close-title">Make space for what matters.</h2>
              <p>Start with a verified account and a private workspace for your documents.</p>
            </div>
            <div className="public-home__close-actions">
              <button className="public-home__button public-home__button--primary" type="button" onClick={onGetStarted}>Get Started Free</button>
              <button className="public-home__button public-home__button--secondary" type="button" onClick={onSignIn}>Sign In</button>
            </div>
          </div>
          <footer className="public-home__footer">
            <a href="#top" aria-label="Nimbryxa AI, back to top"><img src="/brand/logo-horizontal-dark.svg" alt="Nimbryxa AI" /></a>
            <nav aria-label="Footer navigation">
              <a href="#features">Features</a>
              <a href="#how-it-works">How It Works</a>
              <a href="#assistant">AI Assistant</a>
              <button type="button" onClick={onSignIn}>Sign In</button>
            </nav>
            <span>© {new Date().getFullYear()} Nimbryxa AI</span>
          </footer>
        </section>
      </main>
    </div>
    <DownloadDialog open={downloadsOpen} initialPlatform={downloadPlatform} onClose={() => setDownloadsOpen(false)} />
    </>
  );
}
