import { useEffect, useMemo, useState } from "react";
import { generateFileStudio, summarizeFile, searchFiles, formatBytes, listFiles, renameFile, setFileTags, type FileRecord } from "../lib/api";
import "./WorkspaceInsights.css";

export function groupDuplicates(files: FileRecord[]) {
  const groups = new Map<string, FileRecord[]>();
  for (const file of files) {
    if (!file.sha256) continue;
    groups.set(file.sha256, [...(groups.get(file.sha256) ?? []), file]);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

export function suggestedName(file: FileRecord, suggestion: string): string {
  const extension = file.name.match(/\.[^.]+$/)?.[0] ?? "";
  let stem = suggestion.normalize("NFC").trim().replace(/^["'`]+|["'`]+$/g, "");
  if (extension && stem.toLowerCase().endsWith(extension.toLowerCase())) stem = stem.slice(0, -extension.length);
  if (!stem || /[\r\n]/.test(stem) || stem.length > 100) return "";
  stem = stem.replace(/[^\p{L}\p{M}\p{N} _()-]+/gu, " ").replace(/\s+/g, " ").trim();
  return /[\p{L}\p{N}]/u.test(stem) ? stem + extension : "";
}

function SummaryText({ text }: { text: string }) {
  return <div className="insight-summary">{text.split("\n").filter(line => line.trim()).map((line, index) =>
    <p key={index}>{line.replace(/^\s*(?:[-*#]+|\d+\.)\s*/, "").replace(/\*\*/g, "")}</p>
  )}</div>;
}

export default function WorkspaceInsights({ token, onOpen }: { token: string; onOpen: (file: FileRecord) => void }) {
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [selectedFile, setSelectedFile] = useState("");
  const [newTag, setNewTag] = useState("");
  const [collectionTag, setCollectionTag] = useState("");
  const [collectionName, setCollectionName] = useState("");
  const [busy, setBusy] = useState(false);
  const [renameId, setRenameId] = useState("");
  const [name, setName] = useState("");
  const [digest, setDigest] = useState<Array<{ file: FileRecord; summary: string; error?: boolean }> | null>(null);
  const [relatedIds, setRelatedIds] = useState<string[] | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    void (async () => {
      try {
        const all: FileRecord[] = [];
        let cursor: string | undefined;
        do {
          const page = await listFiles(token, { cursor, limit: 100, signal: controller.signal });
          all.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor && active);
        if (active) setFiles(all);
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Could not load workspace.");
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [token]);
  const tags = useMemo(() => [...new Set(files.flatMap(f => f.tags ?? []).filter(t => !/^v-[0-9a-f]{32}$/.test(t)))].sort(), [files]);
  const duplicates = useMemo(() => groupDuplicates(files), [files]);
  const largest = useMemo(() => [...files].sort((a,b) => b.size_bytes - a.size_bytes).slice(0, 8), [files]);
  const recent = useMemo(() => [...files].sort((a,b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8), [files]);
  const selected = files.find(f => f.id === selectedFile);
  const related = selected ? files.filter(f => f.id !== selected.id && f.tags?.some(tag => selected.tags?.includes(tag))) : [];
  async function updateFile(id: string, operation: () => Promise<{ file: FileRecord }>) {
    setBusy(true); setMessage("");
    try {
      const { file } = await operation();
      setFiles(current => current.map(item => item.id === id ? file : item));
      setMessage("File updated.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Update failed."); }
    finally { setBusy(false); }
  }
  async function generateDigest() {
    setAiBusy(true); setMessage("");
    try {
      const entries: Array<{ file: FileRecord; summary: string; error?: boolean }> = [];
      for (const file of recent) {
        if (!file.indexed_at) {
          entries.push({ file, summary: "Index this file to include its content.", error: true });
          continue;
        }
        try {
          const result = await summarizeFile(token, file.id, "short", "en");
          entries.push({ file, summary: result.summary });
        } catch (error) {
          entries.push({ file, summary: error instanceof Error ? error.message : "Summary unavailable.", error: true });
        }
      }
      setDigest(entries);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Digest unavailable."); }
    finally { setAiBusy(false); }
  }
  async function suggestRename() {
    if (!renameId) return;
    setAiBusy(true); setMessage("");
    const id = renameId;
    try {
      const file = files.find(item => item.id === id);
      if (!file) return;
      const result = await generateFileStudio(token, id, "suggest-name", "en");
      const next = suggestedName(file, result.result);
      if (!next) throw new Error("The AI returned an unusable name. Please try again.");
      setName(next);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Name suggestion unavailable."); }
    finally { setAiBusy(false); }
  }
  async function findRelated() {
    if (!selected) return;
    setAiBusy(true); setMessage(""); setRelatedIds(null);
    try {
      const result = await searchFiles(token, selected.summary_short || selected.name);
      setRelatedIds([...new Set(result.results.map(r => r.file_id))].filter(id => id !== selected.id));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Related search unavailable."); }
    finally { setAiBusy(false); }
  }
  async function renameCollection() {
    const next = collectionName.trim().toLowerCase();
    if (!collectionTag || !next || next === collectionTag) return;
    setBusy(true); setMessage("");
    let updated = 0;
    try {
      for (const item of files.filter(f => f.tags?.includes(collectionTag))) {
        const tags = [...new Set((item.tags ?? []).map(t => t === collectionTag ? next : t))];
        const { file } = await setFileTags(token, item.id, tags);
        setFiles(current => current.map(f => f.id === file.id ? file : f));
        updated++;
      }
      setCollectionTag(next); setCollectionName(""); setMessage(`Collection renamed on ${updated} files.`);
    } catch (error) {
      setMessage(`Updated ${updated} files. ${error instanceof Error ? error.message : "Rename stopped."}`);
    } finally { setBusy(false); }
  }
  async function addTag() {
    if (!selected || !newTag.trim()) return;
    const tag = newTag.trim().toLowerCase();
    await updateFile(selected.id, () => setFileTags(token, selected.id, [...new Set([...(selected.tags ?? []), tag])]));
    setNewTag("");
  }
  return <section className="workspace-insights">
    {loading && <p role="status">Loading workspace…</p>}
    {message && <p role="status">{message}</p>}
    {!loading && <>
      <section><h2>Workspace digest</h2>
        <p>{files.length} active files · {formatBytes(files.reduce((sum, f) => sum + f.size_bytes, 0))} stored.</p>
        <button disabled={aiBusy || !files.length} onClick={() => void generateDigest()}>Generate AI digest</button>
        {digest && <><p>Summaries of up to eight recently updated files.</p>{digest.map(({ file, summary, error }) =>
          <div key={file.id}><button className="insight-file" onClick={() => onOpen(file)}>{file.name}</button>
            {error ? <p>{summary}</p> : <SummaryText text={summary} />}</div>)}</>}
        <h3>Recently updated</h3>
        {recent.length ? recent.map(f => <button className="insight-file" key={f.id} onClick={() => onOpen(f)}>{f.name}<small>{new Date(f.updated_at).toLocaleDateString()}</small></button>) : <p>No files yet.</p>}
      </section>
      <section><h2>Collections and related files</h2>
        <p>Collections use your existing file tags. Assign a tag to create a collection.</p>
        <label>Choose a file<select value={selectedFile} onChange={e => { setSelectedFile(e.target.value); setRelatedIds(null); }}><option value="">Select file</option>{files.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        {selected && <><p>Tags: {selected.tags?.join(", ") || "None"}</p>
          <form onSubmit={e => { e.preventDefault(); void addTag(); }}><label>Collection name<input maxLength={40} value={newTag} onChange={e => setNewTag(e.target.value)} required /></label><button disabled={busy || !newTag.trim()}>Add tag</button></form>
          {(selected.tags ?? []).filter(t => !/^v-[0-9a-f]{32}$/.test(t)).map(tag => <button key={tag} disabled={busy} onClick={() => void updateFile(selected.id, () => setFileTags(token, selected.id, (selected.tags ?? []).filter(t => t !== tag)))}>Remove {tag}</button>)}
          <button disabled={aiBusy} onClick={() => void findRelated()}>Find related by content</button>
          {relatedIds && relatedIds.map(id => { const f = files.find(item => item.id === id); return f ? <button className="insight-file" key={id} onClick={() => onOpen(f)}>{f.name}</button> : null; })}
          <h3>Related by tag</h3>{related.length ? related.map(f => <button className="insight-file" key={f.id} onClick={() => onOpen(f)}>{f.name}</button>) : <p>No matching tags yet.</p>}
        </>}
        {tags.length > 0 && <form onSubmit={e => { e.preventDefault(); void renameCollection(); }}>
          <label>Manage collection<select value={collectionTag} onChange={e => setCollectionTag(e.target.value)}><option value="">Choose collection</option>{tags.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
          {collectionTag && <><label>New collection name<input value={collectionName} maxLength={40} onChange={e => setCollectionName(e.target.value)} required /></label>
            <button disabled={busy || !collectionName.trim()}>Rename collection</button></>}
        </form>}
        {tags.map(tag => <div key={tag}><h3>{tag}</h3>{files.filter(f => f.tags?.includes(tag)).map(f => <button className="insight-file" key={f.id} onClick={() => onOpen(f)}>{f.name}</button>)}</div>)}
      </section>
      <section><h2>Storage cleanup</h2><p>Identical content and largest files. Open a file to review it before making changes.</p>
        <h3>Duplicates</h3>{duplicates.length ? duplicates.map(group => <div key={group[0].id}>{group.map(f => <button className="insight-file" key={f.id} onClick={() => onOpen(f)}>{f.name}<small>{formatBytes(f.size_bytes)}</small></button>)}</div>) : <p>No duplicates found.</p>}
        <h3>Largest files</h3>{largest.map(f => <button className="insight-file" key={f.id} onClick={() => onOpen(f)}>{f.name}<small>{formatBytes(f.size_bytes)}</small></button>)}
      </section>
      <section><h2>Smart rename</h2><p>Suggest a filename from the indexed document, then review it before renaming.</p>
        <label>File<select disabled={aiBusy || busy} value={renameId} onChange={e => { setRenameId(e.target.value); setName(files.find(item => item.id === e.target.value)?.name ?? ""); }}><option value="">Select file</option>{files.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        {renameId && <><button disabled={aiBusy || busy} onClick={() => void suggestRename()}>{aiBusy ? "Generating…" : "Suggest name with AI"}</button>
          <form onSubmit={e => { e.preventDefault(); void updateFile(renameId, () => renameFile(token, renameId, name.trim())); }}><label>New filename<input value={name} maxLength={180} onChange={e => setName(e.target.value)} required /></label><button disabled={busy || aiBusy || !name.trim()}>Rename file</button></form></>}
      </section>
    </>}
  </section>;
}

