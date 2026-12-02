import moment from 'moment';
import { localized, DateUtils } from 'mailspring-exports';
import { popupDateMenu } from 'mailspring-component-kit';

const SendLaterOptions = {
  [localized('In 1 hour')]: DateUtils.in1Hour,
  [localized('In 2 hours')]: DateUtils.in2Hours,
  [localized('Later Today')]: DateUtils.laterToday,
  [localized('Tomorrow Morning')]: DateUtils.tomorrow,
  [localized('Tomorrow Evening')]: DateUtils.tomorrowEvening,
  [localized('This Weekend')]: DateUtils.thisWeekend,
  [localized('Next Week')]: DateUtils.nextWeek,
};

export function popupSendLaterMenu({
  sendLaterDate,
  onAssignSendLaterDate,
  onCancelSendLater,
}: {
  sendLaterDate?: Date;
  onAssignSendLaterDate: (date: Date) => void;
  onCancelSendLater: () => void;
}) {
  popupDateMenu({
    title: localized('Send Later'),
    dateOptions: SendLaterOptions,
    onSelectDate: onAssignSendLaterDate,
    footer: sendLaterDate
      ? [
          { type: 'separator' },
          {
            label: localized('Unschedule Send'),
            detail: DateUtils.format(moment(sendLaterDate), DateUtils.DATE_FORMAT_SHORT),
            click: onCancelSendLater,
          },
        ]
      : [],
  });
}
