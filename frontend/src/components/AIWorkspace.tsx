import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, Search, Send, MessageSquareText } from "lucide-react";
import { askFiles, listFiles, listFolders, searchFiles, type FileRecord, type FolderRecord, type SearchResult, type SearchScope } from "../lib/api";

type Props = {
  token: string;
  mode: "search" | "chat";
  initialQuery?: string;
  onOpenSource?: (id: string, page: number | null) => void;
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

export default function AIWorkspace({ token, mode, initialQuery = "", onOpenSource }: Props) {
  const [language, setLanguage] = useState<"en" | "ta">("en");
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "error">("idle");
  const [searchError, setSearchError] = useState("");
  const [searchRetry, setSearchRetry] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [scopeFiles, setScopeFiles] = useState<FileRecord[]>([]);
  const [fileCursor, setFileCursor] = useState<string | null>(null);
  const [folderId, setFolderId] = useState("");
  const [fileId, setFileId] = useState("");
  const [kind, setKind] = useState<NonNullable<SearchScope["kind"]> | "">("");
  const [after, setAfter] = useState("");
  const [filterError, setFilterError] = useState("");
  const scope = useMemo<SearchScope | undefined>(() => {
    const value: SearchScope = {};
    if (folderId) value.folderId = folderId;
    if (fileId) value.fileId = fileId;
    if (kind) value.kind = kind;
    if (after) value.modifiedAfter = new Date(`${after}T00:00:00`).toISOString();
    return Object.keys(value).length ? value : undefined;
  }, [folderId, fileId, kind, after]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!filtersOpen) return;
    let active = true;
    setFilterError("");
    void Promise.all([listFolders(token), listFiles(token)]).then(([folderPage, filePage]) => {
      if (!active) return;
      setFolders(folderPage.items);
      setScopeFiles(filePage.items);
      setFileCursor(filePage.nextCursor);
    }).catch(() => { if (active) setFilterError("File and folder filters could not be loaded."); });
    return () => { active = false; };
  }, [filtersOpen, token]);

  async function loadMoreScopeFiles() {
    if (!fileCursor) return;
    try {
      const page = await listFiles(token, { cursor: fileCursor });
      setScopeFiles((current) => [...current, ...page.items]);
      setFileCursor(page.nextCursor);
    } catch { setFilterError("More files could not be loaded."); }
  }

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
      void searchFiles(token, term, controller.signal, scope)
        .then((response) => {
          setResults(response.results);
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
  }, [mode, query, searchRetry, token, scope]);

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
      const response = await askFiles(token, prompt, language, scope);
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
          <h2>{mode === "search" ? "Search indexed files" : "Ask My Files"}</h2>
          <p>
            {mode === "search"
              ? "Search indexed content in English or Tamil."
              : "Answers use indexed files, with source references when available."}
          </p>
        </div>
        <label className="language-select">
          <span>Language</span>
          <select value={language} onChange={(event) => setLanguage(event.target.value as "en" | "ta")}>
            <option value="en">English</option>
            <option value="ta">தமிழ்</option>
          </select>
        </label>
      </header>

      <details className="ai-filters" onToggle={(event) => setFiltersOpen(event.currentTarget.open)}>
        <summary>Choose sources and filters</summary>
        <label>Folder <select value={folderId} onChange={(event) => { setFolderId(event.target.value); setFileId(""); }}>
          <option value="">All folders</option>{folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </select></label>
        <label>File <select value={fileId} onChange={(event) => { setFileId(event.target.value); setFolderId(""); }}>
          <option value="">All files</option>{scopeFiles.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
        </select></label>
        {fileCursor && <button type="button" className="text-button" onClick={() => void loadMoreScopeFiles()}>More files</button>}
        <label>Type <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="">All types</option><option value="documents">Documents</option><option value="images">Images</option><option value="videos">Videos</option>
        </select></label>
        <label>Modified since <input type="date" value={after} onChange={(event) => setAfter(event.target.value)} /></label>
        {scope && <button type="button" className="text-button" onClick={() => { setFolderId(""); setFileId(""); setKind(""); setAfter(""); }}>Clear filters</button>}
        {filterError && <p role="alert">{filterError}</p>}
      </details>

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
              ? "Searching indexed files…"
              : searchState === "error"
                ? searchError
                : query.trim().length < 2
                  ? "Search by file name or describe what you remember."
                  : results.length
                    ? `${results.length} ${results.length === 1 ? "match" : "matches"}`
                    : "No matches in indexed content."}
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
                  {onOpenSource ? <button className="source-chip" type="button" onClick={() => onOpenSource(result.file_id, result.page_number)}>{result.file_name}</button> : <span>{result.file_name}</span>}
                  {result.page_number && <span>Page {result.page_number}</span>}
                </div>
                <p>{result.content}</p>
              </article>
            ))}
            {query.trim().length >= 2 && !results.length && searchState === "idle" && (
              <div className="empty-state">
                <Search size={22} aria-hidden="true" />
                <p>No indexed content matched. Upload a supported file and wait for it to be indexed.</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="ai-chat">
          <div className="ai-chat__messages" aria-live="polite">
            {!messages.length && (
              <div className="empty-state">
                <MessageSquareText size={24} aria-hidden="true" />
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
                      <span>Sources</span>
                      {message.sources.map((source) => (
                        <button className="source-chip" type="button" key={`${source.file_id}-${source.index}`} onClick={() => onOpenSource?.(source.file_id, source.page_number)} disabled={!onOpenSource}>
                          [{source.index}] {source.file_name}{source.page_number ? ` · p. ${source.page_number}` : ""}
                        </button>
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
            <p className="muted-copy">Answers use indexed documents from this workspace only.</p>
          </form>
        </div>
      )}
    </section>
  );
}
