import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Headset, LoaderCircle, MessageCircle, Send, Trash2, X } from "lucide-react";
import { askSupport, type SupportLanguage } from "../lib/api";
import "./CustomerCareAssistant.css";

type HelpArticle = {
  question: Record<SupportLanguage, string>;
  answer: Record<SupportLanguage, string>;
};

type SupportMessage = {
  id: string;
  question: string;
  answer?: string;
};

const helpArticles: HelpArticle[] = [
  {
    question: { en: "How do I upload files?", ta: "கோப்புகளை எப்படிப் பதிவேற்றுவது?" },
    answer: {
      en: "In My files, choose New → Upload files. You can also drag files into the workspace. PDF and TXT documents can be indexed for AI; scanned PDFs need OCR before they can be indexed.",
      ta: "My files-ல் New → Upload files என்பதைத் தேர்ந்தெடுக்கவும். கோப்புகளை workspace-க்குள் இழுத்தும் பதிவேற்றலாம். PDF மற்றும் TXT ஆவணங்களை AI-க்காக index செய்யலாம்; scan செய்யப்பட்ட PDF-க்கு index செய்வதற்கு முன் OCR தேவை.",
    },
  },
  {
    question: { en: "How do I share a file?", ta: "கோப்பைப் பகிர்வது எப்படி?" },
    answer: {
      en: "Open the file’s actions menu in My files and choose Create share link. Choose an expiry, then create the read-only download link. Revoke it any time from Shared links.",
      ta: "My files-ல் கோப்பின் actions menu-வைத் திறந்து Create share link என்பதைத் தேர்ந்தெடுக்கவும். காலாவதி நேரத்தைத் தேர்ந்தெடுத்து, பதிவிறக்கத்திற்கு மட்டும் பயன்படும் இணைப்பை உருவாக்கவும். Shared links-ல் எப்போது வேண்டுமானாலும் அதை revoke செய்யலாம்.",
    },
  },
  {
    question: { en: "How do I reset my password?", ta: "கடவுச்சொல்லை மீட்டமைப்பது எப்படி?" },
    answer: {
      en: "On the Sign In screen, choose Forgot password?, enter your account email, and follow the reset link Supabase emails you. If it does not arrive, check your spam folder.",
      ta: "Sign In திரையில் Forgot password? என்பதைத் தேர்ந்தெடுத்து, உங்கள் கணக்கு மின்னஞ்சலை உள்ளிட்டு, Supabase அனுப்பும் reset link-ஐப் பின்பற்றவும். மின்னஞ்சல் வரவில்லை என்றால் spam folder-ஐப் பார்க்கவும்.",
    },
  },
  {
    question: { en: "How does Ask My Files work?", ta: "Ask My Files எப்படி வேலை செய்கிறது?" },
    answer: {
      en: "Index selectable text from a PDF, TXT, or DOCX file, then ask a question in Ask My Files. Answers use matching indexed passages and show file names and page references when available. It does not answer from files that have not been indexed.",
      ta: "PDF, TXT அல்லது DOCX கோப்பிலிருந்து தேர்ந்தெடுக்கக்கூடிய உரையை index செய்து, Ask My Files-ல் கேள்வி கேளுங்கள். பொருந்தும் indexed உரையைப் பயன்படுத்தி பதிலளிக்கும்; கிடைத்தால் கோப்புப் பெயர் மற்றும் பக்க எண்ணையும் காட்டும். Index செய்யாத கோப்பிலிருந்து பதில் கிடைக்காது.",
    },
  },
  {
    question: { en: "Why is my file not processing?", ta: "என் கோப்பு ஏன் செயலாக்கப்படவில்லை?" },
    answer: {
      en: "AI indexing currently uses selectable text from PDF and TXT files. Scanned PDFs contain images rather than selectable text and need OCR, which is not built into this workflow. Your file can remain stored even if AI processing is unavailable.",
      ta: "AI indexing தற்போது PDF மற்றும் TXT கோப்புகளில் தேர்ந்தெடுக்கக்கூடிய உரையைப் பயன்படுத்துகிறது. Scan செய்யப்பட்ட PDF-களில் தேர்ந்தெடுக்கக்கூடிய உரைக்கு பதிலாகப் படங்கள் இருக்கும்; இந்த workflow-ல் இல்லாத OCR தேவைப்படும். AI செயலாக்கம் கிடைக்காவிட்டாலும் உங்கள் கோப்பு சேமிக்கப்பட்டிருக்கும்.",
    },
  },
  {
    question: { en: "How do I install the app?", ta: "செயலியை நிறுவுவது எப்படி?" },
    answer: {
      en: "Use your browser’s install option to add the Nimbryxa web app when available. On iPhone or iPad, open the site in Safari and choose Share → Add to Home Screen. Native platform downloads appear only when a real release is available; otherwise the download menu says Coming soon.",
      ta: "உங்கள் browser-ல் install விருப்பம் கிடைத்தால் Nimbryxa web app-ஐ நிறுவலாம். iPhone அல்லது iPad-ல் Safari-ல் தளத்தைத் திறந்து Share → Add to Home Screen என்பதைத் தேர்ந்தெடுக்கவும். உண்மையான native release கிடைக்கும்போது மட்டுமே platform download தோன்றும்; இல்லையெனில் Coming soon எனக் காட்டப்படும்.",
    },
  },
];

function supportErrorMessage(error: unknown) {
  if (typeof error === "object" && error !== null && "status" in error && error.status === 429) {
    return "Support requests are temporarily rate-limited. Please wait a little and try again; the help topics below are still available.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "AI Support is unavailable right now. Try a built-in help topic below.";
}

export default function CustomerCareAssistant({
  open,
  paired = false,
  onOpen,
  onClose,
  restoreFocusOnClose = true,
}: {
  open: boolean;
  paired?: boolean;
  onOpen: () => void;
  onClose: () => void;
  restoreFocusOnClose?: boolean;
}) {
  const [language, setLanguage] = useState<SupportLanguage>("en");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [helpOpen, setHelpOpen] = useState(true);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const wasOpen = useRef(false);
  const messagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      titleRef.current?.focus();
      wasOpen.current = true;
    } else if (wasOpen.current) {
      if (restoreFocusOnClose) launcherRef.current?.focus();
      wasOpen.current = false;
    }
  }, [open, restoreFocusOnClose]);

  useEffect(() => {
    const messagesElement = messagesRef.current;
    if (messagesElement && typeof messagesElement.scrollTo === "function") {
      messagesElement.scrollTo({ top: messagesElement.scrollHeight, behavior: "smooth" });
    }
  }, [messages, busy]);

  useEffect(() => {
    if (!open) return;
    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, onClose]);

  async function sendQuestion(question: string) {
    if (question.length < 2 || busy) return;
    const id = crypto.randomUUID();
    setMessages((current) => [...current, { id, question }]);
    setInput("");
    setError("");
    setBusy(true);
    try {
      const response = await askSupport(question, language);
      setMessages((current) => current.map((message) =>
        message.id === id ? { ...message, answer: response.answer } : message,
      ));
    } catch (requestError) {
      setError(supportErrorMessage(requestError));
      setHelpOpen(true);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function chooseArticle(article: HelpArticle) {
    setMessages((current) => [...current, {
      id: crypto.randomUUID(),
      question: article.question[language],
      answer: article.answer[language],
    }]);
    setError("");
    setHelpOpen(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendQuestion(input.trim());
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div className={`customer-care ${paired ? "customer-care--paired" : ""}`}>
      {!open && (
        <button
          className="customer-care__launcher"
          type="button"
          ref={launcherRef}
          title="Open Nimbryxa Support — product help"
          aria-label="Open Nimbryxa Support"
          aria-controls="customer-care-panel"
          aria-expanded={false}
          onClick={onOpen}
        >
          <Headset size={23} strokeWidth={1.8} aria-hidden="true" />
          <span className="customer-care__tooltip">Nimbryxa Support</span>
        </button>
      )}
      <aside
        id="customer-care-panel"
        className="customer-care__panel"
        role="dialog"
        aria-labelledby="customer-care-title"
        aria-modal="false"
        hidden={!open}
      >
        <header className="customer-care__header">
          <div className="customer-care__brand">
            <span className="customer-care__mark"><Headset size={19} aria-hidden="true" /></span>
            <span>
              <h2 id="customer-care-title" ref={titleRef} tabIndex={-1}>Nimbryxa Support</h2>
              <small>AI Support Assistant</small>
            </span>
          </div>
          <div className="customer-care__header-actions">
            <label className="customer-care__language">
              <span className="sr-only">Support response language</span>
              <select value={language} onChange={(event) => setLanguage(event.target.value as SupportLanguage)}>
                <option value="en">English</option>
                <option value="ta">தமிழ்</option>
              </select>
            </label>
            <button
              className="customer-care__icon-button"
              type="button"
              aria-label="Clear support chat"
              title="Clear chat"
              disabled={!messages.length || busy}
              onClick={() => { setMessages([]); setError(""); setHelpOpen(true); }}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
            <button className="customer-care__icon-button" type="button" aria-label="Close Nimbryxa Support" title="Close" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="customer-care__body">
          <div className="customer-care__messages" ref={messagesRef} role="log" aria-label="Support conversation" aria-live="polite">
            <div className="customer-care__welcome">
              <span className="customer-care__welcome-icon"><MessageCircle size={16} aria-hidden="true" /></span>
              <p>Hi! How can I help you with Nimbryxa AI today?</p>
            </div>
            {messages.map((message) => (
              <article className="customer-care__turn" key={message.id}>
                <p className="customer-care__question">{message.question}</p>
                {message.answer && <div className="customer-care__answer"><small>Support</small><p>{message.answer}</p></div>}
              </article>
            ))}
            {busy && <p className="customer-care__loading" role="status"><LoaderCircle className="spin" size={16} /> Checking product guidance…</p>}
            {error && <p className="customer-care__error" role="alert">{error}</p>}
          </div>
          <section className="customer-care__help">
            <button
              className="customer-care__help-toggle"
              type="button"
              aria-expanded={helpOpen}
              onClick={() => setHelpOpen((current) => !current)}
            >
              Popular help topics <span>{helpOpen ? "−" : "+"}</span>
            </button>
            {helpOpen && (
              <div className="customer-care__topics">
                {helpArticles.map((article) => (
                  <button type="button" key={article.question.en} onClick={() => chooseArticle(article)}>
                    {article.question[language]}
                  </button>
                ))}
              </div>
            )}
          </section>
          <form className="customer-care__form" onSubmit={submit}>
            <label className="sr-only" htmlFor="customer-care-message">Message Nimbryxa Support</label>
            <input
              id="customer-care-message"
              ref={inputRef}
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleInputKeyDown}
              maxLength={600}
              placeholder={language === "ta" ? "உங்கள் கேள்வியை எழுதுங்கள்…" : "Ask about using Nimbryxa…"}
              autoComplete="off"
              disabled={busy}
            />
            <button className="customer-care__send" type="submit" aria-label="Send message" disabled={busy || input.trim().length < 2}>
              {busy ? <LoaderCircle className="spin" size={17} /> : <Send size={17} aria-hidden="true" />}
            </button>
          </form>
          <p className="customer-care__privacy">Product help only. Private file contents are never sent.</p>
        </div>
      </aside>
    </div>
  );
}
