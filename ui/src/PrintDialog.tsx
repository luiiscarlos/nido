import { useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, FileDown, Minus, Plus, Printer } from "lucide-react";
import { type Message, type Printers, api } from "./api";
import { IconButton, Menu, Modal, Radios, Row, btn } from "./components/ui";
import { t } from "./i18n";
import { document as page, printMessage } from "./print";

const MAX_COPIES = 99;

/** Prints a message, or saves it as a PDF. Where nido has no screen for it, the dialog of the system. */
export function PrintDialog({ m, onDone, onClose }: { m: Message; onDone: (text: string) => void; onClose: () => void }) {
  const [job, setJob] = useState<Printers | null>(null);
  /** `null`: a PDF. */
  const [printer, setPrinter] = useState<string | null>(null);
  const [copies, setCopies] = useState(1);
  const [some, setSome] = useState(false);
  const [pages, setPages] = useState("");
  const [landscape, setLandscape] = useState(false);
  const [color, setColor] = useState(true);
  const [bothSides, setBothSides] = useState(false);
  const [preview, setPreview] = useState<{ count: number } | null>(null);
  const [at, setAt] = useState(0);
  const [sheet, setSheet] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const system = () => { onClose(); printMessage(m); };

  useEffect(() => {
    let active = true;
    let n: number | null = null;
    api.printOpen(page(m)).then(
      (opened) => {
        if (!active) return opened && void api.printClose(opened.n);
        if (!opened) return system();
        n = opened.n;
        setPrinter(opened.default ?? opened.printers[0] ?? null);
        setJob(opened);
      },
      () => active && system(),
    );
    return () => {
      active = false;
      if (n !== null) void api.printClose(n);
    };
  }, []);

  useEffect(() => {
    if (!job) return;
    let active = true;
    setPreview(null);
    setSheet(null);
    setAt(0);
    api.printPreview(job.n, landscape).then((count) => active && setPreview({ count }), (e) => active && setError(String(e)));
    return () => { active = false; };
  }, [job, landscape]);

  useEffect(() => {
    if (!job || !preview) return;
    let active = true;
    api.printPage(job.n, at).then((url) => active && setSheet(url), (e) => active && setError(String(e)));
    return () => { active = false; };
  }, [job, preview, at]);

  // Nothing to show yet, nor maybe ever: the system may have a dialog of its own.
  if (!job) return null;
  const send = () => {
    setBusy(true);
    setError(null);
    api.printSend(job.n, m.subject || t("(sin asunto)"), { printer, copies, pages: some ? pages : "", landscape, color, bothSides }).then(
      (name) => {
        onDone(name === null ? t("Enviado a la impresora: {name}", { name: printer ?? "" }) : t("Guardado en Descargas: {name}", { name }));
        onClose();
      },
      (e) => { setError(String(e)); setBusy(false); },
    );
  };
  const name = printer ?? t("Guardar como PDF");
  const Kind = printer === null ? FileDown : Printer;
  const choose = (label: string, value: boolean, set: (on: boolean) => void, off: string, on: string) => (
    <Row name={label}>
      <Radios label={label} options={[{ id: "off", name: off }, { id: "on", name: on }]} value={value ? "on" : "off"} onChange={(id) => set(id === "on")} className={btn.choice}>{(o) => o.name}</Radios>
    </Row>
  );
  return (
    <Modal
      title={t("Imprimir")}
      className="grid h-[min(620px,calc(100%-48px))] w-[min(880px,calc(100%-48px))] grid-cols-[minmax(0,1fr)_360px] grid-rows-[auto_minmax(0,1fr)] overflow-hidden p-0! [&>h2]:col-start-2 [&>h2]:px-5 [&>h2]:pb-3.5 [&>h2]:pt-5"
      onClose={() => !busy && onClose()}
    >
      <div className="col-start-1 row-span-2 row-start-1 flex min-h-0 flex-col items-center justify-center gap-4 bg-sidebar p-6">
        <div className="flex min-h-0 w-full flex-1 items-center justify-center">
          {sheet
            ? <img src={sheet} alt={t("Página {n} de {all}", { n: at + 1, all: preview?.count ?? 1 })} draggable={false} className={`max-h-full max-w-full shadow-xl ${color || printer === null ? "" : "grayscale"}`} />
            : !error && <p role="status" className="text-[13px] text-subtle-foreground [animation:page-in_200ms_200ms_backwards]">{t("Preparando la vista previa…")}</p>}
        </div>
        <div className="flex h-8 items-center gap-1.5 text-[12.5px] tabular-nums text-muted-foreground">
          {preview && (
            <>
              <IconButton label={t("Página anterior")} disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeft size={16} aria-hidden /></IconButton>
              {t("{n} de {all}", { n: at + 1, all: preview.count })}
              <IconButton label={t("Página siguiente")} disabled={at + 1 >= preview.count} onClick={() => setAt(at + 1)}><ChevronRight size={16} aria-hidden /></IconButton>
            </>
          )}
        </div>
      </div>
      <form className="col-start-2 row-start-2 flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          <Menu
            label={t("Impresora: {name}", { name })}
            align="start"
            className="flex h-[38px] w-full items-center gap-2.5 rounded-[10px] bg-secondary px-3 text-left text-[13.5px] hover:bg-accent"
            icon={<><Kind size={16} aria-hidden className="shrink-0" /><span className="min-w-0 flex-1 truncate">{name}</span><ChevronDown size={14} aria-hidden className="shrink-0 text-subtle-foreground" /></>}
            groups={[
              job.printers.map((p) => ({ label: p, Icon: Printer, checked: p === printer, select: () => setPrinter(p) })),
              [{ label: t("Guardar como PDF"), Icon: FileDown, checked: printer === null, select: () => setPrinter(null) }],
            ]}
          />
          <div className="mt-1.5">
            {printer !== null && (
              <Row name={t("Copias")}>
                <div className="flex items-center gap-1 text-[13.5px] tabular-nums">
                  <IconButton label={t("Una copia menos")} disabled={copies === 1} onClick={() => setCopies(copies - 1)}><Minus size={16} aria-hidden /></IconButton>
                  <span role="status" className="min-w-5 text-center">{copies}</span>
                  <IconButton label={t("Una copia más")} disabled={copies === MAX_COPIES} onClick={() => setCopies(copies + 1)}><Plus size={16} aria-hidden /></IconButton>
                </div>
              </Row>
            )}
            {choose(t("Páginas"), some, setSome, t("Todas"), t("Algunas"))}
            {some && <input autoFocus required aria-label={t("Qué páginas")} placeholder={t("Por ejemplo, 1-3, 5")} maxLength={100} value={pages} onChange={(e) => setPages(e.target.value)} className="mb-1 mt-2.5 h-[34px] w-full rounded-[10px] bg-muted px-3 text-[13.5px]" />}
            {choose(t("Orientación"), landscape, setLandscape, t("Vertical"), t("Horizontal"))}
            {printer !== null && choose(t("Color"), !color, (gray) => setColor(!gray), t("Color"), t("Blanco y negro"))}
            {printer !== null && choose(t("Caras del papel"), bothSides, setBothSides, t("Una"), t("Las dos"))}
          </div>
          {printer !== null && <button type="button" className="mt-2 h-8 text-[13px] text-muted-foreground hover:text-foreground" onClick={system}>{t("Más opciones…")}</button>}
          {error && <p role="alert" className="mt-2 text-[13px]">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 pt-3">
          <button type="button" className={btn.ghost} disabled={busy} onClick={onClose}>{t("Cancelar")}</button>
          <button className={btn.primary} disabled={busy || !preview}>{printer === null ? t("Guardar") : t("Imprimir")}</button>
        </div>
      </form>
    </Modal>
  );
}
