import { type FormEvent, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { type ImapSettings, type Preset, type ProviderInfo, type SmtpSecurity, api } from "./api";
import { explain } from "./errors";
import { Modal, btn } from "./components/ui";
import { t } from "./i18n";

const input = "mt-1.5 h-[34px] w-full rounded-full border border-input px-3.5 text-[13px] disabled:opacity-45";
const label = "block text-[13px] text-muted-foreground";

const blank: ImapSettings = { imapHost: "", imapPort: 993, smtpHost: "", smtpPort: 465, smtpSecurity: "tls", username: "", saveSent: true };

/** Choosing how to connect an account, from whatever the core offers. */
export function AddAccount({ onClose, onBrowser, onAdded }: {
  onClose: () => void;
  /** The provider signs in on its own page: the window starts that. */
  onBrowser: (provider: ProviderInfo) => void;
  /** An account was connected with a form. */
  onAdded: () => void;
}) {
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [form, setForm] = useState<ProviderInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.providers().then(setProviders).catch((e) => setError(explain(e)));
  }, []);

  if (form) return <PasswordForm provider={form} onBack={() => setForm(null)} onClose={onClose} onAdded={onAdded} />;
  return (
    <Modal title={t("Añadir cuenta")} description={t("Elige tu proveedor de correo")} className="w-[min(420px,calc(100%-48px))]" onClose={onClose}>
      <ul className="mt-4 flex flex-col gap-1.5">
        {providers?.map((p) => (
          <li key={p.id}>
            <button
              className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-left hover:bg-muted"
              onClick={() => (p.kind === "password" ? setForm(p) : (onClose(), onBrowser(p)))}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-[13px]" aria-hidden>{p.name[0]}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px]">{p.name}</span>
                <span className="block text-xs text-subtle-foreground">
                  {p.kind === "password" ? t("Con servidor, usuario y contraseña") : t("Inicias sesión en su página, en el navegador")}
                </span>
              </span>
              <ChevronRight size={16} aria-hidden className="text-subtle-foreground" />
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-3 text-[13px]">{error}</p>}
      <div className="mt-5 flex justify-end">
        <button type="button" className={btn.ghost} onClick={onClose}>{t("Cancelar")}</button>
      </div>
    </Modal>
  );
}

function PasswordForm(props: Parameters<typeof PasswordFormBody>[0]) {
  return (
    <Modal title={t("Conectar con {provider}", { provider: props.provider.name })} description={t("Para cualquier proveedor con servidor IMAP y SMTP. Usa tu contraseña o una contraseña de aplicación.")} className="w-[min(480px,calc(100%-48px))]" onClose={props.onClose}>
      <PasswordFormBody {...props} />
    </Modal>
  );
}

/** The form of an account that connects with a password, with or without a dialog around it. */
export function PasswordFormBody({ provider, onBack, onClose, onAdded }: {
  provider: ProviderInfo;
  onBack: () => void;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [settings, setSettings] = useState<ImapSettings>(blank);
  const [user, setUser] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (patch: Partial<ImapSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const choose = (preset: Preset | undefined) =>
    set(preset ? { imapHost: preset.imapHost, imapPort: 993, smtpHost: preset.smtpHost, smtpPort: preset.smtpPort, smtpSecurity: preset.smtpSecurity, saveSent: preset.saveSent } : blank);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const address = email.trim();
    api
      .addImapAccount(address, password, { ...settings, username: user.trim() || address })
      .then(() => {
        setPassword("");
        onClose();
        onAdded();
      })
      .catch((e) => setError(explain(e)))
      .finally(() => setBusy(false));
  };

  return (
      <form onSubmit={submit} aria-busy={busy} className="mt-4 flex max-h-[calc(100vh-200px)] flex-col gap-3 overflow-y-auto pr-1">
        {provider.presets.length > 0 && (
          <label className={label}>
            {t("Proveedor")}
            <select className={input} defaultValue="" onChange={(e) => choose(provider.presets.find((p) => p.id === e.target.value))}>
              <option value="">{t("Otro")}</option>
              {provider.presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label className={label}>
          {t("Correo")}
          <input className={input} type="email" required autoComplete="off" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className={label}>
          {t("Contraseña o contraseña de aplicación")}
          <input className={input} type="password" required autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className={label}>
          {t("Usuario (si no es tu correo)")}
          <input className={input} autoComplete="off" maxLength={255} value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <div className="grid grid-cols-[1fr_88px] gap-3">
          <label className={label}>
            {t("Servidor IMAP")}
            <input className={input} required maxLength={253} placeholder="imap.example.com" value={settings.imapHost} onChange={(e) => set({ imapHost: e.target.value.trim() })} />
          </label>
          <label className={label}>
            {t("Puerto")}
            <input className={input} required inputMode="numeric" value={settings.imapPort} onChange={(e) => set({ imapPort: Number(e.target.value.replace(/\D/g, "")) })} />
          </label>
          <label className={label}>
            {t("Servidor SMTP")}
            <input className={input} required maxLength={253} placeholder="smtp.example.com" value={settings.smtpHost} onChange={(e) => set({ smtpHost: e.target.value.trim() })} />
          </label>
          <label className={label}>
            {t("Puerto")}
            <input className={input} required inputMode="numeric" value={settings.smtpPort} onChange={(e) => set({ smtpPort: Number(e.target.value.replace(/\D/g, "")) })} />
          </label>
        </div>
        <label className={label}>
          {t("Cifrado del SMTP")}
          <select
            className={input}
            value={settings.smtpSecurity}
            onChange={(e) => {
              const smtpSecurity = e.target.value as SmtpSecurity;
              set({ smtpSecurity, smtpPort: smtpSecurity === "tls" ? 465 : 587 });
            }}
          >
            <option value="tls">TLS</option>
            <option value="startTls">STARTTLS</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <input type="checkbox" checked={settings.saveSent} onChange={(e) => set({ saveSent: e.target.checked })} />
          {t("Guardar una copia de lo que envío en Enviados")}
        </label>
        <p className="text-xs leading-[1.45] text-subtle-foreground">
          {t("Solo se usan conexiones cifradas. La contraseña se guarda en el almacén del sistema, nunca en la base de datos.")}
        </p>
        {error && <p role="alert" className="text-[13px]">{error}</p>}
        <div className="flex items-center gap-2">
          <button type="button" className={btn.ghost} disabled={busy} onClick={onBack}>{t("Volver")}</button>
          <span className="flex-1" />
          <button type="submit" className={btn.primary} disabled={busy}>{busy ? t("Comprobando…") : t("Comprobar y conectar")}</button>
        </div>
      </form>
  );
}
