import { isTextFormat } from "../../../shared/fileFormats";
import { useEffect, useState } from "react";
import { Download, LoaderCircle, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { signedFileUrl, type FileRecord } from "../lib/api";

type Props = {
  file: Pick<FileRecord, "name" | "mime_type"> & Partial<FileRecord>;
  onClose: () => void;
  sourceUrl?: string;
  downloadUrl?: string;
};

export default function FilePreview({ file, onClose, sourceUrl, downloadUrl }: Props) {
  const [url, setUrl] = useState("");
  const [download, setDownload] = useState("");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setUrl("");
    setDownload("");
    setText("");
    setZoom(1);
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
        const isOfficeText = [
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ].includes(file.mime_type);
        if (isTextFormat(file.mime_type) || isOfficeText) {
          const response = await fetch(previewUrl);
          if (!response.ok) throw new Error("The file could not be opened. Its secure link may have expired or the file may be missing.");
          if (isTextFormat(file.mime_type)) {
            const content = await response.text();
            if (active) setText(content.slice(0, 120_000));
          } else {
            const { extractDocumentPages } = await import("../lib/documentText");
            const documentFile = new File([await response.blob()], file.name, { type: file.mime_type });
            const pages = await extractDocumentPages(documentFile);
            if (active) setText(pages.map((page) => page.page ? `Slide ${page.page}\n${page.text}` : page.text).join("\n\n"));
          }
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
  }, [downloadUrl, file, sourceUrl]);

  const isImage = file.mime_type.startsWith("image/") && file.mime_type !== "image/tiff";
  const isVideo = file.mime_type.startsWith("video/");
  const isPdf = file.mime_type === "application/pdf";
  const isText = isTextFormat(file.mime_type);
  const isOfficePreview = [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ].includes(file.mime_type);

  return (
    <div className="preview-shell">
      <header className="preview-shell__header">
        <div>
          <h2>{file.name}</h2>
        </div>
        <div className="preview-shell__actions">
          {url && (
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
        {loading && <p className="empty-state"><LoaderCircle className="spin" size={20} aria-hidden="true" /> Preparing private preview…</p>}
        {!loading && error && <p className="inline-notice inline-notice--error" role="alert">{error}</p>}
        {!loading && !error && isImage && <img className="preview-image" style={{ transform: `scale(${zoom})` }} src={url} alt={`Preview of ${file.name}`} onError={() => setError("The image is missing or its secure link has expired.")} />}
        {!loading && !error && isVideo && <video className="preview-video" src={url} controls preload="metadata" onError={() => setError("The video is missing or its secure link has expired.")}>Your browser cannot play this video format.</video>}
        {!loading && !error && isPdf && <iframe className="preview-pdf" title={`PDF preview of ${file.name}`} src={url} onError={() => setError("The PDF could not be opened. Its secure link may have expired.")} />}
        {!loading && !error && isText && <pre className="preview-text">{text}</pre>}
        {!loading && !error && isOfficePreview && (text ? <div className="preview-office"><p>Text preview · original layout is not preserved</p><pre className="preview-text">{text}</pre></div> : <p className="empty-state">This document does not contain previewable text.</p>)}
        {!loading && !error && !isImage && !isVideo && !isPdf && !isText && !isOfficePreview && (
          <div className="empty-state">
            <p>This file type cannot be previewed in the browser. Download it to open in a compatible app.</p>
            {download && <a className="button button--primary" href={download} download={file.name}><Download size={16} /> Download file</a>}
          </div>
        )}
      </div>
    </div>
  );
}
