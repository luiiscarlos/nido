import { localized, DateUtils } from 'mailspring-exports';
import moment, { Moment } from 'moment';
import { NidoMenu } from './nido-menu';

const { DATE_FORMAT_SHORT } = DateUtils;

type DateOptions = { [label: string]: () => Moment | Date };

const toDate = (date: Moment | Date) => ('toDate' in date ? date.toDate() : date);

// Nido: the date pickers (Send later, Remind me) as a NidoMenu: a small title, a field that
// takes a free-form date ("next Monday at 2PM") and the preset options with their dates.
// Typing filters the presets and, when it reads as a future date, adds it as a row.
export function popupDateMenu({
  title,
  dateOptions,
  onSelectDate,
  footer = [],
  parseDate = DateUtils.futureDateFromString,
}: {
  title: string;
  dateOptions: DateOptions;
  onSelectDate: (date: Date, label: string) => void;
  // Rows after the presets, e.g. a separator and «Unschedule Send».
  footer?: Parameters<typeof NidoMenu.buildFromTemplate>[0];
  // Reads the typed date; by default only future dates count.
  parseDate?: (query: string) => Moment | null;
}) {
  const menu = NidoMenu.buildFromTemplate([
    ...Object.keys(dateOptions).map((label) => {
      const date = dateOptions[label]();
      return {
        label,
        detail: DateUtils.format(moment(date), DATE_FORMAT_SHORT),
        click: () => onSelectDate(toDate(date), label),
      };
    }),
    ...footer,
  ]);
  menu.popup({
    title,
    search: {
      placeholder: localized("Or, 'next Monday at 2PM'"),
      extra: (query) => {
        const date = parseDate(query);
        if (!date) return [];
        return [
          {
            label: DateUtils.format(date, DateUtils.DATE_FORMAT_LONG),
            click: () => onSelectDate(date.toDate(), 'Custom'),
          },
        ];
      },
    },
  });
}
