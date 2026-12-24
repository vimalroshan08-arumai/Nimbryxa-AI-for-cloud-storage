import { isTextFormat } from "../../../shared/fileFormats";
import { lazy, Suspense, useEffect, useState } from "react";
import { Download, LoaderCircle, PanelRight, PanelRightClose, NotebookPen, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { signedFileUrl, type FileRecord } from "../lib/api";

type Props = {
  file: Pick<FileRecord, "name" | "mime_type"> & Partial<FileRecord>;
  onClose: () => void;
  sourceUrl?: string;
  downloadUrl?: string;
  initialPage?: number | null;
  onDownload?: () => void;
  downloadDisabled?: boolean;
  downloadInfo?: string;
  token?: string;
  onIndex?: () => void;
  indexingBusy?: boolean;
  workspaceFiles?: FileRecord[];
  onSaveFile?: (file: File) => void;
  onUploadVersion?: (file: File) => Promise<FileRecord | null>;
};

const OfficeLayoutPreview = lazy(() => import("./OfficeLayoutPreview"));
const ExcelPreview = lazy(() => import("./ExcelPreview"));
const DocumentStudio = lazy(() => import("./DocumentStudio"));
const ViewerNotes = lazy(() => import("./ViewerNotes"));

export default function FilePreview({ file, onClose, sourceUrl, downloadUrl, initialPage, onDownload, downloadDisabled, downloadInfo, token, onIndex, indexingBusy, workspaceFiles, onSaveFile, onUploadVersion }: Props) {
  const [url, setUrl] = useState("");
  const [download, setDownload] = useState("");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [studioOpen, setStudioOpen] = useState(() => typeof window !== "undefined" && window.innerWidth > 800);
  const [displayPage, setDisplayPage] = useState(initialPage);
  const [notesOpen, setNotesOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setUrl("");
    setDownload("");
    setText("");
    setZoom(1);
    setDisplayPage(initialPage);
    async function load() {
      try {
        let previewUrl = sourceUrl;
        let fileDownloadUrl = downloadUrl;
        if (!previewUrl) {
          if (!file.storage_path) throw new Error("This file is missing its private storage path.");
          const [signedPreview, signedDownload] = await Promise.all([
            signedFileUrl(file as FileRecord),
            signedFileUrl(file as FileRecord, true),
          ]);
          previewUrl = signedPreview;
          fileDownloadUrl = signedDownload;
        }
        if (!active) return;
        setUrl(previewUrl);
        setDownload(fileDownloadUrl ?? previewUrl);
        if (isTextFormat(file.mime_type)) {
          const response = await fetch(previewUrl);
          if (!response.ok) throw new Error("The file could not be opened. Its secure link may have expired or the file may be missing.");
          const content = await response.text();
          if (active) setText(content.slice(0, 120_000));
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "The file could not be opened.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [downloadUrl, file, initialPage, sourceUrl]);

  const isImage = file.mime_type.startsWith("image/") && file.mime_type !== "image/tiff";
  const isVideo = file.mime_type.startsWith("video/");
  const isPdf = file.mime_type === "application/pdf";
  const isText = isTextFormat(file.mime_type);
  const isExcel = file.mime_type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const isOfficePreview = [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ].includes(file.mime_type);

  return (
    <div className={`preview-shell ${(studioOpen || notesOpen) && token ? "preview-shell--studio-open" : ""}`}>
      <header className="preview-shell__header">
        <div>
          <h2>{file.name}</h2>
          {downloadInfo && <p className="muted-copy">{downloadInfo}</p>}
        </div>
        <div className="preview-shell__actions">
          {token && <button className="icon-button" type="button" aria-label={studioOpen ? "Close Document Studio" : "Open Document Studio"} aria-expanded={studioOpen} title={studioOpen ? "Close Document Studio" : "Open Document Studio"} onClick={() => { setStudioOpen((open) => !open); setNotesOpen(false); }}>
            {studioOpen ? <PanelRightClose size={16} aria-hidden="true" /> : <PanelRight size={16} aria-hidden="true" />}
          </button>}
          {token && file.id && <button className="icon-button" type="button" aria-label="Document notes and comparison" aria-expanded={notesOpen} title="Notes, outline and comparison" onClick={() => { setNotesOpen(v => !v); setStudioOpen(false); }}><NotebookPen size={16} /></button>}
          {url && onDownload && <button className="button button--secondary" type="button" onClick={onDownload} disabled={downloadDisabled}><Download size={16} aria-hidden="true" /> Download</button>}
          {url && !onDownload && (
            <a className="button button--secondary" href={download} download={file.name}>
              <Download size={16} aria-hidden="true" />
              Download
            </a>
          )}
          {isImage && !loading && !error && <>
            <button className="icon-button" type="button" onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))} aria-label="Zoom out"><ZoomOut size={16} /></button>
            <button className="icon-button" type="button" onClick={() => setZoom(1)} aria-label="Reset zoom"><RotateCcw size={15} /></button>
            <button className="icon-button" type="button" onClick={() => setZoom((value) => Math.min(3, value + 0.25))} aria-label="Zoom in"><ZoomIn size={16} /></button>
          </>}
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close preview">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="preview-shell__body">
        <div className="preview-viewer__canvas">
        {loading && <p className="empty-state"><LoaderCircle className="spin" size={20} aria-hidden="true" /> Preparing private preview…</p>}
        {!loading && error && <p className="inline-notice inline-notice--error" role="alert">{error}</p>}
        {!loading && !error && isImage && <img className="preview-image" style={{ transform: `scale(${zoom})` }} src={url} alt={`Preview of ${file.name}`} onError={() => setError("The image is missing or its secure link has expired.")} />}
        {!loading && !error && isVideo && <video className="preview-video" src={url} controls preload="metadata" onError={() => setError("The video is missing or its secure link has expired.")}>Your browser cannot play this video format.</video>}
        {!loading && !error && isPdf && <iframe className="preview-pdf" title={`PDF preview of ${file.name}`} src={displayPage && displayPage > 0 ? `${url}#page=${displayPage}` : url} onError={() => setError("The PDF could not be opened. Its secure link may have expired.")} />}
        {!loading && !error && isText && <pre className="preview-text">{text}</pre>}
        {!loading && !error && isExcel && <Suspense fallback={<p className="empty-state">Loading Excel preview…</p>}><ExcelPreview url={url} name={file.name} /></Suspense>}
        {!loading && !error && isOfficePreview && <Suspense fallback={<p className="empty-state"><LoaderCircle className="spin" size={20} aria-hidden="true" /> Loading Office layout renderer…</p>}><OfficeLayoutPreview url={url} mimeType={file.mime_type} name={file.name} initialPage={initialPage} /></Suspense>}
        {!loading && !error && !isImage && !isVideo && !isPdf && !isText && !isOfficePreview && !isExcel && (
          <div className="empty-state">
            <p>This file type cannot be previewed in the browser. Download it to open in a compatible app.</p>
            {onDownload && <button className="button button--primary" type="button" onClick={onDownload} disabled={downloadDisabled}><Download size={16} /> Download file</button>}
            {download && !onDownload && <a className="button button--primary" href={download} download={file.name}><Download size={16} /> Download file</a>}
          </div>
        )}
        </div>
        {token && file.id && notesOpen && url && (
          <aside className="viewer-tools-panel"><Suspense fallback={<p>Loading document tools…</p>}>
            <ViewerNotes key={file.id} file={file as FileRecord} url={url} files={workspaceFiles} onPage={setDisplayPage} token={token} onUploadVersion={onUploadVersion} />
          </Suspense></aside>
        )}
        {token && file.id && studioOpen && (
          <Suspense fallback={<div className="document-studio-loading" role="status"><LoaderCircle className="spin" size={17} /> Loading Document Studio…</div>}>
            <DocumentStudio
              file={{
                id: file.id,
                name: file.name,
                indexed_at: file.indexed_at,
                indexing_status: file.indexing_status,
                indexing_error: file.indexing_error,
              }}
              token={token}
              onSaveFile={onSaveFile}
              onOpenPage={setDisplayPage}
              onIndex={onIndex}
              indexingBusy={indexingBusy}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
