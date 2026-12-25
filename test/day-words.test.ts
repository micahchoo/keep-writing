// A day in plain words, and the rows that say which day that is.

import { describe, expect, test } from 'bun:test';
import moment from 'moment';
import { dayRows } from '../src/day-modal';
import { dayFrom, sayDay } from '../src/day-words';

/** A Thursday. */
const TODAY = '2026-12-24';

test.each([
  ['tomorrow', '2026-12-25'],
  ['Friday', '2026-12-25'],
  ['thu', '2026-12-31'],
  ['next monday', '2026-12-28'],
  ['on Sunday', '2026-12-27'],
  ['in a week', '2026-12-31'],
  ['3 days', '2026-12-27'],
  ['in three weeks', '2027-01-14'],
  ['in 2 months', '2027-02-24'],
  ['next month', '2027-01-24'],
  ['in a year', '2027-12-24'],
  ['2027-3-1', '2027-03-01'],
  ['12 March', '2027-03-12'],
  ['march 12', '2027-03-12'],
  ['the 12th of March 2028', '2028-03-12'],
  ['Dec 31', '2026-12-31'],
  ['december 24', '2027-12-24'],
  ['29 feb', '2028-02-29'],
  ['the 1st', '2027-01-01'],
  ['the 31st', '2026-12-31'],
  ['Tomorrow!', '2026-12-25'],
  ['this monday', '2026-12-28'],
  ['2 weeks from now', '2027-01-07'],
  ['a month from today', '2027-01-24'],
  ['in a fortnight', '2027-01-07'],
  ['two fortnights', '2027-01-21'],
])('%s', (words, day) => { expect(dayFrom(words, TODAY)).toBe(day); });

test.each(['', 'today', 'yesterday', 'soon', 'm', 'ma', '12', '0 days', 'in 0 weeks', '2026-12-24', '2020-01-01', '31 april', '2027-02-30', '12 march 2020', '12 march 5', 'march', '40th', 'in 99999 years', '2027', 'this', 'this week', 'from now', 'tomorrow!?x'])('no day: %j', (words) => {
  expect(dayFrom(words, TODAY)).toBeNull();
});

test('a month on from its last day is the last day of the next', () => {
  expect(dayFrom('in a month', '2027-01-31')).toBe('2027-02-28');
  expect(dayFrom('in 12 months', '2028-02-29')).toBe('2029-02-28');
});

test('counted on, each day of four years is what moment says', () => {
  for (let i = 0; i < 1500; i++) {
    const today = moment('2026-01-01').add(i, 'days');
    const [day, week, month] = ['tomorrow', 'in a week', 'in a month'].map((w) => dayFrom(w, today.format('YYYY-MM-DD')));
    expect([day, week, month]).toEqual([today.clone().add(1, 'day'), today.clone().add(1, 'week'), today.clone().add(1, 'month')].map((m) => m.format('YYYY-MM-DD')));
    expect(sayDay(day ?? '')).toBe(today.clone().add(1, 'day').format('dddd, D MMMM YYYY'));
  }
});

describe('the rows', () => {
  const titles = (typed: string, set: string | null = null) => dayRows(typed, TODAY, set).map((r) => `${r.title} | ${r.note ?? ''} | ${r.value ?? ''}`);
  test('nothing typed: three days, and none when the question has one', () => {
    expect(titles('')).toEqual(['Tomorrow | Friday, 25 December 2026 | 2026-12-25', 'In a week | Thursday, 31 December 2026 | 2026-12-31', 'In a month | Sunday, 24 January 2027 | 2027-01-24']);
    expect(titles('', '2027-01-01').at(-1)).toBe('On no day | it was to come back on Friday, 1 January 2027 | ');
  });
  test('a day in words says which day it is, once', () => {
    expect(titles('12 march')).toEqual(['Friday, 12 March 2027 | the day you typed | 2027-03-12']);
    expect(titles('in a week')).toHaveLength(1);
    expect(titles('yesterday')).toEqual([]);
  });
});

test('a day as the plugin says it back, and with its weekday in front', () => {
  for (const words of ['Friday, 1 January 2027', 'fri 1 january', 'friday, january 1']) expect(dayFrom(words, '2026-12-24')).toBe('2027-01-01');
  for (let i = 1; i < 400; i += 7) {
    const day = new Date(Date.UTC(2026, 11, 24 + i)).toISOString().slice(0, 10);
    expect(dayFrom(sayDay(day), '2026-12-24')).toBe(day);
  }
});
