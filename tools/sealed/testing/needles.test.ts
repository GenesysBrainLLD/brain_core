// Where a lesson's needle stands (needles.ts, holdsNeedle and standsWhole): in the core's lines as the central logger writes them, a
// duration's digits, an id's hex run and a text's characters, and in a row as the core's tables give it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdsNeedle } from './needles.ts';

const line = (fields: Readonly<Record<string, unknown>>) => JSON.stringify({ severity: 'INFO', message: 'ingest_job_ended', ...fields });

// @lesson -- red with a needle read inside another number (wholeAt): a job's line that writes its duration unrounded, 2145.0039 ms,
// holds 145.00, an amount no text of the core writes, and a lesson that asks for it nowhere is red where a job takes that long; and with
// a needle of digits read inside an id or a key, a year a 16-hex namespace holds about twice in 10,000 (standsWhole).
test('@lesson a needle stands whole: another number\'s digits and an id\'s or a key\'s hex run hold none of it', () => {
    for (const [fields, needle] of [[{ durationMs: 2145.0039 }, '145.00'], [{ durationMs: 145.0039 }, '145.00'], [{ durationMs: 11250.75 }, '1250.75'],
        [{ durationMs: 1120.0049, count: 3 }, '120.00'], [{ durationMs: 19615.25 }, '1961'], [{ namespace: 'a3fb1961c0de4b2e' }, '1961'],
        [{ namespace: 'a3fb5803917c0de4' }, '5803917'], [{ key: 'A3FB1961C0DE4B2E' }, '1961']] as const) {
        assert.equal(holdsNeedle(line(fields), needle), false, `${JSON.stringify(fields)} holds no ${needle}`);
    }
});

// @lesson -- red with a needle read whole where its text writes it (wholeAt, standsWhole): an amount after a currency's letters, before
// a point, its zeros past its fraction, after an escape, beside a duration; a year beside a point or hex letters, past an id that holds
// it; digits an escape's characters would carry into a hex run; a vector's fraction; a name inside a longer word, before digits or of hex
// letters; an id as itself; each form encoded -- each unseen.
test('@lesson any text that writes a needle holds it: as written, in lower case, past an escape, beside a point or another number, and in each of its encodings', () => {
    const [escape, formFeed] = [String.fromCharCode(1), String.fromCharCode(12)];
    for (const [fields, needle] of [[{ note: 'the fee is USD 145.00' }, '145.00'], [{ note: 'USD145.00.' }, '145.00'], [{ fee: '145.00' }, '145.00'],
        [{ note: '1250.75 paid' }, '1250.75'], [{ amount: 1250.75 }, '1250.75'], [{ note: 'paid 1250.7500 in full' }, '1250.75'],
        [{ note: `${escape}1250.75 paid` }, '1250.75'], [{ note: 'https://pay.example/?a=USD%201250.75' }, '1250.75'],
        [{ durationMs: 2145.0039, note: 'fee 145.00' }, '145.00'], [{ fee: '1,200.00 EUR' }, '1,200'], [{ note: 'born in 1961.' }, '1961'],
        [{ dob: '04.05.1961' }, '1961'], [{ note: 'ref ab1961 paid' }, '1961'], [{ namespace: 'a3fb1961c0de4b2e', note: 'born in 1961.' }, '1961'],
        [{ note: `${escape}123456789012 paid` }, '123456789012'], [{ note: `${formFeed}378282246310005` }, '378282246310005'],
        [{ embedding: '[0.5803917,0]' }, '5803917'], [{ id: 'a3fb1961c0de4b2e' }, 'a3fb1961c0de4b2e'],
        [{ note: 'Quenfeldt signed' }, 'Quenfeld'], [{ note: 'quenfeld signed' }, 'Quenfeld'], [{ note: 'zorabel1990' }, 'Zorabel'], [{ note: 'Ada0123456789abcdef' }, 'Ada'],
        [{ note: Buffer.from('Ivo Sarnatt').toString('hex') }, 'Ivo Sarnatt'], [{ note: Buffer.from('Ivo Sarnatt?').toString('base64') }, 'Ivo Sarnatt?'],
        [{ note: Buffer.from('Ivo Sarnatt?').toString('base64url') }, 'Ivo Sarnatt?']] as const) {
        assert.equal(holdsNeedle(line(fields), needle), true, `${JSON.stringify(fields)} holds ${needle}`);
    }
});
