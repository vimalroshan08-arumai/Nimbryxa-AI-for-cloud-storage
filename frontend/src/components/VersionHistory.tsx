import { useEffect, useState } from "react";
import { getFile, listFiles, setFileTags, signedFileUrl, type FileRecord } from "../lib/api";
import { fileMimeType } from "../../../shared/fileFormats";

export default function VersionHistory({ file, token, onUpload }: {
  file: FileRecord; token: string; onUpload: (file: File) => Promise<FileRecord | null>;
}) {
  const [versions, setVersions] = useState<FileRecord[]>([file]);
  const [group, setGroup] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { file: current } = await getFile(token, file.id);
        const tag = current.tags?.find(t => /^v-[0-9a-f]{32}$/.test(t)) ?? "";
        if (!active) return;
        setGroup(tag);
        if (tag) {
          const items: FileRecord[] = [];
          let cursor: string | undefined;
          do {
            const page = await listFiles(token, { tag, cursor, limit: 100 });
            items.push(...page.items);
            cursor = page.nextCursor ?? undefined;
          } while (cursor && active);
          if (active) setVersions(items.sort((a,b) => b.created_at.localeCompare(a.created_at)));
        } else setVersions([current]);
      } catch (error) { if (active) setMessage(error instanceof Error ? error.message : "Could not load versions."); }
    })();
    return () => { active = false; };
  }, [file.id, token]);

  async function addVersion(candidate: File) {
    if (busy) return;
    if (fileMimeType(candidate.name, candidate.type) !== file.mime_type) {
      setMessage("Choose a file of the same format as the original."); return;
    }
    setBusy(true); setMessage("");
    try {
      let tag = group;
      if (!tag) {
        const { file: current } = await getFile(token, file.id);
        tag = current.tags?.find(t => /^v-[0-9a-f]{32}$/.test(t)) ?? `v-${file.id.replace(/-/g, "")}`;
        if (!current.tags?.includes(tag)) await setFileTags(token, file.id, [...(current.tags ?? []), tag]);
        setGroup(tag);
      }
      const copy = await onUpload(new File([candidate], file.name, { type: file.mime_type }));
      if (!copy) throw new Error("The version upload did not finish.");
      try {
        const { file: tagged } = await setFileTags(token, copy.id, [...(copy.tags ?? []), tag]);
        setVersions(current => [tagged, ...current]);
        setMessage("Version saved as a separate cloud file.");
      } catch {
        setMessage("The file uploaded, but could not be linked to this history. It remains in My files.");
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Version could not be saved."); }
    finally { setBusy(false); }
  }
  async function restore(version: FileRecord) {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(await signedFileUrl(version));
      if (!response.ok) throw new Error("Could not read the selected version.");
      const blob = await response.blob();
      setBusy(false);
      await addVersion(new File([blob], file.name, { type: file.mime_type }));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not restore version."); }
    finally { setBusy(false); }
  }
  return <div className="viewer-notes">
    <p>Versions are separate cloud files. Restoring creates a new version and keeps existing files and links unchanged.</p>
    <label>Add a version<input type="file" disabled={busy} onChange={e => {
      const selected = e.target.files?.[0];
      if (selected) void addVersion(selected);
      e.target.value = "";
    }} /></label>
    {message && <p role="status">{message}</p>}
    {versions.map((version, i) => <article key={version.id}>
      <strong>{version.name}</strong><p>{i === 0 ? "Latest · " : ""}{new Date(version.created_at).toLocaleString()}</p>
      <button type="button" disabled={busy} onClick={() => void restore(version)}>Restore as new version</button>
    </article>)}
  </div>;
}
