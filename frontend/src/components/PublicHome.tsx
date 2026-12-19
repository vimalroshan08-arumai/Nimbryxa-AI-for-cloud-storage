import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BrainCircuit,
  ChevronDown,
  Download,
  FileSearch,
  FileText,
  FolderTree,
  Image,
  Menu,
  MessageSquareText,
  Share2,
  ShieldCheck,
  Sparkles,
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
    title: "Keep documents in private storage",
    description: "Files live in a private Supabase Storage bucket with user-scoped access.",
    icon: ShieldCheck,
  },
  {
    title: "Find files by meaning",
    description: "Search indexed documents, image descriptions, and sampled video scenes in English or Tamil.",
    icon: FileSearch,
  },
  {
    title: "Ask indexed documents",
    description: "Get answers grounded in retrieved passages, with file names and page references.",
    icon: MessageSquareText,
  },
  {
    title: "Summarize supported files",
    description: "Create short or detailed summaries from indexed documents, images, and video scenes.",
    icon: FileText,
  },
  {
    title: "Review category suggestions",
    description: "See category and folder suggestions, then choose whether to apply them.",
    icon: FolderTree,
  },
  {
    title: "Listen in English or Tamil",
    description: "Use available browser voices with play, pause, resume, stop, speed, and voice controls.",
    icon: Volume2,
  },
  {
    title: "Share read-only links",
    description: "Create expiring links for a file and revoke them from your workspace.",
    icon: Share2,
  },
  {
    title: "Preview and organize files",
    description: "Create folders, rename and move items, and preview supported text, image, and PDF files.",
    icon: Image,
  },
];

const steps = [
  {
    title: "Create and verify your account",
    description: "Sign up with email and password, then verify your email before signing in.",
  },
  {
    title: "Upload your documents",
    description: "Add files to your private workspace and organize them into folders.",
  },
  {
    title: "Search, summarize, and ask",
    description: "Use indexed documents and media descriptions to find passages, create summaries, and ask questions.",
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
      aria-label="Product preview of the Nimbryxa dashboard, showing an empty file workspace and Ask My Files."
    >
      <div className="home-preview__topline">
        <span className="home-preview__window-dots" aria-hidden="true"><i /><i /><i /></span>
        <span>Product preview</span>
        <span className="home-preview__private"><ShieldCheck size={13} aria-hidden="true" /> Private workspace</span>
      </div>
      <div className="home-preview__app">
        <aside className="home-preview__sidebar">
          <img src="/brand/logo-horizontal-dark.svg" alt="" />
          <div className="home-preview__nav-item home-preview__nav-item--active">Overview</div>
          <div className="home-preview__nav-item">All files</div>
          <div className="home-preview__nav-item">Recent</div>
          <div className="home-preview__nav-item">Shared links</div>
          <div className="home-preview__nav-label">INTELLIGENCE</div>
          <div className="home-preview__nav-item"><FileSearch size={14} aria-hidden="true" /> AI Search</div>
          <div className="home-preview__nav-item"><MessageSquareText size={14} aria-hidden="true" /> Ask My Files</div>
          <div className="home-preview__nav-item">Trash</div>
        </aside>
        <div className="home-preview__workspace">
          <div className="home-preview__heading">
            <div>
              <span className="home-preview__eyebrow">YOUR WORKSPACE</span>
              <h2>Your files</h2>
              <p>Manage and find files in your private workspace.</p>
            </div>
            <span className="home-preview__ready"><span /> Ready for your files</span>
          </div>
          <div className="home-preview__content">
            <div className="home-preview__empty">
              <span className="home-preview__empty-icon"><FileText size={21} aria-hidden="true" /></span>
              <strong>Your documents will appear here</strong>
              <span>Upload files to start organizing your workspace.</span>
            </div>
            <div className="home-preview__ask">
              <div className="home-preview__ask-title"><Sparkles size={15} aria-hidden="true" /><strong>Ask My Files</strong></div>
              <p>Ask a question about documents you have indexed.</p>
              <div className="home-preview__ask-input"><span>Ask about your documents</span><ArrowRight size={14} aria-hidden="true" /></div>
            </div>
          </div>
          <div className="home-preview__footer"><span><ShieldCheck size={13} aria-hidden="true" /> Files are private by default</span><span>AI tools use indexed documents</span></div>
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
              <p className="public-home__eyebrow"><span /> AI-assisted cloud file storage</p>
              <h1 id="home-title"><span>Your Files.</span><span>Your Intelligence.</span></h1>
              <p className="public-home__lead">
                Store files privately, then search, summarize, and ask questions about indexed documents in English or Tamil.
              </p>
              <div className="public-home__hero-actions">
                <button className="public-home__button public-home__button--primary public-home__button--large" type="button" onClick={onGetStarted}>
                  Get Started Free <ArrowRight size={17} aria-hidden="true" />
                </button>
                <button className="public-home__button public-home__button--secondary public-home__button--large" type="button" onClick={onSignIn}>Sign In</button>
              </div>
              <div className="public-home__hero-note"><ShieldCheck size={15} aria-hidden="true" /> Private Supabase storage · Cloudflare Workers AI when configured</div>
            </div>
            <ProductPreview />
          </div>
        </section>

        <section className="public-home__section public-home__features" id="features" aria-labelledby="features-title">
          <div className="public-home__section-inner">
            <div className="public-home__section-heading">
              <p className="public-home__eyebrow">Storage and intelligence</p>
              <h2 id="features-title">Work with every document</h2>
              <p>One private workspace for file management and document tools.</p>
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
              <p className="public-home__eyebrow">A clear workflow</p>
              <h2 id="steps-title">From upload to an answer</h2>
              <p>Your files stay in your account while you organize and work with them.</p>
            </div>
            <div className="public-home__steps-grid">
              {steps.map(({ title, description }, index) => (
                <article className="public-home__step" key={title}>
                  <span className="public-home__step-number">0{index + 1}</span>
                  <div className="public-home__step-rule" aria-hidden="true" />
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
              <p className="public-home__eyebrow"><BrainCircuit size={15} aria-hidden="true" /> Ask My Files</p>
              <h2 id="assistant-title">Get answers from your documents</h2>
              <p>Ask in English or Tamil. Answers use relevant indexed passages and cite the source files and pages.</p>
              <div className="public-home__questions" aria-label="Example questions">
                <p>“Find my January project report”</p>
                <p lang="ta">“என்னுடைய project report எங்கே இருக்கு?”</p>
              </div>
              <button className="public-home__button public-home__button--primary" type="button" onClick={onOpenAssistant}>
                Open AI Assistant <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="public-home__assistant-panel" aria-label="Ask My Files interface preview">
              <div className="public-home__assistant-panel-head">
                <span className="public-home__assistant-mark"><Sparkles size={17} aria-hidden="true" /></span>
                <div><strong>Ask My Files</strong><span>Answers from your indexed documents</span></div>
              </div>
              <div className="public-home__assistant-empty">
                <MessageSquareText size={24} aria-hidden="true" />
                <p>Your answers and source references appear here after you ask about your files.</p>
              </div>
              <div className="public-home__assistant-field"><span>Ask about your documents</span><span className="public-home__assistant-send"><ArrowRight size={15} aria-hidden="true" /></span></div>
            </div>
          </div>
        </section>

        <section className="public-home__close" aria-labelledby="close-title">
          <div className="public-home__close-inner">
            <div>
              <p className="public-home__eyebrow">Nimbryxa AI</p>
              <h2 id="close-title">Ready to organize your files?</h2>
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
