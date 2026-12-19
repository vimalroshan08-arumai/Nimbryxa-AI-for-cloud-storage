import { useState } from "react";
import CustomerCareAssistant from "./CustomerCareAssistant";
import FloatingAssistant from "./FloatingAssistant";

type ActiveAssistant = "files" | "support" | null;

export default function AssistantDock({
  token,
  initiallyOpen = false,
}: {
  token?: string;
  initiallyOpen?: boolean;
}) {
  const [active, setActive] = useState<ActiveAssistant>(() => token && initiallyOpen ? "files" : null);

  return (
    <>
      {token && (
        <FloatingAssistant
          token={token}
          open={active === "files"}
          onOpen={() => setActive("files")}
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
