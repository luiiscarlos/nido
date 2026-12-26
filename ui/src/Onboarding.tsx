import { type CSSProperties, useEffect, useRef, useState } from "react";
import { type ProviderInfo, api } from "./api";
import { PasswordFormBody } from "./AddAccount";
import { explain } from "./errors";
import { btn } from "./components/ui";
import { t } from "./i18n";

/** Accounts that can be connected here: the screen is for a first start, not for a collection. */
const MAX_ACCOUNTS = 5;

const big = `${btn.primary} h-11! px-6! text-[15px]!`;
const row = "flex h-[54px] w-full items-center gap-3.5 rounded-[14px] border border-border bg-muted pr-4 pl-3 text-left text-[15px] font-medium transition-[translate,background-color] duration-300 hover:translate-x-1.5 hover:bg-secondary active:scale-[.98]";

/** The bird of the logo, five pieces that open out of one point. */
export const PIECES: { d: string; tone: string; x: number; y: number; r: number; delay: number }[] = [
  { d: "M37.5 15 39 11l8 2-6.5 5z", tone: "opacity-55", x: -11, y: 18, r: -120, delay: 0.9 },
  { d: "M8 46 34 19l22 12-16 15z", tone: "opacity-80", x: -1, y: 0, r: -90, delay: 0.3 },
  { d: "M8 46l12-9h17l3 9-13 7z", tone: "opacity-55", x: 7, y: -12, r: 90, delay: 0.5 },
  { d: "M8 46l26-27 6 27z", tone: "", x: 7, y: -2, r: 60, delay: 0 },
  { d: "M34 19l5-8 3 9z", tone: "", x: -7, y: 18, r: 120, delay: 0.7 },
];

function Bird({ size, halo }: { size: number; halo: boolean }) {
  return (
    <div className="relative shrink-0 transition-[width,height] duration-1000 ease-[cubic-bezier(.3,1.2,.5,1)]" style={{ width: size, height: size * 0.93 }} aria-hidden>
      {halo && [0, 3].map((delay) => (
        <span key={delay} className="ob-halo pointer-events-none absolute top-1/2 left-1/2 size-[110%] -translate-1/2 rounded-full border border-foreground/25 opacity-0" style={{ animationDelay: `${delay}s` }} />
      ))}
      <div className="ob-bob size-full">
        <svg viewBox="4 6 56 52" className="size-full overflow-visible text-foreground">
          {PIECES.map((p) => (
            <g key={p.d} className="ob-piece" style={{ "--x": `${p.x}px`, "--y": `${p.y}px`, "--r": `${p.r}deg`, animationDelay: `${p.delay}s` } as CSSProperties}>
              <path d={p.d} fill="currentColor" className={p.tone} />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

/** Quiet planes behind everything, like the ones of the web. */
const PLANES: { d: string; o: number; sx: number; sy: number; bx: number; by: number }[] = [
  { d: "M0 0 520 0 300 330 0 250z", o: 0.035, sx: -80, sy: -40, bx: 14, by: 10 },
  { d: "M520 0 1200 0 1200 180 760 400 300 330z", o: 0.055, sx: 60, sy: -60, bx: -12, by: 14 },
  { d: "M0 250 300 330 220 600 0 600z", o: 0.045, sx: -90, sy: 40, bx: 10, by: -12 },
  { d: "M300 330 760 400 640 600 220 600z", o: 0.07, sx: 0, sy: 80, bx: -8, by: -10 },
  { d: "M760 400 1200 180 1200 600 640 600z", o: 0.04, sx: 90, sy: 50, bx: -14, by: -8 },
  { d: "M1200 0 1200 120 1020 0z", o: 0.08, sx: 60, sy: -40, bx: -6, by: 8 },
];

function Planes() {
  return (
    <svg viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full text-foreground" aria-hidden>
      {PLANES.map((p, i) => (
        <path key={i} d={p.d} fill="currentColor" fillOpacity={p.o} className="ob-sheet" style={{ "--sx": `${p.sx}px`, "--sy": `${p.sy}px`, "--bx": `${p.bx}px`, "--by": `${p.by}px` } as CSSProperties} />
      ))}
    </svg>
  );
}

type Step = "intro" | "choose" | "imap" | "accounts";

/** The first start: say hello, connect the first accounts and show their mail arriving. */
export function Onboarding({ accounts, syncing, ended, waiting, failed, onBrowser, onCancelLogin, onAdded, onEnter }: {
  accounts: string[];
  /** Mail is being downloaded. */
  syncing: boolean;
  /** How the last download ended, if not well. */
  ended: "failed" | "stopped" | null;
  /** The provider's page is open in the browser. */
  waiting: boolean;
  /** Why the last sign-in in the browser did not finish. */
  failed: string | null;
  onBrowser: () => void;
  onCancelLogin: () => void;
  onAdded: () => void;
  onEnter: () => void;
}) {
  const [step, setStep] = useState<Step>(accounts.length > 0 ? "accounts" : "intro");
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [imap, setImap] = useState<ProviderInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    api.providers().then(setProviders).catch((e) => setError(explain(e)));
  }, []);
  // An account has been saved: its download is what to look at.
  useEffect(() => {
    if (accounts.length > 0) setStep("accounts");
  }, [accounts.length]);
  // The advance of the download, as the messages saved so far.
  useEffect(() => {
    const read = () => api.downloaded().then(setCounts, () => {});
    void read();
    if (!syncing) return;
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, [syncing, accounts.length]);

  const browser = providers.find((p) => p.kind === "browser");
  const password = providers.find((p) => p.kind === "password");
  const finished = !syncing && accounts.length > 0;
  const done = finished && !ended;
  const view = waiting ? "waiting" : step;
  // The step before had the focus and is gone: the new one is read from its title.
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => screen.current?.querySelector("h1")?.focus(), [view]);
  // Escape goes one step back.
  useEffect(() => {
    const back = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target instanceof HTMLSelectElement) return;
      if (view === "waiting") onCancelLogin();
      // Not while the server is checking the password: its answer would have nowhere to go.
      else if (view === "imap" && !screen.current?.querySelector("[aria-busy=true]")) setStep("choose");
      else if (view === "choose") setStep(accounts.length > 0 ? "accounts" : "intro");
    };
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  });
  const size = { intro: 168, choose: 72, imap: 56, waiting: 128, accounts: 56, }[view];

  return (
    <div ref={screen} className="fixed inset-0 z-30 flex flex-col items-center justify-center-safe gap-6 overflow-y-auto bg-background px-6 py-10 [&_h1]:outline-none [&>*]:shrink-0">
      <div data-tauri-drag-region className="absolute inset-x-0 top-0 h-10" />
      <Planes />
      <Bird size={size} halo={view === "intro" || view === "waiting"} />

      {view === "intro" && (
        <div className="relative flex flex-col items-center gap-6">
          <h1 tabIndex={-1} className="font-display text-[84px] leading-none font-semibold tracking-[-0.03em]" aria-label="Nido">
            {"Nido".split("").map((c, i) => (
              <span key={i} className="inline-block overflow-hidden pb-[.1em] align-top"><span className="ob-letter" style={{ animationDelay: `${1.7 + i * 0.07}s` }}>{c}</span></span>
            ))}
          </h1>
          <p className="ob-rise text-[19px] text-muted-foreground" style={{ animationDelay: "2.2s" }}>{t("Todo tu correo, en una sola ventana tranquila.")}</p>
          <button className={`${big} ob-rise`} style={{ animationDelay: "2.5s" }} onClick={() => setStep("choose")}>{t("Empezar")}</button>
        </div>
      )}

      {view === "choose" && (
        <div className="relative flex w-[min(420px,100%)] flex-col items-center gap-5">
          <div className="ob-rise flex flex-col items-center gap-2 text-center">
            <h1 tabIndex={-1} className="font-display text-[34px] leading-[1.1] font-semibold tracking-[-0.025em]">{accounts.length > 0 ? t("Añadir otra cuenta") : t("Añade tu primera cuenta")}</h1>
            <p className="text-[15px] text-muted-foreground">{t("Lee Gmail, iCloud y todo tu correo en una sola bandeja.")}</p>
          </div>
          <div className="flex w-[min(340px,100%)] flex-col gap-2">
            {browser && (
              <button className={`${row} ob-pop`} onClick={onBrowser}>
                <Glyph name={browser.name} />{t("Continuar con {provider}", { provider: browser.name })}
              </button>
            )}
            {password && (
              <button className={`${row} ob-pop`} style={{ animationDelay: ".08s" }} onClick={() => { setImap(password); setStep("imap"); }}>
                <Glyph name="IMAP" />{t("Continuar con {provider}", { provider: "IMAP" })}
              </button>
            )}
            <button disabled className="ob-pop flex h-[54px] w-full items-center gap-3.5 pl-3 text-left text-[15px] font-medium opacity-50" style={{ animationDelay: ".16s" }}>
              <span className="size-8" aria-hidden />{t("Otros proveedores")}
            </button>
          </div>
          {(failed ?? error) && <p role="alert" className="text-center text-[13px]">{failed ?? error}</p>}
          {accounts.length > 0 && <button className={btn.ghost} onClick={() => setStep("accounts")}>{t("Cancelar")}</button>}
        </div>
      )}

      {view === "imap" && imap && (
        <div className="relative w-[min(440px,100%)]">
          <h1 tabIndex={-1} className="ob-rise mb-4 text-center font-display text-[28px] font-semibold tracking-[-0.025em]">{t("Conectar con {provider}", { provider: "IMAP" })}</h1>
          <PasswordFormBody provider={imap} onBack={() => setStep("choose")} onClose={() => {}} onAdded={() => { setStep("accounts"); onAdded(); }} />
        </div>
      )}

      {view === "waiting" && (
        <div className="relative flex flex-col items-center gap-4 text-center">
          <h1 tabIndex={-1} className="ob-rise font-display text-[28px] font-semibold tracking-[-0.025em]">{t("Esperando al navegador")}<Dots /></h1>
          <p className="ob-rise text-[15px] text-muted-foreground" style={{ animationDelay: ".1s" }}>{t("Termina de iniciar sesión allí y vuelve aquí.")}</p>
          <button className={`${btn.ghost} ob-rise`} style={{ animationDelay: ".2s" }} onClick={onCancelLogin}>{t("Cancelar")}</button>
        </div>
      )}

      {view === "accounts" && (
        <div className="relative flex w-[min(460px,100%)] flex-col gap-4">
          <h1 tabIndex={-1} className="text-center font-display text-[44px] leading-[1.05] font-semibold tracking-[-0.03em]">
            {done ? t("Tu bandeja está lista") : finished ? t("Descarga interrumpida") : <>{t("Descargando")}<Dots /></>}
          </h1>
          <p role="status" className="-mt-1.5 text-center text-[15px] text-muted-foreground">{done ? t("Todo está descargado y listo para leer.") : finished ? t("Nido seguirá descargando el resto al sincronizar.") : t("Puedes añadir otra cuenta mientras tanto.")}</p>
          <ul className="mt-1.5 flex flex-col gap-3">
            {accounts.map((email) => (
              <li key={email} className="ob-pop relative flex items-center gap-3.5 overflow-hidden rounded-[14px] border border-border bg-muted px-4 py-3">
                {!finished && [0, 0.8, 1.6].map((delay) => <Mail key={delay} delay={delay} />)}
                <Ring done={finished} initial={email[0]?.toUpperCase() ?? ""} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{email}</span>
                <span className="min-w-16 text-right font-display text-[22px] leading-none font-semibold tabular-nums">{(counts[email] ?? 0).toLocaleString()}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center gap-3">
            {accounts.length < MAX_ACCOUNTS && <button className={btn.ghost} onClick={() => setStep("choose")}>{t("Añadir otra cuenta")}</button>}
            <span className="flex-1" />
            {finished && <button className={`${big} ob-rise`} onClick={onEnter}>{t("Abrir Nido")}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function Glyph({ name }: { name: string }) {
  return <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary font-display text-base font-semibold" aria-hidden>{name[0]}</span>;
}

function Dots() {
  return <span aria-hidden>{[0, 0.2, 0.4].map((d) => <span key={d} className="ob-dot" style={{ animationDelay: `${d}s` }}>.</span>)}</span>;
}

function Mail({ delay }: { delay: number }) {
  return (
    <svg aria-hidden width="18" height="13" viewBox="0 0 18 13" className="ob-mail pointer-events-none absolute top-2.5 right-6 text-muted-foreground opacity-0" style={{ animationDelay: `${delay}s` }}>
      <rect x=".75" y=".75" width="16.5" height="11.5" rx="2" className="fill-background" stroke="currentColor" strokeWidth="1.5" />
      <path d="M1.5 2l7.5 5.5L16.5 2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** A ring that turns while the account downloads and becomes a tick when it is done. */
function Ring({ done, initial }: { done: boolean; initial: string }) {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" className="shrink-0" aria-hidden>
      <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" className="stroke-secondary" />
      {done ? (
        <path d="M12 20.5l6 6 10-11" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="stroke-foreground" />
      ) : (
        <>
          <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray="26 81" className="ob-spin stroke-foreground" />
          <text x="20" y="25" textAnchor="middle" fontSize="13" fontWeight="500" className="fill-foreground">{initial}</text>
        </>
      )}
    </svg>
  );
}
