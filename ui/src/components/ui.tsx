// shadcn-style wrappers over Radix, only for the parts with hard keyboard and focus behaviour.
import { AlertDialog, ContextMenu, DropdownMenu, Tooltip } from "radix-ui";
import type { LucideProps } from "lucide-react";
import { type ComponentProps, type ComponentType, Fragment, type ReactNode } from "react";

const pill = "inline-flex items-center gap-2 rounded-full disabled:pointer-events-none disabled:opacity-45";
export const btn = {
  ghost: `${pill} h-8 px-3.5 text-[13px] hover:bg-accent`,
  secondary: `${pill} h-8 px-4 text-[13px] font-medium bg-secondary hover:bg-accent`,
  primary: `${pill} h-8 px-5 text-[13px] font-medium bg-primary text-primary-foreground hover:opacity-90`,
  icon: `${pill} size-8 justify-center text-muted-foreground hover:bg-accent`,
};

function Tip({ children }: { children: ReactNode }) {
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

export function Menu({ label, icon, disabled, items }: {
  label: string;
  icon: ReactNode;
  disabled: boolean;
  items: { id: string; name: string; select: () => void }[];
}) {
  return (
    <DropdownMenu.Root>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <DropdownMenu.Trigger className={btn.icon} aria-label={label} disabled={disabled}>{icon}</DropdownMenu.Trigger>
        </Tooltip.Trigger>
        <Tip>{label}</Tip>
      </Tooltip.Root>
      <DropdownMenu.Portal>
        <DropdownMenu.Content sideOffset={4} className="z-50 max-h-80 w-60 overflow-y-auto rounded-xl border border-border bg-popover p-[5px] text-foreground shadow-lg">
          <DropdownMenu.Label className="px-2.5 pb-1.5 pt-1 text-xs text-subtle-foreground">{label}</DropdownMenu.Label>
          {items.map((i) => (
            <DropdownMenu.Item key={i.id} title={i.name} onSelect={i.select} className="flex h-8 cursor-default items-center rounded-lg px-2.5 text-[13px] outline-none data-[highlighted]:bg-accent">
              <span className="truncate">{i.name}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export interface MenuItem {
  label: string;
  Icon: ComponentType<LucideProps>;
  select: () => void;
}

/** The right-click menu of its child. `false` items are left out, and so are the empty groups. */
export function RightClick({ groups, disabled, children }: {
  groups: () => (MenuItem | false)[][];
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <RightClickItems groups={groups} disabled={disabled} />
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

// Apart, so the items are only worked out while the menu is open.
function RightClickItems({ groups, disabled }: { groups: () => (MenuItem | false)[][]; disabled: boolean }) {
  const shown = groups().map((g) => g.filter((i) => i !== false)).filter((g) => g.length > 0);
  return (
    <ContextMenu.Content collisionPadding={8} className="z-50 flex max-h-[calc(100vh-16px)] w-60 flex-col gap-px overflow-y-auto rounded-xl border border-border bg-popover p-[5px] text-foreground shadow-lg">
      {shown.map((group, n) => (
        <Fragment key={n}>
          {n > 0 && <ContextMenu.Separator className="mx-1.5 my-1 h-px shrink-0 bg-border" />}
          {group.map(({ label, Icon, select }, i) => (
            <ContextMenu.Item key={i} title={label} disabled={disabled} onSelect={select} className="flex h-8 shrink-0 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-[13px] outline-none data-[disabled]:opacity-45 data-[highlighted]:bg-accent">
              <Icon size={16} aria-hidden className="shrink-0 text-subtle-foreground" />
              <span className="truncate">{label}</span>
            </ContextMenu.Item>
          ))}
        </Fragment>
      ))}
    </ContextMenu.Content>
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
    <AlertDialog.Root open onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-background/62 backdrop-blur-[2px]" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100%-48px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-accent bg-popover px-5 pb-4 pt-5 shadow-xl">
          <AlertDialog.Title className="text-[15px] font-[650] leading-[1.35]">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2.5 text-[13px] text-muted-foreground">{children}</div>
          </AlertDialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel className={btn.ghost}>Cancelar</AlertDialog.Cancel>
            <button type="button" className={`${btn.primary} ${destructive ? "bg-destructive!" : ""}`} onClick={onConfirm}>{action}</button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
