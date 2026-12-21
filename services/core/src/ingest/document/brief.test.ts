// Stage 2's generation, the brief (brief.ts), driven by the model double and the masker double (testing/doubles.ts) on an invented
// lease (testing/fixtures.ts): its call, its answer held to its shape, every generated text through the masker as one derived write,
// its period the interval the text states, its handles, its keys and its attribution; and every column it hands the stage held to
// the CHECK it meets (testing/checks.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED, insideAWord, tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { MAX_CONTENT_UNITS, derivedProse } from '../../../../../packages/masker-wire/src/index.ts';
import {
    BRIEF_CALLER, BRIEF_CONTEXT_CHARS, BRIEF_SCHEMA, BRIEF_SOURCE_CHARS, BRIEF_TIMEOUT_MS, MAX_DEFINED_TERMS, MAX_PARTIES, MAX_SECTIONS, generateBrief, type BriefResult,
} from './brief.ts';
import { MASKED_TEXT_RULES, codePoints, handlesOf, textsOf } from './derived.ts';
import { documentsBriefChk, documentsPeriodChk, handlesChk, valueSubjectsOk } from './testing/checks.ts';
import { MASKER_DOUBLE, MODEL_DOUBLE, heldAs, maskerDouble, modelDouble, textsHanded, textsMasked } from './testing/doubles.ts';
import {
    BIRTH, CLEAR_NAME_KEY, CLEAR_PIECE_KEY, DEPOSIT, DOCUMENT_ID, FORMS, GUARANTOR, LANDLORD, LEASE, PAGE_ONE, PAGE_TWO, PROJECT, RENT, SALARY, TENANT, passage,
} from './testing/fixtures.ts';
import { DerivedPastBounds, type DerivedSource, type MaskDerived, type SourcePassage } from './types.ts';

/** The brief the model double writes of the lease: the tenant named in clear in its summary, as the source covers her with a tag. */
const ANSWER = Object.freeze({
    title: 'Lease of the depot',
    kind: 'commercial lease',
    summary: `Ysolde Marrick leases the depot from ${LANDLORD} for a yearly rent of ${RENT}, guaranteed by ${GUARANTOR}.`,
    parties: [{ tag: TENANT, role: 'tenant' }, { tag: LANDLORD, role: 'landlord' }, { tag: GUARANTOR, role: 'guarantor' }],
    defined_terms: [{ term: 'the Tenant', refers_to: TENANT }],
    sections: ['Rent', 'Guarantee'],
    period: { from: '2021-03-01', to: '2022-02-28', label: 'the year ended 28 February 2022' },
    attribution: [{ value: RENT, subjects: [TENANT] }],
});

async function brief(answer: unknown, passages: readonly SourcePassage[] = LEASE, script: Parameters<typeof maskerDouble>[0] = { forms: FORMS }) {
    const model = modelDouble(answer);
    const masker = maskerDouble(script);
    const result = await generateBrief({ model: model.model, maskDerived: masker.maskDerived, sourceWithin: () => true }, { passages, documentId: DOCUMENT_ID, project: PROJECT });
    return { result, model, masker };
}

/** Every string a result hands the stage: its brief's and its period's label. */
const stringsOf = (result: BriefResult): string[] => [...(result.brief === null ? [] : textsOf(result.brief).map((t) => t.text)), ...(result.period === null ? [] : [result.period.label])];

// @lesson -- a name the source covers with a tag, written out whole by the model, is never stored or sent on in a generated text.
// Red with the summary kept as the model wrote it (brief.ts, `summary: masked.summary` as `summary`): the stored brief holds
// "Ysolde Marrick" in clear.
test('every text of the brief goes through derived.mask before it is returned: a name the source covered, written out by the model, is stored as its tag, never as the name', async () => {
    const { result, model, masker } = await brief(ANSWER);
    assert.equal(model.calls.length, 1, MODEL_DOUBLE);
    assert.equal(masker.calls.length, 1, `${MASKER_DOUBLE}: one derived write for the brief`);
    assert.equal(result.brief?.summary, `${TENANT} leases the depot from ${LANDLORD} for a yearly rent of ${RENT}, guaranteed by ${GUARANTOR}.`);
    assert.ok(!JSON.stringify(result).includes('Marrick') && !JSON.stringify(result).includes('Ysolde'), 'the name never leaves with the brief');
    // Nothing leaves that did not leave with its source: every string the stage stores is one the masker handed back, and every text
    // the model wrote that the brief keeps was handed to it.
    const masked = new Set(textsMasked(masker.calls));
    for (const s of stringsOf(result)) assert.ok(masked.has(s), `not handed back by ${MASKER_DOUBLE}: ${s}`);
    for (const s of [ANSWER.title, ANSWER.kind, ANSWER.summary, ANSWER.period.label, ANSWER.period.from, ANSWER.period.to, 'tenant', 'Rent']) {
        assert.ok(textsHanded(masker.calls).includes(s), `never handed to ${MASKER_DOUBLE}: ${s}`);
    }
    // Its source is what the call read: the passages' texts, the writes they come from, and the document's head as the context.
    const { source } = masker.calls[0]!;
    assert.deepEqual(source.texts, LEASE.map((p) => p.text));
    assert.deepEqual(source.writes, [PAGE_ONE, PAGE_TWO]);
    assert.equal(source.context, LEASE[0]!.text);
    assert.equal(result.write?.namespace, 'd000000000000001');
});

test('the call: the brief\'s purpose, its caller, no model and no temperature of its own, its budget and its schema; the prompt holds the masked text\'s rules, the pages and the fiscal year\'s rule', async () => {
    const { model } = await brief(ANSWER);
    const [call] = model.calls;
    assert.deepEqual([call!.caller, call!.purpose, call!.model, call!.temperature, call!.timeoutMs, call!.schema, call!.project],
        [`${BRIEF_CALLER}${DOCUMENT_ID}`, 'brief', null, null, BRIEF_TIMEOUT_MS, BRIEF_SCHEMA, PROJECT]);
    assert.ok(BRIEF_CALLER.endsWith('_'));
    for (const part of [MASKED_TEXT_RULES, '=== Page 1 ===', '=== Page 2 ===', LEASE[2]!.text, 'a year that ended on 28 February 2022 is from 2021-03-01 to 2022-02-28']) {
        assert.ok(call!.prompt.includes(part), part);
    }
    assert.ok(!call!.prompt.includes('goes on past this point'));
    // Strict: every member required, each with its property, nothing else admitted; the day of issue a text or null, as the period is an
    // object or null.
    const schema = BRIEF_SCHEMA.schema as { required: string[]; additionalProperties: boolean; properties: Record<string, unknown> };
    assert.deepEqual([schema.required, schema.additionalProperties], [['title', 'kind', 'summary', 'parties', 'defined_terms', 'sections', 'period', 'issued', 'attribution'], false]);
    assert.deepEqual(Object.keys(schema.properties).sort(), [...schema.required].sort());
    assert.deepEqual(schema.properties.issued, { type: ['string', 'null'] });
});

test('the document is read up to its bound, a passage cut whole or where a word ends, never inside a tag; the masker\'s source is what the call read', async () => {
    const long = (n: number) => passage(n, n, `${'Clause text of the lease. '.repeat(400)}${RENT} ends it.`);
    const passages = [long(1), long(2), long(3)];
    const { result, model, masker } = await brief(ANSWER, passages);
    const prompt = model.calls[0]!.prompt;
    const document = prompt.slice(prompt.indexOf('=== Page 1 ==='), prompt.indexOf('\n\n(The document goes on'));
    assert.ok(codePoints(document) <= BRIEF_SOURCE_CHARS, `${codePoints(document)} characters`);
    assert.ok(prompt.includes('(The document goes on past this point'));
    assert.equal(result.counts.cut, true);
    // What the masker reads as the source is the text the model read, the last passage as far as it was read.
    const read = masker.calls[0]!.source.texts;
    assert.deepEqual(read.slice(0, -1), passages.slice(0, read.length - 1).map((p) => p.text));
    assert.ok(passages[read.length - 1]!.text.startsWith(read.at(-1)!) && read.at(-1)!.length < passages[read.length - 1]!.text.length);
    assert.ok(document.endsWith(read.at(-1)!));
    // A tag at the cut goes whole: no part of one is read, by the model or as the masker's source.
    const cutAtTag = passage(1, 1, `${'x'.repeat(BRIEF_SOURCE_CHARS - 20)} ${RENT} and more`);
    const atTag = await brief(ANSWER, [cutAtTag]);
    const shown = atTag.model.calls[0]!.prompt;
    const page = shown.slice(shown.indexOf('=== Page 1 ==='), shown.indexOf('\n\n(The document goes on'));
    assert.ok(page.endsWith('x ') && !page.includes('[AMOUNT_'), page.slice(-40));
    assert.equal(atTag.masker.calls[0]!.source.texts[0], `${'x'.repeat(BRIEF_SOURCE_CHARS - 20)} `);
});

// @lesson -- red with the passage the call read cut at its code point (brief.ts, documentText): its last word is a piece of one, a phrase no
// entry of its page shows, and derived.mask refuses the brief's source.
test('@lesson the passage the brief\'s call reads last is cut where a word ends, never inside one: its last word whole, or the passage not read', async () => {
    const words = 'Clause text of the lease. '.repeat(1_000);
    const { masker } = await brief(ANSWER, [passage(1, 1, words)]);
    const read = masker.calls[0]!.source.texts[0]!;
    assert.ok(words.startsWith(read) && read.length < words.length, 'the control: cut');
    assert.ok(!insideAWord([...read].at(-1), [...words.slice(read.length)][0]), `cut inside a word: ${read.slice(-12)}|${words.slice(read.length, read.length + 6)}`);
    // A word past the bound alone: nothing of it read.
    const one = await brief(ANSWER, [passage(1, 1, 'x'.repeat(BRIEF_SOURCE_CHARS + 10))]);
    assert.equal(one.masker.calls.length, 0, 'no passage read, no brief asked');
});

test('a party is a strict Tier 1 or 2 tag the passages the call read show: a tag no passage shows, a name in clear, a Tier 3 tag and a party past the bound are dropped, counted', async () => {
    // The registry knows the stranger, so the masker keeps its tag: what drops the party is that no passage the call read shows it.
    const stranger = tier12Tag('PERSON', '9999999999999999');
    const { result } = await brief({
        ...ANSWER, parties: [...ANSWER.parties, { tag: stranger, role: 'witness' }, { tag: 'Ysolde Marrick', role: 'tenant' }, { tag: RENT, role: 'rent' }, { role: 'nobody' }, { tag: TENANT, role: 'tenant' }],
    }, LEASE, { forms: FORMS, known: [stranger] });
    assert.deepEqual(result.brief?.parties, ANSWER.parties);
    assert.equal(result.counts.partiesDropped, 4);
    const many = Array.from({ length: MAX_PARTIES + 5 }, (_, i) => tier12Tag('ORGANIZATION', i.toString(16).padStart(16, '0')));
    const crowded = await brief({ ...ANSWER, parties: many.map((tag) => ({ tag, role: 'member' })) }, [...LEASE, passage(4, 2, `Members: ${many.join(', ')}.`)]);
    assert.equal(crowded.result.brief?.parties.length, MAX_PARTIES);
    assert.equal(crowded.result.counts.beyondBound, 5);
    // A tag the masker hands back as another -- REDACTED here -- is no party any longer, and is counted.
    const double = maskerDouble({ forms: FORMS });
    const maskDerived: MaskDerived = async (derived, source) => {
        const answer = await double.maskDerived(derived, source);
        return { ...answer, results: answer.results.map((r) => ('masked' in r && r.masked === TENANT ? { ...r, masked: REDACTED } : r)) };
    };
    const redacted = await generateBrief({ model: modelDouble(ANSWER).model, maskDerived, sourceWithin: () => true }, { passages: LEASE, documentId: DOCUMENT_ID, project: null });
    assert.deepEqual([redacted.brief?.parties, redacted.counts.partiesDropped], [ANSWER.parties.slice(1), 1]);
});

test('the period is the interval the text states, its first day to the day after its last, with its label: a fiscal year is not a calendar year (documents_period_chk)', async () => {
    const fiscal = (await brief(ANSWER)).result;
    assert.deepEqual(fiscal.period, { from: '2021-03-01', to: '2022-03-01', label: 'the year ended 28 February 2022' });
    assert.equal(documentsPeriodChk(fiscal.period), null);
    const at = async (from: string, to: string, label = 'its date') => (await brief({ ...ANSWER, period: { from, to, label } })).result;
    assert.deepEqual((await at('2022', '2022', 'the year 2022')).period, { from: '2022-01-01', to: '2023-01-01', label: 'the year 2022' });
    assert.deepEqual((await at('2024-02', '2024-02')).period, { from: '2024-02-01', to: '2024-03-01', label: 'its date' });
    // One end only, an end before the start, a day the calendar does not have, a bound that is no date: no period, counted.
    for (const [from, to] of [['2021-03-01', ''], ['2022-03-01', '2021-03-01'], ['2023-02-29', '2023-03-31'], ['early 2021', '2021-12-31']] as const) {
        const result = await at(from, to);
        assert.deepEqual([result.period, result.counts.periodDropped], [null, 1], `${from} to ${to}`);
    }
    // A bound the masker masks -- read as a date of birth -- is no date: the period is unknown, never a guess.
    const born = tier3Tag('DOB', 'c0c0c0c0c0c0c0c0', 1);
    const masked = await brief(ANSWER, LEASE, { forms: FORMS, values: { '2021-03-01': born } });
    assert.deepEqual([masked.result.period, masked.result.counts.periodDropped], [null, 1]);
    assert.ok(!JSON.stringify(masked.result).includes('2021-03-01'), 'the masked date is stored nowhere');
    // No period stated: none, and nothing dropped.
    const none = (await brief({ ...ANSWER, period: null })).result;
    assert.deepEqual([none.period, none.counts.periodDropped], [null, 0]);
});

/** A notice of one page, in a language and a script of its own, dated in its text: what a brief of it reads. */
const NOTICES = {
    English: 'Notice to the tenants, dated 3 May 2022: the courtyard is closed for works from 9 to 20 May.',
    German: 'Mitteilung an die Mieter vom 3. Mai 2022: Der Innenhof ist vom 9. bis 20. Mai wegen Bauarbeiten gesperrt.',
    Japanese: '入居者の皆様へのお知らせ（2022年5月3日付）：中庭は工事のため5月9日から20日まで閉鎖されます。',
} as const;

// @lesson -- the day a document says it was issued has a field of its own beside its period: red with the period the one field of a
// document's day, a notice dated 3 May 2022 stored as covering that day and a report issued on a day read as of that day.
test('@lesson issued: the day a document says it was issued, asked beside the period and kept apart from what it covers, in every language and script', async () => {
    const both = (await brief({ ...ANSWER, issued: '2022-03-10' })).result;
    assert.deepEqual([both.period, both.issued, both.counts.issuedDropped], [{ from: '2021-03-01', to: '2022-03-01', label: 'the year ended 28 February 2022' }, '2022-03-10', 0]);
    assert.ok(both.issued !== null && documentsBriefChk(both.brief) === null);
    // A notice dates itself and covers no period: its day is issued, whatever the language its text is written in.
    for (const [language, text] of Object.entries(NOTICES)) {
        const notice = (await brief({ ...ANSWER, parties: [], attribution: [], period: null, issued: '2022-05-03' }, [passage(1, 1, text)])).result;
        assert.deepEqual([notice.period, notice.issued], [null, '2022-05-03'], language);
    }
    // A one-day period and no day of issue: the period as given, no day of issue made of it -- its row reads it as the day stated,
    // never attested (core-hierarchy.ts, stated_day): an agenda's meeting is no day it was issued.
    const oneDay = (await brief({ ...ANSWER, period: { from: '2022-05-03', to: '2022-05-03', label: 'the notice of 3 May 2022' }, issued: null })).result;
    assert.deepEqual([oneDay.period, oneDay.issued, oneDay.counts.periodDropped], [{ from: '2022-05-03', to: '2022-05-04', label: 'the notice of 3 May 2022' }, null, 0]);
    // A one-day period beside a day of issue covers that day: the minutes of a meeting issued later.
    const minutes = (await brief({ ...ANSWER, period: { from: '2022-05-03', to: '2022-05-03', label: 'the meeting of 3 May 2022' }, issued: '2022-05-10' })).result;
    assert.deepEqual([minutes.period, minutes.issued], [{ from: '2022-05-03', to: '2022-05-04', label: 'the meeting of 3 May 2022' }, '2022-05-10']);
    // No day stated, null or left out of the answer: none, and nothing dropped.
    for (const [stated, answer] of [['null', { ...ANSWER, issued: null }], ['left out', ANSWER]] as const) {
        const none = (await brief(answer)).result;
        assert.deepEqual([none.issued, none.counts.issuedDropped], [null, 0], stated);
    }
});

test('@lesson a period the text gives relative to its own day is placed on the day it says it was issued; with none, it is no period', async () => {
    const lastWeek = { from: '-1 week', to: '-1 week', label: 'last week' };
    const { result: issued, model } = await brief({ ...ANSWER, period: lastWeek, issued: '2026-12-10' });
    assert.deepEqual([issued.period, issued.issued], [{ from: '2026-11-30', to: '2026-12-07', label: 'last week' }, '2026-12-10']);
    // The prompt asks for it in the form the stage places: a signed count and a calendar unit, its examples so written.
    assert.ok(model.calls[0]!.prompt.replace(/\s+/gu, ' ').includes('where the text gives it relative to its own day, a signed count and a calendar unit, '
        + '"-1 week" last week, "-1 month" last month'), 'the form asked');
    const undated = (await brief({ ...ANSWER, period: lastWeek, issued: null })).result;
    assert.deepEqual([undated.period, undated.issued, undated.counts.periodDropped], [null, null, 1], 'its receipt only bounds its day: the words stay, no interval');
});

test('issued is one day or none: a month, a year, a word or a date the masker masked is dropped and counted, never widened into a day', async () => {
    for (const written of ['2022-03', '2022', 'early March 2022', '2023-02-29', 7]) {
        const result = (await brief({ ...ANSWER, issued: written })).result;
        assert.deepEqual([result.issued, result.counts.issuedDropped], [null, 1], String(written));
    }
    // A day the masker masks -- read as a date of birth -- is no day: never a guess, and stored nowhere.
    const born = tier3Tag('DOB', 'c0c0c0c0c0c0c0c0', 1);
    const masked = await brief({ ...ANSWER, issued: '2022-03-10' }, LEASE, { forms: FORMS, values: { '2022-03-10': born } });
    assert.deepEqual([masked.result.issued, masked.result.counts.issuedDropped], [null, 1]);
    assert.ok(!JSON.stringify(masked.result).includes('2022-03-10'), 'the masked day is stored nowhere');
    assert.ok(textsHanded(masked.masker.calls).includes('2022-03-10'), `the day is handed to ${MASKER_DOUBLE} as the period's bounds are`);
});

test('the prompt asks the day of issue beside the period, and the period only what the document covers: a letter or a notice covers none for being dated', async () => {
    const { model } = await brief(ANSWER);
    const [call] = model.calls;
    assert.ok(call!.prompt.includes('"issued": the day the document says it was issued'), 'the day of issue asked');
    assert.ok(call!.prompt.includes('"period": the period the document covers'), 'the period is what it covers');
    assert.ok(!call!.prompt.includes('is from that day to that day'), 'a document of one day is never asked as its period');
    assert.ok((BRIEF_SCHEMA.schema as { required: string[] }).required.includes('issued'));
});

test('what the stage stores beside the brief holds to its CHECKs: the six keys and no other, every tag of its texts and its label once, the keys of what it stores each once', async () => {
    // Its label keeps a name in clear, which derived.mask hands back with its keys.
    const clear = { 'TEST Wrenna Holm': { erasureKeys: [CLEAR_NAME_KEY], pieceKeys: [CLEAR_PIECE_KEY] } };
    const extra = await brief({ ...ANSWER, confidence: 0.9, note: 'kept nowhere', period: { ...ANSWER.period, label: `the guarantor ${GUARANTOR}'s year, TEST Wrenna Holm's` } },
        LEASE, { forms: FORMS, keys: clear });
    const { result } = extra;
    assert.deepEqual(Object.keys(result.brief!).sort(), ['defined_terms', 'kind', 'parties', 'sections', 'summary', 'title']);
    assert.equal(documentsBriefChk(result.brief), null);
    // The tags: every strict Tier 1 or 2 tag of the brief's texts and its period's label, each once in code point order.
    assert.deepEqual(result.tags, handlesOf(stringsOf(result)).tags);
    assert.deepEqual(result.tags, [GUARANTOR, LANDLORD, TENANT].sort());
    assert.deepEqual([result.erasureKeys, result.pieceKeys], [[CLEAR_NAME_KEY], [CLEAR_PIECE_KEY]]);
    assert.ok(handlesChk(result), 'documents_handles_chk');
    assert.equal(documentsPeriodChk(result.period), null);
    assert.equal(valueSubjectsOk(result.valueSubjects, [...result.tags, ...result.erasureKeys]), null);
});

// @lesson -- red with the brief's keys those of the passages its call read (brief.ts, its keys): the brief holds the passages' key and
// not its summary's, whose name an erasure by her keys then misses; red with every text's keys taken, stored or not: the dropped
// party's role's and the dropped period's label's come with the summary's.
test('the brief\'s keys are those derived.mask handed back for the texts it stores: a party or a period dropped gives none, nor do the passages it read', async () => {
    const [N1, N2, N3] = ['TEST Orsolya Venn', 'TEST Bram Quillet', 'TEST Ilse Marrow'];
    const keysOf = (digit: string) => ({ erasureKeys: [`ek1_${digit.repeat(64)}`], pieceKeys: [`ec1_${digit.repeat(64)}`] });
    const [K1, K2, K3, KP] = ['1', '2', '3', '4'].map(keysOf) as [ReturnType<typeof keysOf>, ReturnType<typeof keysOf>, ReturnType<typeof keysOf>, ReturnType<typeof keysOf>];
    const passages = LEASE.map((p) => ({ ...p, ...KP }));
    const run = async (summary: string) => {
        const double = maskerDouble({ forms: FORMS, keys: { [N1]: K1, [N2]: K2, [N3]: K3 } });
        // The tenant's tag handed back as another: that party, whose role names N2, is dropped.
        const maskDerived: MaskDerived = async (derived, source) => {
            const answered = await double.maskDerived(derived, source);
            return { ...answered, results: answered.results.map((r) => ('masked' in r && r.masked === TENANT ? { ...r, masked: REDACTED } : r)) };
        };
        const model = modelDouble({
            ...ANSWER, summary, parties: [{ tag: TENANT, role: `tenant, as ${N2} signs` }, { tag: LANDLORD, role: 'landlord' }],
            period: { from: 'early 2021', to: '2022-02-28', label: `the year ${N3} kept` },
        });
        return { result: await generateBrief({ model: model.model, maskDerived, sourceWithin: () => true }, { passages, documentId: DOCUMENT_ID, project: PROJECT }), double };
    };
    const named = await run(`${N1} leases the depot from ${LANDLORD}.`);
    // The controls: the party and the period dropped, and derived.mask handed back each name's keys for its text.
    assert.deepEqual([named.result.brief?.parties.map((p) => p.tag), named.result.period, named.result.counts.periodDropped], [[LANDLORD], null, 1]);
    for (const k of [K1, K2, K3]) assert.ok(named.double.calls[0]!.results.some((r) => r.erasureKeys.includes(k.erasureKeys[0]!)), `${MASKER_DOUBLE}: ${k.erasureKeys[0]}`);
    assert.deepEqual([named.result.erasureKeys, named.result.pieceKeys], [K1.erasureKeys, K1.pieceKeys], 'its summary\'s alone');
    const unnamed = await run(`TEST The depot is leased from ${LANDLORD}.`);
    assert.deepEqual([unnamed.result.erasureKeys, unnamed.result.pieceKeys], [[], []], 'the control: a brief that keeps no name in clear stores no key');
});

// @lesson -- a brief's personal values with no owner: erasing one person takes another's share, or leaves hers. Red with the model's
// attribution read as none (subjects.ts, `input.model.get`): the rent of the two-person brief comes back unowned.
test('value subjects: a brief of two persons attributes each value as the model says, a value nobody attributed is unowned; a brief of one person\'s values are hers; one of none attributes nothing', async () => {
    const turnover = tier3Tag('AMOUNT', PAGE_ONE, 9);
    const withTurnover = [...LEASE, passage(4, 2, `The turnover of ${LANDLORD} is ${turnover}.`)];
    const two = (await brief({
        ...ANSWER, summary: `${TENANT} pays ${RENT} and ${DEPOSIT}; ${GUARANTOR} earns ${SALARY}; ${LANDLORD}'s turnover is ${turnover}.`,
        attribution: [{ value: RENT, subjects: [TENANT] }, { value: SALARY, subjects: [GUARANTOR, LANDLORD] }, { value: turnover, subjects: ['nobody'] }],
    }, withTurnover)).result;
    assert.deepEqual(two.valueSubjects, { [RENT]: [TENANT], [DEPOSIT]: 'unowned', [SALARY]: [GUARANTOR], [turnover]: 'nobody' });
    assert.equal(two.counts.subjects?.subjectsDropped, 1, 'an organisation is no subject');
    assert.equal(valueSubjectsOk(two.valueSubjects, two.tags), null);
    const one = (await brief({ ...ANSWER, summary: `${TENANT} pays ${RENT} and ${DEPOSIT}.`, parties: [{ tag: TENANT, role: 'tenant' }], defined_terms: [], period: null, attribution: [] })).result;
    assert.deepEqual(one.valueSubjects, { [DEPOSIT]: [TENANT], [RENT]: [TENANT] });
    assert.equal(valueSubjectsOk(one.valueSubjects, one.tags), null);
    const none = (await brief({ ...ANSWER, summary: `${LANDLORD} is paid ${RENT}.`, parties: [], defined_terms: [], period: null, attribution: [] })).result;
    assert.equal(none.valueSubjects, null);
});

test('an answer that is no brief -- not an object, a title, a kind or a summary that is no string -- gives none, nothing masked, counted; the lists hold their bounds', async () => {
    for (const answer of [null, 'a brief', [], { ...ANSWER, title: 3 }, { ...ANSWER, summary: undefined }, { ...ANSWER, kind: null }]) {
        const { result, masker } = await brief(answer);
        assert.deepEqual([result.brief, result.write, result.counts.unusable, masker.calls.length], [null, null, 1, 0], JSON.stringify(answer));
        assert.deepEqual(result.residue, { unread: 0, dropped: 1, tooLong: 0, bare: 0, cut: 0, said: 0 }, JSON.stringify(answer));
    }
    const { result } = await brief({ ...ANSWER, kind: 'a very long genre of documents', sections: ['', 3, 'Rent'], defined_terms: [{ term: '' }, { term: 'we', refers_to: LANDLORD }] });
    assert.deepEqual([result.brief?.kind, result.counts.kindCut], ['a very long', 1]);
    assert.deepEqual(result.brief?.sections, ['Rent']);
    assert.deepEqual(result.brief?.defined_terms, [{ term: 'we', refers_to: LANDLORD }]);
    assert.equal(result.counts.entriesDropped, 3);
});

// @lesson -- red with a text of the brief changed once the masker answered it (brief.ts, `masked`): a section is stored that the masker handed
// back for none, and no entry the brief keeps vouches for its words, which its version's third stage sends derived.mask as a source.
test('@lesson each text of the brief is stored as the masker answered it, whatever brackets and tags it holds, its entries those of every text stored: a tag form is the masker\'s to read, and so is a value no passage shows', async () => {
    const FOREIGN = tier3Tag('AMOUNT', 'f0f0f0f0f0f0f0f0', 1);
    const wordsOf = (text: string): readonly string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];
    const { result, masker } = await brief({ ...ANSWER, title: `Lease of [DEPOT_7 by ${LANDLORD}`, sections: ['Ledger [LEDGER_7 torn', `fee of ${FOREIGN} tessellated`] }, LEASE,
        { forms: FORMS, vocabulary: wordsOf });
    assert.ok(textsHanded(masker.calls).includes(`fee of ${FOREIGN} tessellated`), `the control: the model's text handed to ${MASKER_DOUBLE} as written`);
    assert.deepEqual([result.brief?.title, ...result.brief?.sections ?? []], [`Lease of [DEPOT_7 by ${LANDLORD}`, 'Ledger [LEDGER_7 torn', `fee of ${REDACTED} tessellated`]);
    const answered = new Set(textsMasked(masker.calls));
    for (const text of stringsOf(result)) {
        assert.ok(answered.has(text), `not handed back by ${MASKER_DOUBLE}: ${text}`);
        for (const word of wordsOf(text)) assert.ok(result.vocabulary.entries.includes(word), `no entry of "${word}", which the brief shows: ${text}`);
    }
});

// The write's texts come back as the registry holds the identities it proposes (derivedWrite.ts, heldAs here): the landlord, which the
// passages show an organization, held a person. A party's tag and a subject the model copied of the passages are read so too (derived.ts,
// retypingOf): the landlord stays a party, its tag the registry's, and the rent the model gave it is its, a person's. @lesson -- the
// brief's parties and its attribution are read off the brief as it is stored, never as the model wrote what it copied of the passages.
test('a party and a subject the model copied of the passages, whose identity the write proposes under another type than the registry\'s, are read as the registry holds it: the party kept, the value its own', async () => {
    const PERSON_LANDLORD = tier12Tag('PERSON', '3333cccc4444dddd');
    const model = modelDouble({ ...ANSWER, attribution: [{ value: RENT, subjects: [LANDLORD] }] });
    const masker = maskerDouble({ forms: FORMS });
    const result = await generateBrief({ model: model.model, maskDerived: heldAs(masker.maskDerived, new Map([['3333cccc4444dddd', 'PERSON']])), sourceWithin: () => true },
        { passages: LEASE, documentId: DOCUMENT_ID, project: PROJECT });
    assert.equal(result.brief?.summary, `${TENANT} leases the depot from ${PERSON_LANDLORD} for a yearly rent of ${RENT}, guaranteed by ${GUARANTOR}.`, 'the control: the texts retyped');
    assert.deepEqual(result.brief?.parties.map((p) => p.tag), [TENANT, PERSON_LANDLORD, GUARANTOR], 'the landlord a party, as the registry holds it');
    assert.deepEqual(result.tags, [GUARANTOR, PERSON_LANDLORD, TENANT].sort(), 'the tags the registry\'s, the masker\'s type nowhere');
    assert.deepEqual(result.valueSubjects, { [RENT]: [PERSON_LANDLORD] }, 'the rent the landlord\'s, as the model said');
    assert.equal(valueSubjectsOk(result.valueSubjects, result.tags), null);
});

test('@lesson a value the brief\'s own write minted and the masker marked a person\'s is never nobody\'s: the model\'s nobody for it falls to the next rule, as for a value a page marked', async () => {
    const minted = tier3Tag('DOB', 'd000000000000001', 1);
    const run = async (parties: readonly string[], marked: boolean) => {
        const { result } = await brief({
            ...ANSWER, summary: `${parties.join(' and ')} signed; ${TENANT}, born on 14 March 1980, pays ${RENT}.`, parties: parties.map((tag) => ({ tag, role: 'signatory' })),
            defined_terms: [], period: null, attribution: [{ value: minted, subjects: ['nobody'] }, { value: RENT, subjects: [TENANT] }],
        }, LEASE, { forms: FORMS, values: { '14 March 1980': minted }, ...(marked ? { personal: [minted] } : {}) });
        assert.ok(result.brief?.summary.includes(minted), 'the control: the date masked under the write\'s own tag');
        assert.equal(valueSubjectsOk(result.valueSubjects, result.tags), null);
        return result.valueSubjects?.[minted];
    };
    assert.deepEqual(await run([TENANT], true), [TENANT], 'one person: hers');
    assert.equal(await run([TENANT, GUARANTOR], true), 'unowned', 'two persons: unowned');
    assert.equal(await run([TENANT], false), 'nobody', 'the control: unmarked, the model\'s nobody stands');
});

// @lesson -- red with the brief's marks left out of what it hands its stage (brief.ts, personalTags): stage 2 saves none, and a record
// copying the brief's value reads no mark of it.
test('@lesson the brief hands back its values marked a person\'s, which stage 2 saves with it: its own write\'s and a page\'s it copies, those its stored texts hold alone', async () => {
    const minted = tier3Tag('DOB', 'd000000000000001', 1);
    // The guarantor's page marks her date of birth and the deposit, which the brief does not copy.
    const pages = LEASE.map((p) => (p.ordinal === 3 ? { ...p, personalTags: [BIRTH, DEPOSIT] } : p));
    const { result } = await brief({ ...ANSWER, summary: `${TENANT}, born on 14 March 1980, pays ${RENT}; ${GUARANTOR}, born on ${BIRTH}, guarantees it.`, attribution: [] },
        pages, { forms: FORMS, values: { '14 March 1980': minted }, personal: [minted] });
    assert.ok(result.brief?.summary.includes(minted) && result.brief.summary.includes(BIRTH), `the control: both values in the brief, ${result.brief?.summary}`);
    assert.deepEqual(result.personalTags, [BIRTH, minted].sort(), 'its write\'s and the page\'s it copies; the rent unmarked, the deposit it does not hold');
    const plain = await brief({ ...ANSWER, attribution: [] });
    assert.deepEqual(plain.result.personalTags, [], 'the control: a brief of no marked value hands back none');
});

/**
 * derived.mask as a double that refuses a write past a bound -- its prose, the context and the texts as the masker counts them, longer than
 * `most` units, standing for its tokens, which the core never counts --, and masks any other as the masker double does: every call recorded.
 */
function bounded(most: number) {
    const inner = maskerDouble({ forms: FORMS });
    const calls: Array<{ readonly units: number; readonly context: string | undefined; readonly texts: readonly string[]; readonly refused: boolean }> = [];
    const maskDerived: MaskDerived = async (derived, source) => {
        const texts = derived.flatMap((d) => ('text' in d ? [d.text] : []));
        const units = derivedProse(source.context, texts).length;
        calls.push({ units, context: source.context, texts, refused: units > most });
        if (units > most) throw new DerivedPastBounds('content_too_long');
        return inner.maskDerived(derived, source);
    };
    return { calls, maskDerived };
}

/** A first passage longer than the brief's context, which is its first BRIEF_CONTEXT_CHARS characters; then the lease's others. */
const HEAD = passage(1, 1, `TEST The head of the lease. ${'h'.repeat(BRIEF_CONTEXT_CHARS)}`);
const NONE_LEFT = { unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 };
/** The texts of a brief as generateBrief hands them to the masker: its leaves in their one order (derived.ts, textsOf). */
const leavesOf = (answer: Pick<typeof ANSWER, 'parties' | 'defined_terms' | 'sections' | 'period'> & { readonly title: string; readonly kind: string; readonly summary: string }) => textsOf({ title: answer.title, kind: answer.kind, summary: answer.summary, parties: answer.parties,
    defined_terms: answer.defined_terms, sections: answer.sections, period: answer.period }).map((t) => t.text);

test('@lesson a brief is masked as one derived write within the masker\'s bounds: past its units with its context it goes without it, and refused, with half of what was sent, its entries cut from the last; what was cut counted on its residue', async () => {
    const organizations = Array.from({ length: MAX_PARTIES }, (_, i) => tier12Tag('ORGANIZATION', (0x100 + i).toString(16).padStart(16, '0')));
    const full = {
        ...ANSWER, title: `TEST ${'t'.repeat(190)}`, summary: `TEST ${'s'.repeat(1_990)}`, parties: organizations.map((tag) => ({ tag, role: `TEST ${'r'.repeat(190)}` })),
        defined_terms: Array.from({ length: MAX_DEFINED_TERMS }, (_, i) => ({ term: `TEST term ${i} ${'a'.repeat(180)}`, refers_to: `TEST ${'b'.repeat(185)}` })),
        sections: Array.from({ length: MAX_SECTIONS }, (_, i) => `TEST section ${i} ${'c'.repeat(180)}`), attribution: [],
    };
    const passages = [{ ...HEAD, text: `${HEAD.text} ${organizations.join(', ')}.`, tags: organizations }, ...LEASE.slice(1)];
    const masker = bounded(12_000);
    const model = modelDouble(full);
    const result = await generateBrief({ model: model.model, maskDerived: masker.maskDerived, sourceWithin: () => true }, { passages, documentId: DOCUMENT_ID, project: PROJECT });
    const all = leavesOf(full);
    assert.ok(derivedProse(HEAD.text.slice(0, BRIEF_CONTEXT_CHARS), all).length > MAX_CONTENT_UNITS, 'the control: with its context, past the masker\'s units');
    for (const call of masker.calls) assert.ok(call.units <= MAX_CONTENT_UNITS, `a write of ${call.units} units`);
    assert.deepEqual(masker.calls.map((c) => [c.context, c.refused]), [[undefined, true], [undefined, false]], 'without its context; refused whole; taken halved');
    assert.deepEqual(masker.calls[0]!.texts, all);
    assert.ok(masker.calls[1]!.units <= Math.floor(masker.calls[0]!.units / 2), `${masker.calls[1]!.units} units after ${masker.calls[0]!.units}`);
    assert.equal(model.calls.length, 1, 'the model asked once');
    const kept = result.brief!;
    assert.deepEqual([kept.title, kept.kind, kept.summary], [full.title, full.kind, full.summary]);
    assert.deepEqual([kept.parties, kept.defined_terms, kept.sections], [full.parties.slice(0, kept.parties.length), full.defined_terms.slice(0, kept.defined_terms.length),
        full.sections.slice(0, kept.sections.length)], 'each list cut from its last');
    assert.ok(kept.defined_terms.length === full.defined_terms.length || kept.sections.length === 0, 'the sections cut before the terms');
    assert.ok(kept.parties.length === full.parties.length || kept.defined_terms.length === 0, 'the terms cut before the parties');
    const cut = full.parties.length + full.defined_terms.length + full.sections.length + 1 - kept.parties.length - kept.defined_terms.length - kept.sections.length
        - (result.period === null ? 0 : 1);
    assert.ok(cut > 0, 'the control: entries cut');
    assert.deepEqual(result.residue, { ...NONE_LEFT, bare: 1, cut });
    assert.equal(result.write?.namespace, 'd000000000000001', 'one derived write, the one the masker took');
});

// @lesson -- red with the day of issue cut with the period, before it or never, or not counted among what may be cut (brief.ts, trimmed;
// maskedWithin, `cuttable`): the day a period relative to it is placed on goes first, or a brief past half of what was refused keeps it.
test('@lesson a brief cut to the masker\'s bounds leaves out its period before its day of issue, and the day last of all: each counted on its residue', async () => {
    const period = { from: '2021-03-01', to: '2022-02-28', label: `TEST ${'l'.repeat(195)}` };
    const run = async (summary: string, most: number) => {
        const masker = bounded(most);
        const answer = { ...ANSWER, summary, parties: [], defined_terms: [], sections: [], attribution: [], period, issued: '2022-03-10' };
        const result = await generateBrief({ model: modelDouble(answer).model, maskDerived: masker.maskDerived, sourceWithin: () => true },
            { passages: LEASE, documentId: DOCUMENT_ID, project: PROJECT });
        const [, whole] = masker.calls;
        const periodOut = derivedProse(undefined, whole!.texts.filter((text) => ![period.from, period.to, period.label].includes(text))).length;
        return { result, calls: masker.calls, periodOutWithin: periodOut <= Math.floor(whole!.units / 2) };
    };
    // Refused with its context and whole without it, then within half of that: the period alone left out, the day kept and sent.
    const day = await run('TEST A short summary.', 100);
    assert.deepEqual([day.calls.map((c) => [c.context === undefined, c.refused]), day.periodOutWithin], [[[false, true], [true, true], [true, false]], true], 'the control');
    assert.deepEqual([day.result.period, day.result.issued, day.result.residue], [null, '2022-03-10', { ...NONE_LEFT, bare: 1, cut: 1 }]);
    assert.ok(day.calls.at(-1)!.texts.includes('2022-03-10'), 'the day sent');
    // A summary that keeps the brief past half of what was refused with its period left out: the day goes too, last.
    const both = await run(`TEST ${'s'.repeat(185)}`, 300);
    assert.deepEqual([both.calls.map((c) => [c.context === undefined, c.refused]), both.periodOutWithin], [[[false, true], [true, true], [true, false]], false], 'the control');
    assert.deepEqual([both.result.period, both.result.issued, both.result.residue], [null, null, { ...NONE_LEFT, bare: 1, cut: 2 }]);
    assert.deepEqual(both.calls.at(-1)!.texts, [ANSWER.kind, `TEST ${'s'.repeat(185)}`, ANSWER.title], 'its title, kind and summary alone');
});

test('@lesson a brief the masker refuses with its context is sent once more without it, the same texts, before any is cut', async () => {
    const answer = { ...ANSWER, summary: `TEST ${'s'.repeat(1_990)}`, sections: Array.from({ length: MAX_SECTIONS }, (_, i) => `TEST section ${i} ${'c'.repeat(180)}`) };
    const masker = bounded(7_000);
    const result = await generateBrief({ model: modelDouble(answer).model, maskDerived: masker.maskDerived, sourceWithin: () => true },
        { passages: [HEAD, ...LEASE.slice(1)], documentId: DOCUMENT_ID, project: PROJECT });
    assert.deepEqual(masker.calls.map((c) => [c.context === undefined, c.refused]), [[false, true], [true, false]], 'with its context, refused; without it, taken');
    assert.ok(masker.calls[0]!.units <= MAX_CONTENT_UNITS, 'the control: with its context, within the masker\'s units');
    assert.deepEqual(masker.calls[1]!.texts, masker.calls[0]!.texts, 'the same texts, none cut');
    assert.deepEqual(result.brief?.sections, answer.sections);
    assert.deepEqual(result.residue, { ...NONE_LEFT, bare: 1 });
});

test('@lesson a brief the masker refuses even as its title, kind and summary alone, without its context, is no brief: refused and counted on its residue, the model asked once, nothing thrown', async () => {
    const masker = bounded(0);
    const model = modelDouble(ANSWER);
    const result = await generateBrief({ model: model.model, maskDerived: masker.maskDerived, sourceWithin: () => true }, { passages: LEASE, documentId: DOCUMENT_ID, project: PROJECT });
    assert.deepEqual([result.brief, result.period, result.write, result.valueSubjects, result.tags, result.erasureKeys], [null, null, null, null, [], []]);
    assert.deepEqual(result.residue, { ...NONE_LEFT, tooLong: 1 });
    assert.equal(model.calls.length, 1);
    assert.notEqual(masker.calls[0]!.context, undefined, 'the first with its context');
    const last = masker.calls.at(-1)!;
    assert.deepEqual([last.context, last.texts], [undefined, [ANSWER.kind, ANSWER.summary, ANSWER.title]], 'the last its title, kind and summary alone, bare');
    assert.ok(masker.calls.length <= 10, `${masker.calls.length} writes asked`);
});

test('@lesson a brief whose source is past the masker\'s budget for one is never asked of the model: no brief, counted on its residue as unread; the source weighed is the one the masker reads', async () => {
    const weighed: Array<Pick<DerivedSource, 'texts' | 'writes'>> = [];
    const run = async (within: boolean) => {
        const model = modelDouble(ANSWER);
        const masker = maskerDouble({ forms: FORMS });
        const result = await generateBrief({ model: model.model, maskDerived: masker.maskDerived, sourceWithin: (source) => { weighed.push(source); return within; } },
            { passages: LEASE, documentId: DOCUMENT_ID, project: PROJECT });
        return { result, model, masker };
    };
    const past = await run(false);
    assert.deepEqual([past.result.brief, past.result.write, past.model.calls.length, past.masker.calls.length], [null, null, 0, 0]);
    assert.deepEqual(past.result.residue, { ...NONE_LEFT, unread: 1 });
    const within = await run(true);
    assert.deepEqual([within.model.calls.length, within.masker.calls.length, within.result.residue], [1, 1, NONE_LEFT], 'the control: within it, asked and masked');
    const { texts, writes } = within.masker.calls[0]!.source;
    assert.deepEqual(weighed.map((source) => ({ texts: [...source.texts], writes: [...source.writes] })), [{ texts, writes }, { texts, writes }]);
});

// @lesson -- red with a memory said asked its brief (brief.ts, generateBrief, `said`): the model writes a summary of its speaker's own words,
// and the masker masks it, which no reader of a statement reads.
test('@lesson a memory said is asked no brief, whatever its length: no model call and no masker call, no brief, counted on its residue as said; the same passages not said, asked', async () => {
    const run = async (said: boolean) => {
        const model = modelDouble(ANSWER);
        const masker = maskerDouble({ forms: FORMS });
        const result = await generateBrief({ model: model.model, maskDerived: masker.maskDerived, sourceWithin: () => true },
            { passages: LEASE, documentId: DOCUMENT_ID, project: PROJECT, said });
        return { result, model, masker };
    };
    const said = await run(true);
    assert.deepEqual([said.result.brief, said.result.write, said.result.issued, said.model.calls.length, said.masker.calls.length], [null, null, null, 0, 0]);
    assert.deepEqual(said.result.residue, { ...NONE_LEFT, said: 1 });
    const asked = await run(false);
    assert.deepEqual([asked.model.calls.length, asked.masker.calls.length, asked.result.residue], [1, 1, NONE_LEFT], 'the control: not said, asked and masked');
});
