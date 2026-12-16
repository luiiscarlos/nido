import type { View } from "./api";

interface Props {
  views: View[];
  current: string;
  onSelect: (id: string) => void;
}

export function Sidebar({ views, current, onSelect }: Props) {
  return (
    <nav className="sidebar" aria-label="Bandejas">
      {views.map((v) => (
        <button
          key={v.id}
          className="view"
          aria-current={v.id === current ? "page" : undefined}
          onClick={() => onSelect(v.id)}
        >
          <span>{v.name}</span>
          {v.unread > 0 && <span className="count">{v.unread}</span>}
        </button>
      ))}
    </nav>
  );
}
