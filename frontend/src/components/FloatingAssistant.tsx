import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { LoaderCircle, Minus, Sparkles, X } from "lucide-react";
import "./FloatingAssistant.css";

const AIWorkspace = lazy(() => import("./AIWorkspace"));

export default function FloatingAssistant({
  token,
  initiallyOpen = false,
  open,
  onOpen,
  onClose,
  restoreFocusOnClose = true,
}: {
  token: string;
  initiallyOpen?: boolean;
  open?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  restoreFocusOnClose?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(initiallyOpen);
  const [minimized, setMinimized] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const restoreRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const isOpen = open ?? internalOpen;

  function changeOpen(nextOpen: boolean) {
    if (open !== undefined) {
      if (nextOpen) onOpen?.();
      else onClose?.();
    } else {
      setInternalOpen(nextOpen);
    }
  }

  useEffect(() => {
    if (isOpen && minimized) {
      restoreRef.current?.focus();
      wasOpen.current = true;
    } else if (isOpen) {
      titleRef.current?.focus();
      wasOpen.current = true;
    } else if (wasOpen.current) {
      if (restoreFocusOnClose) launcherRef.current?.focus();
      wasOpen.current = false;
      setMinimized(false);
    }
  }, [isOpen, minimized, restoreFocusOnClose]);

  return (
    <div className="floating-assistant">
      <aside
        id="floating-assistant-panel"
        className={`floating-assistant__panel ${minimized ? "is-minimized" : ""}`}
        hidden={!isOpen}
        aria-label="Floating Ask My Files assistant"
      >
        <header className="floating-assistant__header">
          <div className="floating-assistant__title">
            <Sparkles size={17} aria-hidden="true" />
            <h2 id="floating-assistant-title" ref={titleRef} tabIndex={-1}>Ask My Files</h2>
          </div>
          <div className="floating-assistant__actions">
            {minimized ? (
              <button
                className="icon-button"
                type="button"
                ref={restoreRef}
                aria-label="Restore AI assistant"
                onClick={() => setMinimized(false)}
              >
                <Sparkles size={16} aria-hidden="true" />
              </button>
            ) : (
              <button className="icon-button" type="button" aria-label="Minimize AI assistant" onClick={() => setMinimized(true)}>
                <Minus size={17} aria-hidden="true" />
              </button>
            )}
            <button
              className="icon-button"
              type="button"
              aria-label="Close AI assistant"
              onClick={() => { changeOpen(false); setMinimized(false); }}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="floating-assistant__body" hidden={minimized}>
          <Suspense fallback={<div className="floating-assistant__loading"><LoaderCircle className="spin" size={18} /> Loading Ask My Files…</div>}>
            <AIWorkspace token={token} mode="chat" />
          </Suspense>
        </div>
      </aside>
      {!isOpen && (
        <button
          className="floating-assistant__launcher"
          type="button"
          ref={launcherRef}
          aria-controls="floating-assistant-panel"
          aria-label="Open Ask My Files assistant"
          aria-expanded={false}
          title="Open Ask My Files — ask questions about your documents"
          onClick={() => changeOpen(true)}
        >
          <Sparkles size={23} strokeWidth={1.8} aria-hidden="true" />
          <span className="floating-assistant__tooltip">Ask My Files</span>
        </button>
      )}
    </div>
  );
}
