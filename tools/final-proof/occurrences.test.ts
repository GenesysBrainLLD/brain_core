// The final proof's inventory of the values of its sources and their states in the core (occurrences.ts), on invented documents, an
// invented truth and an invented `core.passages`: each document matched by the core's id its pages' replies named, or the run refused;
// each family read by its own reader, in several writings and scripts, and what each leaves out counted by its reason; each value's state
// read at its own place by aligning the page with its passages' masked text -- red wherever a count would credit or blame a value for a
// writing that stands elsewhere, or read a page its passages do not hold.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProject } from '../identity-bench/corpus.ts';
import {
    alignPage, amountsOf, documentsOf, ingestedByOrder, ingestedOf, missedWritings, numbersIn, occurrencesOf, othersOf, repliesReceived, sentDocuments, stateOf, under,
    type Ingested, type Occurrence, type Place, type SentDocument, type StoredPassage, type Value,
} from './occurrences.ts';

const tag = (type: string, n: number) => `[${type}_${n.toString(16).padStart(16, '0')}]`;
const amount = (n: number) => `[AMOUNT_00000000000000aa_${n}]`;

type Kind = 'PERSON' | 'ORGANIZATION' | 'LOCATION';
type Mention = { readonly doc: string; readonly page?: number; readonly writing: string; readonly nth?: number; readonly kind: Kind };

/** A corpus of one project of its own, laid out as its procedure lays one out: each document's pages, and each pass's mentions by writing. */
function corpusOf(t: TestContext, documents: Readonly<Record<string, readonly string[]>>, passes: Readonly<Record<string, readonly Mention[]>>) {
    const dir = mkdtempSync(join(tmpdir(), 'gb-occurrences-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'views', 'TESTP'), { recursive: true });
    writeFileSync(join(dir, 'SPLIT.json'), JSON.stringify({ dev: ['TESTP'] }));
    writeFileSync(join(dir, 'units.json'), JSON.stringify({ G1: { TESTP: {} } }));
    for (const [id, pages] of Object.entries(documents)) {
        const view: string[] = [];
        const map: Array<Record<string, unknown>> = [];
        pages.forEach((text, p) => {
            view.push(`    ${view.length + 1}| === page ${p + 1} ===`);
            map.push({ line: view.length, page: String(p + 1), start: null, end: null });
            let at = 0;
            for (const line of text.split('\n')) {
                view.push(`    ${view.length + 1}| ${line}`);
                map.push({ line: view.length, page: String(p + 1), start: at, end: at + line.length });
                at += line.length + 1;
            }
        });
        writeFileSync(join(dir, 'views', 'TESTP', `${id}.view.txt`), `${view.join('\n')}\n`);
        writeFileSync(join(dir, 'views', 'TESTP', `${id}.map.json`), JSON.stringify(map));
    }
    for (const [pass, mentions] of Object.entries(passes)) {
        mkdirSync(join(dir, 'truth', pass), { recursive: true });
        writeFileSync(join(dir, 'truth', pass, 'TESTP.mentions.jsonl'), mentions.map((m) => {
            const text = documents[m.doc]![(m.page ?? 1) - 1]!;
            let start = -1;
            for (let k = 0; k <= (m.nth ?? 0); k++) start = text.indexOf(m.writing, start + 1);
            assert.ok(start >= 0, `the lesson's mention ${m.writing} stands on its page`);
            return JSON.stringify({ project: 'TESTP', doc: m.doc, page: m.page ?? 1, start, end: start + m.writing.length, entity: m.writing, kind: m.kind, question: false });
        }).join('\n') + '\n');
    }
    return { corpus: dir, projects: [readProject(dir, 'TESTP', 'dev')] };
}

/** A page's masked text as the masker writes it: each writing, at its nth place on the page, in a tag's stead. */
function masked(text: string, tags: ReadonlyArray<readonly [string, string, number?]>): string {
    const places = tags.map(([writing, written, nth]) => {
        let at = -1;
        for (let k = 0; k <= (nth ?? 0); k++) at = text.indexOf(writing, at + 1);
        assert.ok(at >= 0, `the lesson's tagged writing ${writing} stands on its page`);
        return { at, end: at + writing.length, written };
    }).sort((a, b) => b.at - a.at);
    return places.reduce((out, p) => out.slice(0, p.at) + p.written + out.slice(p.end), text);
}

/** Each document of one version, its pages' replies, and its pages' passages, one a page, as a run would store them. */
function stored(documents: Readonly<Record<string, readonly string[]>>): { readonly ingested: Ingested[]; readonly passages: StoredPassage[] } {
    const ingested: Ingested[] = [];
    const passages: StoredPassage[] = [];
    Object.entries(documents).forEach(([id, pages], d) => {
        ingested.push({ document: id, pages: pages.map((_, p) => ({ documentId: `doc_${d + 1}`, version: p + 1 })) });
        pages.forEach((text, p) => { passages.push({ documentId: `doc_${d + 1}`, version: pages.length, ordinal: p + 1, page: p + 1, text }); });
    });
    return { ingested, passages };
}

/** The relay's record of one request the core received and its answer. */
const relayed = (path: string, status: number, response: unknown) => JSON.stringify({ at: 'TEST', method: 'POST', path, status, request: 'TEST', response: JSON.stringify(response), ms: 1 });
const sentPage = (text: string) => ({ text, label: '1', offset: 0 });

// @lesson -- red with a document matched to the core's id by its words, by a guess, or partly (occurrences.ts, documentsOf, ingestedByOrder,
// repliesReceived): a document short of a page's reply, two documents under one id of the core, one document's pages under two, a run's
// record in another order than its documents, or a reply the core refused taken for one, each counted against another document's text.
test('@lesson every document the run sent is matched by its pages\' replies, in the order sent, each once with its pages\' count, its newest version the largest named; else the run is refused', () => {
    const sent: SentDocument[] = [{ id: 'TESTP-d1', pages: [sentPage('a'), sentPage('b'), sentPage('c')] }, { id: 'TESTP-d2', pages: [sentPage('d')] }];
    const memories = '/v1/projects/p/spaces/s/memories';
    const lines = [
        relayed('/v1/projects/p/spaces', 201, { spaceId: 's' }), relayed(memories, 429, { code: 'busy' }),
        relayed(memories, 202, { documentId: 'doc_1', version: 1 }), relayed(`${memories}?wait=false`, 202, { documentId: 'doc_1', version: 3 }),
        relayed(memories, 202, { documentId: 'doc_1', version: 2 }), relayed('/v1/projects/p/search', 200, { data: [] }),
        relayed('/v1/projects/p/erasures', 202, { jobId: 'job_9' }), relayed(memories, 202, { documentId: 'doc_2', version: 1 }),
    ];
    const replies = repliesReceived(lines);
    assert.deepEqual(documentsOf(sent, ingestedByOrder(sent, replies)).map((d) => [d.id, d.documentId, d.version]), [['TESTP-d1', 'doc_1', 3], ['TESTP-d2', 'doc_2', 1]]);
    assert.throws(() => documentsOf(sent, ingestedByOrder(sent, replies.slice(0, 3))), /TESTP-d2: 1 pages sent, 0 replies/u, 'a document short of its reply');
    assert.throws(() => ingestedByOrder(sent, [...replies, { documentId: 'doc_3', version: 1 }]), /5 pages' replies for the 4 pages sent/u, 'a reply of no page sent');
    assert.throws(() => documentsOf(sent, ingestedByOrder(sent, replies.map((r, i) => (i === 1 ? { ...r, documentId: 'doc_9' } : r)))), /TESTP-d1: its pages' replies name 2 documents/u);
    assert.throws(() => documentsOf(sent, ingestedByOrder(sent, replies.map((r) => ({ ...r, documentId: 'doc_1' })))), /TESTP-d2: the core's doc_1 is TESTP-d1's too/u);
    assert.throws(() => documentsOf(sent, ingestedByOrder(sent, replies.map((r) => ({ ...r, version: 0 })))), /TESTP-d1: no page's reply names a version/u);
    const recorded = ingestedOf(`${JSON.stringify({ document: 'TESTP-d2', pages: [replies[3]] })}\n${JSON.stringify({ document: 'TESTP-d1', pages: replies.slice(0, 3) })}\n`);
    assert.throws(() => documentsOf(sent, recorded), /document 1 sent is TESTP-d1, ingested TESTP-d2/u, 'a record in another order');
    assert.throws(() => documentsOf(sent, recorded.slice(1)), /2 documents sent, 1 ingested/u);
    for (const line of [{ pages: [] }, { document: 'TESTP-d1', pages: {} }, { document: 'TESTP-d1', pages: [{ documentId: 'doc_1' }] }, { document: 'TESTP-d1', pages: [{ version: 1 }] }]) {
        assert.throws(() => ingestedOf(`${JSON.stringify(line)}\n`), /no document's ingest/u, JSON.stringify(line));
    }
    assert.throws(() => repliesReceived([relayed(memories, 202, { jobId: 'job_1' })]), /names no document of the core/u, 'a reply of no document');
});

// @lesson -- red with a mention counted twice where both passes mark it, with the second pass's mentions dropped, or with a mention set on
// the page it starts on at the corpus's offsets past a cut (occurrences.ts, sentDocuments, namesOf): a name counted twice, one never
// counted, or a name read at a place that holds another; red with a mention across the cut read as a value of either page.
test('@lesson the truth\'s names, each place once: the first pass\'s, the second\'s where the first marks none over it, on the page as sent past a cut; a mention across a cut left out by its reason', (t) => {
    const lines = Array.from({ length: 19 }, () => 'TEST '.repeat(200));
    // The client's bound falls on the line's end inside the first name: the last one before 20,000 units.
    const long = `${lines.join('\n')}\n${'x'.repeat(975)} Vesna\nTorrick and Halvercombe Lettings Mill ${'w '.repeat(5000)}`;
    const documents = { 'TESTP-d1': [long], 'TESTP-d2': ['Wendeline Okkerby met the Halvercombe Lettings board.'] };
    const { corpus, projects } = corpusOf(t, documents, {
        A: [{ doc: 'TESTP-d1', writing: 'Vesna\nTorrick', kind: 'PERSON' }, { doc: 'TESTP-d1', writing: 'Halvercombe Lettings', kind: 'ORGANIZATION' },
            { doc: 'TESTP-d2', writing: 'Wendeline Okkerby', kind: 'PERSON' }],
        B: [{ doc: 'TESTP-d2', writing: 'Wendeline', kind: 'PERSON' }, { doc: 'TESTP-d2', writing: 'Halvercombe Lettings board', kind: 'ORGANIZATION' },
            { doc: 'TESTP-d1', writing: 'Mill', kind: 'LOCATION' }],
    });
    const sent = sentDocuments(projects);
    assert.deepEqual(sent[0]!.pages.map((p) => [p.offset, p.text.length]), [[0, 20_000], [20_001, long.length - 20_001]], 'the second page starts past the line\'s end the cut drops');
    const pages = sent.map((d) => d.pages.map((p) => p.text));
    const { ingested, passages } = stored(Object.fromEntries(sent.map((d, i) => [d.id, pages[i]!])));
    const result = occurrencesOf({ corpus, projects, ingested, passages });
    assert.deepEqual(result.values.filter((v) => v.family !== 'AMOUNT').map((v) => [v.document, v.page, v.family, v.writing, v.reader]), [
        ['TESTP-d1', 2, 'ORGANIZATION', 'Halvercombe Lettings', 'the truth\'s pass A'], ['TESTP-d1', 2, 'LOCATION', 'Mill', 'the truth\'s pass B'],
        ['TESTP-d2', 1, 'PERSON', 'Wendeline Okkerby', 'the truth\'s pass A'], ['TESTP-d2', 1, 'ORGANIZATION', 'Halvercombe Lettings board', 'the truth\'s pass B'],
    ]);
    assert.deepEqual(result.leftOut['PERSON: a mention across a page\'s cut'], { masked: 0, in_clear: 1, in_part: 0, undetermined: 0 });
});

// @lesson -- red with a value's state read from its writing anywhere on its page (occurrences.ts, stateOf at the value's own place): a
// name in clear counted masked because its first word stands under a tag elsewhere, or a plain word that a tag stands for counted as a
// value; red with a name of which a word stays in clear, or an amount of which a digit does, counted masked ("7," left of "7,215.40").
test('@lesson a value\'s state is read at its own place: a writing that is a name in one place and a plain word in another is counted where it stands; one cut by the masking counted in part', (t) => {
    const page = 'Grant Ellery signed the deed. The Grant of the land, 7,215.40 and USD 1,200, went from Bank of Ellmere to Halvercombe Lettings and Okkerby Farms.';
    const { corpus, projects } = corpusOf(t, { 'TESTP-d1': [page] }, {
        A: [{ doc: 'TESTP-d1', writing: 'Grant Ellery', kind: 'PERSON' }, { doc: 'TESTP-d1', writing: 'Bank of Ellmere', kind: 'ORGANIZATION' },
            { doc: 'TESTP-d1', writing: 'Halvercombe Lettings', kind: 'ORGANIZATION' }, { doc: 'TESTP-d1', writing: 'Okkerby Farms', kind: 'ORGANIZATION' }],
    });
    const text = masked(page, [['Grant', tag('PERSON', 1), 1], ['215.40', amount(1)], ['1,200', amount(2)], ['Ellmere', tag('LOCATION', 2)], ['Okkerby Farms', tag('ORGANIZATION', 3)]]);
    const result = occurrencesOf({ corpus, projects, ...stored({ 'TESTP-d1': [text] }) });
    assert.deepEqual(result.values.map((v) => [v.writing, v.state]), [
        ['Grant Ellery', 'in_clear'], ['Bank of Ellmere', 'in_part'], ['Halvercombe Lettings', 'in_clear'], ['Okkerby Farms', 'masked'],
        ['7,215.40', 'in_part'], ['USD 1,200', 'masked'],
    ], 'the second "Grant", a plain word, no value; an amount read by its digits, its code in clear');
    assert.deepEqual(result.inClear, [{ family: 'PERSON', writing: 'Grant Ellery', places: 1 }, { family: 'ORGANIZATION', writing: 'Halvercombe Lettings', places: 1 }]);
});

// @lesson -- red with the page and its passages read character by character, or with a passage's end read as a space (occurrences.ts,
// stretchesOf, alignPage): every page whose lines the cut trimmed or joined, whose long line it cut before a tag with no space, whose
// literal tag form the masker escaped or whose long value it redacted, refused, or a name there read where it does not stand.
test('@lesson a page and its passages are aligned whatever the passages\' cut made of the page\'s white space, its escape and its redactions', () => {
    const literal = tag('PERSON', 15);
    const long = 'q'.repeat(1_500);
    const page = `  Ledger of\u00a0Okkerby Farms  \r\n\r\n\t\n  paid Wendeline Okkerby\tthe deposit of£1,200 by note ${literal} (kept)\r\nnote: ${long} ends`;
    const passages = ['Ledger of\u00a0[ORGANIZATION_0000000000000001]', `paid [PERSON_0000000000000002] [PERSON_0000000000000003]\tthe deposit of`, `${amount(1)} by note ⟦${literal.slice(1)} (kept)`, 'note: [REDACTED] ends'];
    const cover = alignPage(page, passages);
    const at = (writing: string): Place => ({ start: page.indexOf(writing), end: page.indexOf(writing) + writing.length });
    assert.equal(stateOf(cover, page, at('Okkerby Farms'), 'ORGANIZATION'), 'masked');
    assert.equal(stateOf(cover, page, at('Wendeline Okkerby'), 'PERSON'), 'masked');
    assert.equal(stateOf(cover, page, at('£1,200'), 'AMOUNT'), 'masked');
    assert.equal(stateOf(cover, page, at(literal), 'PERSON'), 'in_clear', 'a literal tag form is the page\'s text, escaped by the masker');
    assert.equal(stateOf(cover, page, at(long), 'PERSON'), 'masked', 'a redaction stands for its value');
    assert.equal(stateOf(cover, page, at('Ledger'), 'ORGANIZATION'), 'in_clear');
});

// @lesson -- red with a stretch in clear placed where no character stands between it and the one before for the tags between them, where
// no space stands that the passage writes, or at the first place it stands alone (occurrences.ts, pageOf's endOf and holds, alignPage): a
// tag that stands for nothing, a word in clear read inside a word, and a name the text leaves open called masked, in part or in clear.
test('@lesson each character is read in clear, a tag\'s, or either, by every alignment the text allows: a value of a character of either, its state not fixed by the others, undetermined', () => {
    const states = (page: string, passages: readonly string[], values: ReadonlyArray<readonly [string, number?]>) => {
        const cover = alignPage(page, passages);
        return values.map(([writing, nth]) => {
            let at = -1;
            for (let k = 0; k <= (nth ?? 0); k++) at = page.indexOf(writing, at + 1);
            return stateOf(cover, page, { start: at, end: at + writing.length }, 'ORGANIZATION');
        });
    };
    // A tag stands for one character at least: the clear "Ula" is the second, the first the tag's.
    assert.deepEqual(states('met Ula Ula Ray', [`met ${tag('PERSON', 1)} Ula ${tag('PERSON', 2)}`], [['Ula', 0], ['Ula Ray', 0], ['Ula', 1], ['Ray']]), ['masked', 'in_part', 'in_clear', 'masked']);
    // A space the passage writes before a word stands on the page: "Lee" in clear is the one after the space.
    assert.deepEqual(states('paid AnnaLee Lee Bo', [`paid ${tag('PERSON', 1)} Lee ${tag('PERSON', 2)}`], [['AnnaLee'], ['Lee', 1]]), ['masked', 'in_clear']);
    // And after it: "Lee" in clear is the one a space follows.
    assert.deepEqual(states('Bo LeeAnna Lee Ray', [`${tag('PERSON', 1)} Lee ${tag('PERSON', 2)}`], [['LeeAnna'], ['Ray']]), ['masked', 'masked']);
    // Three places for one "and" in clear: the middle one is a third alignment, which sets "Birch and Cole" in part; a word in clear and
    // one a tag's in every alignment set "the Alder and Birch" in part, whichever "and" is in clear.
    assert.deepEqual(states('paid the Alder and Birch and Cole and Fenwick Office in full.', [`paid the ${tag('ORGANIZATION', 1)} and ${tag('ORGANIZATION', 2)} in full.`],
        [['Alder and Birch'], ['Birch and Cole'], ['Cole'], ['Fenwick Office'], ['paid the'], ['the Alder and Birch']]), ['undetermined', 'undetermined', 'masked', 'masked', 'in_clear', 'in_part']);
    // A stretch's first word where the rest of it does not stand, between its two places: under a tag in both.
    assert.deepEqual(states('paid Ann and the Bo and Cy and the Di in full', [`paid ${tag('PERSON', 1)} and the ${tag('PERSON', 2)} in full`], [['Bo and Cy']]), ['masked']);
    // The last stretch ends where the page does, and the first stands where it starts: "Holt" in clear is the first one alone.
    assert.deepEqual(states('Holt paid Holt Trust in full', [`Holt ${tag('PERSON', 1)} in full`], [['Holt Trust']]), ['masked']);
    // Its "and" in clear inside the name wherever it stands, and a word of it under a tag in every alignment: in part.
    assert.deepEqual(states('paid Alder and Birch Board in full', [`paid ${tag('ORGANIZATION', 1)} and Birch Board in full`], [['Alder and Birch Board']]), ['in_part']);
});

// @lesson -- red with a page its passages do not hold counted, or a passage of an older version or of a page not sent taken (occurrences.ts,
// occurrencesOf, alignPage): a recount on a database that does not hold the run's text, whose counts stand on nothing.
test('@lesson a page whose passages stand on it in no way is refused by its document and page; so is a passage of another version than the newest, or of a page the run did not send', (t) => {
    const page = 'Wendeline Okkerby paid Halvercombe Lettings.';
    const { corpus, projects } = corpusOf(t, { 'TESTP-d1': [page] }, { A: [{ doc: 'TESTP-d1', writing: 'Wendeline Okkerby', kind: 'PERSON' }] });
    const { ingested, passages } = stored({ 'TESTP-d1': [masked(page, [['Wendeline Okkerby', tag('PERSON', 1)]])] });
    assert.equal(occurrencesOf({ corpus, projects, ingested, passages }).values[0]!.state, 'masked');
    assert.throws(() => occurrencesOf({ corpus, projects, ingested, passages: [{ ...passages[0]!, text: passages[0]!.text.replace('paid', 'owed') }] }),
        /TESTP-d1, page 1: its passages stand on it in no way/u);
    assert.throws(() => occurrencesOf({ corpus, projects, ingested, passages: [] }), /TESTP-d1, page 1: its passages stand on it in no way/u, 'no passage of a page of text');
    assert.throws(() => occurrencesOf({ corpus, projects, ingested, passages: [{ ...passages[0]!, text: 'paid Halvercombe Lettings.' }] }), /stand on it in no way/u, 'the page\'s first words in none');
    assert.throws(() => occurrencesOf({ corpus, projects, ingested, passages: [{ ...passages[0]!, text: 'Wendeline Okkerby paid' }] }), /stand on it in no way/u, 'its last words in none');
    assert.throws(() => occurrencesOf({ corpus, projects, ingested, passages: [{ ...passages[0]!, text: passages[0]!.text.replace('paid', 'pa id') }] }), /stand on it in no way/u, 'a space the page has not');
    const two = [{ ...passages[0]!, ordinal: 2, text: 'Halvercombe Lettings.' }, { ...passages[0]!, ordinal: 1, text: `${tag('PERSON', 1)} paid` }];
    assert.equal(occurrencesOf({ corpus, projects, ingested, passages: two }).values[0]!.state, 'masked', 'a page\'s passages read in their order, whatever order the rows come in');
    assert.throws(() => occurrencesOf({ corpus, projects, ingested: [{ document: 'TESTP-d1', pages: [{ documentId: 'doc_1', version: 2 }] }], passages }),
        /TESTP-d1: the database holds a passage of another version than its newest, 2/u);
    assert.throws(() => occurrencesOf({ corpus, projects, ingested, passages: [...passages, { ...passages[0]!, ordinal: 2, page: 2 }] }), /a passage of a page the run did not send/u);
});

// @lesson -- red with a number cut at a group of its thousands, at its decimals, or at a digit of another script (occurrences.ts,
// numbersIn): "7,215.40" read as "7" and "215.40", a sum in Arabic or Devanagari digits read as several, a sum's decimals read as a
// group, or "12,34,567.89" read as more than one number.
test('@lesson a number is read whole: its thousands grouped by any one mark, in threes or as lakhs, its decimals after another mark, in any script\'s digits', () => {
    const read = (text: string) => numbersIn(text).map((n) => [text.slice(n.start, n.end), n.grouped, n.decimals]);
    assert.deepEqual(read('7,215.40 7.215,40 7\u00a0215,40 7’215.40'), [['7,215.40', true, 2], ['7.215,40', true, 2], ['7\u00a0215,40', true, 2], ['7’215.40', true, 2]]);
    assert.deepEqual(read('٣٬٨٠٢٫١٧ १२,३४,५६७.८९ １，２３４'),
        [['٣٬٨٠٢٫١٧', true, 2], ['१२,३४,५६७.८९', true, 2], ['１，２３４', true, 0]]);
    assert.deepEqual(read('1,234.567 123,45,678 item 1. Next'), [['1,234.567', true, 3], ['123,45', false, 2], ['678', false, 0], ['1', false, 0]]);
    assert.deepEqual(read('12,34 1,234,56 3,412.8 1234.567 1.234 3,000'), [['12,34', false, 2], ['1,234', true, 0], ['56', false, 0], ['3,412.8', true, 1], ['1234.567', false, 3], ['1.234', true, 0], ['3,000', true, 0]]);
});

// @lesson -- red with a sum beside its currency left out, or a number taken across a line's end, a span's hyphen or a word of capitals that
// is no currency's code (occurrences.ts, besideCurrency): a fee in clear counted nowhere, or a heading's years taken for sums.
test('@lesson a sum is a number beside its currency\'s sign or ISO code on its line, either side, one space between at most, its minus and a magnitude written onto it taken', () => {
    const taken = (text: string) => amountsOf(text, []).values.map((v) => [text.slice(v.start, v.end), v.reader]);
    assert.deepEqual(taken('fees: -£2.5m, £-38, 1 200,50 EUR, USD 7, ₹१२३, 5¢, ¥ 3 and 10-25 € a span'),
        [['-£2.5m', 'beside a currency'], ['£-38', 'beside a currency'], ['1 200,50 EUR', 'beside a currency, grouped to a minor unit'], ['USD 7', 'beside a currency'],
            ['₹१२३', 'beside a currency'], ['5¢', 'beside a currency'], ['¥ 3', 'beside a currency'], ['25 €', 'beside a currency']]);
    assert.deepEqual(taken('2022 | 2021\n£ | £\nunits XUSD 40, 45 USDA, ABC 50, a £  60 gap, A4 £'), [], 'none across a line, by a word, past two spaces, or joined to a letter');
});

// @lesson -- red with a sum grouped to its currency's minor unit left out where no currency stands beside it, or a measure of one decimal
// or a count of thousands taken for a sum (occurrences.ts, MINOR_UNITS): a ledger's amounts in clear counted nowhere, or "3,412.8 mt" a sum.
test('@lesson a number grouped by thousands to two or three decimals, a currency\'s minor unit, is a sum with no currency beside it; one of one decimal or none is not', () => {
    const left = (text: string) => amountsOf(text, []);
    const text = 'Pump repair            7,215.40\nfine 1.234,567 paid\nquota 3,412.8 mt, 3,000 staff, rate 412.75';
    const read = left(text);
    assert.deepEqual(read.values.map((v) => [text.slice(v.start, v.end), v.reader]), [['7,215.40', 'grouped to a minor unit'], ['1.234,567', 'grouped to a minor unit']]);
    assert.deepEqual(read.left.map((l) => [text.slice(l.start, l.end), l.reason]), [['3,412.8', 'of no currency'], ['3,000', 'of no currency'], ['412.75', 'of no currency']], 'one decimal, none, or no group');
});

/** The numbers the amounts' reader takes under a money column, as written. */
const inMoneyColumns = (text: string) => amountsOf(text, []).values.filter((v) => v.reader.includes('in a money column')).map((v) => text.slice(v.start, v.end));

// @lesson -- red with a money column told by a currency alone (occurrences.ts, namesMoney): a wage bare under "Price" or after "Wage:"
// counted nowhere; red with a column or a key of no money, a cell of words or of another code taken (numberAlone).
test('@lesson a number alone under a column whose header names money -- a currency\'s sign or code, or a label the masking\'s vocabulary reads as money\'s -- is a sum: a value after its key, a cell under its table\'s header', () => {
    assert.deepEqual(inMoneyColumns('Rent band (£): 61250\nBetrag (EUR)： (1.200,50)\nWage: 52917\nGrade: 4200\nNote (£): paid 300 late\nFee (£): about 300\nCurrency (£): none\nTotal £: 12 345'),
        ['61250', '(1.200,50)', '52917', '12 345']);
    assert.deepEqual(inMoneyColumns('Item | Price | Count\nPen | 1200 | 4\nCap | 300 each | 7\nNib | XYZ 90 | 2'), ['1200'], 'a money word\'s column; a cell of words or of no code');
    assert.deepEqual(inMoneyColumns('| Item | Cost (€) |\n|---|---:|\n| Pen | 1200 |\n\nName\tFee GBP\nAnn\t8800'), ['1200', '8800'], 'a Markdown table under its rule, a sheet of tabs');
});

// @lesson -- red with a fixed width's columns unread, a row read only where it holds as many cells as its header or from one end alone
// (occurrences.ts, cellsOf, under): a wage whose row's blank cells its gaps dropped, or an amount under a header a page's mark widens,
// counted nowhere; red with digits written onto letters taken for a number (numberAlone): "317TH" a sum.
test('@lesson a fixed width\'s cells stand apart by gaps; a row of fewer cells than its header stands under it from its first cells or from its last; a number onto letters with no currency before it is no number alone', () => {
    const form = ['Grade            Wage Per Annum            Grade            Wage', '4. Band/Level', 'QB7            52917            QB7            53104     ', '0            RX            48261'];
    assert.deepEqual(inMoneyColumns(form.join('\n')), ['52917', '53104', '0', '48261'], 'a row of as many cells, its line\'s end blank; one of fewer, its first columns blank');
    const register = ['Ref            Payee            Amount            Note            Page 1 of 4', '3017            ROWAN TRADING            86.40            hedge'];
    assert.deepEqual(inMoneyColumns(register.join('\n')), ['86.40'], 'a row of fewer cells under a header a page\'s mark widens: from its first');
    assert.deepEqual(inMoneyColumns('Fee            Court\n317TH            Rowan\n£2.5m            Rowan'), ['£2.5m'], 'an ordinal no number; a magnitude after a currency');
});

// @lesson -- red with a header read off one line, a row of more cells read from its first, a period's line read as a row, a wrapped cell's
// words or a rule taken for the next table's header, or a line of no cells ending a table (occurrences.ts, moneyCells, under): a ledger's
// amounts under "Amount" on its header's second line, past a wrapped name, counted nowhere, or a statement's years and notes taken for sums.
test('@lesson a header runs over its lines above its rows, a line of numbers right above one as wide a period\'s; a row of more cells holds its labels first; a line of no cells is passed over; past the rows a line of words is a wrapped cell\'s where the next row is wider, else the next table\'s header', () => {
    const ledger = [
        'Voucher         Voucher        State            Payee',
        'Payee Name            Purpose            Amount',
        'Number      Date            Code',
        'MERIDIAN TOWNSHIP Vouchers',
        '61027          04/11/25    Cleared            HOLLOWAY P       PIERCE HOLLOWAY            hedge trimming April            86.40',
        'LANDSCAPES            Spring',
        '61028          04/11/25    Open            QUARROW MI    QUARROW MILLS            grit for the lanes            312.75',
        '----------            --------',
        'Total            399.15',
        'STAFF',
        'Name            Age',
        'Ann Rowe            34',
    ];
    assert.deepEqual(inMoneyColumns(ledger.join('\n')), ['86.40', '312.75', '399.15']);
    const statement = ['Total | Total', '2031 | 2030', '£ | £', 'Grants paid | 7 | 418,263 | 397,104', 'OUTGOINGS', 'Fees | 52,118 | 49,870', '2031 | 2030', '£ | £', 'Rent | 12,400 | 11,950'];
    assert.deepEqual(inMoneyColumns(statement.join('\n')), ['418,263', '397,104', '52,118', '49,870', '12,400', '11,950'], 'its years the header\'s, past rows too; its note a label\'s');
    assert.deepEqual(inMoneyColumns('Item | Cost (£)\nPen | 5\nTotal | 5\nName | Age\nAnn | 34'), ['5'], 'a row right above a line of words as wide is read as a period\'s');
    const clauses = ['the  amount  owed  to  the  seller  by  the  buyer', 'in full.', '7.      PAYMENT', '7.1     The  buyer  shall  pay  within  ten  days'];
    assert.deepEqual(inMoneyColumns(clauses.join('\n')), [], 'a justified paragraph\'s words no header past its last line: a clause\'s number no sum');
});

// @lesson -- red with a reference's column ("Invoice number") taken for a money column, a code's padded number, or a sign inside a scan's
// token taken for a currency (occurrences.ts, namesMoney, numberAlone, holdsCurrency): an invoice's number or a checkbox read as a sum.
test('@lesson a header\'s cell names money where a currency\'s sign or code stands apart in it, or where the masking\'s vocabulary reads it as money\'s label; a number a zero opens is a code', () => {
    assert.deepEqual(inMoneyColumns('Ref | Wage | Invoice number\n12 | 52917 | 38261'), ['52917'], 'an invoice\'s number');
    assert.deepEqual(inMoneyColumns('Ref | Fee\nA | 0412\nB | 75'), ['75'], 'a code\'s padded number');
    assert.deepEqual(inMoneyColumns('Ref | Qr4£vbn | Cost £\n0 | 4 | 5'), ['5'], 'a sign a scan\'s token holds on both sides');
});

// @lesson -- red with a cell placed under any of its header's cells, or under none where the row is short (occurrences.ts, under).
test('@lesson a row\'s cell stands under its header\'s line by order: the same place; past a row\'s labels; one of a short row\'s two ends', () => {
    assert.deepEqual([0, 1, 2].map((k) => under(k, 3, 3)), [[0], [1], [2]]);
    assert.deepEqual([0, 1, 2, 3].map((k) => under(k, 4, 2)), [[], [], [0], [1]]);
    assert.deepEqual([0, 1, 2].map((k) => under(k, 3, 5)), [[0, 2], [1, 3], [2, 4]]);
});

// @lesson -- red with a writing the masking missed taken by its full writing alone, or a masked or undetermined value's taken (occurrences.ts,
// missedWritings): an amount in clear found by its number at the provider counted as a word the masking masks.
test('@lesson the writings of the values the masking missed: each in clear or in part, an amount\'s number too; none of a value masked or undetermined', () => {
    const value = (family: Value['family'], writing: string, state: Occurrence['state']): Occurrence => ({ family, writing, state, document: 'TESTP-d1', page: 1, start: 0, end: writing.length, reader: 'TEST' });
    const values = [value('AMOUNT', '£52,917', 'in_clear'), value('AMOUNT', '(1,204.50)', 'in_part'), value('PERSON', 'Vesna Torrick', 'in_clear'), value('AMOUNT', '£7,310', 'masked'),
        value('PERSON', 'Halvor Lindqvist', 'undetermined')];
    assert.deepEqual([...missedWritings(values)].sort(), ['(1,204.50)', '1,204.50', '52,917', 'Vesna Torrick', '£52,917'].sort());
});

// @lesson -- red with a number the readers saw left uncounted or counted under another reason (occurrences.ts, amountsOf): what the inventory
// leaves out unpublished, a name's digits or a date's read as sums of no currency, a scan's "h1" read as a number.
test('@lesson every number the amounts\' reader leaves out is counted by its reason: inside another value, joined to a letter, a date or a time, a page\'s number, fewer than three characters, of no currency', () => {
    const text = '17\nRoute 66 Holdings paid on 29.10.2025 at 14:30, file A4 h1, item 7 of 52817\n12';
    const others = [{ start: text.indexOf('Route 66 Holdings'), end: text.indexOf('Route 66 Holdings') + 'Route 66 Holdings'.length }];
    assert.deepEqual(amountsOf(text, others).left.map((l) => [text.slice(l.start, l.end), l.reason]), [
        ['17', 'a page\'s number'], ['66', 'a number inside another value'], ['29.10', 'a date or a time'], ['2025', 'a date or a time'], ['14', 'a date or a time'],
        ['30', 'a date or a time'], ['4', 'digits joined to a letter'], ['1', 'digits joined to a letter'], ['7', 'fewer than three characters'],
        ['52817', 'of no currency'], ['12', 'a page\'s number'],
    ]);
    assert.deepEqual(amountsOf('Ledger 4 of 9\nTEST', []).left.map((l) => l.reason), ['fewer than three characters', 'fewer than three characters'], 'a first line not a number alone');
});

// @lesson -- red with an e-mail, a phone, a card or an IBAN read by any form but its own, a checksum's failure taken, a short run taken for a
// phone, or a span of the masking's rules taken twice or inside an e-mail (occurrences.ts, othersOf): a value in clear counted nowhere,
// or a number counted as a card or an identifier it is not.
test('@lesson the other families: an e-mail, an international phone, a card and an IBAN by their forms and checksums, a failed checksum left out; a domain and the other identifiers by the masking\'s own rules', () => {
    const text = [
        'Write to v.torrick@okkerby-farms.example or весна@пример.xn--p1ai today.',
        'Call +44 (0)20 7946 0958, +1-555-123-4567 or +33.1.23.45.67.89, never +12 345.',
        'Not user@localhost, x@y.z or +1234567890123456.',
        'Card 4111 1111 1111 1111 or 4111-1111-1111-1112; 378282246310005; ٤١١١ ١١١١ ١١١١ ١١١١; not 1234 5678 9012.',
        'IBAN GB82 WEST 1234 5698 7654 32 Sort; DE89370400440532013000; BE68 5390 0754 7034 PAID; GB82 WEST 1234 5698 7654 33; not AB12 CDEF GHIJ.',
        'Sort code: 20-32-06', 'Visit okkerby-farms.co.uk now.',
    ].join('\n');
    const read = othersOf(text);
    assert.deepEqual(read.values.map((v) => [v.family, text.slice(v.start, v.end), v.reader]), [
        ['EMAIL', 'v.torrick@okkerby-farms.example', 'an e-mail\'s form'], ['EMAIL', 'весна@пример.xn--p1ai', 'an e-mail\'s form'],
        ['PHONE', '+44 (0)20 7946 0958', 'an international phone\'s form'], ['PHONE', '+1-555-123-4567', 'an international phone\'s form'],
        ['PHONE', '+33.1.23.45.67.89', 'an international phone\'s form'], ['CARD', '4111 1111 1111 1111', 'a card\'s checksum'], ['CARD', '378282246310005', 'a card\'s checksum'],
        ['CARD', '٤١١١ ١١١١ ١١١١ ١١١١', 'a card\'s checksum'],
        ['IDENTIFIER', 'GB82 WEST 1234 5698 7654 32', 'an IBAN\'s checksum'], ['IDENTIFIER', 'DE89370400440532013000', 'an IBAN\'s checksum'],
        ['IDENTIFIER', 'BE68 5390 0754 7034', 'an IBAN\'s checksum'],
        ['IDENTIFIER', '20-32-06', 'the masking\'s rule (sortcode)'], ['DOMAIN', 'okkerby-farms.co.uk', 'the masking\'s rule (domain)'],
    ]);
    assert.deepEqual(read.left.map((l) => [l.family, text.slice(l.start, l.end), l.reason]), [
        ['CARD', '1234567890123456', 'a card\'s digits failing its checksum'], ['CARD', '4111-1111-1111-1112', 'a card\'s digits failing its checksum'], ['IDENTIFIER', 'GB82 WEST 1234 5698 7654 33', 'an IBAN\'s form failing its checksum'],
    ]);
});

// @lesson -- red with a value counted under another family, document or state, a reason's count lost, or the writings in clear out of their
// order (occurrences.ts, occurrencesOf): the report's tables wrong where the values are right.
test('@lesson the count: every value by family and by document in its state, what was left out by family and reason in its state, the writings in clear the most first', (t) => {
    const pages = { 'TESTP-d1': ['Vesna Torrick paid £900 to Okkerby Farms; kept 12.'], 'TESTP-d2': ['Okkerby Farms wrote to v.torrick@okkerby-farms.example of Okkerby Farms.'] };
    const { corpus, projects } = corpusOf(t, pages, {
        A: [{ doc: 'TESTP-d1', writing: 'Vesna Torrick', kind: 'PERSON' }, { doc: 'TESTP-d1', writing: 'Okkerby Farms', kind: 'ORGANIZATION' },
            ...[0, 1].map((nth): Mention => ({ doc: 'TESTP-d2', writing: 'Okkerby Farms', nth, kind: 'ORGANIZATION' }))],
    });
    const result = occurrencesOf({ corpus, projects, ...stored({
        'TESTP-d1': [masked(pages['TESTP-d1'][0]!, [['Okkerby Farms', tag('ORGANIZATION', 1)], ['£900', amount(1)]])],
        'TESTP-d2': [masked(pages['TESTP-d2'][0]!, [['v.torrick@okkerby-farms.example', tag('EMAIL', 2)]])],
    }) });
    const none = { masked: 0, in_clear: 0, in_part: 0, undetermined: 0 };
    assert.deepEqual(result.documents, [{ document: 'TESTP-d1', documentId: 'doc_1', version: 1, pages: 1 }, { document: 'TESTP-d2', documentId: 'doc_2', version: 1, pages: 1 }]);
    assert.deepEqual(result.byFamily.ORGANIZATION, { ...none, masked: 1, in_clear: 2 });
    assert.deepEqual(result.byFamily.AMOUNT, { ...none, masked: 1 });
    assert.deepEqual(result.byDocument['TESTP-d2'], { ORGANIZATION: { ...none, in_clear: 2 }, EMAIL: { ...none, masked: 1 } });
    assert.deepEqual(result.leftOut, { 'AMOUNT: fewer than three characters': { ...none, in_clear: 1 } });
    assert.deepEqual(result.inClear, [{ family: 'ORGANIZATION', writing: 'Okkerby Farms', places: 2 }, { family: 'PERSON', writing: 'Vesna Torrick', places: 1 }]);
});
