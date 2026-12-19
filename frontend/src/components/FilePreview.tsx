import { isTextFormat } from "../../../shared/fileFormats";
import { useEffect, useState } from "react";
import { Download, ExternalLink, LoaderCircle, X } from "lucide-react";
import { signedFileUrl, type FileRecord } from "../lib/api";

type Props = {
  file: FileRecord;
  onClose: () => void;
};

export default function FilePreview({ file, onClose }: Props) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const signedUrl = await signedFileUrl(file);
        if (!active) return;
        setUrl(signedUrl);
        if (isTextFormat(file.mime_type)) {
          const response = await fetch(signedUrl);
          if (!response.ok) throw new Error("The text file could not be opened.");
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
  }, [file]);

  const isImage = file.mime_type.startsWith("image/") && file.mime_type !== "image/tiff";
  const isVideo = file.mime_type.startsWith("video/");
  const isPdf = file.mime_type === "application/pdf";
  const isText = isTextFormat(file.mime_type);

  return (
    <div className="preview-shell">
      <header className="preview-shell__header">
        <div>
          <h2>{file.name}</h2>
        </div>
        <div className="preview-shell__actions">
          {url && (
            <a className="button button--secondary" href={url} download={file.name}>
              <Download size={16} aria-hidden="true" />
              Download
            </a>
          )}
          {url && (
            <a className="icon-button" href={url} target="_blank" rel="noreferrer" aria-label="Open file in a new tab">
              <ExternalLink size={16} aria-hidden="true" />
            </a>
          )}
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close preview">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="preview-shell__body">
        {loading && <p className="empty-state"><LoaderCircle className="spin" size={20} aria-hidden="true" /> Preparing private preview…</p>}
        {!loading && error && <p className="inline-notice inline-notice--error" role="alert">{error}</p>}
        {!loading && !error && isImage && <img className="preview-image" src={url} alt={`Preview of ${file.name}`} />}
        {!loading && !error && isVideo && <video className="preview-video" src={url} controls preload="metadata">Your browser cannot play this video format.</video>}
        {!loading && !error && isPdf && <iframe className="preview-pdf" title={`PDF preview of ${file.name}`} src={url} />}
        {!loading && !error && isText && <pre className="preview-text">{text}</pre>}
        {!loading && !error && !isImage && !isVideo && !isPdf && !isText && (
          <div className="empty-state">
            <p>This file type cannot be previewed in the browser.</p>
            {url && <a className="button button--primary" href={url} download={file.name}><Download size={16} /> Download file</a>}
          </div>
        )}
      </div>
    </div>
  );
}
