import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { LoaderCircle, MessageSquareText, Minus, X } from "lucide-react";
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
  onOpenSource,
}: {
  token: string;
  initiallyOpen?: boolean;
  open?: boolean;
  minimized?: boolean;
  onOpen?: () => void;
  onMinimize?: () => void;
  onClose?: () => void;
  restoreFocusOnClose?: boolean;
  onOpenSource?: (id: string, page: number | null) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(initiallyOpen);
  const [internalMinimized, setInternalMinimized] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(false);
  const isOpen = open ?? internalOpen;
  const isMinimized = minimized || internalMinimized;

  function changeOpen(nextOpen: boolean) {
    if (open !== undefined) {
      if (nextOpen) onOpen?.();
      else onClose?.();
    } else {
      if (nextOpen) setInternalMinimized(false);
      setInternalOpen(nextOpen);
    }
  }

  function minimize() {
    if (open !== undefined) {
      onMinimize?.();
      return;
    }
    setInternalMinimized(true);
    setInternalOpen(false);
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
            <MessageSquareText size={17} aria-hidden="true" />
            <h2 id="floating-assistant-title" ref={titleRef} tabIndex={-1}>Ask My Files</h2>
          </div>
          <div className="floating-assistant__actions">
            <button className="icon-button" type="button" aria-label="Minimize Ask My Files" onClick={minimize}>
              <Minus size={17} aria-hidden="true" />
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label="Close Ask My Files"
              onClick={() => changeOpen(false)}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="floating-assistant__body">
          <Suspense fallback={<div className="floating-assistant__loading"><LoaderCircle className="spin" size={18} /> Loading Ask My Files…</div>}>
            <AIWorkspace token={token} mode="chat" onOpenSource={onOpenSource} />
          </Suspense>
        </div>
      </aside>
      {!isOpen && (
        <button
          className="floating-assistant__launcher"
          type="button"
          ref={launcherRef}
          aria-controls="floating-assistant-panel"
          aria-label={isMinimized ? "Restore Ask My Files" : "Open Ask My Files assistant"}
          aria-expanded={false}
          onClick={() => changeOpen(true)}
        >
          <MessageSquareText size={23} strokeWidth={1.8} aria-hidden="true" />
          <span className="floating-assistant__tooltip">{isMinimized ? "Restore Ask My Files" : "Ask My Files"}</span>
        </button>
      )}
    </div>
  );
}
