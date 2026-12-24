import { useState } from "react";
import CustomerCareAssistant from "./CustomerCareAssistant";
import FloatingAssistant from "./FloatingAssistant";

type ActiveAssistant = "files" | "support" | null;

export default function AssistantDock({
  token,
  initiallyOpen = false,
  active: controlledActive,
  onActiveChange,
  filesMinimized = false,
  onMinimizeFiles,
  onRestoreFiles,
  onOpenSource,
}: {
  token?: string;
  initiallyOpen?: boolean;
  active?: ActiveAssistant;
  onActiveChange?: (active: ActiveAssistant) => void;
  filesMinimized?: boolean;
  onMinimizeFiles?: () => void;
  onRestoreFiles?: () => void;
  onOpenSource?: (id: string, page: number | null) => void;
}) {
  const [localActive, setLocalActive] = useState<ActiveAssistant>(() => token && initiallyOpen ? "files" : null);
  const active = controlledActive !== undefined ? controlledActive : localActive;

  function setActive(next: ActiveAssistant) {
    if (onActiveChange) onActiveChange(next);
    else setLocalActive(next);
  }

  function openFiles() {
    onRestoreFiles?.();
    setActive("files");
  }

  return (
    <>
      {token && (
        <FloatingAssistant
          token={token}
          open={active === "files"}
          minimized={filesMinimized}
          onOpen={openFiles}
          onOpenSource={onOpenSource}
          onMinimize={() => {
            onMinimizeFiles?.();
            setActive(null);
          }}
          onClose={() => setActive(null)}
          restoreFocusOnClose={active === null}
        />
      )}
      <CustomerCareAssistant
        open={active === "support"}
        paired={Boolean(token)}
        onOpen={() => setActive("support")}
        onClose={() => setActive(null)}
        restoreFocusOnClose={active === null}
      />
    </>
  );
}
