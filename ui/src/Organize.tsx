import { GripVertical } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { useRef, useState } from "react";
import type { UnifiedView } from "./api";
import { icons } from "./Sidebar";
import { IconButton, Modal, Toggle, btn } from "./components/ui";

/** Which views the sidebar shows, and in which order. Nothing changes until it is saved. */
export function Organize({ views, hidden, onSave, onClose }: {
  views: UnifiedView[];
  hidden: string[];
  onSave: (order: string[], hidden: string[]) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState(views);
  const [off, setOff] = useState(hidden);
  const [said, setSaid] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const move = (id: string, to: number) => {
    const from = rows.findIndex((v) => v.id === id);
    const at = Math.max(0, Math.min(rows.length - 1, to));
    if (from === at) return;
    const next = rows.filter((v) => v.id !== id);
    next.splice(at, 0, rows[from]);
    setRows(next);
    setSaid(`${rows[from].name}, posición ${at + 1} de ${rows.length}`);
    // The row that was there is where this one lands: keep it in sight.
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  };
  const drag = (e: React.PointerEvent) => {
    if (dragged === null || !list.current) return;
    const { top, height } = list.current.children[0].getBoundingClientRect();
    move(dragged, Math.floor((e.clientY - top) / height));
  };
  const shown = rows.filter((v) => !off.includes(v.id)).length;
  return (
    <Modal
      title="Elegir y reordenar bandejas"
      className="w-[min(460px,calc(100%-48px))]"
      description={<>Las que se ven en la barra lateral. La bandeja de entrada se ve siempre. <span className="whitespace-nowrap">{shown} de {rows.length} visibles</span></>}
      onClose={onClose}
    >
      {/* The list holds the pointer: the row itself moves in the document, which would let go of it. */}
      <ul
        ref={list}
        className="-mx-2 mt-3 max-h-[min(52vh,430px)] overflow-y-auto [overflow-anchor:none]"
        onPointerMove={drag}
        onLostPointerCapture={() => setDragged(null)}
      >
        {rows.map((v) => {
          const Icon = icons[v.id];
          const visible = !off.includes(v.id);
          return (
            <li key={v.id} className={`flex h-[38px] items-center gap-2 rounded-[10px] pl-1 pr-2 text-[13px] ${dragged === v.id ? "bg-accent shadow-md" : "hover:bg-muted"} ${visible ? "" : "text-subtle-foreground"}`}>
              <IconButton
                label="Arrastrar para reordenar"
                aria-label={`Mover ${v.name} (flechas arriba y abajo)`}
                className={`${btn.icon} size-7! shrink-0 cursor-grab touch-none active:cursor-grabbing`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  list.current?.setPointerCapture(e.pointerId);
                  setDragged(v.id);
                }}
                onKeyDown={(e) => {
                  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
                  if (!step) return;
                  e.preventDefault();
                  move(v.id, rows.indexOf(v) + step);
                }}
              >
                <GripVertical size={14} aria-hidden />
              </IconButton>
              <Icon size={16} strokeWidth={1.7} aria-hidden className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{v.name}</span>
              <Toggle label={v.name} checked={visible} disabled={v.id === "inbox"} onChange={(on) => setOff(on ? off.filter((id) => id !== v.id) : [...off, v.id])} />
            </li>
          );
        })}
      </ul>
      <span role="status" className="sr-only">{said}</span>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          className={`${btn.ghost} mr-auto`}
          onClick={() => {
            setRows([...rows].sort((a, b) => a.rank - b.rank));
            setOff([]);
            setSaid("Bandejas y orden predeterminados");
          }}
        >
          Restablecer
        </button>
        {/* Takes the focus as the dialog opens. */}
        <AlertDialog.Cancel className={btn.ghost}>Cancelar</AlertDialog.Cancel>
        <button type="button" className={btn.primary} onClick={() => onSave(rows.map((v) => v.id), off)}>Guardar</button>
      </div>
    </Modal>
  );
}
