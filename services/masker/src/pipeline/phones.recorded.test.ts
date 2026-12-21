// The real model's recorded answers (pipeline/testing/phones.recorded.json): phones in their contexts, every text invented, recorded on
// the pinned runtime and replayed window by window through mask() on a port that refuses a window the runtime never read
// (ner/testing/recordedNer.ts). Two numbers are two identities, and the round trip gives the text back byte for byte; one number written
// two ways is one identity, its first form given back for both. A merge shows in the round trip: one number given back for another.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeMasked, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { recordedNer, type RecordedWindow } from '../ner/testing/recordedNer.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { mask } from './mask.ts';

type Fixture = {
    readonly identity: { readonly model: string; readonly revision: string };
    readonly windows: ReadonlyArray<RecordedWindow & { readonly id: string; readonly source: string }>;
    readonly pairs: ReadonlyArray<{ readonly id: string; readonly same: boolean }>;
};
const FIXTURE = JSON.parse(readFileSync(new URL('./testing/phones.recorded.json', import.meta.url), 'utf8')) as Fixture;

/**
 * The windows that write one number twice, in two forms: one identity, the first form given back for both -- the trunk "(0)" right after
 * the country code ("+44 (0)20 ..." and "0044 (0)20 ..."), a one-digit index before a colon ("six: 1234 5678" and "two: 1234 5678"), the
 * fixture's pairs of one number. Italy's "+39 (0)6 ..." and "+39 6 ..." are two numbers: its "(0)" is the landline's 0.
 */
const ONE_NUMBER = new Set(['same_international', 'index_word', 'index_word-directory',
    ...FIXTURE.pairs.filter((p) => p.same).map((p) => p.id)]);
/** Windows of two numbers apart only by a "(0)" inside one, a spoken area or index, or an exchange's letters: two identities. */
const TWO_NUMBERS = ['phone-inner-zero-germany', 'phone-inner-zero-germany-plus', 'trunk_inner', 'trunk_inner-directory', 'trunk_after00',
    'trunk_after00-directory', 'phone-spoken-area', 'index_teen', 'index_teen-directory', 'exchange_abbrev-directory'];
/** An IPv4 address before "::" beside a valid IPv6 address: held by its own lesson below. */
const IP = 'ip-3';

async function replay(window: RecordedWindow, type = 'PHONE'): Promise<{ readonly phoneTags: string[]; readonly decoded: string; readonly calls: number }> {
    const ner = recordedNer(FIXTURE.windows);
    const result = await mask(window.text, {
        keys: TEST_KEYS, ner, findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN, rootGeneration: 0,
        random: (n) => new Uint8Array(n).fill(43),
    }, new AbortController().signal);
    const phoneTags = parseTags(result.masked).filter((t) => t.kind === 'tier12' && t.type === type).map((t) => result.masked.slice(t.start, t.end));
    const decoded = decodeMasked(result.masked, (tag: ParsedTag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined
        : tag.kind === 'tier3' ? result.dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined : undefined));
    return { phoneTags, decoded, calls: ner.calls.length };
}

test('@lesson the real model\'s recorded phones, replayed: two numbers are two identities and the round trip is byte for byte; one number in two forms is one identity', async () => {
    assert.equal(FIXTURE.identity.revision, 'e40819b10177c9b9cdea62a3ece5cfdebd921e01', 'the pinned weights\' answers');
    assert.ok(FIXTURE.windows.length >= 170, `${FIXTURE.windows.length} windows`);
    const failures: string[] = [];
    for (const window of FIXTURE.windows) {
        if (window.id === IP) continue;
        const { phoneTags, decoded, calls } = await replay(window);
        assert.ok(calls > 0, `${window.id}: the model was asked`);
        if (ONE_NUMBER.has(window.id)) {
            if (new Set(phoneTags).size > 1) failures.push(`${window.id}: one number, ${new Set(phoneTags).size} identities`);
        } else if (decoded !== window.text) {
            failures.push(`${window.id}: ${JSON.stringify(window.text)} came back ${JSON.stringify(decoded)}`);
        }
    }
    assert.deepEqual(failures, [], failures.join('\n'));
});

test('@lesson the windows a phone key could merge, on their recorded texts and the real model\'s spans: each two numbers, two identities, given back as they were written', async () => {
    for (const id of TWO_NUMBERS) {
        const window = FIXTURE.windows.find((w) => w.id === id);
        assert.ok(window !== undefined, id);
        const { phoneTags, decoded } = await replay(window);
        assert.equal(phoneTags.length, 2, `${id}: two phones read`);
        assert.notEqual(phoneTags[0], phoneTags[1], `${id}: two identities`);
        assert.equal(decoded, window.text, `${id}: the round trip, byte for byte`);
    }
    // The positive controls: one number written with "+" and with "00", each with its trunk "(0)" after the country code, one identity.
    const same = await replay(FIXTURE.windows.find((w) => w.id === 'same_international')!);
    assert.deepEqual([same.phoneTags.length, new Set(same.phoneTags).size], [2, 1]);
});

test('the recorded port refuses a window the runtime never read, and a span that does not cover its surface', async () => {
    const ner = recordedNer(FIXTURE.windows);
    await assert.rejects(ner.detect(['A window no one recorded.'], new AbortController().signal), /no recorded answer/);
    assert.throws(() => recordedNer([{ text: 'Call 555 0100.', spans: [[5, 13, 'phone', 0.99, '555 0101']] }]), /does not cover/);
});

test('@lesson an IPv4 address before "::" and a valid IPv6 address, on the recorded text and the real model\'s spans, are two identities, each given back as written', async () => {
    // The model read "192.0.2.1" inside "192.0.2.1::1" and the address "c000:201::1": read as an IPv6 address, "192.0.2.1::1" would take
    // the second's canonical, and the round trip would give "192.0.2.1::1" back for "c000:201::1".
    const window = FIXTURE.windows.find((w) => w.id === IP)!;
    const { phoneTags: ipTags, decoded } = await replay(window, 'IDENTIFIER');
    assert.equal(ipTags.length, 2, window.text);
    assert.notEqual(ipTags[0], ipTags[1], 'two identities');
    assert.equal(decoded, window.text, 'the round trip, byte for byte');
});
