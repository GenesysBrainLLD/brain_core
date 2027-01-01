// type.mask (typeMask.ts): a type an administrator declares, its names and texts masked as derived texts of no source, through the
// product's pipeline with the model's double. A text in general words comes back as it was, nothing kept in clear; a person's name in a
// description comes back masked or keyed, so that the core refuses the type; a field's name that holds one, its verdict; what was read so by
// where its words stand in the text as it came, and as what; a call past the model's bound refused before any key or turn; nothing sealed,
// nothing written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CONTENT_UNITS, TYPE_READINGS_MOST, UNSET_PROFILE, isTypeMaskAnswer, type TypeReading } from '../../../../packages/masker-wire/src/index.ts';
import { decodeMasked, parseTags } from '../../../../packages/gbtag/src/index.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import type { IngestCallDeps } from './ingestMask.ts';
import { MaskerRefused } from './refusal.ts';
import { createSessions } from './sessions.ts';
import { WORKSPACE, random, sealedWorld, type World } from './testing/world.ts';
import { createTurns } from './turns.ts';
import { typeMask, type TypeMaskCall } from './typeMask.ts';
import { readTypeMask } from '../server/readers.ts';
import { MalformedCall } from './refusal.ts';

const READS: readonly DoubleName[] = [nameOf('Odalys Venn', 'PERSON')];
const signal = () => new AbortController().signal;
const depsOf = (world: World) => ({ custody: world.custody, clock: world.clock, ner: nerDouble({ names: READS }), random, turns: createTurns(1, 8), sessions: createSessions(world.clock) }) satisfies IngestCallDeps;
const callOf = (world: World, derived: TypeMaskCall['derived']): TypeMaskCall => ({
    workspace: WORKSPACE, roots: [world.root], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, derived,
});

test('a type in general words comes back as written, no key, no tag; a description naming a person comes back holding her, masked or keyed', async () => {
    const world = await sealedWorld();
    const general = await typeMask(callOf(world, [{ identifiers: ['survey_item', 'berth', 'status'] }, { text: 'An item of a survey and whether it is still open.' }]), depsOf(world), signal());
    const [names, prose] = general.answer.derived;
    assert.deepEqual(names && 'identifiers' in names ? names.identifiers : null, [{ holdsMasked: false, holdsClear: false }, { holdsMasked: false, holdsClear: false },
        { holdsMasked: false, holdsClear: false }]);
    assert.equal(prose && 'masked' in prose ? prose.masked : null, 'An item of a survey and whether it is still open.');
    assert.deepEqual([prose?.erasureKeys.length, prose?.pieceKeys.length], [0, 0]);
    const named = await typeMask(callOf(world, [{ identifiers: ['survey_item'] }, { text: 'An item Odalys Venn surveys.' }]), depsOf(world), signal());
    const text = named.answer.derived[1]!;
    const held = 'masked' in text && (parseTags(text.masked).length > 0 || text.erasureKeys.length + text.pieceKeys.length > 0);
    assert.ok(held, `her name held: ${JSON.stringify(text)}`);
    assert.ok(!('masked' in text) || !text.masked.includes('Odalys'), 'never in clear');
    assert.deepEqual([named.counts.texts, named.counts.identifierNames], [1, 1], 'its prose and its names, counted apart');
});

/** The words of a text each reading tells the place of, and what they were read as. */
const wordsOf = (text: string, read: readonly TypeReading[], at = 0) => read.flatMap((one) => (one.at === at && 'start' in one ? [[text.slice(one.start, one.end), one.as]] : []));

// @lesson -- red with a stretch's place counted in the text the model read (pipeline/derived.ts, sentAt), which an escape or a tag before it
// makes longer or shorter than the one sent: the words cut from the writer's own text are others.
test('@lesson what a type\'s text was read as is told by where its words stand in the text as it was sent: at its start, at its end, twice, beside a bracket, a backslash and what the escape rewrites, after letters past the first plane and combining ones, a card and a tag the text writes; the text cut there is the words, and the rest of it has nothing masked', async () => {
    const world = await sealedWorld();
    const [HER, FIRM, TOWN, CARD] = ['Odalys Venn', 'Helpdesk', 'Ostrava', '4111 1111 1111 1111'];
    const TAG = '[PERSON_0123456789abcdef]';
    const names = [nameOf(HER, 'PERSON'), nameOf(FIRM, 'ORGANIZATION'), nameOf(TOWN, 'LOCATION')];
    const deps = { ...depsOf(world), ner: nerDouble({ names }) };
    const cases: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
        [`${FIRM} tickets, by their state.`, [[FIRM, 'ORGANIZATION']]],
        [`Tickets by their state, for the ${FIRM}`, [[FIRM, 'ORGANIZATION']]],
        [`${FIRM}: a ticket of the ${FIRM}, by ${HER}`, [[FIRM, 'ORGANIZATION'], [FIRM, 'ORGANIZATION'], [HER, 'PERSON']]],
        [`A ticket (${FIRM}) [${HER}] of {${TOWN}}`, [[FIRM, 'ORGANIZATION'], [HER, 'PERSON'], [TOWN, 'LOCATION']]],
        [`A path C:\\${FIRM} \\ and \\${HER}\\ ends`, [[FIRM, 'ORGANIZATION'], [HER, 'PERSON']]],
        [`Signs \u27e6 \u27e6\u27e6 and \u27e6! before ${FIRM}, \u27e6 then ${HER}`, [[FIRM, 'ORGANIZATION'], [HER, 'PERSON']]],
        [`\u{1D400}\u{1F600} tickets \u{20BB7} of ${FIRM} \u{1F9FE}, e\u0301te\u0301 by ${HER}`, [[FIRM, 'ORGANIZATION'], [HER, 'PERSON']]],
        [`Paid by ${CARD}, kept.`, [[CARD, 'CARD']]],
        [`As ${TAG} says, ${FIRM} and [REDACTED] by ${HER}`, [[TAG, 'TAG'], [FIRM, 'ORGANIZATION'], ['[REDACTED]', 'TAG'], [HER, 'PERSON']]],
    ];
    const { answer } = await typeMask(callOf(world, [{ identifiers: ['ticket', 'status'] }, ...cases.slice(0, 7).map(([text]) => ({ text }))]), deps, signal());
    assert.ok(isTypeMaskAnswer(answer), 'as the channel holds it');
    for (const [i, [text, words]] of cases.slice(0, 7).entries()) assert.deepEqual(wordsOf(text, answer.read, i + 1), words, text);
    for (const [text, words] of cases) {
        const { answer: alone } = await typeMask(callOf(world, [{ text }]), deps, signal());
        assert.deepEqual(wordsOf(text, alone.read), words, text);
        // What stands outside the words told is what stands outside the tags of the text masked.
        const [masked] = alone.derived as ReadonlyArray<{ readonly masked: string }>;
        const outside = (whole: string, cuts: ReadonlyArray<{ readonly start: number; readonly end: number }>) => cuts.reduceRight((left, { start, end }) => `${left.slice(0, start)}|${left.slice(end)}`, whole);
        const stretches = alone.read.flatMap((one) => ('start' in one ? [one] : []));
        const tagless = masked!.masked.replaceAll('[REDACTED]', '|').replaceAll(/\[[A-Z]+_[^\]]+\]/gu, '|');
        assert.equal(decodeMasked(tagless, () => '|'), decodeMasked(outside(text, stretches), () => '|'), `${text}: nothing else masked, and nothing of it missed`);
    }
});

// @lesson -- red with a name's reading told by the type the project's registry holds it under (pipeline/derived.ts, readAs): who declares a type would
// learn of a name, by writing it in one, that some Space of the project holds it, as a firm where the model reads a person.
test('@lesson what a type\'s text was read as is what the model read in it, whatever the project holds that name as, or whether it holds it', async () => {
    const world = await sealedWorld();
    const deps = { ...depsOf(world), ner: nerDouble({ names: [...READS, nameOf('odalys venn', 'PERSON'), nameOf('[REDACTED] Odalys Venn', 'PERSON')] }) };
    // Read whole, in a name of a list, and as what is left of a reading that reaches over a tag.
    const asked = [{ text: 'An item Odalys Venn surveys.' }, { identifiers: ['odalys_venn'] }, { text: 'Of [REDACTED] Odalys Venn alone.' }] as const;
    const { answer } = await typeMask(callOf(world, asked), deps, signal());
    assert.deepEqual(answer.read, [{ at: 0, as: 'PERSON', start: 8, end: 19 }, { at: 1, as: 'PERSON', item: 0 }, { at: 2, as: 'TAG', start: 3, end: 13 }, { at: 2, as: 'PERSON', start: 14, end: 25 }]);
    const id = /\[PERSON_([0-9a-f]{16})\]/u.exec((answer.derived[0] as { readonly masked: string }).masked)![1]!;
    for (const type of ['PERSON', 'ORGANIZATION', 'LOCATION'] as const) {
        const held = await typeMask({ ...callOf(world, asked), knownIdentities: [{ id, type }] }, deps, signal());
        for (const at of [0, 2]) assert.ok((held.answer.derived[at] as { readonly masked: string }).masked.includes(`[${type}_${id}]`), 'the control: masked as the project holds it');
        assert.deepEqual(held.answer.read, answer.read, `held as ${type}`);
    }
});

// @lesson -- red with a list's verdict told of no identifier, or the readings of a type of many held texts answered whole: a channel's answer,
// and a refusal, as long as the declaration.
test('@lesson of a list of names the one read as a name is told by its place and as what; of many words the first, as many as a refusal names', async () => {
    const world = await sealedWorld();
    const deps = { ...depsOf(world), ner: nerDouble({ names: [nameOf('odalys venn', 'PERSON'), nameOf('Helpdesk', 'ORGANIZATION')] }) };
    const { answer } = await typeMask(callOf(world, [{ identifiers: ['ticket', 'odalys_venn', 'status', '[PERSON_0123456789abcdef]'] }, { identifiers: ['schema.org/Place'] },
        { text: Array.from({ length: 40 }, () => 'Helpdesk').join(', ') }]), deps, signal());
    assert.deepEqual(answer.read.slice(0, 2), [{ at: 0, as: 'PERSON', item: 1 }, { at: 0, as: 'TAG', item: 3 }]);
    assert.equal(answer.read.length, TYPE_READINGS_MOST);
    assert.deepEqual(answer.read.slice(2, 4), [{ at: 2, as: 'ORGANIZATION', start: 0, end: 8 }, { at: 2, as: 'ORGANIZATION', start: 10, end: 18 }]);
    assert.ok(isTypeMaskAnswer(answer));
});

test("a type's texts past the model's bound are refused before any key or turn: content_too_long", async () => {
    const world = await sealedWorld();
    // The one turn held, and no root: a call that took a turn or opened a key would be refused for that, not for its bound.
    const turns = createTurns(1, 0);
    const held = await turns.take(signal());
    const call = callOf(world, [{ identifiers: ['survey_item'] }, { text: 'a'.repeat(MAX_CONTENT_UNITS + 1) }]);
    await assert.rejects(typeMask({ ...call, roots: [] }, { ...depsOf(world), turns }, signal()), (error) => error instanceof MaskerRefused && error.code === 'content_too_long');
    held();
});

// @lesson -- red with a type's call masked under no profile, or one of another form (server/readers.ts, readTypeMask): a type's texts masked
// under every category whatever the project's administrators set.
test('@lesson a type\'s call names the project\'s masking profile, read as every masking call reads it; none, or one of another form, the core\'s defect', () => {
    const body = { workspace: WORKSPACE, roots: [], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: { version: 2, off: ['person'] },
        derived: [{ text: 'A type.' }] };
    assert.deepEqual(readTypeMask(body).profile, { version: 2, off: ['person'] });
    for (const odd of [undefined, { version: 0, off: ['person'] }]) assert.throws(() => readTypeMask({ ...body, profile: odd }), MalformedCall, JSON.stringify(odd));
});
