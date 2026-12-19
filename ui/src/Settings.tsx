import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Inbox, LogOut, type LucideIcon, Plus, RefreshCw, Search, Shield, Square, Sun, User } from "lucide-react";
import { type View, type Waiting, api } from "./api";
import { Confirm, IconButton, Toggle, btn } from "./components/ui";
import type { Pane, Theme } from "./preferences";
import { fold } from "./format";

export type Tab = "accounts" | "appearance" | "views" | "privacy";

type Group = "Correo" | "Interfaz";

// Only what nido has. `items` feed the search: each setting with the page it lives in.
const tabs: { id: Tab; name: string; group: Group; icon: LucideIcon; items: string[] }[] = [
  { id: "accounts", name: "Cuentas", group: "Correo", icon: User, items: ["Añadir cuenta de Gmail", "Cerrar sesión", "Sincronizar ahora", "Nombre del remitente"] },
  { id: "views", name: "Bandejas", group: "Correo", icon: Inbox, items: ["Bandejas visibles en la barra lateral"] },
  { id: "privacy", name: "Privacidad", group: "Correo", icon: Shield, items: ["Bloquear imágenes remotas", "Confirmar antes de abrir un enlace"] },
  { id: "appearance", name: "Apariencia", group: "Interfaz", icon: Sun, items: ["Tema", "Panel de lectura", "Extracto en la lista"] },
];
const groups: Group[] = ["Correo", "Interfaz"];

const themes: { id: Theme; name: string }[] = [
  { id: "system", name: "Sistema" },
  { id: "light", name: "Claro" },
  { id: "dark", name: "Oscuro" },
];

const panes: { id: Pane; name: string }[] = [
  { id: "right", name: "Derecha" },
  { id: "bottom", name: "Abajo" },
  { id: "hidden", name: "Oculto" },
];

/** One of a few options, all on screen. Arrows move through them and choose, as in any radio group. */
function Radios<T extends string>({ label, options, value, onChange, className, children }: {
  label: string;
  options: { id: T; name: string }[];
  value: T;
  onChange: (id: T) => void;
  className: string;
  children: (option: { id: T; name: string }) => React.ReactNode;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex gap-0.5"
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = (options.findIndex((o) => o.id === value) + step + options.length) % options.length;
        onChange(options[next].id);
        e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
      }}
    >
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} tabIndex={value === o.id ? 0 : -1} onClick={() => onChange(o.id)} className={className}>
          {children(o)}
        </button>
      ))}
    </div>
  );
}

/** Every word of `query` starts a word of `text`, ignoring case and accents. */
const matches = (text: string, query: string) => {
  const words = fold(text).split(/\s+/);
  return fold(query).split(/\s+/).filter(Boolean).every((q) => words.some((w) => w.startsWith(q)));
};

function Row({ name, description, children }: { name: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-6 border-b border-border py-[9px]">
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] [overflow-wrap:anywhere]">{name}</span>
        {description && <span className="block text-xs leading-[1.45] text-subtle-foreground">{description}</span>}
      </span>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 mt-[26px] font-display text-base font-medium">{title}</h3>
      {children}
    </section>
  );
}

interface Props {
  tab: Tab;
  onTab: (tab: Tab) => void;
  onBack: () => void;
  error: string | null;
  accounts: string[];
  busy: "sync" | "login" | "download" | "remove" | null;
  onSync: () => void;
  onAddAccount: () => void;
  onCancelLogin: () => void;
  onStopSync: () => void;
  /** Resolves when the removal is over, failed or not (the error is in `error`). */
  onRemoveAccount: (email: string) => Promise<unknown>;
  /** The mail waiting to be sent. */
  outbox: Waiting[];
  theme: Theme;
  onTheme: (theme: Theme) => void;
  pane: Pane;
  onPane: (pane: Pane) => void;
  snippet: boolean;
  onSnippet: (on: boolean) => void;
  views: View[];
  hidden: string[];
  onHidden: (ids: string[]) => void;
}

function Nav({ p }: { p: Props }) {
  const [query, setQuery] = useState("");
  const nav = useRef<HTMLDivElement>(null);
  const q = query.trim();
  const open = (tab: Tab) => {
    setQuery("");
    p.onTab(tab);
  };
  const byName = tabs.filter((t) => matches(t.name, q));
  const byItem = tabs.flatMap((t) => t.items.filter((i) => matches(i, q)).map((i) => ({ tab: t, item: i })));
  const rowClass = "flex min-h-[33px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13.5px] text-muted-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-foreground";
  // Arrows, Home and End move through the pages and open them, as in the mail list.
  const keys = (e: React.KeyboardEvent) => {
    if (q) return;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const order = groups.flatMap((g) => tabs.filter((t) => t.group === g));
    const at = order.findIndex((t) => t.id === p.tab);
    const next = e.key === "Home" ? 0 : e.key === "End" ? order.length - 1 : step ? (at + step + order.length) % order.length : -1;
    if (next < 0) return;
    e.preventDefault();
    p.onTab(order[next].id);
    nav.current?.querySelectorAll<HTMLElement>("button")[next]?.focus();
  };
  return (
    <nav className="flex min-h-0 flex-col border-r border-border px-2 pb-3" aria-label="Secciones de ajustes">
      <div data-tauri-drag-region className="flex h-[52px] shrink-0 items-end pb-1.5">
        <button className={`${btn.ghost} pl-2.5 text-muted-foreground`} onClick={p.onBack}>
          <ArrowLeft size={16} strokeWidth={1.6} aria-hidden />Correo
        </button>
      </div>
      <label className="mx-0.5 mb-1.5 flex h-[34px] shrink-0 items-center gap-2 rounded-full bg-muted px-3 text-muted-foreground focus-within:text-foreground">
        <Search size={15} strokeWidth={1.6} aria-hidden />
        <input
          type="search"
          value={query}
          placeholder="Buscar"
          aria-label="Buscar en ajustes"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-subtle-foreground"
        />
      </label>
      <div ref={nav} onKeyDown={keys} className="min-h-0 flex-1 overflow-y-auto">
        {q ? (
          byName.length + byItem.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-subtle-foreground">Sin resultados</p>
          ) : (
            <>
              {byName.map((t) => (
                <button key={t.id} className={rowClass} onClick={() => open(t.id)}>
                  <t.icon size={16} strokeWidth={1.6} aria-hidden className="shrink-0" />{t.name}
                </button>
              ))}
              {byItem.map(({ tab, item }) => (
                <button key={`${tab.id}/${item}`} className={`${rowClass} flex-col items-start gap-0 py-[7px]`} onClick={() => open(tab.id)}>
                  <span className="text-foreground">{item}</span>
                  <span className="text-[11.5px] text-subtle-foreground">{tab.name}</span>
                </button>
              ))}
            </>
          )
        ) : (
          groups.map((g) => (
            <div key={g}>
              <h2 className="px-2.5 pb-1 pt-3 text-xs text-subtle-foreground">{g}</h2>
              {tabs.filter((t) => t.group === g).map((t) => (
                <button
                  key={t.id}
                  aria-current={t.id === p.tab ? "page" : undefined}
                  onClick={() => p.onTab(t.id)}
                  className={rowClass}
                >
                  <t.icon size={16} strokeWidth={1.6} aria-hidden className="shrink-0" />{t.name}
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </nav>
  );
}

/** What an account is called until it can be given a name: as in the mail list. */
const nameOf = (email: string) => email.split("@")[0];

/** Saved on leaving the field or with Enter. */
function SenderName({ account }: { account: string }) {
  // `null` until it is known: what was not read is never written over.
  const [name, setName] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const kept = useRef("");
  useEffect(() => {
    let active = true;
    api
      .senderName(account)
      .then((n) => {
        if (!active) return;
        kept.current = n;
        setName(n);
      })
      .catch((e) => active && setError(String(e)));
    return () => {
      active = false;
    };
  }, [account]);
  const save = () => {
    if (name === null || name === kept.current) return;
    setError(null);
    api
      .setSenderName(account, name)
      .then((n) => {
        kept.current = n;
        // Unless it was changed again meanwhile.
        setName((now) => (now === name ? n : now));
        setStatus("Guardado");
      })
      .catch((e) => setError(String(e)));
  };
  return (
    <div className="mt-7 max-w-[672px]">
      <div className="flex items-baseline justify-between gap-3">
        <label className="text-[13px] text-muted-foreground" htmlFor="sender-name">Nombre del remitente</label>
        <span role="status" className="text-xs text-subtle-foreground">{status}</span>
      </div>
      <input
        id="sender-name"
        aria-describedby="sender-name-hint"
        autoComplete="off"
        maxLength={100}
        disabled={name === null}
        value={name ?? ""}
        onChange={(e) => {
          setName(e.target.value);
          setStatus("");
        }}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && save()}
        className="mt-1.5 h-[34px] w-full rounded-full bg-muted px-3.5 text-[13px] disabled:opacity-45"
      />
      <p id="sender-name-hint" className="mt-1.5 text-xs leading-[1.45] text-subtle-foreground">
        Lo verá quien reciba tus correos, junto a tu dirección. Si lo dejas vacío, solo verá la dirección.
      </p>
      {error && <p role="alert" className="mt-1.5 text-[13px]">{error}</p>}
    </div>
  );
}

function Accounts({ p, onRemove }: { p: Props; onRemove: (email: string) => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = p.accounts.find((a) => a === chosen) ?? p.accounts[0];
  return (
    <main className="grid h-full min-h-0 grid-cols-[320px_minmax(0,1fr)]">
      <section className="flex min-h-0 flex-col border-r border-border" aria-label="Cuentas">
        <header data-tauri-drag-region className="px-[18px] pb-2.5 pt-[18px]">
          <h2 className="font-display text-2xl font-light leading-7">Cuentas</h2>
          <p className="mt-1 text-xs text-subtle-foreground">Preferencias · Correo</p>
        </header>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2">
          {p.accounts.map((a) => (
            <li key={a}>
              <button
                aria-current={a === selected ? "true" : undefined}
                onClick={() => setChosen(a)}
                className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-muted aria-[current=true]:bg-accent"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-[13px] uppercase" aria-hidden>{a[0]}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px]">{nameOf(a)}</span>
                  <span className="block truncate text-xs text-subtle-foreground" title={a}>{a} · Gmail</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <div className="flex min-h-0 flex-col">
        <div data-tauri-drag-region className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border pl-3 pr-[124px]">
          <button className={`${btn.soft} shrink-0`} disabled={p.busy === "login" || p.busy === "remove"} onClick={p.onAddAccount}>
            <Plus size={16} aria-hidden />
            {p.busy === "login" ? "Esperando al navegador…" : "Añadir cuenta"}
          </button>
          {p.busy === "login" && <button className={btn.ghost} onClick={p.onCancelLogin}>Cancelar</button>}
          {selected && (
            <div data-tauri-drag-region role="toolbar" aria-label="Acciones de la cuenta" className="flex flex-1 justify-center gap-0.5">
              <IconButton label="Sincronizar ahora" disabled={p.busy !== null} onClick={p.onSync}>
                <RefreshCw size={16} aria-hidden className={p.busy === "sync" || p.busy === "download" ? "motion-safe:animate-spin" : undefined} />
              </IconButton>
              {(p.busy === "sync" || p.busy === "download") && (
                <IconButton label="Parar la sincronización" onClick={p.onStopSync}><Square size={14} aria-hidden /></IconButton>
              )}
              <IconButton label="Cerrar sesión" disabled={p.busy !== null} onClick={() => onRemove(selected)}><LogOut size={16} aria-hidden /></IconButton>
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-10 pb-12 pt-7">
          <div className="max-w-[800px]">
            {p.error && <p role="alert" className="mb-4 text-[13px]">{p.error}</p>}
            {p.busy === "download" && <p role="status" className="mb-4 text-[13px] text-muted-foreground">Descargando correo… Puedes ir leyendo lo que llega.</p>}
            {selected ? (
              <>
                <div className="flex items-center gap-5">
                  <span className="grid size-16 shrink-0 place-items-center rounded-full bg-secondary text-[22px] uppercase" aria-hidden>{selected[0]}</span>
                  <div className="min-w-0">
                    <h2 className="font-display text-[30px] font-normal leading-[1.1] [overflow-wrap:anywhere]">{nameOf(selected)}</h2>
                    <p className="mt-1 text-[13px] text-subtle-foreground [overflow-wrap:anywhere]">{selected} · Gmail</p>
                  </div>
                </div>
                <SenderName key={selected} account={selected} />
                <p className="mt-6 text-[13px] text-muted-foreground">Tu correo se guarda cifrado en este equipo.</p>
              </>
            ) : (
              <p className="pt-10 text-center font-display text-[22px] font-light text-muted-foreground">Aún no hay ninguna cuenta</p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

export function Settings(p: Props) {
  // The account whose removal is waiting for confirmation.
  const [removing, setRemoving] = useState<string | null>(null);
  const unsent = p.outbox.filter((w) => w.account === removing).length;
  // A ref, not state: two clicks in the same frame both see the old state.
  const removingNow = useRef(false);
  const current = tabs.find((t) => t.id === p.tab)!;
  return (
    <div className="relative grid h-full grid-cols-[224px_minmax(0,1fr)]">
      <Nav p={p} />
      {p.tab === "accounts" ? (
        <Accounts p={p} onRemove={setRemoving} />
      ) : (
        <main className="min-h-0 overflow-y-auto">
          <header data-tauri-drag-region className="px-10 pb-3.5 pt-[18px]">
            <h2 className="font-display text-2xl font-light leading-none">{current.name}</h2>
            <p className="mt-1.5 text-xs text-subtle-foreground">Preferencias · {current.group}</p>
          </header>
          <div className="max-w-[800px] px-10 pb-12">
            {p.error && <p role="alert" className="mb-4 text-[13px]">{p.error}</p>}
            {p.tab === "appearance" && (
              <>
                <Section title="Aspecto">
                  <Row name="Tema" description="Claro, oscuro o el que use Windows.">
                    <Radios label="Tema" options={themes} value={p.theme} onChange={p.onTheme} className="h-7 rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                      {(t) => t.name}
                    </Radios>
                  </Row>
                </Section>
                <Section title="Ventana">
                  <Row name="Panel de lectura" description="Dónde se lee un correo. Oculto: al abrirlo ocupa el sitio de la lista.">
                    <Radios label="Panel de lectura" options={panes} value={p.pane} onChange={p.onPane} className="group/pane flex flex-col items-center gap-1.5 rounded-lg p-1 text-xs text-muted-foreground aria-checked:text-foreground">
                      {(o) => (
                        <>
                          <span aria-hidden className="flex h-[58px] w-[92px] overflow-hidden rounded-md border border-border bg-muted group-hover/pane:border-subtle-foreground group-aria-checked/pane:border-primary">
                            <span className="w-4 shrink-0 border-r border-border" />
                            <span className={`flex min-w-0 flex-1 ${o.id === "bottom" ? "flex-col" : ""}`}>
                              <span className="flex flex-1 flex-col justify-center gap-1 px-1.5">
                                {[0, 1, 2].map((n) => <span key={n} className="h-0.5 rounded-full bg-subtle-foreground" />)}
                              </span>
                              {o.id !== "hidden" && <span className={`flex-1 border-border bg-background ${o.id === "bottom" ? "border-t" : "border-l"}`} />}
                            </span>
                          </span>
                          {o.name}
                        </>
                      )}
                    </Radios>
                  </Row>
                </Section>
                <Section title="Lista">
                  <Row name="Extracto en la lista" description="El principio del mensaje, junto al asunto.">
                    <Toggle label="Extracto en la lista" checked={p.snippet} onChange={p.onSnippet} />
                  </Row>
                </Section>
              </>
            )}
            {p.tab === "views" && (
              <Section title="Barra lateral">
                {p.views.filter((v) => v.id !== "inbox").map((v) => (
                  <Row key={v.id} name={v.name} description="De todas las cuentas.">
                    <Toggle
                      label={v.name}
                      checked={!p.hidden.includes(v.id)}
                      onChange={(on) => p.onHidden(on ? p.hidden.filter((id) => id !== v.id) : [...p.hidden, v.id])}
                    />
                  </Row>
                ))}
              </Section>
            )}
            {p.tab === "privacy" && (
              <Section title="Mensajes">
                <Row name="Bloquear imágenes remotas" description="Siempre activado. Las imágenes avisan al remitente de que has abierto su correo; puedes cargarlas mensaje a mensaje.">
                  <Toggle label="Bloquear imágenes remotas" checked disabled />
                </Row>
                <Row name="Confirmar antes de abrir un enlace" description="Siempre activado. Verás la dirección real antes de que se abra el navegador.">
                  <Toggle label="Confirmar antes de abrir un enlace" checked disabled />
                </Row>
              </Section>
            )}
          </div>
        </main>
      )}
      {removing && (
        <Confirm
          title="¿Cerrar sesión en esta cuenta?"
          action="Cerrar sesión"
          destructive
          // Stays open while it runs, so the person sees it is not over; a second click does nothing.
          onConfirm={() => {
            if (removingNow.current || p.busy !== null) return;
            removingNow.current = true;
            void p.onRemoveAccount(removing).then(() => {
              removingNow.current = false;
              setRemoving(null);
            });
          }}
          onClose={() => setRemoving(null)}
        >
          <span className="text-foreground [overflow-wrap:anywhere]">{removing}</span>
          <p className="mt-1.5">Se borran de este equipo su acceso y el correo descargado. En Gmail no cambia nada.</p>
          {unsent > 0 && <p className="mt-1.5 text-foreground">{unsent === 1 ? "Se perderá 1 mensaje que está" : `Se perderán ${unsent} mensajes que están`} en la bandeja de salida sin enviar.</p>}
        </Confirm>
      )}
    </div>
  );
}
