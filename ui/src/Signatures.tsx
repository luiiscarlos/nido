import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { t } from "./i18n";
import { type Signature, type SignatureImage, type SignatureTemplate, api } from "./api";
import { Confirm, Toggle, btn } from "./components/ui";
import { textOf } from "./editable";
import { MessageField } from "./MessageField";
import { Form, Gallery, Preview } from "./TemplatePicker";
import { type Template, type Values, empty, holes, nameOf, own, written } from "./signatureTemplates";

/** The one being looked at: `id` `null` is one that is not kept yet. */
interface Chosen {
  account: string;
  id: number | null;
}

/** The "Firmas" page: the signatures of each account, and the editor of the chosen one. */
export function Signatures({ accounts }: { accounts: string[] }) {
  const [lists, setLists] = useState<Record<string, Signature[]>>({});
  const [designs, setDesigns] = useState<Record<string, SignatureTemplate[]>>({});
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    (list: string[]) =>
      Promise.all(list.map(async (a) => [a, await api.signatures(a), await api.signatureTemplates(a)] as const)).then(
        (all) => {
          setLists(Object.fromEntries(all.map(([a, s]) => [a, s])));
          setDesigns(Object.fromEntries(all.map(([a, , d]) => [a, d])));
        },
        (e) => setError(String(e)),
      ),
    [],
  );
  useEffect(() => void load(accounts), [accounts, load]);

  const current = chosen && (chosen.id === null ? null : lists[chosen.account]?.find((s) => s.id === chosen.id) ?? null);
  // One that was deleted from elsewhere is not there to edit.
  const editing = chosen && accounts.includes(chosen.account) && (chosen.id === null || current) ? chosen : null;

  return (
    <main className="grid h-full min-h-0 grid-cols-[320px_minmax(0,1fr)]">
      <section className="flex min-h-0 flex-col border-r border-border" aria-label={t("Firmas")}>
        <header data-tauri-drag-region className="px-[18px] pb-2.5 pt-[18px]">
          <h2 className="font-display text-2xl font-light leading-7">{t("Firmas")}</h2>
          <p className="mt-1 text-xs text-subtle-foreground">{t("Preferencias · {group}", { group: t("Correo") })}</p>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {accounts.map((a) => (
            <div key={a} className="pb-2">
              <h3 className="truncate px-2.5 pb-1 pt-2 text-xs text-subtle-foreground" title={a}>{a}</h3>
              <ul>
                {(lists[a] ?? []).map((s) => (
                  <li key={s.id}>
                    <button
                      aria-current={editing?.account === a && editing.id === s.id ? "true" : undefined}
                      onClick={() => setChosen({ account: a, id: s.id })}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13.5px] hover:bg-muted aria-[current=true]:bg-accent"
                    >
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      {s.default && <span className="shrink-0 rounded-full bg-primary/6 px-2 py-0.5 text-[11px] text-primary">{t("Por defecto")}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              <button className={`${btn.ghost} mt-0.5 text-muted-foreground`} onClick={() => setChosen({ account: a, id: null })}>
                <Plus size={15} aria-hidden />{t("Nueva firma")}
              </button>
            </div>
          ))}
        </div>
      </section>
      <div className="min-h-0 overflow-y-auto px-10 pb-12 pt-7">
        <div className="max-w-[800px]">
          {error && <p role="alert" className="mb-4 text-[13px]">{error}</p>}
          {editing && (
            <Editor
              // Again once kept: what it holds is what was cleaned, and the changes are measured against it.
              key={`${editing.account}/${editing.id}/${current?.html}`}
              account={editing.account}
              signature={current}
              designs={designs[editing.account] ?? []}
              onDesigns={() => load(accounts)}
              first={(lists[editing.account] ?? []).length === 0}
              onError={setError}
              onSaved={async (id) => {
                setError(null);
                await load(accounts);
                setChosen({ account: editing.account, id });
              }}
              onDeleted={async () => {
                setError(null);
                await load(accounts);
                setChosen(null);
              }}
            />
          )}
        </div>
      </div>
    </main>
  );
}

/** What the window lets through before asking the other side, which is who decides. */
const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif"];
const PICTURE_BYTES = 256 << 10;

const readPicture = (file: File) =>
  new Promise<SignatureImage>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const url = String(reader.result);
      resolve({ contentType: file.type, data: url.slice(url.indexOf(",") + 1) });
    };
    reader.readAsDataURL(file);
  });

function Editor({ account, signature, designs, onDesigns, first, onError, onSaved, onDeleted }: {
  account: string;
  /** `null`: a new one. */
  signature: Signature | null;
  /** What the person designed, with holes. */
  designs: SignatureTemplate[];
  onDesigns: () => Promise<void>;
  /** The account has none yet, so this one will be its default. */
  first: boolean;
  onError: (error: string | null) => void;
  onSaved: (id: number) => Promise<void>;
  onDeleted: () => Promise<void>;
}) {
  const [name, setName] = useState(signature?.name ?? "");
  const [text, setText] = useState(signature ? textOf(signature.html) : "");
  const [html, setHtml] = useState(signature?.html ?? "");
  const [byDefault, setByDefault] = useState(signature?.default ?? first);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // The picture: what is shown, and whether it is not what is kept (a new one, or taken away).
  const [picture, setPicture] = useState<SignatureImage | null>(null);
  const [pictureChanged, setPictureChanged] = useState(false);
  const pictureInput = useRef<HTMLInputElement>(null);
  // The person already chose: what is read of the kept one comes late and must not undo it.
  const touched = useRef(false);
  const id = signature?.id;
  useEffect(() => {
    if (id === undefined || !signature?.image) return;
    let current = true;
    api.signatureImage(account, id).then((i) => current && !touched.current && setPicture(i), (e) => onError(String(e)));
    return () => void (current = false);
    // Once for each signature: the picture is read again only if the editor is made again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, id]);
  const choosePicture = async (file: File | undefined) => {
    if (!file) return;
    if (!PICTURE_TYPES.includes(file.type) || file.size > PICTURE_BYTES) {
      return onError(t("esa imagen no sirve: solo PNG, JPEG o GIF, de hasta 256 KB y 1200 píxeles de lado"));
    }
    onError(null);
    try {
      setPicture(await readPicture(file));
      touched.current = true;
      setPictureChanged(true);
    } catch (e) {
      onError(String(e));
    }
  };
  // A new one starts from a template or blank; one that is kept is already a signature like any other.
  const [mode, setMode] = useState<"choose" | "template" | "free">(signature ? "free" : "choose");
  const [template, setTemplate] = useState<Template | null>(null);
  const [data, setData] = useState<Values>(empty);
  const [removing, setRemoving] = useState<SignatureTemplate | null>(null);
  const [savedAs, setSavedAs] = useState(false);
  const mine = designs.map(own);
  // What the editor starts with when the template is let go.
  const [seed, setSeed] = useState<string | null>(signature?.html ?? null);
  const fill = (tp: Template, d: Values) => {
    const built = tp.build(d);
    setHtml(built);
    setText(textOf(built));
  };
  const pick = (tp: Template | null) => {
    if (!tp) {
      setSeed(null);
      return setMode("free");
    }
    setTemplate(tp);
    setMode("template");
    if (name.trim() === "") setName(nameOf(tp));
    fill(tp, data);
  };
  const changed = !signature || name !== signature.name || html !== signature.html || byDefault !== signature.default || pictureChanged;
  // A signature is not sent with holes: with them, it is a design.
  const holed = mode === "free" && holes(html).length > 0 && html !== signature?.html;
  const ready = name.trim() !== "" && (mode === "template" ? !!template && written(template, data) : text.trim() !== "" && !holed);

  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    onError(null);
    try {
      await job();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      const id = await api.saveSignature(account, signature?.id ?? null, name, html);
      try {
        if (byDefault !== (signature?.default ?? first)) await api.setDefaultSignature(account, byDefault ? id : null);
        if (pictureChanged) {
          await api.setSignatureImage(account, id, picture?.data ?? null);
          setPictureChanged(false);
        }
      } catch (e) {
        // It is kept: the editor goes on over it, and saving again does not make another one.
        await onSaved(id);
        throw e;
      }
      await onSaved(id);
    });

  return (
    <div>
      <label className="block text-[13px] text-muted-foreground" htmlFor="signature-name">{t("Nombre de la firma")}</label>
      <input
        id="signature-name"
        autoComplete="off"
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="mt-1.5 h-[34px] w-full max-w-[420px] rounded-full border border-input px-3.5 text-[13px]"
      />
      {mode === "choose" && (
        <div className="mt-5">
          <p className="mb-2 text-[13px] text-muted-foreground">{t("Empezar desde")}</p>
          <Gallery chosen={null} blank own={mine} onPick={pick} onDelete={(tp) => setRemoving(designs.find((d) => `own-${d.id}` === tp.id) ?? null)} />
        </div>
      )}
      {mode === "template" && template && (
        <div className="mt-5">
          {/* What is written lives in the form; with nothing yet, an example is shown, dimmed. */}
          <p className="mb-2 text-[13px] text-muted-foreground">{t("Así se verá")}</p>
          <div className="min-h-[112px] rounded-xl border border-input px-4 py-3">
            <Preview html={written(template, data) ? template.build(data) : template.build(template.sample)} dim={!written(template, data)} />
          </div>
          {!written(template, data) && <p className="mt-1.5 text-xs text-subtle-foreground">{t("Escribe tus datos para ver tu firma. Esto es un ejemplo.")}</p>}
          <p className="mb-2 mt-5 text-[13px] text-muted-foreground">{t("Tus datos")}</p>
          <Form fields={template.fields} data={data} disabled={busy} onChange={(d) => { setData(d); fill(template, d); }} />
          <p className="mb-2 mt-5 text-[13px] text-muted-foreground">{t("Plantilla")}</p>
          <Gallery chosen={template.id} own={mine} onPick={(tp) => tp && pick(tp)} onDelete={(tp) => setRemoving(designs.find((d) => `own-${d.id}` === tp.id) ?? null)} />
          <button type="button" className={`${btn.ghost} mt-3 text-muted-foreground`} disabled={busy} onClick={() => { setSeed(html); setMode("free"); }}>{t("Ajustar a mano")}</button>
        </div>
      )}
      {mode === "free" && (
        <div className="mt-5 flex h-[320px] min-h-0 flex-col rounded-xl border border-input px-4">
          <MessageField value={text} html={seed} onChange={(text, html) => { setText(text); setHtml(html); setSavedAs(false); }} disabled={busy} autoFocus={false} spelling={null} correcting={false} onError={onError} signature />
        </div>
      )}
      {mode === "free" && (
        <div className="mt-2 flex items-center gap-3">
          <p className="min-w-0 flex-1 text-xs text-subtle-foreground">
            {holed
              ? t("Esta firma tiene huecos {{…}}: guárdala como plantilla, porque una firma no se envía con huecos.")
              : t("Escribe {{Teléfono}} donde quieras un dato que se rellene: con huecos, puedes guardarla como plantilla y usarla con un formulario.")}
          </p>
          {savedAs && <span role="status" className="shrink-0 text-xs text-muted-foreground">{t("Plantilla guardada")}</span>}
          {holed && (
            <button
              type="button"
              className={`${btn.soft} shrink-0`}
              disabled={busy || name.trim() === ""}
              onClick={() => void run(async () => {
                await api.saveSignatureTemplate(account, name, html);
                await onDesigns();
                setSavedAs(true);
              })}
            >
              {t("Guardar como plantilla")}
            </button>
          )}
        </div>
      )}
      {mode !== "choose" && !holed && (
        <div className="mt-5">
          <p className="mb-2 text-[13px] text-muted-foreground">{t("Imagen")}</p>
          <div className="flex items-center gap-3">
            {picture ? (
              <img
                src={`data:${picture.contentType};base64,${picture.data}`}
                alt={t("Imagen de la firma")}
                className="max-h-[72px] max-w-[200px] rounded-md border border-input bg-white object-contain"
              />
            ) : (
              <span className="text-[13px] text-subtle-foreground">{t("Sin imagen")}</span>
            )}
            <button type="button" className={`${btn.ghost} text-muted-foreground`} disabled={busy} onClick={() => pictureInput.current?.click()}>
              <ImagePlus size={15} aria-hidden />{picture ? t("Cambiar imagen") : t("Añadir imagen")}
            </button>
            {picture && (
              <button type="button" className={`${btn.ghost} text-muted-foreground`} disabled={busy} onClick={() => { touched.current = true; setPicture(null); setPictureChanged(true); }}>
                {t("Quitar imagen")}
              </button>
            )}
            <input
              ref={pictureInput}
              type="file"
              hidden
              accept={PICTURE_TYPES.join(",")}
              onChange={(e) => {
                void choosePicture(e.target.files?.[0]);
                // The same file can be chosen again.
                e.target.value = "";
              }}
            />
          </div>
          <p className="mt-1.5 text-xs text-subtle-foreground">{t("PNG, JPEG o GIF, hasta 256 KB. Va bajo el texto, dentro del correo, y la ven todos los que lo reciben.")}</p>
        </div>
      )}
      <div className="mt-4 flex items-center gap-3">
        <Toggle label={t("Firma por defecto")} checked={byDefault} disabled={busy} onChange={setByDefault} />
        <span className="text-[13px]" aria-hidden>{t("Firma por defecto")}</span>
      </div>
      <div className="mt-6 flex items-center gap-2">
        <button className={btn.primary} disabled={busy || !changed || !ready} onClick={() => void save()}>{t("Guardar")}</button>
        {signature && (
          <button className={`${btn.ghost} text-muted-foreground`} disabled={busy} onClick={() => setDeleting(true)}>
            <Trash2 size={15} aria-hidden />{t("Eliminar")}
          </button>
        )}
      </div>
      {removing && (
        <Confirm
          title={t("¿Eliminar esta plantilla?")}
          action={t("Eliminar")}
          destructive
          onConfirm={() => void run(async () => {
            await api.deleteSignatureTemplate(account, removing.id);
            await onDesigns();
          }).then(() => setRemoving(null))}
          onClose={() => setRemoving(null)}
        >
          {t("Se eliminará la plantilla «{name}». Las firmas que ya hiciste con ella no cambian.", { name: removing.name })}
        </Confirm>
      )}
      {deleting && signature && (
        <Confirm
          title={t("¿Eliminar esta firma?")}
          action={t("Eliminar")}
          destructive
          onConfirm={() => void run(async () => {
            await api.deleteSignature(account, signature.id);
            await onDeleted();
          }).then(() => setDeleting(false))}
          onClose={() => setDeleting(false)}
        >
          {t("Se eliminará «{name}».", { name: signature.name })}
        </Confirm>
      )}
    </div>
  );
}
