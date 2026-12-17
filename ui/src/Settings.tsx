import { useState } from "react";
import { Select, Switch } from "radix-ui";
import { ArrowLeft, Check, ChevronDown, Inbox, type LucideIcon, Plus, Shield, Sun, User } from "lucide-react";
import type { View } from "./api";
import { Confirm, btn } from "./components/ui";
import type { Theme } from "./preferences";

export type Tab = "accounts" | "appearance" | "views" | "privacy";

const tabs: { id: Tab; name: string; icon: LucideIcon; intro: string }[] = [
  { id: "accounts", name: "Cuentas", icon: User, intro: "Tu correo se guarda cifrado en este equipo. Puedes tener varias cuentas y verlas juntas." },
  { id: "appearance", name: "Apariencia", icon: Sun, intro: "Cómo se ve nido en este equipo." },
  { id: "views", name: "Bandejas", icon: Inbox, intro: "Qué bandejas aparecen en la barra lateral." },
  { id: "privacy", name: "Privacidad", icon: Shield, intro: "Las imágenes remotas avisan al remitente de que has abierto su correo, y desde dónde." },
];

const themes: { id: Theme; name: string }[] = [
  { id: "system", name: "El del sistema" },
  { id: "dark", name: "Oscuro" },
  { id: "light", name: "Claro" },
];

function Row({ name, description, children }: { name: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-16 items-center gap-4 border-b border-border py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block [overflow-wrap:anywhere]">{name}</span>
        <span className="block text-[13px] text-subtle-foreground">{description}</span>
      </span>
      {children}
    </div>
  );
}

function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange?: (on: boolean) => void }) {
  return (
    <Switch.Root
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      className="flex h-5 w-9 shrink-0 items-center rounded-full bg-accent p-0.5 data-[state=checked]:bg-primary disabled:opacity-45"
    >
      <Switch.Thumb className="block size-4 rounded-full bg-muted-foreground transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground motion-reduce:transition-none" />
    </Switch.Root>
  );
}

interface Props {
  tab: Tab;
  onTab: (tab: Tab) => void;
  onBack: () => void;
  error: string | null;
  accounts: string[];
  busy: "sync" | "login" | "download" | null;
  onSync: () => void;
  onAddAccount: () => void;
  onCancelLogin: () => void;
  onRemoveAccount: (email: string) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  snippet: boolean;
  onSnippet: (on: boolean) => void;
  views: View[];
  hidden: string[];
  onHidden: (ids: string[]) => void;
}

export function Settings(p: Props) {
  // The account whose removal is waiting for confirmation.
  const [removing, setRemoving] = useState<string | null>(null);
  const current = tabs.find((t) => t.id === p.tab)!;
  return (
    <div className="relative grid h-full grid-cols-[224px_minmax(0,1fr)]">
      <div data-tauri-drag-region className="absolute left-[224px] right-[120px] top-0 h-7" />
      <nav className="border-r border-border px-2.5 py-2.5" aria-label="Secciones de ajustes">
        <button className={`${btn.ghost} mb-3.5 pl-2.5 text-muted-foreground`} onClick={p.onBack}>
          <ArrowLeft size={16} strokeWidth={1.7} aria-hidden />Correo
        </button>
        <h1 className="mb-[18px] ml-2.5 font-display text-2xl font-light leading-7">Ajustes</h1>
        <div className="flex flex-col gap-px">
          {tabs.map((t) => (
            <button
              key={t.id}
              aria-current={t.id === p.tab ? "page" : undefined}
              onClick={() => p.onTab(t.id)}
              className="flex h-[30px] items-center gap-2.5 rounded-full px-3 text-left text-muted-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-foreground"
            >
              <t.icon size={16} strokeWidth={1.7} aria-hidden />{t.name}
            </button>
          ))}
        </div>
      </nav>
      <main className="min-h-0 overflow-y-auto px-10 pb-12 pt-[52px]">
        <div className="max-w-[680px]">
          <h2 className="font-display text-[30px] font-[560] leading-[1.12]">{current.name}</h2>
          <p className="mb-5 mt-2 max-w-[60ch] text-[13px] text-muted-foreground">{current.intro}</p>
          {p.error && <p role="alert" className="mb-4 text-[13px]">{p.error}</p>}
          <div className="border-t border-border">
            {p.tab === "accounts" && (
              <>
                {p.accounts.map((a) => (
                  <Row key={a} name={a} description="Gmail">
                    <button className={`${btn.secondary} text-destructive`} disabled={p.busy !== null} onClick={() => setRemoving(a)}>Cerrar sesión</button>
                  </Row>
                ))}
                {p.accounts.length > 0 && (
                  <Row name="Sincronizar ahora" description="Trae lo nuevo de todas las cuentas.">
                    <button className={btn.secondary} disabled={p.busy !== null} onClick={p.onSync}>
                      {p.busy === "sync" ? "Sincronizando…" : "Sincronizar"}
                    </button>
                  </Row>
                )}
              </>
            )}
            {p.tab === "appearance" && (
              <>
                <Row name="Tema" description="Claro, oscuro o el que use Windows.">
                  <Select.Root value={p.theme} onValueChange={(v) => p.onTheme(v as Theme)}>
                    <Select.Trigger aria-label="Tema" className="flex h-8 w-[180px] shrink-0 items-center justify-between rounded-full border border-input bg-muted px-3 text-[13px]">
                      <Select.Value />
                      <Select.Icon><ChevronDown size={14} aria-hidden /></Select.Icon>
                    </Select.Trigger>
                    <Select.Portal>
                      <Select.Content position="popper" sideOffset={4} className="z-50 w-[180px] rounded-xl border border-input bg-popover p-1.5 text-foreground shadow-lg">
                        <Select.Viewport>
                          {themes.map((t) => (
                            <Select.Item key={t.id} value={t.id} className="flex h-8 cursor-default items-center justify-between rounded-lg px-2.5 text-[13px] outline-none data-[highlighted]:bg-accent">
                              <Select.ItemText>{t.name}</Select.ItemText>
                              <Select.ItemIndicator><Check size={14} aria-hidden /></Select.ItemIndicator>
                            </Select.Item>
                          ))}
                        </Select.Viewport>
                      </Select.Content>
                    </Select.Portal>
                  </Select.Root>
                </Row>
                <Row name="Extracto en la lista" description="Dos líneas del mensaje debajo del asunto.">
                  <Toggle label="Extracto en la lista" checked={p.snippet} onChange={p.onSnippet} />
                </Row>
              </>
            )}
            {p.tab === "views" &&
              p.views.filter((v) => v.id !== "inbox").map((v) => (
                <Row key={v.id} name={v.name} description="De todas las cuentas.">
                  <Toggle
                    label={v.name}
                    checked={!p.hidden.includes(v.id)}
                    onChange={(on) => p.onHidden(on ? p.hidden.filter((id) => id !== v.id) : [...p.hidden, v.id])}
                  />
                </Row>
              ))}
            {p.tab === "privacy" && (
              <>
                <Row name="Bloquear imágenes remotas" description="Siempre activado. Puedes cargarlas mensaje a mensaje.">
                  <Toggle label="Bloquear imágenes remotas" checked disabled />
                </Row>
                <Row name="Confirmar antes de abrir un enlace" description="Siempre activado. Verás la dirección real antes de que se abra el navegador.">
                  <Toggle label="Confirmar antes de abrir un enlace" checked disabled />
                </Row>
              </>
            )}
          </div>
          {p.tab === "accounts" && (
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button className={btn.primary} disabled={p.busy !== null} onClick={p.onAddAccount}>
                <Plus size={16} aria-hidden />
                {p.busy === "login" ? "Esperando al navegador…" : "Añadir cuenta de Gmail"}
              </button>
              {p.busy === "login" && <button className={btn.ghost} onClick={p.onCancelLogin}>Cancelar</button>}
              {p.busy === "download" && (
                <span role="status" className="text-[13px] text-muted-foreground">Descargando correo… Puedes ir leyendo lo que llega.</span>
              )}
            </div>
          )}
        </div>
      </main>
      {removing && (
        <Confirm
          title="¿Cerrar sesión en esta cuenta?"
          action="Cerrar sesión"
          destructive
          onConfirm={() => {
            setRemoving(null);
            p.onRemoveAccount(removing);
          }}
          onClose={() => setRemoving(null)}
        >
          <span className="text-foreground [overflow-wrap:anywhere]">{removing}</span>
          <p className="mt-1.5">Se borran de este equipo su acceso y el correo descargado. En Gmail no cambia nada.</p>
        </Confirm>
      )}
    </div>
  );
}
