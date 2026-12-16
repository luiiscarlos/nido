import { useState } from "react";
import type { View } from "./api";

interface Props {
  views: View[];
  current: string;
  onSelect: (id: string) => void;
  accounts: string[];
  /** What is running, if anything. "download" is the sync that follows a sign-in. */
  busy: "sync" | "login" | "download" | null;
  onSync: () => void;
  onAddAccount: () => void;
  onCancelLogin: () => void;
  onCompose: () => void;
  onRemoveAccount: (email: string) => void;
}

export function Sidebar({ views, current, onSelect, accounts, busy, onSync, onAddAccount, onCancelLogin, onCompose, onRemoveAccount }: Props) {
  // The account whose removal is waiting for a second click.
  const [removing, setRemoving] = useState<string | null>(null);
  return (
    <nav className="sidebar" aria-label="Bandejas">
      {accounts.length > 0 && <button className="tool compose" onClick={onCompose}>Redactar</button>}
      {views.map((v) => (
        <button
          key={v.id}
          className="view"
          aria-current={v.id === current ? "page" : undefined}
          onClick={() => onSelect(v.id)}
        >
          <span>{v.name}</span>
          {v.unread > 0 && <span className="count">{v.unread}</span>}
        </button>
      ))}
      <div className="accounts">
        {accounts.map((a) => (
          <div key={a} className="account">
            <span title={a}>{a}</span>
            {removing === a ? (
              <>
                <p>Se borran de este equipo la sesión y el correo descargado. En Gmail no cambia nada.</p>
                <button onClick={() => { setRemoving(null); onRemoveAccount(a); }}>Quitar cuenta</button>
                <button onClick={() => setRemoving(null)}>Cancelar</button>
              </>
            ) : (
              <button disabled={busy !== null} onClick={() => setRemoving(a)}>Cerrar sesión</button>
            )}
          </div>
        ))}
        {accounts.length > 0 && (
          <button disabled={busy !== null} onClick={onSync}>
            {busy === "sync" ? "Sincronizando…" : "Sincronizar"}
          </button>
        )}
        <button disabled={busy !== null} onClick={onAddAccount}>
          {busy === "login" ? "Esperando al navegador…" : "Añadir cuenta de Gmail"}
        </button>
        {busy === "download" && (
          <span role="status">Descargando correo… Puedes ir leyendo lo que llega.</span>
        )}
        {busy === "login" && <button onClick={onCancelLogin}>Cancelar</button>}
      </div>
    </nav>
  );
}
