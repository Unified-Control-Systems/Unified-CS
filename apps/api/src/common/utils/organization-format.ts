import type { OrganizationSettings } from '../../modules/organizations/organization-settings.js';
import { calendarDay } from './calendar-day.js';

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** Writes money and dates the way the organization has chosen, like the web app. */
export function createOrganizationFormat({
  currency,
  timeZone,
  dateFormat,
}: OrganizationSettings['regional']) {
  const amounts = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', {
    style: 'currency',
    currency,
  });

  /** A calendar date, YYYY-MM-DD. */
  const day = (date: string) => {
    const [year, month, dayOfMonth] = date.split('-');
    switch (dateFormat) {
      case 'DD/MM/YYYY':
        return `${dayOfMonth}/${month}/${year}`;
      case 'MM/DD/YYYY':
        return `${month}/${dayOfMonth}/${year}`;
      case 'DD MMM YYYY':
        return `${dayOfMonth} ${MONTHS[Number(month) - 1]} ${year}`;
      default:
        return date;
    }
  };

  return {
    money: (amount: { toString(): string }) =>
      amounts.format(Number(amount.toString())),
    day,
    /** The day on which a moment falls for the organization. */
    date: (moment: Date) => day(calendarDay(moment, timeZone)),
  };
}
