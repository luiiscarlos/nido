import { invoke } from "@tauri-apps/api/core";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

interface CoreStatus {
  version: string;
  accounts: number;
}

function App() {
  const [status, setStatus] = useState<CoreStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    invoke<CoreStatus>("core_status")
      .then(setStatus)
      .catch((e) => setError(String(e)));
  }, []);

  return (
    <main>
      <h1>nido</h1>
      {status && (
        <p>
          Núcleo {status.version} · {status.accounts} cuentas
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
