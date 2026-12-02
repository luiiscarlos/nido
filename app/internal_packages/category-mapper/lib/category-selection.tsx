import React from 'react';
import { ChevronDown, Folder, Tag } from 'lucide-react';
import { NidoMenu, nidoIconFor } from 'mailspring-component-kit';
import { localized, Label, imapUtf7 } from 'mailspring-exports';

interface CategorySelectionProps {
  allowLabels: boolean;
  all: CategoryItem[];
  current: CategoryItem;
  onSelect: (item: CategoryItem) => void;
}

type CategoryItem = {
  id?: string;
  path?: string;
  name?: string;
};

const pathOf = (item: CategoryItem) => imapUtf7.decode(item.path);
const iconOf = (item: CategoryItem) =>
  nidoIconFor(`${item.name}.png`) || (item instanceof Label ? Tag : Folder);

// Nido: the folder for a role, picked from the app menu (NidoMenu) with its search field,
// opened from a text button like the mail list's «Date ⌄».
export default class CategorySelection extends React.Component<CategorySelectionProps> {
  _onOpen = () => {
    const { all, current, onSelect, allowLabels } = this.props;
    const sorted = [...all].sort((a, b) =>
      pathOf(a).toUpperCase().localeCompare(pathOf(b).toUpperCase())
    );
    NidoMenu.buildFromTemplate(
      sorted.map((item) => ({
        label: pathOf(item),
        icon: iconOf(item),
        type: 'radio' as const,
        checked: !!current && item.id === current.id,
        click: () => onSelect(item),
      }))
    ).popup({
      search: {
        placeholder: allowLabels ? localized('Choose folder or label') : localized('Choose folder'),
      },
      maxHeight: 360,
    });
  };

  render() {
    const { current } = this.props;
    const Icon = current ? iconOf(current) : null;
    const label = current ? pathOf(current) : `(${localized('None')})`;
    return (
      <button
        type="button"
        className="nido-select category-picker-dropdown"
        aria-haspopup="menu"
        title={label}
        onClick={this._onOpen}
      >
        {Icon && <Icon size={14} strokeWidth={1.6} aria-hidden="true" />}
        <span>{label}</span>
        <ChevronDown size={12} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );
  }
}
