// shadcn-style wrappers over Radix, only for the parts with hard keyboard and focus behaviour.
import { t } from "../i18n";
import { initial } from "../format";
import { AlertDialog, ContextMenu, DropdownMenu, Switch, Tooltip } from "radix-ui";
import { Check, KeyRound, Landmark, LayoutGrid, type LucideProps, Plane, Play, ShoppingBag, Tag, Users } from "lucide-react";
import type { SenderKind } from "../api";
import { type ComponentProps, type ComponentType, type ReactNode, type RefObject, useRef, useState } from "react";
import { createPortal } from "react-dom";

const pill = "inline-flex items-center gap-2 rounded-full disabled:pointer-events-none disabled:opacity-45";
export const btn = {
  ghost: `${pill} h-8 px-3.5 text-[13px] hover:bg-accent`,
  secondary: `${pill} h-8 px-4 text-[13px] font-medium bg-secondary hover:bg-accent`,
  primary: `${pill} h-8 px-5 text-[13px] font-medium bg-primary text-primary-foreground hover:opacity-90`,
  soft: `${pill} h-8 px-4 text-[13px] font-medium bg-primary/6 text-primary hover:bg-primary/14`,
  /** One of `Radios`. */
  choice: "h-7 whitespace-nowrap rounded-full px-3 text-[12.5px] text-muted-foreground hover:bg-muted aria-checked:bg-accent aria-checked:text-foreground",
  icon: `${pill} size-8 justify-center hover:bg-accent`,
  /** On a background of its own, like `soft`. */
  round: `${pill} size-8 justify-center bg-primary/6 hover:bg-primary/14`,
  /** Around several `icon`: they share one background, and each is still a button. */
  group: "flex shrink-0 overflow-hidden rounded-full bg-primary/6 [&>button]:w-9 [&>button]:rounded-none [&>button]:hover:bg-primary/10 [&>button]:focus-visible:rounded-full",
};

export function Tip({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Portal>
      <Tooltip.Content sideOffset={8} className="z-50 max-w-[280px] rounded-lg bg-foreground px-[9px] py-1 text-xs font-medium text-background shadow-md">
        {children}
      </Tooltip.Content>
    </Tooltip.Portal>
  );
}

export function IconButton({ label, ...props }: { label: string } & ComponentProps<"button">) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button type="button" aria-label={label} className={btn.icon} {...props} />
      </Tooltip.Trigger>
      <Tip>{label}</Tip>
    </Tooltip.Root>
  );
}

/** The icon of a label, with its lines in its colour: lighter or darker if it would not show on this theme, like black on dark. */
export const LabelIcon = ({ color, ...props }: LucideProps) => (
  <Tag aria-hidden {...props} {...(color && { style: { color: `oklch(from ${color} clamp(var(--line-min), l, var(--line-max)) c h)` } })} />
);

export function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange?: (on: boolean) => void }) {
  return (
    <Switch.Root
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      className="flex h-5 w-[34px] shrink-0 items-center rounded-full bg-accent p-[3px] transition-colors duration-200 data-[state=checked]:bg-primary disabled:opacity-45 motion-reduce:transition-none"
    >
      <Switch.Thumb className="block size-3.5 rounded-full bg-muted-foreground transition-transform duration-200 data-[state=checked]:translate-x-3.5 data-[state=checked]:bg-primary-foreground motion-reduce:transition-none" />
    </Switch.Root>
  );
}

export interface MenuItem {
  label: string;
  Icon?: ComponentType<LucideProps>;
  /** Set when the item is one of several to choose from. */
  checked?: boolean;
  /** The keys that do the same. */
  keys?: string;
  disabled?: boolean;
  select: () => void;
  /** It opens something that takes the focus: `select` waits until the menu has gone and given it back, or that would close it. */
  opens?: boolean;
}

/** `false` items are left out, and so are the empty groups. */
type Groups = (MenuItem | false)[][];

export const menuBox = "z-50 w-60 overflow-y-auto rounded-xl border border-border bg-popover p-[5px] text-foreground shadow-lg";

// What both kinds of menu show inside. A component, so the items are only worked out while it is open.
function Items({ M, groups, headings, keepOpen, disabled, later }: {
  M: Pick<typeof DropdownMenu, "Item" | "CheckboxItem" | "Separator" | "Label" | "Group">;
  groups: () => Groups;
  headings?: string[];
  keepOpen?: boolean;
  disabled?: boolean;
  /** Where the choice that has to wait is left. */
  later?: RefObject<(() => void) | null>;
}) {
  const shown = groups().map((g) => g.filter((i) => i !== false)).filter((g) => g.length > 0);
  return shown.map((group, n) => (
    <M.Group key={n} aria-label={headings?.[n]}>
      {n > 0 && <M.Separator className="mx-1.5 my-1 h-px shrink-0 bg-border" />}
      {headings?.[n] && <M.Label className="px-2.5 pb-1.5 pt-1 text-xs text-subtle-foreground">{headings[n]}</M.Label>}
      {group.map(({ label, Icon, checked, keys, disabled: off, select, opens }, i) => {
        const props = {
          title: label,
          disabled: disabled || off,
          onSelect: (e: Event) => {
            if (keepOpen) e.preventDefault();
            if (opens && later) later.current = select;
            else select();
          },
          className: "mb-px flex h-8 [@media(max-height:680px)]:h-7 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-[13px] outline-none last:mb-0 data-[disabled]:opacity-45 data-[highlighted]:bg-accent",
          children: (
            <>
              {Icon && <Icon size={16} aria-hidden className="shrink-0 text-subtle-foreground" />}
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {checked && <Check size={14} aria-hidden className="shrink-0" />}
              {keys && <span className="shrink-0 text-[11px] text-subtle-foreground">{keys}</span>}
            </>
          ),
        };
        return checked === undefined ? <M.Item key={i} {...props} /> : <M.CheckboxItem key={i} checked={checked} {...props} />;
      })}
    </M.Group>
  ));
}

/** For a menu with items that open something: where they wait, and what to do when it closes. */
function useLater(onClosed?: (e: Event) => void) {
  const later = useRef<(() => void) | null>(null);
  const closed = (e: Event) => {
    onClosed?.(e);
    if (later.current) setTimeout(later.current);
    later.current = null;
  };
  return [later, closed] as const;
}

/**
 * A button that opens a menu. `heading`: the label is also written on top of the items. `headings`:
 * one on top of each group, in order. `keepOpen`: choosing does not close it.
 */
export function Menu({ label, icon, disabled, heading, headings, keepOpen, onClosed, groups, className = btn.icon, align = "center", tabIndex }: {
  label: string;
  /** `-1`: the keyboard goes past it. */
  tabIndex?: number;
  icon: ReactNode;
  disabled?: boolean;
  heading?: boolean;
  headings?: string[];
  keepOpen?: boolean;
  /** As in `RightClick`. */
  onClosed?: (e: Event) => void;
  groups: Groups;
  className?: string;
  align?: "start" | "center" | "end";
}) {
  const [open, setOpen] = useState(false);
  const [later, closed] = useLater(onClosed);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <DropdownMenu.Trigger className={className} aria-label={label} disabled={disabled} tabIndex={tabIndex}>{icon}</DropdownMenu.Trigger>
        </Tooltip.Trigger>
        {!open && <Tip>{label}</Tip>}
      </Tooltip.Root>
      <DropdownMenu.Portal>
        <DropdownMenu.Content onCloseAutoFocus={closed} align={align} sideOffset={4} collisionPadding={8} className={`${menuBox} max-h-(--radix-dropdown-menu-content-available-height)`}>
          {heading && <DropdownMenu.Label className="px-2.5 pb-1.5 pt-1 text-xs text-subtle-foreground">{label}</DropdownMenu.Label>}
          <Items M={DropdownMenu} groups={() => groups} headings={headings} keepOpen={keepOpen} later={later} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The right-click menu of its child. */
export function RightClick({ groups, disabled, onClosed, children }: {
  groups: () => Groups;
  disabled: boolean;
  /** The focus is about to go back to where it was; `preventDefault` leaves it where this puts it. */
  onClosed?: (e: Event) => void;
  children: ReactNode;
}) {
  const [later, closed] = useLater(onClosed);
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content collisionPadding={8} onCloseAutoFocus={closed} className={`${menuBox} max-h-[calc(100vh-16px)]`}>
          <Items M={ContextMenu} groups={groups} disabled={disabled} later={later} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

/** A menu under something that was pressed and is not a button of its own. What is chosen runs once the menu has gone and the focus is back. */
export function MenuAt({ at, label, heading, groups, onClose }: { at: DOMRect; label: string; heading?: boolean; groups: Groups; onClose: () => void }) {
  // Radix only gives the focus back to a trigger of its own.
  const [before] = useState(() => document.activeElement);
  const chosen = useRef<() => void>(undefined);
  const later = groups.map((g) => g.map((i) => i && { ...i, select: () => { chosen.current = i.select; } }));
  return createPortal(
    <DropdownMenu.Root open onOpenChange={(open) => !open && onClose()}>
      <DropdownMenu.Trigger asChild><span aria-hidden className="pointer-events-none fixed" style={{ left: at.x, top: at.y, width: at.width, height: at.height }} /></DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          aria-label={label}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={`${menuBox} max-h-(--radix-dropdown-menu-content-available-height)`}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (before instanceof HTMLElement) before.focus({ preventScroll: true });
            chosen.current?.();
          }}
        >
          {heading && <DropdownMenu.Label className="px-2.5 pb-1.5 pt-1 text-xs text-subtle-foreground [overflow-wrap:anywhere]">{label}</DropdownMenu.Label>}
          <Items M={DropdownMenu} groups={() => later} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>,
    document.body,
  );
}

/** One of a few options, all on screen. Arrows move through them and choose, as in any radio group. */
export function Radios<T extends string>({ label, options, value, onChange, className, children }: {
  label: string;
  options: { id: T; name: string }[];
  value: T;
  onChange: (id: T) => void;
  className: string;
  children: (option: { id: T; name: string }) => ReactNode;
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
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} tabIndex={value === o.id ? 0 : -1} onClick={() => onChange(o.id)} className={className}>
          {children(o)}
        </button>
      ))}
    </div>
  );
}

/** A setting: what it is and, on its right, its control. */
export function Row({ name, description, children }: { name: string; description?: string; children: ReactNode }) {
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

/** A dialog that a click outside does not close; Escape does. */
export function Modal({ title, description, className, children, onClose }: {
  title: string;
  description?: ReactNode;
  /** Its width. */
  className: string;
  children: ReactNode;
  onClose: () => void;
}) {
  // Radix only gives the focus back to a trigger of its own.
  const [before] = useState(() => {
    const focused = document.activeElement;
    // An item of a menu goes away with it: back to the button that opened the menu, which labels it.
    const menu = focused?.closest("[role=menu]")?.getAttribute("aria-labelledby");
    return (menu && document.getElementById(menu)) || focused;
  });
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-background/62 backdrop-blur-[2px]" />
        <AlertDialog.Content
          {...(!description && { "aria-describedby": undefined })}
          // Radix only looks for its own Cancel, which takes the focus after this if there is one.
          onOpenAutoFocus={(e) => (e.currentTarget as HTMLElement).focus()}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (before instanceof HTMLElement) before.focus();
          }}
          className={`fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-accent bg-popover px-5 pb-4 pt-5 shadow-xl outline-none! ${className}`}
        >
          <AlertDialog.Title className="text-[15px] font-[650] leading-[1.35]">{title}</AlertDialog.Title>
          {description && (
            <AlertDialog.Description asChild>
              <div className="mt-2.5 text-[13px] text-muted-foreground">{description}</div>
            </AlertDialog.Description>
          )}
          {children}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function Confirm({ title, children, action, destructive, onConfirm, onClose }: {
  title: string;
  destructive?: boolean;
  children: ReactNode;
  action: string;
  /** The dialog stays open: the caller closes it once the action succeeded. */
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title={title} description={children} className="w-[min(420px,calc(100%-48px))]" onClose={onClose}>
      <div className="mt-5 flex justify-end gap-2">
        <AlertDialog.Cancel className={btn.ghost}>{t("Cancelar")}</AlertDialog.Cancel>
        <button type="button" className={`${btn.primary} ${destructive ? "bg-destructive!" : ""}`} onClick={onConfirm}>{action}</button>
      </div>
    </Modal>
  );
}

/** Each with its hue: how light it is depends on the theme. */
const kinds: Record<SenderKind, [Icon: ComponentType<LucideProps>, hue: number]> = {
  shopping: [ShoppingBag, 55], money: [Landmark, 150], travel: [Plane, 250], leisure: [Play, 300], social: [Users, 0], services: [LayoutGrid, 195], security: [KeyRound, 100],
};

/** By their address. As images: whatever an SVG has inside, it does not run. */
const logos = import.meta.glob<string>("../logos/*.svg", { eager: true, query: "?url", import: "default" });

/** Who sent something: their photo, if the account has it, the logo of the brand, the icon of their kind or their initial. */
export function Avatar({ from, photo, logo, kind, className }: { from: string; photo: string | null; logo: string | null; kind: SenderKind | null; className: string }) {
  const image = photo ?? logos[`../logos/${logo}.svg`];
  // White, for the logos without a background: their terms do not allow another colour.
  if (image) return <img src={image} alt="" draggable={false} className={`shrink-0 rounded-full bg-white object-cover ${photo ? "" : "ring-1 ring-border"} ${className}`} />;
  const [Icon, hue] = (kind && kinds[kind]) ?? [];
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-secondary font-semibold ${className}`} style={Icon && { background: `oklch(var(--kind-back) ${hue})`, color: `oklch(var(--kind) ${hue})` }}>
      {Icon ? <Icon strokeWidth={1.8} className="size-[45%]" /> : initial(from)}
    </span>
  );
}
