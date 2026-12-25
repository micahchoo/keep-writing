// A day as a person says it: "in 3 weeks", "monday", "12 march". And a day as it is said back to them.
//
// Pure: words and today in, 2027-03-12 out.

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const COUNTS = ['a', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** Nobody plans further, and the year has four figures. */
const LAST_YEAR = 9999;

const stamp = (year: number, month: number, day: number): string | null => {
  const at = new Date(Date.UTC(year, month, day));
  return year <= LAST_YEAR && at.getUTCMonth() === month ? at.toISOString().slice(0, 10) : null;
};

const partsOf = (day: string): [number, number, number] => {
  const at = new Date(`${day}T00:00:00Z`);
  return [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()];
};

const daysOn = (today: string, days: number): string | null => {
  const [year, month, day] = partsOf(today);
  const at = new Date(Date.UTC(year, month, day + days));
  return at.getUTCFullYear() <= LAST_YEAR ? at.toISOString().slice(0, 10) : null;
};

/** The same day some months on; the last of that month when it has no such day. */
function monthsOn(today: string, months: number): string | null {
  const [year, month, day] = partsOf(today);
  const [y, m] = [year + Math.floor((month + months) / 12), (month + months) % 12];
  return stamp(y, m, Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()));
}

const named = (names: string[], word: string): number => (word.length < 3 ? -1 : names.findIndex((n) => n.startsWith(word)));

/** Pure: the day these words say, or null when they say none, or none that is still to come. */
export function dayFrom(words: string, today: string): string | null {
  const said = words.toLowerCase().replace(/[,.!]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:on|in) /, '').replace(/^the /, '').replace(/ from (?:now|today)$/, '');
  // "Friday, 1 January 2027", as `sayDay` has it: the date says which day it is.
  const [, weekday = '', date = ''] = /^([a-z]+) (.*\d.*)$/.exec(said) ?? [];
  const day = read(named(DAYS, weekday) >= 0 ? date.replace(/^the /, '') : said, today);
  return day !== null && day > today ? day : null;
}

function read(said: string, today: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(said);
  if (iso) return stamp(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  if (said === 'tomorrow') return daysOn(today, 1);
  const weekday = named(DAYS, said.replace(/^(?:next|this) /, ''));
  if (weekday >= 0) return daysOn(today, ((weekday - new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 1);
  const [, count = '', unit = ''] = /^(\w+) (day|week|fortnight|month|year)s?$/.exec(said) ?? [];
  if (unit) {
    const n = /^\d{1,5}$/.test(count) ? Number(count) : count === 'next' || count === 'an' ? 1 : Math.max(COUNTS.indexOf(count), count === 'a' ? 1 : -1);
    if (n < 0) return null;
    const days = { day: 1, week: 7, fortnight: 14 }[unit];
    return days ? daysOn(today, n * days) : monthsOn(today, n * (unit === 'year' ? 12 : 1));
  }
  const [year, month] = partsOf(today);
  const [, before = '', name = '', after = '', inYear = ''] = /^(?:(\d{1,2})(?:st|nd|rd|th)? (?:of )?)?([a-z]+)(?: (\d{1,2})(?:st|nd|rd|th)?)?(?: (\d{4}))?$/.exec(said) ?? [];
  const at = named(MONTHS, name);
  const date = Number(before || after);
  if (at >= 0 && date && !(before && after)) {
    if (inYear) return stamp(Number(inYear), at, date);
    // 29 February is some years away.
    for (let y = year; y <= year + 8; y++) {
      const day = stamp(y, at, date);
      if (day !== null && day > today) return day;
    }
    return null;
  }
  const [, alone = ''] = /^(\d{1,2})(?:st|nd|rd|th)$/.exec(said) ?? [];
  if (alone) {
    for (let m = month; m < month + 12; m++) {
      const day = stamp(year + Math.floor(m / 12), m % 12, Number(alone));
      if (day !== null && day > today) return day;
    }
  }
  return null;
}

/** Pure: Thursday, 31 December 2026. */
export function sayDay(day: string): string {
  const [year, month, date] = partsOf(day);
  const cap = (word = ''): string => word.charAt(0).toUpperCase() + word.slice(1);
  return `${cap(DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()])}, ${date} ${cap(MONTHS[month])} ${year}`;
}
