import { type Text, t } from "./i18n";
import { ListFilter } from "lucide-react";
import type { Filters, Sort } from "./api";
import { Menu, btn } from "./components/ui";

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

/** Everything that decides what the list shows and in which order. Stays open, to change several things. */
export function ListTools({ sort, filters, onSort, onFilters }: {
  /** `null` until it is known. */
  sort: Sort | null;
  filters: Filters;
  onSort: (sort: Sort) => void;
  onFilters: (filters: Filters) => void;
}) {
  const { by, reversed } = sort ?? { by: "date", reversed: false };
  const on = active(filters).length;
  const disabled = !sort;
  return (
    <Menu
      label={t("Filtrar y ordenar")}
      align="end"
      keepOpen
      className={`${btn.round} relative ml-2 shrink-0`}
      icon={
        <>
          <ListFilter size={16} aria-hidden />
          {on > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 grid size-3.5 place-items-center rounded-full bg-primary text-[10px] font-[650] text-primary-foreground">{on}</span>}
        </>
      }
      headings={[t("Filtrar"), t("Ordenar por")]}
      groups={[
        filterKeys.map((k) => ({ label: t(filterNames[k]), checked: filters[k], select: () => onFilters({ ...filters, [k]: !filters[k] }) })),
        (Object.keys(orders) as Sort["by"][]).map((k) => ({ label: t(orders[k].label), checked: k === by, disabled, select: () => k !== by && onSort({ by: k, reversed: false }) })),
        orders[by].directions.map((d, i) => ({ label: t(d), checked: reversed === (i === 1), disabled, select: () => reversed !== (i === 1) && onSort({ by, reversed: i === 1 }) })),
      ]}
    />
  );
}
