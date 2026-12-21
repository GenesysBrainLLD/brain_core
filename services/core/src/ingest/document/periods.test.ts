// The periods a row carries (periods.ts): a bound as a model writes one and the days it covers; a period from two bounds, its end
// open where the text states none and unknown where a bound is no date; its label; and how Postgres writes it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { MAX_PERIOD_LABEL, boundOn, dateOn, dayOf, daterangeText, daysOf, periodOf, relativeDays } from './periods.ts';
import { periodWithLabel } from './testing/checks.ts';

test('a bound covers its days: a year all of it, a month all of it, a day itself; anything else is no bound', () => {
    assert.deepEqual(daysOf('2021'), { first: '2021-01-01', afterLast: '2022-01-01' });
    assert.deepEqual(daysOf('2024-02'), { first: '2024-02-01', afterLast: '2024-03-01' });
    assert.deepEqual(daysOf('2023-12'), { first: '2023-12-01', afterLast: '2024-01-01' });
    assert.deepEqual(daysOf('2024-02-29'), { first: '2024-02-29', afterLast: '2024-03-01' });
    assert.deepEqual(daysOf(' 2022-02-28 '), { first: '2022-02-28', afterLast: '2022-03-01' });
    for (const text of ['2023-02-29', '2021-13', '2021-00-10', '0999', '21', '2021/03/01', '1 March 2021', '2021-03-01T00:00:00Z', tier3Tag('DOB', 'c0c0c0c0c0c0c0c0', 1), '']) {
        assert.equal(daysOf(text), null, text);
    }
});

test('a period runs from the first day its start covers to the day after the last its end covers; an end not stated is open, never a day; a bound that is no date, or an end before its start, is unknown', () => {
    assert.deepEqual(periodOf('2021-03-01', '2022-02-28', 'the year ended 28 February 2022'), { from: '2021-03-01', to: '2022-03-01', label: 'the year ended 28 February 2022' });
    assert.deepEqual(periodOf('2019', '2021', null), { from: '2019-01-01', to: '2022-01-01', label: '2019 to 2021' });
    assert.deepEqual(periodOf('2021', null, null), { from: '2021-01-01', to: null, label: 'from 2021' });
    assert.deepEqual(periodOf(null, '2021-06', ''), { from: null, to: '2021-07-01', label: 'until 2021-06' });
    assert.deepEqual(periodOf('2022-05-03', '2022-05-03', null), { from: '2022-05-03', to: '2022-05-04', label: '2022-05-03' });
    for (const [from, to] of [[null, null], ['', ' '], ['early 2021', null], ['2021', 'later'], ['2022', '2021'], ['2021-03-02', '2021-03-01']] as const) {
        assert.equal(periodOf(from, to, 'x'), null, `${from} to ${to}`);
    }
    // A label past its bound once masked gives way to the bounds' own; each period a CHECK admits.
    const long = periodOf('2021', '2021', `${'y'.repeat(MAX_PERIOD_LABEL)}z`);
    assert.equal(long?.label, '2021');
    assert.equal(periodOf('2021', '2021', `${'y'.repeat(MAX_PERIOD_LABEL - 1)}${REDACTED}`)?.label.length, MAX_PERIOD_LABEL - 1 + REDACTED.length, 'REDACTED counted as one');
    for (const p of [periodOf('2021', null, null), periodOf(null, '2021', null), periodOf('2019', '2021', 'x')]) assert.equal(periodWithLabel(p), null);
    assert.deepEqual([daterangeText({ from: '2021-01-01', to: null }), daterangeText({ from: null, to: '2022-01-01' }), daterangeText({ from: '2021-03-01', to: '2022-03-01' })],
        ['[2021-01-01,)', '(,2022-01-01)', '[2021-03-01,2022-03-01)']);
});

// @lesson -- red with a relative time no day placed: "last week" said on a day the memory knows had no interval, and a model left to work
// it out wrote a day of its own, which no reader could tell from one the text stated.
test('@lesson a relative time is placed on the day its text was stated: a day, an ISO week from Monday, a month, a year, counted either way', () => {
    // 2026-12-10 is a Thursday; 2026-12-13 a Sunday, its week's last day.
    assert.deepEqual(relativeDays('-1 day', '2026-12-10'), { first: '2026-12-09', afterLast: '2026-12-10' });
    assert.deepEqual(relativeDays('-7 day', '2026-12-10'), { first: '2026-12-03', afterLast: '2026-12-04' });
    assert.deepEqual(relativeDays('-1 week', '2026-12-10'), { first: '2026-11-30', afterLast: '2026-12-07' });
    assert.deepEqual(relativeDays('0 week', '2026-12-13'), { first: '2026-12-07', afterLast: '2026-12-14' });
    assert.deepEqual(relativeDays('+1 month', '2026-12-31'), { first: '2027-01-01', afterLast: '2027-02-01' });
    assert.deepEqual(relativeDays('-1 month', '2024-03-31'), { first: '2024-02-01', afterLast: '2024-03-01' });
    assert.deepEqual(relativeDays('-1 day', '2024-03-01'), { first: '2024-02-29', afterLast: '2024-03-01' });
    assert.deepEqual(relativeDays('+2 year', '2026-12-10'), { first: '2028-01-01', afterLast: '2029-01-01' });
    assert.deepEqual(relativeDays('-1000 year', '2026-12-10'), { first: '1026-01-01', afterLast: '1027-01-01' }, 'a count of four digits');
    // The years a bound writes, four digits from 1000: a time whose first day is in 1000 is one, and so is one whose day after is in 9999.
    assert.deepEqual(relativeDays('-1026 year', '2026-12-10'), { first: '1000-01-01', afterLast: '1001-01-01' });
    assert.deepEqual(relativeDays('+7972 year', '2026-12-10'), { first: '9998-01-01', afterLast: '9999-01-01' });
    // No relative time -- words, or more than a signed count of four digits, one space and a unit --, no day stated, a day the calendar
    // lacks, past the years a bound writes, a year below 100 among them, never read as 1900 and more: none.
    for (const [text, day] of [['last week', '2026-12-10'], ['-1 fortnight', '2026-12-10'], ['-1 day', '2026-12'], ['-1 day', '2026-02-30'],
        ['-27 year', '1026-06-01'], ['+1 day', '9999-12-31'], ['+7973 year', '2026-12-10'], ['-2000 year', '2026-12-10'], ['in -1 day', '2026-12-10'],
        ['-1 days', '2026-12-10'], ['-1day', '2026-12-10'], ['-1  day', '2026-12-10'], ['-10000 day', '2026-12-10']] as const) {
        assert.equal(relativeDays(text, day), null, `${text} on ${day}`);
    }
    // A bound reads a relative time only on a day attested; a date it reads whatever the day.
    assert.deepEqual([boundOn('-1 day', null), boundOn('2021-03', null)], [null, daysOf('2021-03')]);
    assert.deepEqual(periodOf('-1 week', '-1 week', 'last week', '2026-12-10'), { from: '2026-11-30', to: '2026-12-07', label: 'last week' });
    assert.equal(periodOf('-1 week', '-1 week', 'last week', null), null, 'no day attested: words, no interval');
    assert.deepEqual(periodOf('2026-11-01', '-1 day', 'since November', '2026-12-10'), { from: '2026-11-01', to: '2026-12-10', label: 'since November' });
    // A date field: a day, a month or a year as the date it names; a week, which no date writes, and anything on no day, as written.
    assert.deepEqual(['-1 day', '-1 month', '+1 year', '-1 week', 'the day before'].map((text) => dateOn(text, '2026-12-10')),
        ['2026-12-09', '2026-11', '2027', '-1 week', 'the day before']);
    assert.equal(dateOn('-1 day', null), '-1 day');
    // A time past the years a bound writes stays as written; one written with spaces around it is read.
    assert.deepEqual([dateOn('-1100 year', '2026-12-10'), dateOn(' -1 day ', '2026-12-10')], ['-1100 year', '2026-12-09']);
    assert.deepEqual([dayOf('2026-12-10'), dayOf('2026-12'), dayOf('2026'), dayOf('yesterday')], ['2026-12-10', null, null, null]);
});
