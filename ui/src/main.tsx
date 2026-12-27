import { number } from "./format";
import { setLanguage, t, useLanguage, viewName } from "./i18n";
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { type AccountBoxes, type Action, type FileMessage, type Filters, type SearchResults, type Sort, type Thread, type UnifiedView, type Waiting, api } from "./api";
import { Sidebar } from "./Sidebar";
import { Settings, type Tab } from "./Settings";
import { currentNotices, useAppearance, useReading, useWriting } from "./preferences";
import { held, putIcon, quit, stays } from "./closing";
import { Tooltip } from "radix-ui";
import { SquarePen } from "lucide-react";
import { Resizer, WindowControls, slide, useColumns } from "./components/frame";
import { Onboarding } from "./Onboarding";
import { Outbox } from "./Outbox";
import { FileReader, Reader, Slot, Toolbar } from "./Reader";
import { Confirm, IconButton, btn } from "./components/ui";
import { listen } from "@tauri-apps/api/event";
import { Toast, Toasts } from "./components/Toast";
import { mailto } from "./mailto";
import { ErrorBoundary, detail } from "./components/ErrorBoundary";
import { Composer, type Control, type Start, forwardAttachedOf, forwardOf, reopen, replyAllTo, replyTo, resume, rewrite } from "./Composer";
import { type Answer, type Open, ThreadList } from "./ThreadList";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import "./theme.css";

/** From the start of one sync to the next automatic one. */
const SYNC_EVERY = 60_000;
/** Coming back to the window syncs too, unless the last sync started less than this ago. */
const SYNC_ON_RETURN = 15_000;
/** Between one attempt to send the outbox and the next. */
const DELIVER_EVERY = 5 * 60_000;
/** How long the notice of a message kept as a draft stays (ms). */
const KEPT_FOR = 10_000;

const NO_FILTERS: Filters = { unread: false, attachments: false, start: null };

function App() {
  const [views, setViews] = useState<UnifiedView[]>([]);
  const [groups, setGroups] = useState<AccountBoxes[]>([]);
  const [view, setView] = useState("inbox");
  const [pinned, setPinned] = useState<Thread[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const [sort, setSort] = useState<Sort | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  // Bumped when the order of the view has been kept, to ask for the list again.
  const [sorted, setSorted] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [providers, setProviders] = useState<Record<string, string>>({});
  const [task, setTask] = useState<"login" | "remove" | null>(null);
  // The syncs running: an account added meanwhile downloads in one of its own ("download").
  const [syncs, setSyncs] = useState<("sync" | "download")[]>([]);
  const syncing = syncs.length > 0;
  const busy = task ?? (syncs.includes("download") ? "download" : syncing ? "sync" : null);
  // How the last sync ended, if not well. Said in the sidebar: an automatic one interrupts nobody
  // with an alert.
  const [syncEnd, setSyncEnd] = useState<"failed" | "stopped" | null>(null);
  // Whether the server has answered the syncs running.
  const [connected, setConnected] = useState(false);
  const started = useRef(0);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  // Bumped after a sync, a sign-in or an action so the sidebar and the list reload.
  const [stamp, setStamp] = useState(0);
  const [draft, setDraft] = useState<Start | null>(null);
  const [outbox, setOutbox] = useState<Waiting[]>([]);
  // Asked from several places: only the latest answer counts.
  const outboxId = useRef(0);
  const loadOutbox = useCallback(async () => {
    const id = ++outboxId.current;
    const items = await api.outbox();
    if (id === outboxId.current) setOutbox(items ?? []);
  }, []);
  // Why the mail of each account goes on waiting.
  const [reasons, setReasons] = useState<Record<string, string>>({});
  // Said for a while: nothing to do about it.
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 10_000);
    return () => clearTimeout(timer);
  }, [note]);
  // The settings section on screen, or `null` while the mail is.
  const [settings, setSettings] = useState<Tab | null>(null);
  const appearance = useAppearance();
  const reading = useReading();
  const proofing = useWriting();
  const spoken = useLanguage();
  const columns = useColumns();
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    api.hiddenViews().then((ids) => setHidden(ids ?? [])).catch((e) => setError(String(e)));
  }, []);
  // Shown at once, so a second switch builds on the first; saved in order, so the last one wins.
  const saving = useRef(Promise.resolve());
  const hide = (ids: string[]) => {
    setHidden(ids);
    // The mailbox of an account is still below.
    setView((v) => (ids.includes(v) && !v.startsWith("mb:") ? "inbox" : v));
    saving.current = saving.current
      .then(() => api.setHiddenViews(ids))
      .catch((e) => setError(String(e)));
  };
  const organize = (order: string[], off: string[], emails: string[]) => {
    hide(off);
    setViews((vs) => [...vs].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
    setGroups((gs) => [...gs].sort((a, b) => emails.indexOf(a.email) - emails.indexOf(b.email)));
    saving.current = saving.current
      .then(() => api.setViewOrder(order))
      .then(() => api.setAccountOrder(emails))
      .catch((e) => setError(String(e)))
      // Not while the sidebar is still moving.
      .then(() => new Promise((done) => setTimeout(done, 300)))
      // What was kept, if it failed or a reload that started before brought the old order.
      .then(() => Promise.all([api.views().then(setViews, () => {}), api.accountMailboxes().then(setGroups, () => {})]))
      .then(() => {});
  };
  // A form in progress is never replaced by another one.
  const compose = (start: Start) => setDraft((current) => current ?? start);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<SearchResults | null>(null);
  // Only the answer to the latest search is shown.
  const searchId = useRef(0);
  const find = useCallback((q: string, remote: boolean) => {
    const id = ++searchId.current;
    api
      .search(q, remote)
      .then((r) => id === searchId.current && setFound(r))
      .catch((e) => id === searchId.current && setError(String(e)));
  }, []);
  const searching = query.trim() !== "";
  // Local results while typing; the server (which costs quota) only after a pause or on Enter.
  useEffect(() => {
    if (!searching) {
      searchId.current++;
      setFound(null);
      return;
    }
    const local = setTimeout(() => find(query, false), 150);
    const remote = query.trim().length >= 3 ? setTimeout(() => find(query, true), 900) : undefined;
    return () => {
      clearTimeout(local);
      clearTimeout(remote);
    };
  }, [query, searching, find, stamp]);

  useEffect(() => {
    api.views().then(setViews).catch((e) => setError(String(e)));
    api.accountMailboxes().then(setGroups).catch((e) => setError(String(e)));
    api.accounts().then(setAccounts).catch((e) => setError(String(e)));
    api.accountProviders().then(setProviders).catch((e) => setError(String(e)));
    loadOutbox().catch((e) => setError(String(e)));
  }, [stamp]);

  const run = (action: () => Promise<unknown>) => {
    setError(null);
    return action()
      .catch((e) => setError(String(e)))
      // Reload even after a failure: part of it may have been saved.
      .finally(() => setStamp((n) => n + 1));
  };

  // Syncs started: each one puts off the next automatic one.
  const [rounds, setRounds] = useState(0);
  const sync = (kind: "sync" | "download") => {
    setSyncs((s) => [...s, kind]);
    setRounds((n) => n + 1);
    setSyncEnd(null);
    // One that joins another has nothing to connect: the accounts are taken.
    if (started.current++ === 0) setConnected(false);
    return api
      .sync(() => setConnected(true), currentNotices())
      .then(
        (finished) => {
          if (finished) setSyncedAt(Date.now());
          else setSyncEnd("stopped");
        },
        (e) => {
          setSyncEnd("failed");
          throw e;
        },
      )
      .finally(() => {
        started.current--;
        setSyncs((s) => s.filter((_, i) => i !== s.indexOf(kind)));
      });
  };

  // The account is already saved: all that is left is to bring its mail.
  const accountAdded = () =>
    run(async () => {
      setStamp((n) => n + 1);
      await sync("download");
    });

  // Kept apart from `error`, which the reload that follows clears.
  const [loginError, setLoginError] = useState<string | null>(null);
  const addAccount = () =>
    run(async () => {
      setTask("login");
      setLoginError(null);
      try {
        await api.addAccount();
      } catch (e) {
        setLoginError(String(e));
        throw e;
      } finally {
        setTask(null);
      }
      askPhotos((n) => n + 1);
      // Nothing awaited since `setTask(null)`: with the first account, the automatic sync would
      // start in between.
      setStamp((n) => n + 1);
      await sync("download");
    });

  // The photos of the contacts: brought when the window starts, when they are turned on and when an account is added.
  const { photos } = appearance;
  const [photosAsked, askPhotos] = useState(0);
  const hadPhotos = useRef<boolean | null>(null);
  useEffect(() => {
    const starting = hadPhotos.current === null;
    hadPhotos.current = photos;
    if (!photos && starting) return;
    api.showPhotos(photos).then((refused) => {
      setStamp((n) => n + 1);
      if (refused.length > 0) setNote(t("Sin permiso para ver los contactos de {accounts}. Para ver sus fotos, vuelve a añadir la cuenta en Ajustes → Cuentas y acepta ese permiso; no se borra nada.", { accounts: refused.join(", ") }));
      // Without a connection, the ones of the last time are still here.
    }, (e) => { if (!starting) setError(String(e)); });
  }, [photos, photosAsked]);

  // Answers that arrive after the view, its order or its filters changed are dropped (`current`
  // counts the lists), so they never mix.
  const current = useRef(0);
  const load = useCallback(
    (offset: number) => {
      if (view === "outbox") return setLoading(false);
      const requested = current.current;
      setLoading(true);
      api
        .threads(view, offset, filters)
        .then((page) => {
          if (current.current !== requested) return;
          setError(null);
          setPinned((p) => (offset === 0 ? page.pinned : p));
          // Mail that arrives between pages shifts them: keep each conversation once.
          setThreads((t) => {
            const base = offset === 0 ? [] : t;
            const seen = new Set(base.map((x) => `${x.account}/${x.id}`));
            return [...base, ...page.threads.filter((x) => !seen.has(`${x.account}/${x.id}`))];
          });
          setTotal(page.total);
          setSort(page.sort);
          setMore(page.more);
        })
        .catch((e) => {
          if (current.current !== requested) return;
          setError(String(e));
          setMore(false);
        })
        .finally(() => {
          if (current.current === requested) setLoading(false);
        });
    },
    [view, filters, sorted],
  );

  useEffect(() => {
    current.current++;
    setPinned([]);
    setThreads([]);
    setTotal(null);
    setMore(false);
  }, [load]);
  useEffect(() => {
    setOpen(null);
    setSort(null);
    setFilters(NO_FILTERS);
  }, [view]);
  const order = (next: Sort) => {
    current.current++; // a list asked for before would bring the old order back
    setSort(next);
    setFilters((f) => (f.start === null ? f : { ...f, start: null }));
    setActError(null);
    saving.current = saving.current
      .then(() => api.setSort(view, next))
      .catch((e) => setActError(String(e)))
      .then(() => setSorted((n) => n + 1));
  };
  // A reload after an action keeps the open conversation.
  useEffect(() => load(0), [load, stamp]);

  // Mail is saved page by page while a sync runs: show it as it arrives. Not once the person has
  // loaded more pages, which a reload of the first one would throw away.
  const firstPageOnly = threads.length <= 50;
  const recount = () => {
    api.views().then(setViews).catch(() => {});
    api.accountMailboxes().then(setGroups).catch(() => {});
  };
  const refresh = useCallback(() => {
    recount();
    if (firstPageOnly) load(0);
  }, [firstPageOnly, load]);
  useEffect(() => {
    if (!syncing) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [syncing, refresh]);

  // Syncs on opening (which resumes a download cut short) and then every minute and on coming back to the window, even while a
  // long download runs: the accounts still syncing are skipped. Not after the person stopped one,
  // until they sync by hand or reopen the app.
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  // A button of a notice of new mail changed something, or nido is closed from the icon next to the clock.
  useEffect(() => {
    const heard = [getCurrentWindow().listen("mail-changed", () => latestRefresh.current()), getCurrentWindow().listen("quit", quit)];
    return () => heard.forEach((h) => void h.then((stop) => stop()));
  }, []);
  const hasAccounts = !!accounts?.length;
  const stopped = syncEnd === "stopped";
  useEffect(() => {
    if (!hasAccounts || task || stopped) return;
    const go = () =>
      void sync("sync")
        .catch(() => {})
        // Not `stamp`: it would repeat the search on screen, which costs quota.
        .finally(() => latestRefresh.current());
    const timer = setTimeout(go, rounds ? SYNC_EVERY : 0);
    // Each sync runs this effect again, so this is when the last one started.
    const started = Date.now();
    const back = () => { if (Date.now() - started >= SYNC_ON_RETURN) go(); };
    window.addEventListener("focus", back);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", back);
    };
  }, [hasAccounts, task, stopped, rounds]);

  // Sends what waits: on opening, when the connection comes back and every few minutes, also if the
  // person stopped the sync.
  const deliver = async () => {
    try {
      const { sent, waiting } = await api.deliverOutbox();
      setReasons(waiting);
      // The sent mail comes with a sync.
      if (sent > 0) void sync("sync").catch(() => {}).finally(() => setStamp((n) => n + 1));
    } finally {
      await loadOutbox();
    }
  };
  const latestDeliver = useRef(deliver);
  latestDeliver.current = deliver;
  const waiting = outbox.some((w) => w.held === null);
  useEffect(() => {
    if (!waiting) return;
    const go = () => void latestDeliver.current().catch(() => {});
    go();
    // The system says it is online a little before it can reach anything.
    let soon: ReturnType<typeof setTimeout>;
    const online = () => { clearTimeout(soon); soon = setTimeout(go, 3000); };
    const timer = setInterval(go, DELIVER_EVERY);
    window.addEventListener("online", online);
    return () => {
      clearInterval(timer);
      clearTimeout(soon);
      window.removeEventListener("online", online);
    };
  }, [waiting]);
  const [handling, setHandling] = useState(false);
  const handle = async (job: () => Promise<unknown>) => {
    setHandling(true);
    setActError(null);
    try {
      await job();
    } catch (e) {
      setActError(String(e));
    }
    setHandling(false);
    setStamp((n) => n + 1);
  };
  useEffect(() => {
    if (view === "outbox" && outbox.length === 0) setView("inbox");
  }, [view, outbox.length]);

  const inBackground = appearance.closing === "background";
  useEffect(() => void putIcon(inBackground).catch((e) => setError(String(e))), [inBackground, spoken]);

  // Closing with mail waiting: it does not go out until nido is opened again.
  const [leaving, setLeaving] = useState(false);
  const mayLeave = () => {
    if (outbox.length > 0) setLeaving(true);
    return outbox.length === 0;
  };
  const latestLeave = useRef(mayLeave);
  latestLeave.current = mayLeave;
  // With a form open it is the form who hears it, once the draft is saved: each listener that does
  // not stop the window closes it.
  const writing = draft !== null;
  useEffect(() => {
    if (writing) return;
    const listening = getCurrentWindow().onCloseRequested((event) => {
      if (stays(event) || latestLeave.current()) return;
      event.preventDefault();
      void held();
    });
    return () => void listening.then((stop) => stop());
  }, [writing]);

  // The account of the open view was removed: back to the inbox instead of an error.
  useEffect(() => {
    if (view.startsWith("mb:") && accounts && !groups.some((g) => g.boxes.some((b) => b.id === view))) setView("inbox");
  }, [view, groups, accounts]);
  // A mailbox of one account (`mb:` views) is listed under its account.
  const group = groups.find((g) => g.boxes.some((b) => b.id === view));
  const selected = views.find((v) => v.id === view) ?? group?.boxes.find((b) => b.id === view);
  const title = view === "outbox" ? t("Bandeja de salida") : selected ? viewName(selected) : "";
  const place = searching ? null : (selected?.place ?? null);
  // Selection mode: the conversations ticked in the list.
  const [selecting, setSelecting] = useState(false);
  const [marks, setMarks] = useState<Map<string, Thread>>(new Map());
  const keyOf = (t: Pick<Thread, "account" | "id">) => `${t.account}/${t.id}`;
  const mark = (t: Thread) =>
    setMarks((m) => {
      const next = new Map(m);
      if (!next.delete(keyOf(t))) next.set(keyOf(t), t);
      return next;
    });
  // Counts the selections: one that ends stops the ticking that was still going on for it.
  const ticking = useRef(0);
  // One at a time, whoever asks: the end of one would hide or let go of the other. `halt` stops it.
  const working = useRef(false);
  const halt = useRef(false);
  const markAll = async (on: boolean) => {
    const turn = ++ticking.current;
    const add = (list: Thread[]) => setMarks((m) => new Map([...m, ...list.map((t) => [keyOf(t), t] as const)]));
    if (!on) return setMarks(new Map());
    if (searching) return add(found?.threads ?? []);
    add([...pinned, ...threads]);
    if (!more || working.current) return;
    // The rest of the view, page by page. No action until they are all ticked: it would be for some of them.
    working.current = true;
    setActing(true);
    setActError(null);
    try {
      for (let offset = 0, left = true; left; ) {
        const page = await api.threads(view, offset, filters);
        if (ticking.current !== turn) return;
        add([...page.pinned, ...page.threads]);
        offset += page.threads.length;
        left = page.more;
      }
    } catch (e) {
      if (ticking.current === turn) setActError(String(e));
    } finally {
      working.current = false;
      setActing(false);
    }
  };
  const select = (on: boolean) => {
    ticking.current++;
    if (!on) halt.current = true;
    setSelecting(on);
    if (!on) setMarks(new Map());
  };
  useEffect(() => {
    ticking.current++;
    setSelecting(false);
    setMarks(new Map());
  }, [view, searching, filters]);
  useEffect(() => {
    if (marks.size === 0) return;
    const clear = (e: KeyboardEvent) => {
      // Not when the Esc is closing a menu or a dialog.
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement) && !document.querySelector("[role=menu],[role=dialog],[role=alertdialog]")) {
        ticking.current++;
        halt.current = true;
        setMarks(new Map());
      }
    };
    window.addEventListener("keydown", clear, true);
    return () => window.removeEventListener("keydown", clear, true);
  }, [marks.size]);
  // An action from the list, on conversations that may not be the open one.
  const [acting, setActing] = useState(false);
  // Apart from `error`, which the reload that follows every action clears.
  const [actError, setActError] = useState<string | null>(null);
  // How far an action on many conversations has got, and whether to stop it.
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  const act = async (ts: Pick<Thread, "account" | "id">[], action: Action, from = place) => {
    if (working.current) return setActError(t("Espera a que termine lo que está en marcha."));
    working.current = true;
    setActing(true);
    setActError(null);
    const done = new Set<string>();
    // Done in Gmail, but not in the local copy yet: what is open stays as it was.
    const late = new Set<string>();
    halt.current = false;
    try {
      for (const t of ts) {
        if (halt.current) break;
        if (ts.length > 10) setProgress({ done: done.size, all: ts.length });
        if (!(await api.act(t.account, t.id, action, from))) late.add(keyOf(t));
        done.add(keyOf(t));
      }
      if (late.size > 0) setActError(t("Hecho en Gmail. Se verá aquí tras sincronizar."));
    } catch (e) {
      setActError(ts.length > 1 ? t("{error} (hecho en {done} de {all}; el resto sigue marcado)", { error: String(e), done: done.size, all: ts.length }) : String(e));
    }
    const after = (o: Open): Open | null => {
      switch (action.kind) {
        case "read": return { ...o, unread: false };
        case "star": case "unstar": return { ...o, starred: action.kind === "star" };
        case "label": return o;
        case "unmute": return { ...o, muted: false };
        case "flag": case "unflag": return { ...o, flagged: action.kind === "flag" };
        case "pin": case "unpin": return { ...o, pinned: action.kind === "pin" };
        default: return null;
      }
    };
    setOpen((o) => (o && done.has(keyOf(o)) && !late.has(keyOf(o)) ? after(o) : o));
    // What was not reached stays ticked, to try again.
    setMarks((m) => new Map([...m].filter(([k]) => !done.has(k))));
    setProgress(null);
    working.current = false;
    setActing(false);
    // Reload even after a failure: part of it may have been applied.
    setStamp((n) => n + 1);
  };
  // Marks what is being read. Not with `act`: its reload would take the conversation out of «Unread»
  // while it is read, drop the pages loaded and repeat the search, and a failure (no connection)
  // interrupts nobody: it just stays unread.
  // The answer to what is open is written under it; anything else takes the whole pane.
  const inline = !!draft?.under && !!open && draft.under === keyOf(open);
  const unreadOpen = open?.unread && !settings && (!draft || inline) ? keyOf(open) : null;
  useEffect(() => {
    if (!open || !unreadOpen || reading.markRead === "never") return;
    const timer = setTimeout(async () => {
      if (!(await api.act(open.account, open.id, { kind: "read" }, open.place).catch(() => false))) return;
      const seen = (ts: Thread[]) => ts.map((x) => (keyOf(x) === unreadOpen ? { ...x, unread: 0 } : x));
      setPinned(seen);
      setThreads(seen);
      setFound((f) => f && { ...f, threads: seen(f.threads) });
      setOpen((o) => (o && keyOf(o) === unreadOpen ? { ...o, unread: false } : o));
      recount();
    }, Number(reading.markRead) * 1000);
    return () => clearTimeout(timer);
  }, [unreadOpen, reading.markRead]);
  const openOf = (t: Thread): Open => ({ account: t.account, id: t.id, message: t.message, pinned: pinned.includes(t), starred: t.starred, flagged: t.flagged, muted: t.muted, unread: t.unread > 0, place, filed: t.filed });
  /** `show`: the conversation, if it is not the open one. */
  const answer = async (t: Pick<Thread, "account" | "id" | "message">, kind: Answer, show?: Open, from = place) => {
    setActError(null);
    try {
      // A search result may not be in the local copy.
      const m = (await api.thread(t.account, t.id, from)).at(-1) ?? (await api.messageBody(t.account, t.message));
      const start = await (m.draft ? resume : { reply: replyTo, replyAll: replyAllTo, forward: forwardOf, forwardAttached: forwardAttachedOf }[kind])(t.account, m);
      if (m.draft) return compose(start);
      if (show) {
        opener.current = document.activeElement;
        setOpen((o) => (o && keyOf(o) === keyOf(show) ? o : show));
      }
      compose({ ...start, under: keyOf(t) });
    } catch (e) {
      setActError(String(e));
    }
  };
  // The message just sent, held in the outbox for a few seconds so that it can be taken back.
  const [undo, setUndoState] = useState<number | null>(null);
  // Also in a ref: `closeDraft` may be the one of an older render.
  const pending = useRef<number | null>(null);
  const setUndo = (id: number | null) => {
    pending.current = id;
    setUndoState(id);
  };
  const letGo = (id: number) =>
    api.releaseQueued(id).then(() => latestDeliver.current()).catch((e) => setError(String(e)));
  useEffect(() => {
    if (undo === null) return;
    const timer = setTimeout(() => {
      setUndo(null);
      void letGo(undo);
    }, Number(proofing.undo) * 1000);
    return () => clearTimeout(timer);
  }, [undo]);
  // Held for undoing when the window closed: they were sent, so they go now.
  useEffect(() => {
    api.outbox()
      .then((items) => Promise.all(items.filter((w) => w.held === "undo").map((w) => api.releaseQueued(w.id))))
      .then(loadOutbox)
      .catch((e) => setError(String(e)));
  }, []);
  // Something else wants the place of the composer (a message of the list): with nothing to lose it
  // goes at once; with something written it is kept as a draft, and a notice offers to go back to it.
  const control = useRef<Control | null>(null);
  const after = useRef<(() => void) | null>(null);
  const [kept, setKept] = useState<{ account: string; id: string } | null>(null);
  useEffect(() => {
    if (!kept) return;
    const timer = setTimeout(() => setKept(null), KEPT_FOR);
    return () => clearTimeout(timer);
  }, [kept]);
  const leaveThen = async (go: () => void, how: "save" | "discard") => {
    if (after.current) return; // one is already leaving: a second click does nothing
    const composer = control.current;
    // The composer failed to paint (its notice is up) or is gone: close it as that notice does.
    if (!composer) {
      closeDraft(false);
      go();
      return;
    }
    after.current = go;
    await composer[how]();
    const closed = after.current === null; // `closeDraft` ran it; if not, the composer could not close and stays
    after.current = null;
    if (closed && how === "save") setKept(composer?.saved() ?? null);
  };
  const unlessWriting = (go: () => void) => {
    if (!draft) go();
    else void leaveThen(go, control.current?.dirty() ? "save" : "discard");
  };
  // A `mailto:` link that the system hands to Nido (it is listed as a program for those links).
  const incoming = useRef<(link: string) => void>(() => {});
  incoming.current = (link) => {
    const start = accounts?.[0] ? mailto(link, accounts[0]) : null;
    if (start) unlessWriting(() => compose(start));
  };
  // A `.eml` file that the system hands to Nido. Shown until something else is opened.
  const [file, setFile] = useState<FileMessage | null>(null);
  const showFile = useRef<(file: FileMessage) => void>(() => {});
  showFile.current = (file) => unlessWriting(() => { setOpen(null); setFile(file); });
  useEffect(() => { if (open) setFile(null); }, [open]);
  const firstAccount = accounts?.[0] ?? null;
  useEffect(() => {
    if (!firstAccount) return;
    const take = () => void api.takeFile().then((file) => file && showFile.current(file), (e) => setError(String(e)));
    take();
    const listening = listen("file-arrived", take);
    return () => void listening.then((stop) => stop());
  }, [firstAccount]);
  useEffect(() => {
    if (!firstAccount) return;
    const take = () => void api.takeMailto().then((link) => link && incoming.current(link)).catch(() => {});
    take();
    const listening = listen("mailto-arrived", take);
    return () => void listening.then((stop) => stop());
  }, [firstAccount]);
  const closeDraft = (drafts: boolean, queued?: { why?: string | null; undo?: number }) => {
    if (queued?.undo !== undefined) {
      // Only one at a time: the one before goes out now.
      if (pending.current !== null) void letGo(pending.current);
      setUndo(queued.undo);
    } else if (queued) setNote(queued.why ? t("El mensaje espera en la bandeja de salida: {why}.", { why: queued.why }) : t("El mensaje espera en la bandeja de salida."));
    // The message shown is a version of the draft that no longer exists.
    if (draft?.saved && drafts) setOpen(null);
    setDraft(null);
    const next = after.current;
    after.current = null;
    next?.();
    if (drafts) void sync("sync").catch(() => {}).finally(() => setStamp((n) => n + 1));
    loadOutbox().catch((e) => setError(String(e)));
  };
  const changed = (next: Open | null) => {
    setOpen(next);
    setStamp((n) => n + 1);
  };

  const idle = () => {
    if (marks.size > 0) return { title: marks.size === 1 ? t("1 conversación seleccionada") : t("{n} conversaciones seleccionadas", { n: marks.size }), note: t("Elige qué hacer con ellas en la barra de arriba.") };
    if (searching) return { title: t("Resultados de «{text}»", { text: query.trim() }), note: t("Elige uno para leerlo aquí.") };
    if (view === "outbox") return { title: outbox.length === 1 ? t("1 mensaje por enviar") : t("{n} mensajes por enviar", { n: outbox.length }), note: t("Puedes enviarlos, editarlos o descartarlos desde la lista.") };
    if (place === "trash" && total === 0) return { title: t("La papelera está vacía"), note: t("Lo que borres aparecerá aquí.") };
    return { title: total === 0 ? t("No hay correos en esta bandeja") : t("Selecciona un correo para leerlo") };
  };

  // Where the form is drawn: it moves between the pane and the conversation without starting again.
  const [host] = useState(() => {
    const div = document.createElement("div");
    div.className = "contents";
    return div;
  });

  const { pane } = appearance;
  // The first start: shown until the person leaves it, even when the first account is already there.
  // Once: removing the last account later goes to Settings, not back to the greeting.
  const [welcome, setWelcome] = useState(false);
  const greeted = useRef(false);
  useEffect(() => {
    if (accounts === null || greeted.current) return;
    greeted.current = true;
    if (accounts.length === 0) setWelcome(true);
  }, [accounts]);
  // Without a pane of its own, what is read or written takes the place of the list.
  const covering = pane === "hidden" && (open !== null || file !== null || draft !== null || welcome);
  const reader = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  // What had the focus is no longer on screen. A form takes it by itself.
  useEffect(() => {
    if (pane !== "hidden") return;
    if (!covering) {
      if (opener.current instanceof HTMLElement) opener.current.focus();
      opener.current = null;
    } else if ((open || file) && !draft) reader.current?.focus();
  }, [covering, draft === null]);
  const go = (v: string) => {
    setView(v);
    uncover();
  };
  // Everything together, and each account alone: its inbox, once it has been synced.
  const alone = groups.flatMap((g) => views.find((v) => v.id.startsWith("mb:") && v.name === g.email) ?? []);
  const scopes = alone.length > 1 ? [{ id: "inbox", label: t("Todas las cuentas") }, ...alone.map((v) => ({ id: v.id, label: viewName(v) }))] : [];
  const pick = (n: number) => {
    if (!scopes[n]) return;
    setQuery("");
    go(scopes[n].id);
  };
  const choose = useRef(pick);
  choose.current = (n) => {
    if (!settings && !welcome && !document.querySelector("[role=menu],[role=dialog],[role=alertdialog]")) pick(n);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
      // Alt too: AltGr, which writes with the same keys, comes as Ctrl and Alt.
      if (!digit || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      choose.current(Number(digit) - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const uncover = () => {
    if (pane !== "hidden" || settings || draft) return;
    opener.current = null; // the focus goes elsewhere
    setOpen(null);
    setFile(null);
  };

  return (
    <Tooltip.Provider delayDuration={450}>
    <WindowControls />
    {welcome && (
      <Onboarding
        accounts={accounts ?? []}
        syncing={syncing}
        ended={syncEnd}
        waiting={task === "login"}
        failed={loginError}
        onBrowser={addAccount}
        onCancelLogin={() => void api.cancelLogin()}
        onAdded={accountAdded}
        onEnter={() => setWelcome(false)}
      />
    )}
    {settings && (
      <Settings
        tab={settings}
        reading={reading}
        writing={proofing}
        onTab={setSettings}
        onBack={() => setSettings(null)}
        error={error}
        accounts={accounts ?? []}
        busy={busy}
        onSync={() => run(() => sync("sync"))}
        onAddAccount={addAccount}
        onAccountAdded={accountAdded}
        providers={providers}
        onCancelLogin={() => void api.cancelLogin()}
        onStopSync={() => void api.stopSync()}
        onRemoveAccount={(email) =>
          run(async () => {
            setTask("remove");
            try {
              await api.removeAccount(email);
              setOpen(null);
            } finally {
              setTask(null);
            }
          })
        }
        outbox={outbox}
        language={spoken}
        onLanguage={setLanguage}
        theme={appearance.theme}
        onTheme={appearance.setTheme}
        clock={appearance.clock}
        onClock={appearance.setClock}
        closing={appearance.closing}
        onClosing={appearance.setClosing}
        pane={pane}
        onPane={appearance.setPane}
        snippet={appearance.snippet}
        onSnippet={appearance.setSnippet}
        smooth={appearance.smooth}
        onSmooth={appearance.setSmooth}
        views={views}
        hidden={hidden}
        onHidden={hide}
      />
    )}
    {/* Stays mounted behind the settings: a message being written is not lost. */}
    <div
      data-pane={pane}
      inert={welcome}
      className={settings ? "hidden" : `group/mail relative grid h-full ${columns.sliding ? `transition-[grid-template-columns] ${slide}` : ""}`}
      // The same elements in every layout, only placed elsewhere: a message being written is kept.
      style={{
        gridTemplateColumns: `${columns.sidebar.width}px ${pane === "right" ? `${columns.list.width}px ` : ""}minmax(0,1fr)`,
        gridTemplateRows: `auto ${pane === "bottom" ? `${columns.rows.width}px ` : ""}minmax(0,1fr)`,
      }}
    >
      {!columns.collapsed && <Resizer label={t("Ancho de la barra lateral")} left={columns.sidebar.width} column={columns.sidebar} />}
      {pane === "right" && <Resizer label={t("Ancho de la lista")} left={columns.sidebar.width + columns.list.width} column={columns.list} />}
      {/* Keeps its width and slides out to the left. Out of reach once it is gone. */}
      <div className={`row-span-full grid min-h-0 min-w-0 justify-end overflow-hidden transition-[visibility] ${slide} ${columns.collapsed ? "invisible" : ""}`}>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)]" style={{ width: columns.sidebar.shown }}>
      <Sidebar
        onCollapse={columns.toggle}
        views={views}
        hidden={hidden}
        onOrganize={organize}
        onSync={busy === null && hasAccounts ? () => void run(() => sync("sync")) : null}
        onStopSync={busy === "sync" || busy === "download" ? () => void api.stopSync() : null}
        onSettings={() => setSettings("accounts")}
        accounts={groups}
        outbox={outbox.filter((w) => w.held !== "undo").length}
        current={view}
        onSelect={go}
        onPaint={(id, color) => api.colorLabel(id, color).then(recount)}
        onRename={(id, name) => api.renameLabel(id, name).then(recount)}
        onDelete={(id) => api.deleteLabel(id).then(() => setStamp((n) => n + 1))}
        onCreate={(account, name) => api.createLabel(account, name).then(() => { setNote(t("Etiqueta «{name}» creada", { name })); recount(); })}
      />
      </div>
      </div>
      <div className={covering ? "hidden" : `grid min-h-0 grid-cols-[minmax(0,1fr)] ${pane === "right" ? "col-start-2 row-span-full" : "col-start-2 row-start-2"}`}>
      <ThreadList
        title={searching ? t("Búsqueda") : title}
        total={view === "outbox" && !searching ? outbox.length : total}
        instead={view === "outbox" && !searching && (
          <Outbox
            items={outbox}
            reasons={reasons}
            editing={draft?.queued ?? null}
            writing={writing}
            busy={handling}
            severalAccounts={(accounts?.length ?? 0) > 1}
            wide={pane !== "right"}
            onSend={(id) => void handle(async () => { await api.releaseQueued(id); await deliver(); })}
            onEdit={(id) => void handle(async () => compose(await rewrite(id)))}
            onDiscard={(id) => void handle(() => api.discardQueued(id, true))}
          />
        )}
        unread={searching ? 0 : (selected?.unread ?? 0)}
        severalAccounts={(searching || !group) && (accounts?.length ?? 0) > 1}
        collapsed={columns.collapsed}
        onExpand={columns.toggle}
        busy={busy}
        connected={connected}
        syncEnd={syncEnd}
        syncedAt={syncedAt}
        onCancelLogin={() => void api.cancelLogin()}
        scopes={scopes.map(({ id, label }, i) => ({ label, checked: !searching && view === id, keys: `Ctrl ${i + 1}`, select: () => pick(i) }))}
        onAccounts={() => setSettings("accounts")}
        onAct={act}
        onAnswer={draft ? null : (t, kind) => void answer(t, kind, openOf(t))}
        acting={acting}
        place={place}
        open={open}
        onOpen={(o) => {
          const opener_ = document.activeElement;
          unlessWriting(() => {
            opener.current = opener_;
            setOpen(o);
          });
        }}
        wide={pane !== "right"}
        onSearch={uncover}
        pinned={searching ? [] : pinned}
        threads={searching ? (found?.threads ?? []) : threads}
        labels={groups.flatMap((g) => g.boxes).filter((b) => !b.role && (searching || b.id !== view))}
        more={!searching && more}
        loading={searching ? found === null : loading}
        onMore={() => load(threads.length)}
        query={query}
        onQuery={setQuery}
        onSubmit={() => searching && find(query, true)}
        notice={searching ? (found?.notice ?? null) : filters.attachments || view === "attachments" ? t("De los correos cuyo contenido ya está en este equipo: los recientes y los que has abierto.") : null}
        sort={sort}
        onSort={order}
        filters={filters}
        onFilters={setFilters}
        snippet={appearance.snippet}
        photos={appearance.photos}
        onPhotos={appearance.setPhotos}
        selecting={selecting}
        onSelecting={select}
        marks={marks}
        onMark={mark}
        onMarkAll={(on) => void markAll(on)}
      />
      </div>
      <div className={`row-start-1 min-w-0 ${pane === "right" ? "col-start-3" : "col-start-2"}`}>
        {/* Three columns: what is to the left (at least as wide as the window buttons, which are to the right), the actions, and the room of the window buttons. So the actions are in the middle of the pane, and not in the middle of what is left. */}
        <div data-tauri-drag-region className="@container relative grid h-[52px] shrink-0 grid-cols-[minmax(124px,max-content)_minmax(0,1fr)_124px] items-center border-b border-border bg-header">
          <div data-tauri-drag-region className="flex items-center gap-1 pl-3">
          <IconButton
            label={t("Redactar")}
            className={btn.round}
            disabled={!accounts?.length || draft !== null}
            onClick={() => compose({ account: accounts?.[0] ?? "", mode: { kind: "new" }, to: "", subject: "" })}
          >
            <SquarePen size={16} strokeWidth={1.6} aria-hidden />
          </IconButton>
          </div>
          <Toolbar
            key={open ? `${open.account}/${open.id}` : ""}
            open={draft && !inline ? null : open}
            marked={draft && !inline ? [] : [...marks.values()].map(openOf)}
            acting={acting}
            onChanged={changed}
            onBatch={(action) => void act([...marks.values()], action)}
            onAnswer={draft ? null : (kind) => open && void answer(open, kind, undefined, open.place)}
            onLeave={unlessWriting}
          />
          <span data-tauri-drag-region aria-hidden />
        </div>
        {(actError ?? error) && <p role="alert" className="px-6 py-3 text-[13px]">{actError ?? error}</p>}
      </div>
      <main
        ref={reader}
        tabIndex={-1}
        className={pane === "hidden" && !covering ? "hidden" : `relative flex min-h-0 min-w-0 flex-col outline-none! ${pane === "right" ? "col-start-3 row-start-2" : pane === "bottom" ? "col-start-2 row-start-3 border-t border-border" : "col-start-2 row-start-2"}`}
      >
        {pane === "bottom" && <Resizer label={t("Alto de la lista")} column={columns.rows} />}
        {draft && !inline && <Slot host={host} className="contents" />}
        {!draft && !open && file && firstAccount && (
          <FileReader
            key={file.n}
            file={file}
            account={firstAccount}
            onCompose={(start) => unlessWriting(() => compose(start))}
            onSearch={(text) => { setQuery(text.slice(0, 500)); uncover(); }}
            onNote={setNote}
            onClose={() => setFile(null)}
          />
        )}
        {(!draft || inline) && accounts?.length !== 0 && (open || !file) && (
          <Reader
            open={open}
            photos={photos}
            boxes={groups.flatMap((g) => g.boxes)}
            stamp={stamp}
            acting={acting}
            onAct={(action) => open && unlessWriting(() => void act([open], action, open.place))}
            onCompose={(start) => unlessWriting(() => compose(open && start.mode.kind !== "new" && start.mode.kind !== "draft" ? { ...start, under: keyOf(open) } : start))}
            onSearch={(text) => { setQuery(text.slice(0, 500)); uncover(); }}
            onNote={setNote}
            idle={idle()}
            reply={inline ? host : null}
            onBack={pane === "hidden" ? () => unlessWriting(() => setOpen(null)) : undefined}
          />
        )}
        {draft && createPortal(
          <ErrorBoundary
            fallback={(error, where) => (
              <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center-safe gap-4 px-6 text-center">
                <p className="text-[15px]">{t("El redactor ha fallado y no se puede mostrar.")}</p>
                <p className="max-w-[520px] break-words text-xs text-subtle-foreground">{detail(error)}{where && <><br />{where}</>}</p>
                <button className={btn.soft} onClick={() => closeDraft(false)}>{t("Cerrar el redactor")}</button>
              </div>
            )}
          >
            <Composer start={draft} accounts={accounts ?? []} control={control} onClose={closeDraft} onLeave={mayLeave} onUnqueued={loadOutbox} inline={inline} onSignatures={() => setSettings("signatures")} configuring={settings !== null} spelling={proofing.dictionary} checking={proofing.spelling} onChecking={proofing.setSpelling} correcting={proofing.correcting} holding={proofing.undo !== "0"} />
          </ErrorBoundary>,
          host,
        )}
      </main>
    </div>
    <Toasts>
      {note && <Toast onClose={() => setNote(null)}>{note}</Toast>}
      {progress && (
        <Toast action={{ label: t("Parar"), onClick: () => { halt.current = true; } }}>{t("Hecho en {done} de {all}", { done: number(progress.done), all: number(progress.all) })}</Toast>
      )}
      {undo !== null && (
        <Toast
          key={undo}
          duration={Number(proofing.undo) * 1000}
          action={{ label: t("Deshacer"), disabled: draft !== null || handling, onClick: () => { const id = undo; setUndo(null); void handle(async () => compose(await rewrite(id))); } }}
        >
          {t("Mensaje enviado")}
        </Toast>
      )}
      {kept && (
        <Toast
          key={kept.id}
          duration={KEPT_FOR}
          action={{ label: t("Volver"), disabled: draft !== null || handling, onClick: () => { const k = kept; setKept(null); void handle(async () => compose(await reopen(k.account, k.id))); } }}
          onClose={() => setKept(null)}
        >
          {t("Mensaje guardado como borrador")}
        </Toast>
      )}
    </Toasts>
    {leaving && (
      <Confirm title={outbox.length === 1 ? t("Hay 1 mensaje sin enviar") : t("Hay {n} mensajes sin enviar", { n: outbox.length })} action={t("Cerrar Nido")} onConfirm={() => void getCurrentWindow().destroy()} onClose={() => setLeaving(false)}>
        {t(outbox.length === 1 ? "Se queda guardado en la bandeja de salida. Con Nido cerrado no se envía nada." : "Se quedan guardados en la bandeja de salida. Con Nido cerrado no se envía nada.")}
      </Confirm>
    )}
    </Tooltip.Provider>
  );
}

// Never the menu of the browser. Last in line, so nido's own menus open as usual.
window.addEventListener("contextmenu", (e) => e.preventDefault());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary
      fallback={(error, where) => (
        <div role="alert" className="flex h-full flex-col items-center justify-center-safe gap-4 px-6 text-center">
          <p className="text-[15px]">{t("Algo ha fallado al mostrar la ventana.")}</p>
          <p className="max-w-[520px] break-words text-xs text-subtle-foreground">{detail(error)}{where && <><br />{where}</>}</p>
          <button className={btn.soft} onClick={() => location.reload()}>{t("Volver a cargar")}</button>
        </div>
      )}
    >
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
