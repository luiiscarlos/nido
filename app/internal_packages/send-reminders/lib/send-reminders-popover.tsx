import moment from 'moment';
import { localized, DateUtils } from 'mailspring-exports';
import { popupDateMenu } from 'mailspring-component-kit';

const SendRemindersOptions = {
  [localized('In 3 Hours')]: () => DateUtils.minutesFromNow(180),
  [localized('Tomorrow Morning')]: DateUtils.tomorrow,
  [localized('Tomorrow Evening')]: DateUtils.tomorrowEvening,
  [localized('In 3 Days')]: () => DateUtils.hoursFromNow(72),
  [localized('In 1 Week')]: () => DateUtils.weeksFromNow(1),
  [localized('In 2 Weeks')]: () => DateUtils.weeksFromNow(2),
  [localized('In a Month')]: () => DateUtils.monthsFromNow(1),
};

export function popupSendRemindersMenu({
  reminderDate,
  onRemind,
  onCancelReminder,
}: {
  reminderDate?: Date;
  onRemind: (date: Date) => void;
  onCancelReminder: () => void;
}) {
  popupDateMenu({
    title: localized('Remind me if no one replies'),
    dateOptions: SendRemindersOptions,
    onSelectDate: onRemind,
    footer: reminderDate
      ? [
          { type: 'separator' },
          {
            label: localized('Clear reminder'),
            detail: DateUtils.format(moment(reminderDate), DateUtils.DATE_FORMAT_SHORT),
            click: onCancelReminder,
          },
        ]
      : [],
  });
}
