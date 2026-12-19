import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, LoaderCircle, Search, Send, Sparkles } from "lucide-react";
import { askFiles, searchFiles, type SearchResult } from "../lib/api";

type Props = {
  token: string;
  mode: "search" | "chat";
  initialQuery?: string;
};

type ChatMessage = {
  question: string;
  answer: string;
  sources: Array<{
    index: number;
    file_id: string;
    file_name: string;
    page_number: number | null;
  }>;
};

export default function AIWorkspace({ token, mode, initialQuery = "" }: Props) {
  const [language, setLanguage] = useState<"en" | "ta">("en");
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [semantic, setSemantic] = useState(false);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "error">("idle");
  const [searchError, setSearchError] = useState("");
  const [searchRetry, setSearchRetry] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode === "search" && initialQuery) setQuery(initialQuery);
  }, [initialQuery, mode]);

  useEffect(() => {
    if (mode !== "search") return;
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setSearchState("idle");
      setSearchError("");
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setSearchState("loading");
      setSearchError("");
      void searchFiles(token, term, controller.signal)
        .then((response) => {
          setResults(response.results);
          setSemantic(response.semantic);
          setSearchState("idle");
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setSearchState("error");
          setSearchError(error instanceof Error ? error.message : "Search is unavailable.");
        });
    }, 300);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [mode, query, searchRetry, token]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [messages, chatBusy]);

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = question.trim();
    if (prompt.length < 2 || chatBusy) return;
    setChatBusy(true);
    setChatError("");
    setQuestion("");
    try {
      const response = await askFiles(token, prompt, language);
      setMessages((current) => [...current, {
        question: prompt,
        answer: response.answer,
        sources: response.sources,
      }]);
    } catch (error) {
      setQuestion(prompt);
      setChatError(error instanceof Error ? error.message : "The answer could not be generated.");
    } finally {
      setChatBusy(false);
    }
  }

  return (
    <section className="ai-workspace">
      <header className="ai-workspace__header">
        <div>
          <h2>{mode === "search" ? "AI file search" : "Ask My Files"}</h2>
          <p>
            {mode === "search"
              ? "Search indexed files in English or Tamil."
              : "Answers use your indexed files and include source references."}
          </p>
        </div>
        <label className="language-select">
          <span>LANGUAGE</span>
          <select value={language} onChange={(event) => setLanguage(event.target.value as "en" | "ta")}>
            <option value="en">English</option>
            <option value="ta">தமிழ்</option>
          </select>
        </label>
      </header>

      {mode === "search" ? (
        <div className="ai-search">
          <label className="ai-search__field">
            <Search size={18} aria-hidden="true" />
            <span className="sr-only">Search your documents</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={language === "ta" ? "உங்கள் கோப்புகளைத் தேடுங்கள்" : "Describe the document you need"}
              autoComplete="off"
            />
            <span className="keyboard-hint">2+ characters</span>
          </label>
          <p className="ai-search__status" aria-live="polite">
            {searchState === "loading"
              ? "Searching your indexed files…"
              : searchState === "error"
                ? searchError
                : query.trim().length < 2
                  ? "Search uses this workspace's Cloudflare Workers AI binding when configured."
                  : results.length
                    ? `${results.length} matches · ${semantic ? "semantic search" : "keyword fallback"}`
                    : "No matching indexed text found."}
          </p>
          {searchState === "error" && (
            <button className="button button--secondary" type="button" onClick={() => setSearchRetry((value) => value + 1)}>
              Retry search
            </button>
          )}
          <div className="search-results">
            {results.map((result, index) => (
              <article className="search-result" key={`${result.file_id}-${index}`}>
                <div className="search-result__meta">
                  <span>{result.file_name}</span>
                  {result.page_number && <span>PAGE {result.page_number}</span>}
                </div>
                <p>{result.content}</p>
              </article>
            ))}
            {query.trim().length >= 2 && !results.length && searchState === "idle" && (
              <div className="empty-state">
                <Search size={22} aria-hidden="true" />
                <p>No indexed passages matched. Upload or index a document, image, or supported video first.</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="ai-chat">
          <div className="ai-chat__messages" aria-live="polite">
            {!messages.length && (
              <div className="empty-state">
                <Sparkles size={24} aria-hidden="true" />
                <p>Ask a question about files you have indexed.</p>
              </div>
            )}
            {messages.map((message, index) => (
              <article className="chat-exchange" key={`${index}-${message.question}`}>
                <div className="chat-question">{message.question}</div>
                <div className="chat-answer">
                  <p>{message.answer}</p>
                  {message.sources.length > 0 && (
                    <div className="chat-sources">
                      <span>SOURCES</span>
                      {message.sources.map((source) => (
                        <span className="source-chip" key={`${source.file_id}-${source.index}`}>
                          [{source.index}] {source.file_name}{source.page_number ? ` · p. ${source.page_number}` : ""}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
            {chatBusy && <p className="ai-chat__loading"><LoaderCircle className="spin" size={16} /> Searching documents…</p>}
            <div ref={chatEndRef} />
          </div>
          {chatError && <p className="inline-notice inline-notice--error" role="alert">{chatError}</p>}
          <form className="ai-chat__form" onSubmit={(event) => void submitQuestion(event)}>
            <label htmlFor="file-question">Ask a question</label>
            <div>
              <textarea
                id="file-question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={1000}
                rows={2}
                placeholder={language === "ta" ? "உங்கள் கோப்புகளைப் பற்றி கேளுங்கள்" : "Ask about your files"}
              />
              <button className="button button--primary" type="submit" disabled={chatBusy || question.trim().length < 2}>
                {chatBusy ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}
                Send question
              </button>
            </div>
            <p className="muted-copy">Relevant excerpts are processed by Cloudflare Workers AI for this workspace.</p>
          </form>
        </div>
      )}
      <a className="ai-workspace__footnote" href="https://developers.cloudflare.com/workers-ai/" target="_blank" rel="noreferrer">
        AI inference runs through Cloudflare Workers AI <ArrowUpRight size={13} aria-hidden="true" />
      </a>
    </section>
  );
}
