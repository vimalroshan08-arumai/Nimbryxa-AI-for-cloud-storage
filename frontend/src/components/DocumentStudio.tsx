import { lazy, Suspense, useState, type FormEvent } from "react";
import { BookOpen, Check, ChevronLeft, ChevronRight, Download, FileSearch, LoaderCircle, MessageSquareText, Sparkles } from "lucide-react";
import {
  askFiles,
  createStudyMaterial,
  generateFileStudio,
  summarizeFile,
  type FileRecord,
  type FileStudioAction,
  type StudyKind,
  type StudyMaterial,
} from "../lib/api";
import "./DocumentStudio.css";

const SpeechControls = lazy(() => import("./SpeechControls"));

type Props = {
  file: Pick<FileRecord, "id" | "name"> &
    Partial<Pick<FileRecord, "indexed_at">> &
    Partial<Pick<FileRecord, "indexing_status" | "indexing_error">>;
  token: string;
  onOpenPage: (page: number | null) => void;
  onIndex?: () => void;
  indexingBusy?: boolean;
  onSaveFile?: (file: File) => void;
};

type Source = { page_number: number | null };
type Answer = {
  question: string;
  answer: string;
  sources: Array<{ index: number; file_id: string; file_name: string; page_number: number | null }>;
};

const studyKinds: Array<{ value: StudyKind; label: string }> = [
  { value: "flashcards", label: "Flashcards" },
  { value: "quiz", label: "Quiz" },
  { value: "revision-notes", label: "Revision notes" },
  { value: "practice-questions", label: "Practice questions" },
];

export default function DocumentStudio({ file, token, onOpenPage, onIndex, indexingBusy = false, onSaveFile }: Props) {
  const [tab, setTab] = useState<"studio" | "ask" | "study">("studio");
  const [language, setLanguage] = useState<"en" | "ta">("en");
  const [result, setResult] = useState("");
  const [sources, setSources] = useState<Source[]>([]);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const [studyKind, setStudyKind] = useState<StudyKind>("flashcards");
  const [study, setStudy] = useState<StudyMaterial | null>(null);
  const [studyIndex, setStudyIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [studyBusy, setStudyBusy] = useState(false);
  const [studyError, setStudyError] = useState("");

  const indexed = Boolean(file.indexed_at);
  const processing = file.indexing_status === "queued" || file.indexing_status === "processing";

  async function runStudioAction(action: "summary-short" | "summary-detailed" | FileStudioAction) {
    setActionBusy(true);
    setActionError("");
    setResult("");
    setSources([]);
    try {
      const response = action === "summary-short" || action === "summary-detailed"
        ? await summarizeFile(token, file.id, action === "summary-short" ? "short" : "detailed", language)
        : await generateFileStudio(token, file.id, action, language);
      setResult("summary" in response ? response.summary : response.result);
      setSources(response.sources);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Document Studio is unavailable.");
    } finally {
      setActionBusy(false);
    }
  }

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = question.trim();
    if (prompt.length < 2 || chatBusy) return;
    setQuestion("");
    setChatBusy(true);
    setChatError("");
    try {
      const response = await askFiles(token, prompt, language, { fileId: file.id });
      setAnswers((current) => [...current, { question: prompt, answer: response.answer, sources: response.sources }]);
    } catch (error) {
      setQuestion(prompt);
      setChatError(error instanceof Error ? error.message : "This file could not be searched.");
    } finally {
      setChatBusy(false);
    }
  }

  async function generateStudy() {
    setStudyBusy(true);
    setStudyError("");
    setStudy(null);
    setStudyIndex(0);
    setRevealed(false);
    try {
      setStudy(await createStudyMaterial(token, file.id, studyKind, language));
    } catch (error) {
      setStudyError(error instanceof Error ? error.message : "Study material could not be generated.");
    } finally {
      setStudyBusy(false);
    }
  }

  function saveStudy(cloud = false) {
    if (!study) return;
    const markdown = [
      `# ${study.title}`,
      "",
      `Source: ${file.name}`,
      "",
      ...study.items.flatMap((item, index) => [
        `## ${index + 1}. ${item.prompt}`,
        "",
        item.answer,
        ...(item.explanation ? ["", `Explanation: ${item.explanation}`] : []),
        ...(item.page_number ? ["", `Source page: ${item.page_number}`] : []),
        "",
      ]),
    ].join("\n");
    const filename = `${file.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}._-]+/gu, "-")}-study.md`;
    if (cloud && onSaveFile) {
      onSaveFile(new File([markdown], filename, { type: "text/markdown" }));
      return;
    }
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${file.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}._-]+/gu, "-")}-study.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  return (
    <aside className="document-studio" aria-label="Document Studio">
      <header className="document-studio__header">
        <div className="document-studio__title">
          <Sparkles size={16} aria-hidden="true" />
          <div><h3>Document Studio</h3><span>{file.name}</span></div>
        </div>
        <label className="document-studio__language">
          <span className="sr-only">AI response language</span>
          <select value={language} onChange={(event) => setLanguage(event.target.value as "en" | "ta")}>
            <option value="en">English</option>
            <option value="ta">தமிழ்</option>
          </select>
        </label>
      </header>

      <nav className="document-studio__tabs" aria-label="File AI tools">
        <button type="button" className={tab === "studio" ? "is-active" : ""} onClick={() => setTab("studio")}><Sparkles size={14} /> Studio</button>
        <button type="button" className={tab === "ask" ? "is-active" : ""} onClick={() => setTab("ask")}><MessageSquareText size={14} /> Ask this file</button>
        <button type="button" className={tab === "study" ? "is-active" : ""} onClick={() => setTab("study")}><BookOpen size={14} /> Study</button>
      </nav>

      {!indexed && (
        <div className="document-studio__index-state" role="status">
          <FileSearch size={16} aria-hidden="true" />
          <div>
            <strong>{processing ? "Preparing this file" : file.indexing_status === "failed" ? "Indexing needs attention" : "File content is not indexed yet"}</strong>
            <p>{file.indexing_error || (processing ? "You can keep using the preview while indexing finishes." : "Index the file to use grounded AI tools and page references.")}</p>
            {!processing && onIndex && <button className="text-button" type="button" onClick={onIndex} disabled={indexingBusy}>{indexingBusy ? "Starting…" : "Index this file"}</button>}
          </div>
        </div>
      )}

      {tab === "studio" && (
        <section className="document-studio__content" aria-label="Document actions">
          <p className="muted-copy">Uses up to 60 indexed sections for long files. Check the cited pages against the source.</p>
          <div className="document-studio__actions">
            <button type="button" onClick={() => void runStudioAction("summary-short")} disabled={!indexed || actionBusy}>Short summary</button>
            <button type="button" onClick={() => void runStudioAction("summary-detailed")} disabled={!indexed || actionBusy}>Detailed summary</button>
            <button type="button" onClick={() => void runStudioAction("explain")} disabled={!indexed || actionBusy}>Explain</button>
            <button type="button" onClick={() => void runStudioAction("key-points")} disabled={!indexed || actionBusy}>Key points</button>
            <button type="button" onClick={() => void runStudioAction("translate")} disabled={!indexed || actionBusy}>Translate</button>
          </div>
          {actionBusy && <p className="document-studio__status" role="status"><LoaderCircle className="spin" size={15} /> Reading indexed passages…</p>}
          {actionError && <p className="inline-notice inline-notice--error" role="alert">{actionError}</p>}
          {result && <div className="document-studio__result"><p>{result}</p><SourceLinks sources={sources} fileName={file.name} onOpenPage={onOpenPage} />
            <Suspense fallback={null}><SpeechControls text={result} language={language} /></Suspense>
          </div>}
        </section>
      )}

      {tab === "ask" && (
        <section className="document-studio__chat" aria-label="Ask this file">
          <p className="muted-copy">Answers search only this file, not your other documents.</p>
          <div className="document-studio__messages" aria-live="polite">
            {!answers.length && <div className="document-studio__empty"><MessageSquareText size={19} /><p>Ask a question about this document</p></div>}
            {answers.map((entry, index) => (
              <article className="document-studio__exchange" key={`${index}-${entry.question}`}>
                <p className="document-studio__question">{entry.question}</p>
                <div className="document-studio__answer"><p>{entry.answer}</p>
                  {entry.sources.length > 0 && <div className="document-studio__sources" aria-label="Sources">
                    {entry.sources.map((source) => <button key={`${source.file_id}-${source.index}`} type="button" onClick={() => onOpenPage(source.page_number)}>
                      {source.page_number ? `Page ${source.page_number}` : file.name}
                    </button>)}
                  </div>}
                </div>
              </article>
            ))}
            {chatBusy && <p className="document-studio__status" role="status"><LoaderCircle className="spin" size={15} /> Searching this file…</p>}
          </div>
          {chatError && <p className="inline-notice inline-notice--error" role="alert">{chatError}</p>}
          <form className="document-studio__form" onSubmit={(event) => void submitQuestion(event)}>
            <label htmlFor="ask-this-file">Your question</label>
            <textarea id="ask-this-file" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1000} rows={3} placeholder={language === "ta" ? "இந்த ஆவணத்தைப் பற்றி கேளுங்கள்" : "Ask about this document"} />
            <button className="button button--primary" type="submit" disabled={!indexed || chatBusy || question.trim().length < 2}>
              {chatBusy ? <LoaderCircle className="spin" size={15} /> : <MessageSquareText size={15} />} Ask
            </button>
          </form>
        </section>
      )}

      {tab === "study" && (
        <section className="document-studio__content" aria-label="Study mode">
          <p className="muted-copy">Create a focused study set using this file’s indexed content.</p>
          <label className="document-studio__study-kind">Material
            <select value={studyKind} onChange={(event) => setStudyKind(event.target.value as StudyKind)}>
              {studyKinds.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
            </select>
          </label>
          <button className="button button--secondary" type="button" onClick={() => void generateStudy()} disabled={!indexed || studyBusy}>
            {studyBusy ? <LoaderCircle className="spin" size={15} /> : <BookOpen size={15} />} Generate study set
          </button>
          {studyBusy && <p className="document-studio__status" role="status">Preparing questions from indexed passages…</p>}
          {studyError && <p className="inline-notice inline-notice--error" role="alert">{studyError}</p>}
          {study && study.items.length > 0 && (
            <div className="document-studio__study">
              <div className="document-studio__study-heading"><h4>{study.title}</h4><button type="button" onClick={() => saveStudy()}><Download size={14} /> Download</button></div>
              {studyKind === "revision-notes" ? study.items.map((item, index) => (
                <article className="document-studio__note" key={`${index}-${item.prompt}`}>
                  <h5>{item.prompt}</h5><p>{item.answer}</p>{item.page_number && <SourceLinks sources={[{ page_number: item.page_number }]} fileName={file.name} onOpenPage={onOpenPage} />}
                </article>
              )) : (
                <article className="document-studio__card">
                  <span>{studyIndex + 1} of {study.items.length}</span>
                  <h5>{study.items[studyIndex].prompt}</h5>
                  {revealed ? <div className="document-studio__reveal"><strong>{study.items[studyIndex].answer}</strong><p>{study.items[studyIndex].explanation}</p></div>
                    : <button className="button button--secondary" type="button" onClick={() => setRevealed(true)}><Check size={14} /> Reveal answer</button>}
                  {study.items[studyIndex].page_number && <SourceLinks sources={[{ page_number: study.items[studyIndex].page_number }]} fileName={file.name} onOpenPage={onOpenPage} />}
                  <div className="document-studio__study-nav">
                    <button type="button" aria-label="Previous study item" disabled={studyIndex === 0} onClick={() => { setStudyIndex((index) => index - 1); setRevealed(false); }}><ChevronLeft size={16} /></button>
                    <button type="button" aria-label="Next study item" disabled={studyIndex >= study.items.length - 1} onClick={() => { setStudyIndex((index) => index + 1); setRevealed(false); }}><ChevronRight size={16} /></button>
                  </div>
                </article>
              )}
              {onSaveFile && <button type="button" onClick={() => saveStudy(true)}>Add to workspace</button>}
              {studyKind === "revision-notes" && <button className="document-studio__save-notes" type="button" onClick={() => saveStudy()}><Download size={14} /> Save notes</button>}
            </div>
          )}
        </section>
      )}
    </aside>
  );
}

function SourceLinks({ sources, fileName, onOpenPage }: { sources: Source[]; fileName: string; onOpenPage: (page: number | null) => void }) {
  if (!sources.length) return null;
  return (
    <div className="document-studio__sources" aria-label="Source references">
      {sources.map((source, index) => (
        <button type="button" key={`${source.page_number ?? "file"}-${index}`} onClick={() => onOpenPage(source.page_number)} title={source.page_number ? `Open page ${source.page_number}` : `Open ${fileName}`}>
          {source.page_number ? `Page ${source.page_number}` : fileName}
        </button>
      ))}
    </div>
  );
}
