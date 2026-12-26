import { type LanguageChoice, type Text, t, viewName } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BookOpen, ChevronDown, Inbox, Info, LogOut, type LucideIcon, PenLine, Plus, RefreshCw, Search, Shield, Signature, Square, Sun, Trash2, User, X } from "lucide-react";
import { type Notices, type View, type Waiting, api } from "./api";
import { Confirm, IconButton, Menu, Modal, Toggle, btn } from "./components/ui";
import { type Closing, type MarkRead, type Pane, type Theme, type Undo, type useReading, type useWriting } from "./preferences";
import { type Clock, fold, size } from "./format";
import { AddAccount } from "./AddAccount";
import { Signatures } from "./Signatures";

declare const __VERSION__: string;

// Only Windows has a page where the person chooses the program for `mailto:` links.
const windows = /Windows/.test(navigator.userAgent);

export type Tab = "accounts" | "signatures" | "appearance" | "views" | "reading" | "writing" | "privacy" | "about";

type Group = Extract<Text, "Correo" | "Interfaz">;

// Only what nido has. `items` feed the search: each setting with the page it lives in.
const tabs: { id: Tab; name: Text; group: Group; icon: LucideIcon; items: Text[] }[] = [
  { id: "accounts", name: "Cuentas", group: "Correo", icon: User, items: ["Añadir cuenta", "Cerrar sesión", "Sincronizar ahora", "Nombre del remitente"] },
  { id: "signatures", name: "Firmas", group: "Correo", icon: Signature, items: ["Nueva firma", "Firma por defecto"] },
  { id: "views", name: "Bandejas", group: "Correo", icon: Inbox, items: ["Bandejas visibles en la barra lateral"] },
  { id: "reading", name: "Lectura", group: "Correo", icon: BookOpen, items: ["Marcar como leído", "Avisos de correo nuevo"] },
  { id: "writing", name: "Redacción", group: "Correo", icon: PenLine, items: ["Revisar la ortografía", "Corregir al escribir", "Idioma de los mensajes", "Deshacer el envío", ...(windows ? (["Programa de correo predeterminado"] as const) : [])] },
  { id: "privacy", name: "Privacidad", group: "Correo", icon: Shield, items: ["Bloquear imágenes remotas", "Confirmar antes de abrir un enlace"] },
  { id: "appearance", name: "Apariencia", group: "Interfaz", icon: Sun, items: ["Idioma de la app", "Formato de hora", "Tema", "Panel de lectura", "Al cerrar la ventana", "Desplazamiento suave", "Extracto en la lista"] },
  { id: "about", name: "Acerca de", group: "Interfaz", icon: Info, items: ["Versión", "Licencias de terceros"] },
];
const groups: Group[] = ["Correo", "Interfaz"];

const languages = (): { id: LanguageChoice; name: string }[] => [
  { id: "system", name: t("Sistema") },
  // Each in its own language, to find it from any other.
  { id: "es", name: "Español" },
  { id: "en", name: "English" },
];

const themes: { id: Theme; name: Text }[] = [
  { id: "system", name: "Sistema" },
  { id: "light", name: "Claro" },
  { id: "dark", name: "Oscuro" },
];

const clocks: { id: Clock; name: Text }[] = [
  { id: "24", name: "24 horas" },
  { id: "12", name: "12 horas (AM/PM)" },
];

const closings: { id: Closing; name: Text }[] = [
  { id: "background", name: "Seguir en segundo plano" },
  { id: "minimize", name: "Minimizar" },
  { id: "quit", name: "Cerrar por completo" },
];

const panes: { id: Pane; name: Text }[] = [
  { id: "right", name: "Derecha" },
  { id: "bottom", name: "Abajo" },
  { id: "hidden", name: "Oculto" },
];

const markReads: { id: MarkRead; name: Text }[] = [
  { id: "0", name: "Al abrirlo" },
  { id: "5", name: "5 segundos" },
  { id: "120", name: "2 minutos" },
  { id: "never", name: "Solo a mano" },
];

const undos: { id: Undo; name: Text }[] = [
  { id: "0", name: "Al instante" },
  { id: "5", name: "5 segundos" },
  { id: "10", name: "10 segundos" },
  { id: "30", name: "30 segundos" },
  { id: "60", name: "1 minuto" },
];

const notices: { id: Notices; name: Text }[] = [
  { id: "full", name: "Remitente y asunto" },
  { id: "plain", name: "Sin detalles" },
  { id: "off", name: "No avisar" },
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

/** Each in its own language, to find it from any other. */
const nameOfLanguage = (code: string) => {
  const name = new Intl.DisplayNames([code], { type: "language", languageDisplay: "standard" }).of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
};

const about = ({ dictionaries, chosen }: Props["writing"]) =>
  dictionaries.length === 0 || chosen?.ready
    ? t("Aparte del idioma de la app. Un idioma nuevo se descarga al elegirlo.")
    : chosen
      ? t("El diccionario de este idioma no está en tu equipo, así que no se revisa nada.")
      : t("Nido no tiene el diccionario del idioma de tu equipo, así que no revisa nada. Elige otro.");

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 mt-[26px] font-display text-base font-medium">{title}</h3>
      {children}
    </section>
  );
}

/** The notices of the software inside the app, written at build time by `licenses.mjs`. */
function Licenses({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/licenses.txt")
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
      .then(setText)
      .catch(() => setFailed(true));
  }, []);
  return (
    <Modal className="flex max-h-[calc(100vh-48px)] w-[min(760px,calc(100vw-48px))] flex-col" title={t("Licencias de terceros")} description={t("Nido incluye software de otras personas. Estos son sus avisos, en su idioma original.")} onClose={onClose}>
      {failed ? (
        <p role="alert" className="mt-3 text-[13px]">{t("No se han podido leer las licencias.")}</p>
      ) : (
        // Focusable, to scroll it with the keyboard.
        <pre tabIndex={0} aria-label={t("Licencias de terceros")} className="mt-3 min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-[11.5px] leading-[1.5] [overflow-wrap:anywhere]">{text ?? t("Cargando…")}</pre>
      )}
      <div className="mt-4 flex justify-end">
        <button className={btn.ghost} onClick={onClose}>{t("Cerrar")}</button>
      </div>
    </Modal>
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
  /** Signs in on the provider's own page. */
  onAddAccount: () => void;
  /** An account was connected with a form: it is time to download its mail. */
  onAccountAdded: () => void;
  /** The provider of each account, by address. */
  providers: Record<string, string>;
  onCancelLogin: () => void;
  onStopSync: () => void;
  /** Resolves when the removal is over, failed or not (the error is in `error`). */
  onRemoveAccount: (email: string) => Promise<unknown>;
  /** The mail waiting to be sent. */
  outbox: Waiting[];
  language: LanguageChoice;
  onLanguage: (language: LanguageChoice) => void;
  reading: ReturnType<typeof useReading>;
  writing: ReturnType<typeof useWriting>;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  clock: Clock;
  onClock: (clock: Clock) => void;
  closing: Closing;
  onClosing: (closing: Closing) => void;
  pane: Pane;
  onPane: (pane: Pane) => void;
  snippet: boolean;
  onSnippet: (on: boolean) => void;
  smooth: boolean;
  onSmooth: (on: boolean) => void;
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
  const byName = tabs.filter((x) => matches(t(x.name), q));
  const byItem = tabs.flatMap((x) => x.items.filter((i) => matches(t(i), q)).map((i) => ({ tab: x, item: i })));
  const rowClass = "flex min-h-[33px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13.5px] text-muted-foreground hover:bg-accent/50 aria-[current=page]:bg-accent aria-[current=page]:text-foreground";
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
    <nav className="flex min-h-0 flex-col border-r border-border bg-sidebar px-2 pb-3" aria-label={t("Secciones de ajustes")}>
      <div data-tauri-drag-region className="flex h-[52px] shrink-0 items-end pb-1.5">
        <button className={`${btn.ghost} pl-2.5 text-muted-foreground`} onClick={p.onBack}>
          <ArrowLeft size={16} strokeWidth={1.6} aria-hidden />{t("Correo")}
        </button>
      </div>
      <label className="mx-0.5 mb-1.5 flex h-[34px] shrink-0 items-center gap-2 rounded-full bg-primary/6 px-3 text-muted-foreground focus-within:bg-primary/14 focus-within:text-foreground">
        <Search size={15} strokeWidth={1.6} aria-hidden />
        <input
          type="search"
          value={query}
          placeholder={t("Buscar")}
          aria-label={t("Buscar en ajustes")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-subtle-foreground"
        />
        {/* In the label, so the focus goes back to the field. */}
        {query && <button type="button" aria-label={t("Borrar la búsqueda")} title={t("Borrar la búsqueda")} className="-mr-2 grid size-7 shrink-0 place-items-center rounded-full text-foreground hover:bg-accent" onClick={(e) => { setQuery(""); e.currentTarget.closest("label")?.querySelector("input")?.focus(); }}><X size={15} strokeWidth={1.7} aria-hidden /></button>}
      </label>
      <div ref={nav} onKeyDown={keys} className="min-h-0 flex-1 overflow-y-auto">
        {q ? (
          byName.length + byItem.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-subtle-foreground">{t("Sin resultados")}</p>
          ) : (
            <>
              {byName.map((x) => (
                <button key={x.id} className={rowClass} onClick={() => open(x.id)}>
                  <x.icon size={16} strokeWidth={1.6} aria-hidden className="shrink-0" />{t(x.name)}
                </button>
              ))}
              {byItem.map(({ tab, item }) => (
                <button key={`${tab.id}/${item}`} className={`${rowClass} flex-col items-start gap-0 py-[7px]`} onClick={() => open(tab.id)}>
                  <span className="text-foreground">{t(item)}</span>
                  <span className="text-[11.5px] text-subtle-foreground">{t(tab.name)}</span>
                </button>
              ))}
            </>
          )
        ) : (
          groups.map((g) => (
            <div key={g}>
              <h2 className="px-2.5 pb-1 pt-3 text-xs text-subtle-foreground">{t(g)}</h2>
              {tabs.filter((x) => x.group === g).map((x) => (
                <button
                  key={x.id}
                  aria-current={x.id === p.tab ? "page" : undefined}
                  onClick={() => p.onTab(x.id)}
                  className={rowClass}
                >
                  <x.icon size={16} strokeWidth={1.6} aria-hidden className="shrink-0" />{t(x.name)}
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
        setStatus(t("Guardado"));
      })
      .catch((e) => setError(String(e)));
  };
  return (
    <div className="mt-7 max-w-[672px]">
      <div className="flex items-baseline justify-between gap-3">
        <label className="text-[13px] text-muted-foreground" htmlFor="sender-name">{t("Nombre del remitente")}</label>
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
        className="mt-1.5 h-[34px] w-full rounded-full border border-input px-3.5 text-[13px] disabled:opacity-45"
      />
      <p id="sender-name-hint" className="mt-1.5 text-xs leading-[1.45] text-subtle-foreground">
        {t("Lo verá quien reciba tus correos, junto a tu dirección. Si lo dejas vacío, solo verá la dirección.")}
      </p>
      {error && <p role="alert" className="mt-1.5 text-[13px]">{error}</p>}
    </div>
  );
}

function Accounts({ p, onRemove }: { p: Props; onRemove: (email: string) => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const selected = p.accounts.find((a) => a === chosen) ?? p.accounts[0];
  return (
    <main className="grid h-full min-h-0 grid-cols-[320px_minmax(0,1fr)]">
      <section className="flex min-h-0 flex-col border-r border-border" aria-label={t("Cuentas")}>
        <header data-tauri-drag-region className="px-[18px] pb-2.5 pt-[18px]">
          <h2 className="font-display text-2xl font-light leading-7">{t("Cuentas")}</h2>
          <p className="mt-1 text-xs text-subtle-foreground">{t("Preferencias · {group}", { group: t("Correo") })}</p>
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
                  <span className="block truncate text-xs text-subtle-foreground" title={a}>{a} · {p.providers[a] ?? ""}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <div className="flex min-h-0 flex-col">
        <div data-tauri-drag-region className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border bg-header pl-3 pr-[124px]">
          <button className={`${btn.soft} shrink-0`} disabled={p.busy === "login" || p.busy === "remove"} onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden />
            {p.busy === "login" ? t("Esperando al navegador…") : t("Añadir cuenta")}
          </button>
          {p.busy === "login" && <button className={btn.ghost} onClick={p.onCancelLogin}>{t("Cancelar")}</button>}
          {selected && (
            <div data-tauri-drag-region role="toolbar" aria-label={t("Acciones de la cuenta")} className="flex flex-1 justify-center gap-0.5">
              <IconButton label={t("Sincronizar ahora")} disabled={p.busy !== null} onClick={p.onSync}>
                <RefreshCw size={16} aria-hidden className={p.busy === "sync" || p.busy === "download" ? "motion-safe:animate-spin" : undefined} />
              </IconButton>
              {(p.busy === "sync" || p.busy === "download") && (
                <IconButton label={t("Parar la sincronización")} onClick={p.onStopSync}><Square size={14} aria-hidden /></IconButton>
              )}
              <IconButton label={t("Cerrar sesión")} disabled={p.busy !== null} onClick={() => onRemove(selected)}><LogOut size={16} aria-hidden /></IconButton>
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-10 pb-12 pt-7">
          <div className="max-w-[800px]">
            {p.error && <p role="alert" className="mb-4 text-[13px]">{p.error}</p>}
            {p.busy === "download" && <p role="status" className="mb-4 text-[13px] text-muted-foreground">{t("Descargando correo… Puedes ir leyendo lo que llega.")}</p>}
            {selected ? (
              <>
                <div className="flex items-center gap-5">
                  <span className="grid size-16 shrink-0 place-items-center rounded-full bg-secondary text-[22px] uppercase" aria-hidden>{selected[0]}</span>
                  <div className="min-w-0">
                    <h2 className="font-display text-[30px] font-normal leading-[1.1] [overflow-wrap:anywhere]">{nameOf(selected)}</h2>
                    <p className="mt-1 text-[13px] text-subtle-foreground [overflow-wrap:anywhere]">{selected} · {p.providers[selected] ?? ""}</p>
                  </div>
                </div>
                <SenderName key={selected} account={selected} />
                <p className="mt-6 text-[13px] text-muted-foreground">{t("Tu correo se guarda cifrado en este equipo.")}</p>
              </>
            ) : (
              <p className="pt-10 text-center font-display text-[22px] font-light text-muted-foreground">{t("Aún no hay ninguna cuenta")}</p>
            )}
          </div>
        </div>
      </div>
          {adding && <AddAccount onClose={() => setAdding(false)} onBrowser={() => p.onAddAccount()} onAdded={p.onAccountAdded} />}
    </main>
  );
}

export function Settings(p: Props) {
  // The account whose removal is waiting for confirmation.
  const [removing, setRemoving] = useState<string | null>(null);
  const [licenses, setLicenses] = useState(false);
  const unsent = p.outbox.filter((w) => w.account === removing).length;
  // A ref, not state: two clicks in the same frame both see the old state.
  const removingNow = useRef(false);
  const downloaded = p.writing.dictionaries.filter((d) => d.ready && d.size !== null);
  const current = tabs.find((t) => t.id === p.tab)!;
  return (
    <div className="relative grid h-full grid-cols-[224px_minmax(0,1fr)]">
      <Nav p={p} />
      {p.tab === "accounts" ? (
        <Accounts p={p} onRemove={setRemoving} />
      ) : p.tab === "signatures" ? (
        <Signatures accounts={p.accounts} />
      ) : (
        <main className="min-h-0 overflow-y-auto">
          <header data-tauri-drag-region className="px-10 pb-3.5 pt-[18px]">
            <h2 className="font-display text-2xl font-light leading-none">{t(current.name)}</h2>
            <p className="mt-1.5 text-xs text-subtle-foreground">{t("Preferencias · {group}", { group: t(current.group) })}</p>
          </header>
          <div className="max-w-[800px] px-10 pb-12">
            {p.error && <p role="alert" className="mb-4 text-[13px]">{p.error}</p>}
            {p.tab === "appearance" && (
              <>
                <Section title={t("Idioma y hora")}>
                  <Row name={t("Idioma de la app")} description={t("Sistema: el de tu equipo o, si Nido no lo tiene, inglés.")}>
                    <Radios label={t("Idioma de la app")} options={languages()} value={p.language} onChange={p.onLanguage} className="h-7 rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                      {(o) => o.name}
                    </Radios>
                  </Row>
                  <Row name={t("Formato de hora")} description={t("Cómo se ven las horas en la lista y en los correos.")}>
                    <Radios label={t("Formato de hora")} options={clocks.map((o) => ({ ...o, name: t(o.name) }))} value={p.clock} onChange={p.onClock} className="h-7 whitespace-nowrap rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                      {(o) => o.name}
                    </Radios>
                  </Row>
                </Section>
                <Section title={t("Aspecto")}>
                  <Row name={t("Tema")} description={t("Claro, oscuro o el que use Windows.")}>
                    <Radios label={t("Tema")} options={themes.map((o) => ({ ...o, name: t(o.name) }))} value={p.theme} onChange={p.onTheme} className="h-7 rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                      {(o) => o.name}
                    </Radios>
                  </Row>
                </Section>
                <Section title={t("Ventana")}>
                  <Row name={t("Panel de lectura")} description={t("Dónde se lee un correo. Oculto: al abrirlo ocupa el sitio de la lista.")}>
                    <Radios label={t("Panel de lectura")} options={panes.map((o) => ({ ...o, name: t(o.name) }))} value={p.pane} onChange={p.onPane} className="group/pane flex flex-col items-center gap-1.5 rounded-lg p-1 text-xs text-muted-foreground aria-checked:text-foreground">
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
                  <Row name={t("Al cerrar la ventana")}>
                    <Radios label={t("Al cerrar la ventana")} options={closings.map((o) => ({ ...o, name: t(o.name) }))} value={p.closing} onChange={p.onClosing} className="h-7 whitespace-nowrap rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                      {(o) => o.name}
                    </Radios>
                  </Row>
                  <Row name={t("Desplazamiento suave")} description={t("La rueda del ratón se desliza en lugar de saltar.")}>
                    <Toggle label={t("Desplazamiento suave")} checked={p.smooth} onChange={p.onSmooth} />
                  </Row>
                </Section>
                <Section title={t("Lista")}>
                  <Row name={t("Extracto en la lista")} description={t("El principio del mensaje, junto al asunto.")}>
                    <Toggle label={t("Extracto en la lista")} checked={p.snippet} onChange={p.onSnippet} />
                  </Row>
                </Section>
              </>
            )}
            {p.tab === "reading" && (
              <Section title={t("Mensajes")}>
                <Row name={t("Marcar como leído")} description={t("Al abrir un correo o cuando lleva ese tiempo abierto. También se marca en el servidor.")}>
                  <Radios label={t("Marcar como leído")} options={markReads.map((o) => ({ ...o, name: t(o.name) }))} value={p.reading.markRead} onChange={p.reading.setMarkRead} className="h-7 whitespace-nowrap rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                    {(o) => o.name}
                  </Radios>
                </Row>
                <Row name={t("Avisos de correo nuevo")}>
                  <Radios label={t("Avisos de correo nuevo")} options={notices.map((o) => ({ ...o, name: t(o.name) }))} value={p.reading.notices} onChange={p.reading.setNotices} className="h-7 whitespace-nowrap rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                    {(o) => o.name}
                  </Radios>
                </Row>
              </Section>
            )}
            {p.tab === "writing" && (
              <>
              <Section title={t("Envío")}>
                <Row name={t("Deshacer el envío")} description={t("Cuánto espera un mensaje en la bandeja de salida tras pulsar Enviar, por si te arrepientes.")}>
                  <Radios label={t("Deshacer el envío")} options={undos.map((o) => ({ ...o, name: t(o.name) }))} value={p.writing.undo} onChange={p.writing.setUndo} className="h-7 whitespace-nowrap rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground">
                    {(o) => o.name}
                  </Radios>
                </Row>
              </Section>
              {windows && (
                <Section title={t("Programa de correo")}>
                  <Row name={t("Programa de correo predeterminado")} description={t("Para que los enlaces de correo (mailto:) de cualquier página o programa se abran en Nido. Windows te deja elegirlo a ti: se abre su página de aplicaciones predeterminadas, donde pones Nido en MAILTO.")}>
                    <button className={btn.soft} onClick={() => void api.openDefaultApps().catch(() => {})}>{t("Abrir los ajustes de Windows")}</button>
                  </Row>
                </Section>
              )}
              <Section title={t("Ortografía")}>
                <Row name={t("Revisar la ortografía")} description={t("Subraya las faltas del mensaje. El clic derecho sobre una palabra da sugerencias. El texto no sale de tu equipo.")}>
                  <Toggle label={t("Revisar la ortografía")} checked={p.writing.spelling} onChange={p.writing.setSpelling} />
                </Row>
                <Row name={t("Corregir al escribir")} description={t("Cambia solo las faltas claras, como «reunion» o «qeu», al terminar la palabra. No toca lo que empieza por mayúscula, que puede ser un nombre. Ctrl Z lo deshace.")}>
                  <Toggle label={t("Corregir al escribir")} checked={p.writing.correcting} disabled={!p.writing.spelling} onChange={p.writing.setCorrecting} />
                </Row>
                <Row name={t("Idioma de los mensajes")} description={about(p.writing)}>
                  {p.writing.downloading ? (
                    <span role="status" className="shrink-0 text-[12.5px] text-muted-foreground">{t("Descargando…")}</span>
                  ) : (
                    <>
                      {p.writing.chosen?.ready === false && <button className={`${btn.soft} shrink-0`} onClick={() => void p.writing.choose(p.writing.language)}>{t("Descargar")}</button>}
                      <Menu
                        label={t("Idioma de los mensajes")}
                        align="end"
                        className="flex h-[30px] shrink-0 items-center gap-1.5 rounded-full pl-3 pr-2.5 text-[12.5px] hover:bg-muted"
                        icon={<>{p.writing.language === "system" ? t("Sistema") : nameOfLanguage(p.writing.language)}<ChevronDown size={12} aria-hidden className="shrink-0 opacity-70" /></>}
                        groups={[
                          [{ label: t("Sistema"), checked: p.writing.language === "system", select: () => void p.writing.choose("system") }],
                          p.writing.dictionaries.map((d) => ({
                            label: d.ready || d.size === null ? nameOfLanguage(d.code) : `${nameOfLanguage(d.code)} · ${size(d.size)}`,
                            checked: p.writing.language === d.code,
                            select: () => void p.writing.choose(d.code),
                          })),
                        ]}
                      />
                    </>
                  )}
                </Row>
                {p.writing.error && <p role="alert" className="pt-2 text-[13px]">{p.writing.error}</p>}
              </Section>
              {downloaded.length > 0 && (
                <Section title={t("Diccionarios descargados")}>
                  {downloaded.map((d) => {
                    const used = d.code === p.writing.chosen?.code;
                    return (
                      <Row key={d.code} name={nameOfLanguage(d.code)} description={used ? `${t("En uso")} · ${size(d.size!)}` : size(d.size!)}>
                        <IconButton label={t("Quitar {name}", { name: nameOfLanguage(d.code) })} disabled={used || p.writing.downloading} onClick={() => void p.writing.remove(d.code)}><Trash2 size={16} aria-hidden /></IconButton>
                      </Row>
                    );
                  })}
                </Section>
              )}
              </>
            )}
            {p.tab === "views" && (
              <Section title={t("Barra lateral")}>
                {p.views.filter((v) => v.id !== "inbox").map((v) => (
                  <Row key={v.id} name={viewName(v)} description={v.name ? t("Bandeja de entrada") : t("De todas las cuentas.")}>
                    <Toggle
                      label={viewName(v)}
                      checked={!p.hidden.includes(v.id)}
                      onChange={(on) => p.onHidden(on ? p.hidden.filter((id) => id !== v.id) : [...p.hidden, v.id])}
                    />
                  </Row>
                ))}
              </Section>
            )}
            {p.tab === "privacy" && (
              <Section title={t("Mensajes")}>
                <Row name={t("Bloquear imágenes remotas")} description={t("Siempre activado. Las imágenes avisan al remitente de que has abierto su correo; puedes cargarlas mensaje a mensaje.")}>
                  <Toggle label={t("Bloquear imágenes remotas")} checked disabled />
                </Row>
                <Row name={t("Confirmar antes de abrir un enlace")} description={t("Siempre activado. Verás la dirección real antes de que se abra el navegador.")}>
                  <Toggle label={t("Confirmar antes de abrir un enlace")} checked disabled />
                </Row>
              </Section>
            )}
            {p.tab === "about" && (
              <Section title="Nido">
                <Row name={t("Versión")}>
                  <span className="select-text px-3.5 text-[13px] tabular-nums text-muted-foreground">{__VERSION__}</span>
                </Row>
                <Row name={t("Licencias de terceros")} description={t("El software de otras personas que incluye Nido.")}>
                  <button className={btn.ghost} onClick={() => setLicenses(true)}>{t("Ver")}</button>
                </Row>
              </Section>
            )}
          </div>
        </main>
      )}
      {licenses && <Licenses onClose={() => setLicenses(false)} />}
      {removing && (
        <Confirm
          title={t("¿Cerrar sesión en esta cuenta?")}
          action={t("Cerrar sesión")}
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
          <p className="mt-1.5">{t("Se borran de este equipo su acceso y el correo descargado. En el servidor no cambia nada.")}</p>
          {unsent > 0 && <p className="mt-1.5 text-foreground">{unsent === 1 ? t("Se perderá 1 mensaje que está en la bandeja de salida sin enviar.") : t("Se perderán {n} mensajes que están en la bandeja de salida sin enviar.", { n: unsent })}</p>}
        </Confirm>
      )}
    </div>
  );
}
