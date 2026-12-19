import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { LoaderCircle, Minus, Sparkles, X } from "lucide-react";
import "./FloatingAssistant.css";

const AIWorkspace = lazy(() => import("./AIWorkspace"));

export default function FloatingAssistant({
  token,
  initiallyOpen = false,
  open,
  minimized = false,
  onOpen,
  onMinimize,
  onClose,
  restoreFocusOnClose = true,
}: {
  token: string;
  initiallyOpen?: boolean;
  open?: boolean;
  minimized?: boolean;
  onOpen?: () => void;
  onMinimize?: () => void;
  onClose?: () => void;
  restoreFocusOnClose?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(initiallyOpen);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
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
    if (isOpen) {
      titleRef.current?.focus();
      wasOpen.current = true;
    } else if (wasOpen.current) {
      if (restoreFocusOnClose) launcherRef.current?.focus();
      wasOpen.current = false;
    }
  }, [isOpen, minimized, restoreFocusOnClose]);

  return (
    <div className="floating-assistant">
      <aside
        id="floating-assistant-panel"
        className="floating-assistant__panel"
        hidden={!isOpen}
        aria-label="Floating Ask My Files assistant"
      >
        <header className="floating-assistant__header">
          <div className="floating-assistant__title">
            <Sparkles size={17} aria-hidden="true" />
            <h2 id="floating-assistant-title" ref={titleRef} tabIndex={-1}>Ask My Files</h2>
          </div>
          <div className="floating-assistant__actions">
            <button className="icon-button" type="button" aria-label="Minimize AI assistant" title="Move Ask My Files to the sidebar" onClick={() => onMinimize?.()}>
              <Minus size={17} aria-hidden="true" />
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label="Close AI assistant"
              onClick={() => changeOpen(false)}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="floating-assistant__body">
          <Suspense fallback={<div className="floating-assistant__loading"><LoaderCircle className="spin" size={18} /> Loading Ask My Files…</div>}>
            <AIWorkspace token={token} mode="chat" />
          </Suspense>
        </div>
      </aside>
      {!isOpen && !minimized && (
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
