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
}

export function Sidebar({ views, current, onSelect, accounts, busy, onSync, onAddAccount, onCancelLogin }: Props) {
  return (
    <nav className="sidebar" aria-label="Bandejas">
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
          <span key={a}>{a}</span>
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
