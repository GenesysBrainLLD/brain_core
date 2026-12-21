// The Unicode version gbtag/1 reads (packages/gbtag/src/unicode.ts, docs/architecture/formats/tags.md's "Unicode"): this runtime reads
// every character 17.0 assigns as 17.0's own files do; the table of what 17.0 leaves unassigned is this runtime's; an
// older runtime is refused, in the check and at the module's load, and a later one only when it reads a character of
// 17.0 otherwise; and a code point 17.0 does not assign keeps 17.0's reading on a runtime that assigns it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    READING_SHA256, UNICODE_VERSION, UnicodeRuntimeRefused, checkRuntime, escapeLiterals, ignoredUnassigned, pinned, readsAsNoncharacter,
    runtimeReading,
} from '../../../../packages/gbtag/src/index.ts';
import { extendNameSpanOfPinned } from './extend.ts';
import { identify } from './identity.ts';
import { canonicalName } from './normalize.ts';
import { TEST_KEYS } from './testing/testKeys.ts';
import { onUnicode18 } from './testing/unicode18.ts';

const READING = runtimeReading();
const cp = (n: number) => String.fromCodePoint(n);

test('the pin is Unicode 17.0, and this runtime reads at or above it', () => {
    assert.equal(UNICODE_VERSION, '17.0');
    const [major, minor] = (process.versions.unicode ?? '').split('.').map(Number);
    assert.ok(major > 17 || (major === 17 && minor >= 0), process.versions.unicode);
});

test('this runtime reads every character 17.0 assigns as UCD 17.0.0\'s files define it: the hash computed apart', () => {
    // vectors.json's hash comes from an implementation that read UCD 17.0.0's own files and shares nothing with the
    // runtime.
    assert.equal(READING.split('\n').length - 1, 159_866);
    assert.equal(createHash('sha256').update(READING, 'utf8').digest('hex'), READING_SHA256);
});

test('what 17.0 leaves unassigned, and private use, is what this runtime leaves so when it reports 17.0, and at most that when later', () => {
    let disagree = 0;
    let unassigned = 0;
    for (let n = 0; n <= 0x10ffff; n++) {
        if (n >= 0xd800 && n <= 0xdfff) continue;
        const ours = readsAsNoncharacter(n);
        const runtime = /^[\p{Cn}\p{Co}]$/u.test(cp(n));
        if (ours) unassigned += 1;
        // Encoding Stability: a later runtime assigns more, never less.
        if (process.versions.unicode === UNICODE_VERSION ? ours !== runtime : runtime && !ours) disagree += 1;
    }
    assert.deepEqual({ disagree, unassigned }, { disagree: 0, unassigned: 814_730 + 137_468 });
    const ignorable = [0x2065, 0xfff0, 0xfff8, 0xe0000, 0xe0002, 0xe001f, 0xe0080, 0xe00ff, 0xe01f0, 0xe0fff];
    for (const n of ignorable) assert.ok(ignoredUnassigned(n) && readsAsNoncharacter(n), n.toString(16));
    for (const n of [0xe0001, 0xe0020, 0xe0100, 0x2064, 0xfff9, 0x41]) assert.ok(!ignoredUnassigned(n), n.toString(16));
});

test('a runtime older than 17.0 is refused, though it reads what it knows as 17.0 does; 17.0 is taken without its reading', () => {
    // @lesson -- the rules read the runtime's tables: U+1CCD6 then "ster Labs" is "ster labs" on Unicode 13 and
    // "aster labs" on 17, one company, two ids. An older runtime reads what 17.0 added as nothing.
    for (const version of ['16.0', '15.1', '13.0', '', 'unknown', undefined]) {
        assert.throws(() => checkRuntime(version, () => READING), UnicodeRuntimeRefused, String(version));
    }
    checkRuntime('17.0', () => { throw new Error('a runtime of 17.0 is not read again'); });
    checkRuntime('18.0', () => READING);
    const otherwise = READING.replace('\n41;41;41;41;61;', '\n41;41;41;41;62;');
    assert.notEqual(otherwise, READING);
    assert.throws(() => checkRuntime('18.0', () => otherwise), UnicodeRuntimeRefused);
});

test('the refusal is at the start: the module does not load on a runtime that reports an older version', () => {
    // A process of its own, its version rewritten before the module loads: the module's own load is the masker's start.
    const module = new URL('../../../../packages/gbtag/src/index.ts', import.meta.url).href;
    const start = (version: string) => spawnSync(process.execPath, ['--input-type=module', '-e',
        `Object.defineProperty(process.versions, 'unicode', { value: ${JSON.stringify(version)}, configurable: true, enumerable: true });`
        + ` await import(${JSON.stringify(module)}); process.stdout.write('loaded');`], { encoding: 'utf8', timeout: 60_000 });
    const older = start('16.0');
    assert.notEqual(older.status, 0);
    assert.match(older.stderr, /UnicodeRuntimeRefused: gbtag\/1 reads Unicode 17\.0; this runtime's is 16\.0/u);
    assert.equal(older.stdout, '');
    const pinnedVersion = start('17.0');
    assert.equal(pinnedVersion.status, 0, pinnedVersion.stderr);
    assert.equal(pinnedVersion.stdout, 'loaded');
});

test('a code point 17.0 does not assign reads as 17.0 reads it on a runtime that assigns it: the canonical and the escape stay', () => {
    // @lesson -- a later runtime's tables are not the format's: under 18.0, U+209D then "ilson Labs" would be "wilson
    // labs", and a bracket before U+209D then "PERSON_1]" a tag form's.
    const company = `${cp(0x209d)}ilson Labs`;
    const literal = `[${cp(0x209d)}PERSON_1]`;
    assert.equal(onUnicode18(() => `x${cp(0x209d)}`.normalize('NFKC')), 'xw', 'the emulation maps it');
    assert.equal(canonicalName(company, 'ORGANIZATION'), 'ilson labs');
    assert.equal(onUnicode18(() => canonicalName(company, 'ORGANIZATION')), 'ilson labs');
    assert.equal(escapeLiterals(literal), literal);
    assert.equal(onUnicode18(() => escapeLiterals(literal)), literal);
    // Their controls, which 17.0 assigns: read by the runtime, the same on both.
    assert.equal(onUnicode18(() => canonicalName(`${cp(0xa7f1)}mith`, 'PERSON')), 'smith');
    assert.equal(onUnicode18(() => escapeLiterals(`[${cp(0xa7f1)}ORT_1]`)), `${cp(0x27e6)}${cp(0xa7f1)}ORT_1]`);
});

test('the extension reads 17.0\'s letters on a runtime that assigns more: "John Smith Jr" then U+209D keeps its suffix', () => {
    // @lesson -- on 17.0 U+209D and a noncharacter read alike, so only 18.0's letters tell the pinned extension from
    // an unpinned one, which stops at "Smith" under them: one name, two ids, john smith jr and john smith.
    const text = `John Smith Jr${cp(0x209d)}`;
    assert.equal(onUnicode18(() => /^\p{L}$/u.test(cp(0x209d))), true, 'the emulation reads it as a letter');
    assert.deepEqual(extendNameSpanOfPinned(pinned(text), { start: 0, end: 10 }, 'PERSON'), { start: 0, end: 13 });
    assert.deepEqual(onUnicode18(() => extendNameSpanOfPinned(pinned(text), { start: 0, end: 10 }, 'PERSON')), { start: 0, end: 13 });
    // Its control, a letter 17.0 assigns: a letter on both, the suffix not the name's.
    assert.deepEqual(onUnicode18(() => extendNameSpanOfPinned(pinned(`John Smith Jr${cp(0x1d62)}`), { start: 0, end: 10 }, 'PERSON')), { start: 0, end: 10 });
});

test('three writings of one company are one under 17.0, on any runtime the masker takes: aster labs, 0cd48be56d619b4b', () => {
    const ids = [`${cp(0x1ccd6)}ster Labs`, 'Aster Labs', `${cp(0xff21)}ster Labs`].map((surface) => {
        const canonical = canonicalName(surface, 'ORGANIZATION');
        assert.equal(canonical, 'aster labs', surface);
        return identify(TEST_KEYS, 'ORGANIZATION', canonical).id;
    });
    assert.deepEqual([...new Set(ids)], ['0cd48be56d619b4b']);
});

test('the text the rules read: each code point read as a noncharacter replaced, every offset kept', () => {
    const text = `a${cp(0x209d)}b${cp(0xe0080)}c${cp(0xe000)}d${cp(0x1ccd6)}e`;
    const read = pinned(text);
    assert.equal(read.length, text.length);
    assert.deepEqual([...read].map((c) => c.codePointAt(0)!.toString(16)), ['61', 'ffff', '62', '10ffff', '63', 'ffff', '64', '1ccd6', '65']);
    assert.equal(pinned('plain text'), 'plain text');
});
