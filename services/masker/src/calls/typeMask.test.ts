// type.mask (typeMask.ts): a type an administrator declares, its names and texts masked as derived texts of no source, through the
// product's pipeline with the model's double. A text in general words comes back as it was, nothing kept in clear; a person's name in a
// description comes back masked or keyed, so that the core refuses the type; a field's name that holds one, its verdict; a call past the
// model's bound refused before any key or turn; nothing sealed, nothing written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CONTENT_UNITS, UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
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
