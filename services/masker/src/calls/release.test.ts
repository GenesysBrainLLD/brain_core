// The release's own rules (release.ts): which tags a request's marked names tie to and are shown in place of, the prompt that shows them,
// and one release a request. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENVELOPE_SKEW_SECONDS } from '../../../../packages/seal/src/index.ts';
import { ReleaseLedger, admitted, shownPrompt } from './release.ts';

const ORG = '[ORGANIZATION_0123456789abcdef]';
const PERSON = '[PERSON_fedcba9876543210]';
/** A tie as an admission takes it: the tag a name marked first shows. */
const TIED = [{ tag: ORG, type: 'ORGANIZATION', mark: 0 }] as const;

test('@lesson a marked name ties to a tag by its canonical alone, under a type the tag stands as in the request\'s texts, its family let out and its tag in the prompt; the prompt shows it as the asker wrote it; one release a request', () => {
    const forms = [{ id: '0123456789abcdef', form: 'Glenmarrow Freight Ltd' }, { id: 'fedcba9876543210', form: 'Elspeth Varrow' }];
    const texts = [`${ORG} hired ${PERSON}.`];
    const prompt = `[1] ${ORG} hired ${PERSON}.`;
    assert.deepEqual(admitted(['glenmarrow freight LTD', 'Varrow, Elspeth', 'Nobody', 'ELSPETH VARROW'], forms, texts, prompt, ['PERSON', 'ORGANIZATION']), {
        shown: [{ tag: ORG, type: 'ORGANIZATION', name: 'glenmarrow freight LTD', mark: 0 }, { tag: PERSON, type: 'PERSON', name: 'Varrow, Elspeth', mark: 1 }], unused: 1,
        marks: [[0], [1, 3]],
    }, 'a second writing of a name ties to its tag beside the first');
    assert.deepEqual(admitted(['Glenmarrow Freight'], forms, texts, prompt, ['PERSON', 'ORGANIZATION']), { shown: [], unused: 1, marks: [] }, 'another canonical: its legal form');
    assert.deepEqual(admitted(['Elspeth Varrow'], forms, texts, prompt, ['ORGANIZATION']), { shown: [], unused: 1, marks: [] }, 'a family not let out');
    assert.deepEqual(admitted(['Elspeth Varrow'], forms, texts, 'no tag', ['PERSON']), { shown: [], unused: 1, marks: [] }, 'a tag the prompt does not show');
    assert.deepEqual(admitted(['Elspeth Varrow'], forms, [`${ORG} only.`], prompt, ['PERSON']), { shown: [], unused: 1, marks: [] }, 'a tag no text of the request stands as');
    const email = '[EMAIL_0123456789abcdef]';
    assert.deepEqual(admitted(['Glenmarrow Freight Ltd'], forms, [`${email} wrote.`], `[1] ${email} wrote.`, ['EMAIL', 'ORGANIZATION']), { shown: [], unused: 1, marks: [] }, 'a tag of no name\'s type');
    assert.equal(shownPrompt(prompt, [{ tag: PERSON, type: 'PERSON', name: 'Varrow, Elspeth', mark: 1 }]), `[1] ${ORG} hired Varrow, Elspeth.`);
    // One name of two tags -- two identities the masking kept apart, of one canonical --: both shown in its place, each by that one mark.
    const twin = '[PERSON_0011223344556677]';
    assert.deepEqual(admitted(['Elspeth Varrow'], [...forms, { id: '0011223344556677', form: 'Elspeth Varrow' }], [...texts, `${twin} signed.`], `${prompt} ${twin}`, ['PERSON']), {
        shown: [{ tag: PERSON, type: 'PERSON', name: 'Elspeth Varrow', mark: 0 }, { tag: twin, type: 'PERSON', name: 'Elspeth Varrow', mark: 0 }], unused: 0,
        marks: [[0], [0]],
    }, 'one name, two tags, one mark');
    const ledger = new ReleaseLedger(0);
    const issued = ENVELOPE_SKEW_SECONDS;
    assert.deepEqual([ledger.take('mid-1', issued, 100, 50_000, TIED), ledger.take('mid-1', issued, 100, 60_000, TIED), ledger.take('mid-2', issued, 100, 60_000, TIED)], [true, false, true]);
    assert.equal(ledger.take('mid-1', issued, 200, 101_000, TIED), true, 'past its continuation\'s end, forgotten');
});

// @lesson -- red with a release's parts kept masked read as any (release.ts, admitted's and shownPrompt's `kept`): a tag that stands in a
// thread its reader reads masked alone tied there, or a name shown in its place there, or in another part kept, because it stands elsewhere too.
test('@lesson a release\'s parts kept masked: a tag standing in them alone ties no name; one standing before, between or after them too ties, and is shown there alone, each part as written', () => {
    const forms = [{ id: '0123456789abcdef', form: 'Glenmarrow Freight Ltd' }, { id: 'fedcba9876543210', form: 'Elspeth Varrow' }];
    const texts = [`${ORG} hired ${PERSON}.`];
    const thread = `Turn: ${PERSON} wrote to ${ORG}.`;
    const prompt = `The rules.\n${thread}\nThe question: who is ${ORG}?`;
    const kept = [{ from: prompt.indexOf(thread), to: prompt.indexOf(thread) + thread.length }];
    assert.deepEqual(admitted(['Elspeth Varrow'], forms, texts, prompt, ['PERSON'], kept), { shown: [], unused: 1, marks: [] }, 'a tag the part kept masked alone shows');
    assert.deepEqual(admitted(['Elspeth Varrow'], forms, texts, prompt, ['PERSON']).shown.map((s) => s.tag), [PERSON], 'the control: nothing kept, it ties');
    const before = `${PERSON} first.\n${thread}`;
    assert.deepEqual(admitted(['Elspeth Varrow'], forms, texts, before, ['PERSON'], [{ from: before.indexOf(thread), to: before.length }]).shown.map((s) => s.tag), [PERSON],
        'a tag standing before the part too ties');
    const org = admitted(['Glenmarrow Freight Ltd'], forms, texts, prompt, ['ORGANIZATION'], kept);
    assert.deepEqual(org.shown.map((s) => s.tag), [ORG], 'a tag standing after the part too ties');
    assert.equal(shownPrompt(prompt, org.shown, kept), `The rules.\n${thread}\nThe question: who is Glenmarrow Freight Ltd?`, 'shown outside the part alone, the part as written');
    assert.equal(shownPrompt(`${ORG}: ${thread}`, org.shown, [{ from: ORG.length + 2, to: ORG.length + 2 + thread.length }]), `Glenmarrow Freight Ltd: ${thread}`, 'and before it');
    // Two parts kept, a step its model wrote copying the thread after the question: each as written, the name shown between and after them.
    const copy = `Step 1. The thread says: ${thread}`;
    const two = `${prompt}\n${copy}\nThe end: ${ORG}.`;
    const parts = [kept[0]!, { from: two.indexOf(copy), to: two.indexOf(copy) + copy.length }];
    assert.deepEqual(admitted(['Elspeth Varrow'], forms, texts, two, ['PERSON'], parts).shown, [], 'a tag the parts kept masked alone show ties none');
    assert.equal(shownPrompt(two, org.shown, parts), `The rules.\n${thread}\nThe question: who is Glenmarrow Freight Ltd?\n${copy}\nThe end: Glenmarrow Freight Ltd.`,
        'shown between and after the parts alone, each as written');
    assert.equal(shownPrompt(prompt, org.shown), `The rules.\nTurn: ${PERSON} wrote to Glenmarrow Freight Ltd.\nThe question: who is Glenmarrow Freight Ltd?`, 'the control: nothing kept');
});

// @lesson -- red with a release tying its names again (calls/releaseCall.ts, release), or the book keeping a name: the source's keys
// unwrapped and every canonical prepared twice a request, or a marked name held in clear in the process's memory until the request's end.
test('@lesson the book keeps the tags a request\'s admission tied, by the place of the name each shows and never the name, for its release alone: claimed once, none after, none for a request it did not take', () => {
    const ledger = new ReleaseLedger(0);
    const named = [{ tag: PERSON, type: 'PERSON', name: 'Varrow, Elspeth', mark: 1 }] as const;
    assert.equal(ledger.take('mid-1', ENVELOPE_SKEW_SECONDS, 100, 50_000, named), true);
    const claimed = ledger.claim('mid-1');
    assert.deepEqual([claimed, JSON.stringify(claimed).includes('Varrow')], [[{ tag: PERSON, type: 'PERSON', mark: 1 }], false], 'the tie, no name');
    assert.deepEqual([ledger.claim('mid-1'), ledger.claim('mid-2')], [null, null], 'once; none of a request not taken');
});

// @lesson -- red with a direct answer's part kept past its request (release.ts, ReleaseLedger.part), for a request the book did not take, or for
// another reply key than its continuation's: what a release found of a question handed to a reply that is not its request's, or after its end.
test('@lesson the book keeps what a direct answer\'s release found, sealed, for a request it took and the reply key its continuation names, until the request\'s end: as given while it lasts, none for a request it did not take, none for another continuation of the same id with another reply key, none after its end', () => {
    const ledger = new ReleaseLedger(0);
    assert.equal(ledger.take('mid-1', ENVELOPE_SKEW_SECONDS, 100, 50_000, [{ tag: PERSON, type: 'PERSON', mark: 0 }]), true);
    assert.equal(ledger.part('mid-1', 'rpk-1', 50_000), null, 'none kept yet');
    ledger.keep('mid-1', 'rpk-1', 'gbrel/1.TEST-sealed');
    ledger.keep('mid-2', 'rpk-1', 'gbrel/1.TEST-other');
    assert.deepEqual([ledger.part('mid-1', 'rpk-1', 50_000), ledger.part('mid-1', 'rpk-1', 100_000), ledger.part('mid-2', 'rpk-1', 50_000)],
        ['gbrel/1.TEST-sealed', 'gbrel/1.TEST-sealed', null], 'its own, to its end; none of a request not taken');
    assert.deepEqual([ledger.part('mid-1', 'rpk-2', 50_000), ledger.part('mid-1', undefined, 50_000)], [null, null], 'none for another reply key, nor for none');
    assert.equal(ledger.part('mid-1', 'rpk-1', 100_001), null, 'none after its end');
});

/** An instant that counts each time it is compared: how many requests a lookup of the book reads. */
function counted(ms: number): { readonly at: number; readonly reads: () => number } {
    let reads = 0;
    return { at: { valueOf: () => { reads += 1; return ms; } } as unknown as number, reads: () => reads };
}

// @lesson -- red with the book walked at each lookup (release.ts, ReleaseLedger.held), or an envelope issued before the book's start
// and the skew taken: a lookup reads every request held, or a request a process before this one may have released is released again.
test('@lesson the book takes no request of an envelope issued before its start and the skew; it looks a request up by its id, reading as many requests with a thousand held as with one, and sweeps the ended ones, never read again', () => {
    const started = 1_800_000_000_000;
    const first = started / 1000 + ENVELOPE_SKEW_SECONDS;
    const book = new ReleaseLedger(started);
    assert.deepEqual([book.take('mid-early', first - 1, first + 100, started, TIED), book.take('mid-1', first, first + 100, started, TIED)], [false, true],
        'a second before the start and the skew, held: a process before this one may have admitted its envelope');
    assert.deepEqual([book.held('mid-early', first - 1, started), book.held('mid-1', first, started), book.held('mid-2', first, started)], [true, true, false]);
    const lookup = (ledger: ReleaseLedger, mid: string, ms: number) => { const now = counted(ms); ledger.held(mid, first, now.at); return now.reads(); };
    const [none, one, many] = [new ReleaseLedger(started), new ReleaseLedger(started), new ReleaseLedger(started)];
    one.take('mid-0', first, first + 100, started, TIED);
    for (let i = 0; i < 1_000; i++) many.take(`mid-${i}`, first, first + 100 + i, started, TIED);
    for (const [held, alone] of [['mid-0', 'mid-0'], ['mid-999', 'mid-0'], ['mid-none', 'mid-none']] as const) {
        assert.equal(lookup(many, held, started), lookup(one, alone, started), `${held}: as many requests read`);
    }
    // Past every end: a lookup sweeps them; after it, the book reads as one that never held any.
    const past = (first + 2_000) * 1000;
    lookup(many, 'mid-0', past);
    assert.equal(lookup(many, 'mid-0', past), lookup(none, 'mid-0', past), 'the ended swept, none read again');
    assert.equal(many.take('mid-0', first, first + 3_000, past, TIED), true, 'an ended request forgotten');
});
