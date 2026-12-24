import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { extractDocumentPages } from "../lib/documentText";
import { signedFileUrl, type FileRecord } from "../lib/api";
import "./ViewerNotes.css";

const VersionHistory = lazy(() => import("./VersionHistory"));

type Note = { id: string; quote: string; note: string; page: number | null };
type Passage = { text: string; page: number | null };

export function compareLines(before: string, after: string) {
  const a = before.split(/\n+/).map(s => s.trim()).filter(Boolean);
  const b = after.split(/\n+/).map(s => s.trim()).filter(Boolean);
  const old = new Set(a);
  const next = new Set(b);
  return { removed: a.filter(s => !next.has(s)), added: b.filter(s => !old.has(s)) };
}

export function highlightsFor(pages: Passage[]) {
  return pages.flatMap(p => p.text.split(/(?<=[.!?])\s+/)
    .map(text => text.trim()).filter(text => text.length >= 35 && text.length <= 400)
    .slice(0, 2).map(text => ({ text, page: p.page }))).slice(0, 20);
}

export default function ViewerNotes({ file, url, files = [], onPage, token, onUploadVersion }: {
  file: FileRecord; url: string; files?: FileRecord[]; onPage: (page: number | null) => void;
  token?: string; onUploadVersion?: (file: File) => Promise<FileRecord | null>;
}) {
  const key = `nimbryxa:notes:${file.id}`;
  const [notes, setNotes] = useState<Note[]>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? "[]") as Note[]; } catch { return []; }
  });
  const [pages, setPages] = useState<Passage[]>([]);
  const [status, setStatus] = useState("");
  const [quote, setQuote] = useState("");
  const [note, setNote] = useState("");
  const [page, setPage] = useState<number | null>(null);
  const [tab, setTab] = useState<"notes" | "outline" | "compare" | "highlights" | "versions">("notes");
  const [comparison, setComparison] = useState<ReturnType<typeof compareLines> | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const loadedUrl = useRef("");
  useEffect(() => {
    if (tab === "notes" || tab === "versions" || loadedUrl.current === url) return;
    let active = true;
    setStatus("Loading document text…");
    void (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Could not load document text.");
        const blob = await response.blob();
        const result = await extractDocumentPages(new File([blob], file.name, { type: file.mime_type }));
        if (active) { loadedUrl.current = url; setPages(result); setStatus(result.length ? "" : "Text extraction is unavailable for this file type."); }
      } catch (error) { if (active) setStatus(error instanceof Error ? error.message : "Could not read this file."); }
    })();
    return () => { active = false; };
  }, [url, file.name, file.mime_type, tab]);
  function save(next: Note[]) {
    try { localStorage.setItem(key, JSON.stringify(next)); setNotes(next); return true; }
    catch { setStatus("Browser storage is unavailable or full. Your note could not be saved."); return false; }
  }
  async function compare(id: string) {
    const other = files.find(f => f.id === id);
    if (!other) return;
    setCompareBusy(true); setComparison(null);
    try {
      const otherUrl = await signedFileUrl(other);
      const response = await fetch(otherUrl);
      if (!response.ok) throw new Error("The comparison file could not be loaded.");
      const blob = await response.blob();
      const otherPages = await extractDocumentPages(new File([blob], other.name, { type: other.mime_type }));
      if (!otherPages.length) throw new Error("The comparison file has no extractable text.");
      setComparison(compareLines(pages.map(p => p.text).join("\n"), otherPages.map(p => p.text).join("\n")));
      setStatus("");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Comparison failed."); }
    finally { setCompareBusy(false); }
  }
  return <section className="viewer-notes" aria-label="Document tools">
    <nav aria-label="Document tools">
      {(["notes", "highlights", "outline", "compare", ...(token && onUploadVersion ? ["versions" as const] : [])] as const).map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => { setStatus(""); setTab(t); }}>{t[0].toUpperCase() + t.slice(1)}</button>)}
    </nav>
    {status && <p role="status">{status}</p>}
    {tab === "notes" && <>
      <p>Personal notes and highlights are saved in this browser.</p>
      <label>Passage to highlight<textarea value={quote} onChange={e => setQuote(e.target.value)} maxLength={2000} /></label>
      <label>Page number (optional)<input type="number" min="1" value={page ?? ""} onChange={e => setPage(Number(e.target.value) || null)} /></label>
      <label>Note<textarea value={note} onChange={e => setNote(e.target.value)} maxLength={4000} /></label>
      <button type="button" disabled={!quote.trim() && !note.trim()} onClick={() => {
        if (save([...notes, { id: crypto.randomUUID(), quote: quote.trim(), note: note.trim(), page }])) {
          setQuote(""); setNote(""); setPage(null);
        }
      }}>Save note</button>
      {notes.map(n => <article key={n.id}>{n.quote && <mark>{n.quote}</mark>}{n.note && <p>{n.note}</p>}
        {n.page && <button type="button" onClick={() => onPage(n.page)}>Page {n.page}</button>}
        <button type="button" onClick={() => save(notes.filter(item => item.id !== n.id))}>Remove</button></article>)}
    </>}
    {tab === "highlights" && <>
      <p>Suggested passages from the extracted text. Save useful ones to your notes.</p>
      {highlightsFor(pages).map((p, i) => <article key={i}><mark>{p.text}</mark>
        <button type="button" onClick={() => save([...notes, { id: crypto.randomUUID(), quote: p.text, note: "", page: p.page }])}>Save highlight</button>
      </article>)}
      {!pages.length && <p>No extracted passages available.</p>}
    </>}
    {tab === "outline" && <>
      <p>Navigate extracted pages and passages.</p>
      {pages.map((p, i) => <button className="viewer-notes__passage" key={i} type="button" onClick={() => onPage(p.page)}>{p.page ? `Page ${p.page}` : `Passage ${i + 1}`} · {p.text.slice(0, 100)}</button>)}
    </>}
    {tab === "versions" && token && onUploadVersion && <Suspense fallback={<p>Loading versions…</p>}>
      <VersionHistory file={file} token={token} onUpload={onUploadVersion} />
    </Suspense>}
    {tab === "compare" && <>
      <label>Compare with another file<select defaultValue="" disabled={!pages.length || compareBusy} onChange={e => void compare(e.target.value)}>
        <option value="" disabled>Select a file</option>
        {files.filter(f => f.id !== file.id && !f.deleted_at).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select></label>
      {compareBusy && <p role="status">Comparing text…</p>}
      {comparison && <><p>Text comparison of extracted passages.</p>
        <h4>Removed</h4>{comparison.removed.length ? comparison.removed.map((s,i) => <p key={i}><del>{s}</del></p>) : <p>None</p>}
        <h4>Added</h4>{comparison.added.length ? comparison.added.map((s,i) => <p key={i}><ins>{s}</ins></p>) : <p>None</p>}
      </>}
    </>}
  </section>;
}
