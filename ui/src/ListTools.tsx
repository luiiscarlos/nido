import { type Text, t } from "./i18n";
import { ArrowDownWideNarrow, ArrowUpDown, ArrowUpNarrowWide, ChevronDown, ListFilter } from "lucide-react";
import type { Filters, Sort } from "./api";
import { IconButton, Menu } from "./components/ui";

/** The name of each order and of its two directions: as it starts, and reversed. */
const orders = {
  date: { label: "Fecha", directions: ["Más recientes primero", "Más antiguos primero"] },
  size: { label: "Tamaño", directions: ["Más grandes primero", "Más pequeños primero"] },
  subject: { label: "Asunto", directions: ["De A a Z", "De Z a A"] },
} as const satisfies Record<Sort["by"], { label: Text; directions: [Text, Text] }>;

const filterNames = { unread: "No leídos", attachments: "Adjuntos" } as const;
const filterKeys = Object.keys(filterNames) as (keyof Filters)[];
/** The names of the filters that are on. */
export const active = (filters: Filters) => filterKeys.filter((k) => filters[k]).map((k) => t(filterNames[k]));

const small = "relative grid size-7 shrink-0 place-items-center rounded-full hover:bg-accent hover:text-foreground disabled:opacity-45";

export function ListTools({ sort, filters, onSort, onFilters }: {
  /** `null` until it is known. */
  sort: Sort | null;
  filters: Filters;
  onSort: (sort: Sort) => void;
  onFilters: (filters: Filters) => void;
}) {
  const { by, reversed } = sort ?? { by: "date", reversed: false };
  const { label, directions } = orders[by];
  const on = active(filters);
  const Direction = (by === "subject") !== reversed ? ArrowUpNarrowWide : ArrowDownWideNarrow;
  return (
    <div className="flex min-w-0 items-center">
      <Menu
        label={on.length > 0 ? t("Filtro: {on}", { on: on.join(", ") }) : t("Filtro")}
        className={small}
        icon={
          <>
            <ListFilter size={16} strokeWidth={1.6} aria-hidden />
            {on.length > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 grid size-3.5 place-items-center rounded-full bg-primary text-[10px] font-[650] text-primary-foreground">{on.length}</span>}
          </>
        }
        groups={[filterKeys.map((k) => ({ label: t(filterNames[k]), checked: filters[k], select: () => onFilters({ ...filters, [k]: !filters[k] }) }))]}
      />
      <IconButton label={t(directions[reversed ? 1 : 0])} className={small} disabled={!sort} onClick={() => onSort({ by, reversed: !reversed })}>
        <Direction size={16} strokeWidth={1.6} aria-hidden />
      </IconButton>
      <Menu
        label={t("Ordenar por: {by}", { by: t(label) })}
        align="end"
        disabled={!sort}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 hover:bg-accent hover:text-foreground disabled:opacity-45"
        icon={<><ArrowUpDown size={14} aria-hidden />{t(label)}<ChevronDown size={12} aria-hidden className="opacity-70" /></>}
        groups={[
          (Object.keys(orders) as Sort["by"][]).map((k) => ({ label: t(orders[k].label), checked: k === by, select: () => k !== by && onSort({ by: k, reversed: false }) })),
          directions.map((d, i) => ({ label: t(d), checked: reversed === (i === 1), select: () => onSort({ by, reversed: i === 1 }) })),
        ]}
      />
    </div>
  );
}
