import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { renderAsync } from "docx-preview";
import { pptxToHtml } from "@jvmr/pptx-to-html";

type Props = {
  url: string;
  mimeType: string;
  name: string;
  initialPage?: number | null;
};

function safeSlide(markup: string): DocumentFragment {
  const parsed = new DOMParser().parseFromString(markup, "text/html");
  parsed.querySelectorAll("script, iframe, object, embed, form, link, style, meta, base").forEach((node) => node.remove());
  for (const element of parsed.body.querySelectorAll("*")) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith("on") || (name === "style" && /@import|url\s*\(\s*['\"]?\s*(?:javascript|vbscript|file):/i.test(value))) {
        element.removeAttribute(attribute.name);
      } else if (["href", "src", "xlink:href"].includes(name)) {
        const allowed = name === "href"
          ? /^(?:https?:|mailto:|tel:|#)/i.test(value)
          : /^(?:https?:|blob:|data:image\/)/i.test(value);
        if (!allowed) element.removeAttribute(attribute.name);
      }
    }
  }
  const fragment = document.createDocumentFragment();
  for (const child of Array.from(parsed.body.childNodes)) fragment.append(document.importNode(child, true));
  return fragment;
}

export default function OfficeLayoutPreview({ url, mimeType, name, initialPage }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const container = containerRef.current;
    setLoading(true);
    setError("");
    if (!container) return;
    const target = container;
    target.replaceChildren();

    async function render() {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error("The document could not be loaded. Its secure link may have expired.");
        const documentData = await response.arrayBuffer();
        if (!active) return;
        if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
          await renderAsync(documentData, target, target, {
            className: "nimbryxa-docx",
            inWrapper: true,
            breakPages: true,
            ignoreLastRenderedPageBreak: false,
            renderAltChunks: false,
            useBase64URL: true,
          });
        } else {
          const slides = await pptxToHtml(documentData, {
            width: 1280,
            height: 720,
            scaleToFit: true,
            letterbox: true,
          });
          const slideNodes = slides.map((slide) => {
            const wrapper = document.createElement("section");
            wrapper.className = "preview-pptx-slide";
            wrapper.append(safeSlide(slide));
            return wrapper;
          });
          target.replaceChildren(...slideNodes);
          if (initialPage && initialPage > 0) slideNodes[initialPage - 1]?.scrollIntoView({ block: "nearest" });
        }
        if (active) setLoading(false);
      } catch (reason) {
        if (!active) return;
        target.replaceChildren();
        setError(reason instanceof Error ? reason.message : `“${name}” could not be rendered.`);
        setLoading(false);
      }
    }
    void render();
    return () => {
      active = false;
      target.replaceChildren();
    };
  }, [mimeType, name, url, initialPage]);

  return (
    <div className="office-layout-preview">
      {loading && <p className="empty-state"><LoaderCircle className="spin" size={20} aria-hidden="true" /> Rendering original page layout…</p>}
      {error && <p className="inline-notice inline-notice--error" role="alert">{error}</p>}
      <div ref={containerRef} className="office-layout-preview__document" aria-label={`Rendered document ${name}`} />
    </div>
  );
}
