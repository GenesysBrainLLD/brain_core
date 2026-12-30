// A typed record's key written one way (recordKeys.ts), through the call that masks a typed write, on a model that reads a word by what
// stands beside it; the entries by which the vocabulary says how the rows write a key; and a filter's value asked as they write it
// (question.ts, maskFieldValue). Every name, code and place here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOCABULARY_KEY_ENTRY, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, escapeLiterals, parseTags } from '../../../../packages/gbtag/src/index.ts';
import { UNSET_PROFILE, type MaskingCategory, type TypedContract, type TypedField, type TypedKey } from '../../../../packages/masker-wire/src/index.ts';
import { maskWithoutEnvelope, type IngestCallDeps } from '../calls/ingestMask.ts';
import { createSessions } from '../calls/sessions.ts';
import { IDEMPOTENCY_KEY, MEMORY_ID, SPACE, WORKSPACE, random, sealedWorld, type World } from '../calls/testing/world.ts';
import { createTurns } from '../calls/turns.ts';
import type { Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import type { NerPort } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { beside, modelBeside } from '../ner/testing/readBeside.ts';
import { identify } from '../tags/identity.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { entryOf, keyFieldEntry, keyTagEntry, keyWordEntry, linePhrase, maskedTextEntries, PHRASE_MOST_UNITS, type QuestionVocabulary } from '../tags/vocabulary.ts';
import type { MaskDeps } from './mask.ts';
import { modelValueCanonical } from './modelValues.ts';
import { productMaskDeps } from './product.ts';
import { type AskedField, maskFieldValue } from './question.ts';

const signal = () => new AbortController().signal;
const NO_NAMES = nerDouble();

const FIELDS: readonly TypedField[] = [
    { name: 'zone', type: 'string', required: true }, { name: 'price', type: 'string', required: false }, { name: 'note', type: 'string', required: false },
    { name: 'stops', type: 'list', required: false }, { name: 'count', type: 'number', required: false },
];

type Written = { readonly records: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly entries: readonly string[]; readonly uncounted: readonly string[]; readonly masked: string; readonly proposed: ReadonlyArray<readonly [type: string, inPart: boolean]> };

/** Records written in one call, as the edge writes them: their key's fields told with what the type's rows store. */
async function write(world: World, ner: NerPort, records: ReadonlyArray<Readonly<Record<string, unknown>>>, key: readonly TypedKey[] | undefined, over: { readonly off?: readonly MaskingCategory[] } = {}): Promise<Written> {
    const type = { id: `typ_${'0'.repeat(24)}`, version: 1 };
    const contract: TypedContract = { typeId: type.id, version: 1, typeName: 'zone_price', fields: FIELDS, ...(key === undefined ? {} : { key }) };
    const deps: IngestCallDeps = {
        custody: world.custody, clock: world.clock, ner, random, turns: createTurns(1, 8), sessions: createSessions(world.clock),
    };
    const { answer } = await maskWithoutEnvelope({
        workspace: WORKSPACE, space: SPACE, idempotencyKey: IDEMPOTENCY_KEY, operation: 'memory.write', payload: { memoryId: MEMORY_ID, content: '', typed: { type, records } }, copies: [],
        roots: [world.root], epochKeys: [world.epoch], currentEpoch: world.epoch.counter, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0,
        profile: over.off === undefined ? UNSET_PROFILE : { version: 1, off: over.off }, contract,
    }, deps, signal());
    return { records: answer.request.typed!.records, entries: answer.vocabulary.entries, uncounted: answer.uncountedEntries, masked: answer.masked, proposed: answer.identities.map((i) => [i.type, i.partsOnly === true]) };
}

const keysOf = (world: World): TagKeys => world.custody.openRoot(WORKSPACE, world.root);
const nameTag = (world: World, type: NameType, canonical: string) => `[${type}_${identify(keysOf(world), type, canonical).id}]`;
const valueTag = (world: World, category: Reading, value: string) => `[IDENTIFIER_${identify(keysOf(world), 'IDENTIFIER', modelValueCanonical(category, value)).id}]`;
const zones = (written: Written) => written.records.map((r) => r.zone);
/** The key's field told with what the rows store of it. */
const told = (...stored: string[]): TypedKey[] => [{ field: 'zone', stored }];

// @lesson -- red with a key's value left as each record's own reading has it (mask.ts, keysWritten): the word in one record and its tag in the
// next, two units of one zone; red with the model asked of a key by itself, a text more a key.
test('@lesson a key\'s value that no row shows is written one way in every record of its write: hidden in all where one record\'s reading hides it, the word where none does; and the model reads what it would of any write', async () => {
    const world = await sealedWorld();
    // Read as a place where a price follows it.
    const ner = modelBeside([{ surface: 'rose\nprice', as: 'city' }]);
    const records = [{ zone: 'rose', note: 'idle' }, { zone: 'harbour', price: 'none' }, { zone: 'rose', price: 'none' }];
    const rose = nameTag(world, 'LOCATION', 'rose');
    assert.deepEqual(zones(await write(world, ner, records, undefined)), ['rose', 'harbour', rose], 'the control: the key\'s fields untold, each record as it reads it');
    const read = ner.texts.splice(0);
    assert.deepEqual(zones(await write(world, ner, records, told())), [rose, 'harbour', rose]);
    assert.deepEqual(ner.texts, read);
});

// @lesson -- red with the rows' writing not taken (recordKeys.ts, keyWritings, heldWritings): a tag turns into a word, or into another reading's
// tag, in a project whose rows hide the key: a second unit each time.
test('@lesson a key\'s value whose tag the type\'s rows hold takes it in every record, whatever a record reads of it, another type\'s or a part', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: 'rose', as: 'city' }]);
    const person = nameTag(world, 'PERSON', 'bertil');
    for (const tag of [person, nameTag(world, 'ORGANIZATION', 'bertil')]) assert.deepEqual(zones(await write(world, ner, [{ zone: 'Bertil' }, { zone: 'bertil' }], told(tag))), [tag, tag], 'the type the rows hold');
    const firm = nameTag(world, 'ORGANIZATION', canonicalName('Varnholt Mills Limited', 'ORGANIZATION'));
    assert.notEqual(firm.slice(-17), nameTag(world, 'PERSON', canonicalName('Varnholt Mills Limited', 'PERSON')).slice(-17), 'the control: a body\'s name is keyed as a body\'s');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Varnholt Mills Limited' }], told(firm))), [firm]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'rose' }], told(nameTag(world, 'PERSON', 'rose')))), [nameTag(world, 'PERSON', 'rose')], 'over the record\'s own reading of another');
    const code = valueTag(world, 'driving_licence', 'LB-1042');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'LB-1042' }], told(code))), [code], 'a value\'s tag, by the reading that keys it');
    // Another word's tag tells nothing of this one, nor a tag beside words this one does not write.
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'harbour' }], told(person, `gate ${person}`))), ['harbour']);
    const partly = modelBeside([{ surface: 'Rosmond', as: 'person' }]);
    assert.deepEqual(zones(await write(world, partly, [{ zone: 'Ada Rosmond' }], told())), [`Ada ${nameTag(world, 'PERSON', 'rosmond')}`], 'the control: a part');
    const whole = nameTag(world, 'PERSON', 'ada rosmond');
    assert.deepEqual(zones(await write(world, partly, [{ zone: 'Ada Rosmond' }], told(whole))), [whole]);
});

// @lesson -- red with a name's tag copied off the rows proposed as a reading's own (recordKeys.ts, heldWritings; spans.ts, withCopies): the type that a
// statement's line gave a shop, copied from its rows into the next record, would be settled by a record that says nothing of it.
test('@lesson a key that takes a name\'s tag off its type\'s rows proposes the name as one of no context; one that its record reads, whole', async () => {
    const world = await sealedWorld();
    const tag = nameTag(world, 'LOCATION', 'bertil');
    const copied = await write(world, NO_NAMES, [{ zone: 'Bertil' }], told(tag));
    assert.deepEqual([zones(copied), copied.proposed], [[tag], [['LOCATION', true]]]);
    const read = await write(world, modelBeside([{ surface: 'Bertil', as: 'city' }]), [{ zone: 'Bertil' }], told());
    assert.deepEqual([zones(read), read.proposed], [[tag], [['LOCATION', false]]], 'the control');
    // Its word written again in another field says no more of it.
    for (const word of ['Bertil', 'BERTIL']) {
        const again = await write(world, NO_NAMES, [{ zone: 'Bertil', note: `Then ${word} left` }], told(tag));
        assert.deepEqual([again.records.map((r) => r.note), again.proposed], [[`Then ${tag} left`], [['LOCATION', true]]], word);
    }
});

// @lesson -- red with a part that the rows hide taken for nothing, or its second tag for one of any word (recordKeys.ts, heldWritings); or with a
// stored value that holds a counted tag read for its identity's alone (readRows): the rows' own unit is left, or each record keeps a unit apart.
test('@lesson where the type\'s rows hide a part of a key each record keeps its own reading: each tag of the part one that its piece may take, and none of a value that holds a counted tag', async () => {
    const world = await sealedWorld();
    const [ada, bo, cleo] = ['ada', 'bo', 'cleo'].map((name) => nameTag(world, 'PERSON', name)), whole = valueTag(world, 'username', 'Ada and Bo');
    const ner = modelBeside([{ surface: 'Ada and Bo\nprice', as: 'username' }]);
    const both = async (...stored: string[]) => zones(await write(world, ner, [{ zone: 'Ada and Bo' }, { zone: 'Ada and Bo', price: 'none' }], told(...stored)));
    for (const stored of [[`${ada} and ${bo}`], [`${ada} and ${cleo}`, `${ada} and ${bo}`], [`${ada} and Bo`], [`Ada and ${bo}`, whole]]) assert.deepEqual(await both(...stored), ['Ada and Bo', whole], stored.join());
    for (const other of [[], [`${ada} and ${cleo}`], [`${ada} and [ADDRESS_${'b'.repeat(16)}_1]`], [`${ada} or ${bo}`]]) assert.deepEqual(await both(...other), [whole, whole], other.join());
});

// @lesson -- red with a key that the rows show as a word written one way (recordKeys.ts, staysAsRead; mask.ts, keysWritten): whichever way it were,
// a part of its rows would leave its unit, and a filter by it lose them; red with what another key hides carried into it, or into its other field.
test('@lesson a key\'s value that the type\'s rows show as a word, in any case and whether or not others hold a tag of it, stays as each record reads it, whatever another key of its write hides', async () => {
    const world = await sealedWorld();
    const code = valueTag(world, 'driving_licence', 'LB-1042'), person = nameTag(world, 'PERSON', 'bertil');
    const ner = modelBeside([{ surface: 'LB-1042\nprice', as: 'driving_licence' }]);
    const records = [{ zone: 'LB-1042', note: 'LB-1042 is out' }, { zone: 'LB-1042', price: 'none', note: 'LB-1042 is out' }];
    const asRead = (await write(world, ner, records, undefined)).records;
    assert.deepEqual(asRead.map((r) => r.zone), ['LB-1042', code], 'the control');
    for (const stored of [['LB-1042'], ['lb-1042'], ['LB-1042', code], [code, 'LB-1042']]) assert.deepEqual((await write(world, ner, records, told(...stored))).records, asRead, stored.join(' '));
    assert.deepEqual(zones(await write(world, ner, records, told(code))), [code, code], 'the control: hidden in every row');
    const names = [{ zone: 'Bertil' }, { zone: 'gate Bertil' }];
    assert.deepEqual(zones(await write(world, NO_NAMES, names, told(person, 'gate Bertil'))), [person, 'gate Bertil']);
    assert.deepEqual(zones(await write(world, NO_NAMES, names, told(person))), [person, `gate ${person}`], 'the control: a name is carried into a key that no row shows');
    // In two fields of the key, of which one shows it.
    const both = [{ zone: 'Bertil', stops: ['Bertil', 'quay'] }];
    const rows = (...zone: string[]): TypedKey[] => [{ field: 'zone', stored: zone }, { field: 'stops', stored: [person] }];
    assert.deepEqual((await write(world, NO_NAMES, both, rows('bertil'))).records, both);
    assert.deepEqual((await write(world, NO_NAMES, both, rows())).records, [{ zone: person, stops: [person, 'quay'] }], 'the control: shown in none');
});

// @lesson -- red with one of two tags that the rows hold taken for every record (recordKeys.ts, keyWritings): the rows under the other, which a filter
// found as a question, are lost to it; red with a record that reads nothing left in clear beside them, or under whichever tag the rows told first: a
// third unit, or one a write.
test('@lesson a key\'s value that the type\'s rows hold under two tags stays under the one that a record reads, and takes the same one of theirs, in whatever order they come, where a record reads none', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: 'LB-1042\nprice', as: 'driving_licence' }, { surface: '1042\nnote: part', as: 'driving_licence' }]);
    const records = [{ zone: 'LB-1042', note: 'idle' }, { zone: 'LB-1042', price: 'none' }];
    const licence = valueTag(world, 'driving_licence', 'LB-1042'), handle = valueTag(world, 'username', 'LB-1042');
    const firm = nameTag(world, 'ORGANIZATION', canonicalName('LB-1042', 'ORGANIZATION'));
    for (const [one, other] of [[licence, handle], [firm, handle]] as const) {
        const [first, second] = zones(await write(world, ner, records, told(one, other)));
        assert.ok(first === one || first === other, String(first));
        assert.equal(second, licence);
        assert.deepEqual(zones(await write(world, ner, records, told(other, one))), [first, licence]);
    }
    assert.deepEqual(zones(await write(world, ner, records, told(handle))), [handle, handle], 'the control: under one');
    // A record that hides a part alone: each its own reading, and in another field, whose rows hold one of the two, that one.
    const part = zones(await write(world, ner, [...records, { zone: 'LB-1042', note: 'part' }], told(firm, handle)));
    assert.deepEqual(part, ['LB-1042', licence, `LB-${valueTag(world, 'driving_licence', '1042')}`]);
    const stops = await write(world, NO_NAMES, [{ zone: 'LB-1042', stops: ['LB-1042'] }], [{ field: 'zone', stored: [firm, licence] }, { field: 'stops', stored: [handle] }]);
    assert.deepEqual(stops.records[0]!.stops, [handle]);
});

// @lesson -- red with rows not told to the end taken for the whole of them (recordKeys.ts, staysAsRead and keyWritings): one of those not told may show
// the word, or hold another tag of it.
test('@lesson of rows not told to the end each record keeps its own reading of a key: whatever tag was told, where words may be missing; where tags alone may, of a value whose tag was not told', async () => {
    const world = await sealedWorld();
    const code = valueTag(world, 'driving_licence', 'LB-1042');
    const ner = modelBeside([{ surface: 'LB-1042\nprice', as: 'driving_licence' }]);
    const zone = async (cut: TypedKey['cut'], ...stored: string[]) => zones(await write(world, ner, [{ zone: 'LB-1042', note: 'idle' }, { zone: 'LB-1042', price: 'none' }],
        [{ field: 'zone', stored, ...(cut === undefined ? {} : { cut }) }]));
    const asRead = ['LB-1042', code], one = [code, code];
    assert.deepEqual([await zone(undefined), await zone('tags'), await zone('words')], [one, asRead, asRead]);
    assert.deepEqual([await zone(undefined, code), await zone('tags', code), await zone('words', code)], [one, one, asRead]);
});

// @lesson -- red with the tag of a part written in every record (recordKeys.ts, keyWritings): a filter by the value, which reads no name in it where
// nothing stands beside, finds none of them; red with a whole value's reading not taken in the record that hides a part, or none.
test('@lesson a key takes the tag of its whole value alone: of two records\' readings the whole\'s is written in both, though the other hides a part; where a part is all that one hides, or that the rows hold, each record keeps its own', async () => {
    const world = await sealedWorld();
    const value = 'LB-1042 Bertil', whole = valueTag(world, 'driving_licence', value), part = `LB-1042 ${valueTag(world, 'driving_licence', 'Bertil')}`;
    const ner = modelBeside([{ surface: `${value}\nprice`, as: 'driving_licence' }, { surface: 'Bertil\nnote', as: 'driving_licence' }]);
    const [hidden, partly, shown] = [{ zone: value, price: 'none' }, { zone: value, note: 'idle' }, { zone: value }];
    const key = async (records: ReadonlyArray<Readonly<Record<string, unknown>>>, ...stored: string[]) => zones(await write(world, ner, records, told(...stored)));
    for (const records of [[hidden, partly, shown], [shown, partly, hidden]]) assert.deepEqual(await key(records), [whole, whole, whole]);
    assert.deepEqual(await key([partly, shown]), [part, value]);
    for (const stored of [[part], [part, whole]]) assert.deepEqual(await key([hidden, partly, shown], ...stored), [whole, part, value], 'the rows hold a part');
    assert.deepEqual(await key([partly, shown], whole), [whole, whole], 'the control: the whole');
});

// @lesson -- red with the word `self` read as any other in a key (ingestMask.ts, wordsOf and keysOf): under a tag, which every row then takes, the
// core reads no writer's own word there (storeReads.ts, keysSelf), and what two writers say of themselves is one thing's.
test('@lesson the word self in a key is the core\'s own, under no tag, whatever a record or the rows read of it; in another case, a surname\'s too, it stays as its record reads it', async () => {
    const world = await sealedWorld();
    const handle = valueTag(world, 'username', 'self');
    const ner = modelBeside([{ surface: 'self', as: 'username' }, { surface: 'Bertil', as: 'person' }]);
    for (const stored of [[], [handle], ['self', handle]]) {
        const { records } = await write(world, ner, [{ zone: 'self', stops: ['self', 'Bertil'], note: 'of self' }, { zone: ' self ' }], [...told(...stored), { field: 'stops', stored }]);
        assert.deepEqual(records, [{ zone: 'self', stops: ['self', nameTag(world, 'PERSON', 'bertil')], note: `of ${handle}` }, { zone: ' self ' }], JSON.stringify(stored));
    }
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'self' }], undefined)), [handle], 'the control: in a field that is no key\'s');
    const surname = nameTag(world, 'PERSON', 'self');
    const besideAPrice = modelBeside([{ surface: 'Self\nprice', as: 'person' }]);
    for (const [record, zone] of [[{ price: 'none' }, surname], [{ note: 'idle' }, 'Self']] as const) assert.deepEqual(zones(await write(world, besideAPrice, [{ zone: 'Self', ...record }], told(surname))), [zone], `a surname as its record reads it, ${zone}`);
});

// @lesson -- red with a key's surname kept from the coreference (mask.ts, plan): an erasure of the person leaves the records that name her by it.
test('@lesson a surname that is a key takes the identity of the full name that its write ties it to, as any other surname, whatever the rows hold; its own beside no full name', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: 'Ada Rosmond', as: 'person' }, { surface: 'Rosmond', as: 'person' }]);
    const full = nameTag(world, 'PERSON', 'ada rosmond'), own = nameTag(world, 'PERSON', 'rosmond');
    const key = async (note: string, ...stored: string[]) => zones(await write(world, ner, [{ zone: 'harbour', note }, { zone: 'Rosmond' }], told(...stored)))[1];
    for (const stored of [[], [own], [full], [full, own]]) assert.equal(await key('Ada Rosmond came', ...stored), full, JSON.stringify(stored));
    for (const stored of [[], [full]]) assert.equal(await key('nobody came', ...stored), own, JSON.stringify(stored));
});

// @lesson -- red with a record's reading taken over another's of another type (recordKeys.ts, keyWritings): the name that one record hides leaves in
// clear to whoever may read codes and no names.
test('@lesson of two records\' readings of a key the wider is written in both only under a tag of the same type: each family of tags has its own exit in clear', async () => {
    const world = await sealedWorld();
    const read = async (as: Reading) => zones(await write(world, modelBeside([{ surface: 'Rosmond\nnote: left', as: 'person' }, { surface: 'Ada.Rosmond\nnote: clerk', as }]),
        [{ zone: 'Ada.Rosmond', note: 'left' }, { zone: 'Ada.Rosmond', note: 'clerk' }], told()));
    const part = `Ada.${nameTag(world, 'PERSON', 'rosmond')}`, handle = valueTag(world, 'username', 'Ada.Rosmond');
    assert.deepEqual(await read('username'), [part, handle], 'a name and a handle: each as its record reads it');
    const whole = nameTag(world, 'PERSON', canonicalName('Ada.Rosmond', 'PERSON'));
    assert.deepEqual(await read('person'), [whole, whole], 'the control: two readings of a name, the wider');
    assert.deepEqual(zones(await write(world, modelBeside([{ surface: 'Rosmond', as: 'person' }]), [{ zone: 'Ada.Rosmond' }], told(handle))), [handle], 'and the tag the rows hold, of any type');
    // The type is the tag's, which its identity's readings in the text decide, and not that of the reading there: a firm's here, a person's in the notes.
    const small = modelBeside([{ surface: 'rosmond\nnote: left', as: 'person' }, { surface: 'ada.rosmond\nnote: clerk', as: 'organization' }, { surface: 'note: ada.rosmond', as: 'person' }]);
    const notes = [{ zone: 'ada.rosmond', note: 'left' }, { zone: 'ada.rosmond', note: 'clerk' }, { zone: 'quay', note: 'ada.rosmond' }, { zone: 'quay', note: 'ada.rosmond' }];
    assert.deepEqual(zones(await write(world, small, notes, told())), [whole, whole, 'quay', 'quay']);
});

// @lesson -- red with a counted tag, a card's or a URL's writing taken for every record (recordKeys.ts, steady): its number is the write's own,
// so that each write would still be a unit of its own, and an amount would leave under another family's exit.
test('@lesson a key that a record reads as a sum, an address, a birth date, a card or a link stays as each record reads it, whatever tag the rows hold', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: '77120', as: 'amount' }]);
    const [first, second] = zones(await write(world, ner, [{ zone: '77120', price: '1040' }, { zone: '77120', price: '3' }], told())) as string[];
    assert.match(first!, /^\[AMOUNT_[0-9a-f]{16}_\d+\]$/u);
    assert.equal(second, first, 'one text, one value: its number the write\'s own');
    const [kept] = zones(await write(world, modelBeside([{ surface: 'Quay', as: 'street' }]), [{ zone: 'Quay' }], told(nameTag(world, 'PERSON', 'quay')))) as string[];
    assert.match(kept!, /^\[ADDRESS_[0-9a-f]{16}_\d+\]$/u, 'an address under no name\'s exit, though the rows hold a name\'s tag of it');
    assert.deepEqual(zones(await write(world, NO_NAMES, [{ zone: '4111 1111 1111 1111', price: '3' }], told())), ['[CARD_*1111]']);
    const link = 'https://intranet/staff/ada-rosmond';
    const named = modelBeside([{ surface: 'Ada Rosmond', as: 'person' }]);
    // The rows hold the person's own tag in the link; beside her name the link keeps its writing's, by which it comes back as it was written.
    const ada = nameTag(world, 'PERSON', 'ada rosmond');
    const beforeHer = (await write(world, named, [{ zone: link, note: 'Ada Rosmond' }], undefined)).records[0]!;
    assert.deepEqual([beforeHer.note, /^https:\/\/intranet\/staff\/\[PERSON_[0-9a-f]{16}\]$/u.test(String(beforeHer.zone)), String(beforeHer.zone).endsWith(ada)], [ada, true, false], 'the control');
    for (const stored of [[], [`https://intranet/staff/${ada}`]]) assert.deepEqual((await write(world, named, [{ zone: link, note: 'Ada Rosmond' }], told(...stored))).records, [beforeHer], stored.join());
});

// @lesson -- red with a list taken as one value (recordKeys.ts and ingestMask.ts, keysOf), with a field's rows told for another's, or with a
// field that is no key's written as one: each item one writing, each field its own rows.
test('@lesson each item of a key\'s list takes its one writing, each field by its own rows, and a field that is none of the key\'s stays as its record reads it', async () => {
    const world = await sealedWorld();
    const code = valueTag(world, 'driving_licence', 'LB-1042'), person = nameTag(world, 'PERSON', 'bertil');
    const ner = modelBeside([{ surface: 'LB-1042\nstops', as: 'driving_licence' }]);
    const records = [{ stops: ['LB-1042', 'quay'] }, { stops: ['quay', 'LB-1042'] }];
    const stops = async (key: readonly TypedKey[] | undefined) => (await write(world, ner, records.map((r) => ({ zone: 'harbour', ...r })), key)).records.map((r) => r.stops);
    assert.deepEqual(await stops([{ field: 'stops', stored: [] }]), [[code, 'quay'], ['quay', code]]);
    for (const key of [undefined, told()]) assert.deepEqual(await stops(key), [[code, 'quay'], ['quay', 'LB-1042']], 'the control: no field of the key');
    const rows = await write(world, NO_NAMES, [{ zone: 'Bertil', stops: ['Ada'] }], [{ field: 'zone', stored: [nameTag(world, 'PERSON', 'ada')] }, { field: 'stops', stored: [person] }]);
    assert.deepEqual(rows.records, [{ zone: 'Bertil', stops: ['Ada'] }], 'the tag of another field\'s rows tells nothing of this one');
});

// @lesson -- red with what a key hides left where the write writes it again (recordKeys.ts, writtenAgain; mask.ts, keysWritten): a record whose
// key is a tag and whose note says the word tells whose tag it is, and unmasks it wherever else it stands.
test('@lesson what a key hides is hidden wherever else its write\'s words write it, whole and in any case: in another field, in a list, in another record; a longer word, a number, a part of another key and a hidden name\'s small letters stay', async () => {
    const world = await sealedWorld();
    const code = valueTag(world, 'driving_licence', 'LB-1042');
    const records = [
        { zone: 'LB-1042', note: 'Lift LB-1042 is out: (lb-1042), not LB-10421 nor XLB-1042', stops: ['quay', 'LB-1042', 'gate LB-1042'] },
        { zone: 'gate LB-1042', price: 'LB-1042', count: 1042 }, { zone: 'lb-1042', note: 'harbour' },
    ];
    const hidden = [
        { zone: code, note: `Lift ${code} is out: (${code}), not LB-10421 nor XLB-1042`, stops: ['quay', code, `gate ${code}`] },
        { zone: 'gate LB-1042', price: code, count: 1042 }, { zone: code, note: 'harbour' },
    ];
    assert.deepEqual((await write(world, NO_NAMES, records, told(code))).records, hidden, 'as the rows hold it');
    const read = modelBeside([{ surface: 'LB-1042\ncount', as: 'driving_licence' }]);
    assert.deepEqual((await write(world, read, [...records, { zone: 'LB-1042', count: 7 }], told())).records, [...hidden, { zone: code, count: 7 }], 'as one record reads it');
    // Whatever the project leaves in clear: its rows hold the tag from before.
    const username = valueTag(world, 'username', 'LB-1042');
    const handles = modelBeside([{ surface: 'LB-1042', as: 'username' }]);
    const kept = async (stored: string[]) => (await write(world, handles, [{ zone: 'LB-1042', note: 'LB-1042 is out' }], told(...stored), { off: ['username'] })).records;
    assert.deepEqual(await kept([username]), [{ zone: username, note: `${username} is out` }]);
    assert.deepEqual(await kept([]), [{ zone: 'LB-1042', note: 'LB-1042 is out' }], 'the control');
    // A place that a longer reading hides already stays as it is hidden.
    const street = modelBeside([{ surface: 'LB-1042 Quay Lane', as: 'street' }]);
    assert.match(String((await write(world, street, [{ zone: 'LB-1042', note: 'at LB-1042 Quay Lane' }], told(code))).records[0]!.note), /^at \[ADDRESS_[0-9a-f]{16}_1\]$/u);
    assert.deepEqual((await write(world, NO_NAMES, records, told())).records, records, 'the control: a code that nothing hides');
    // A name is carried as in any text: its small letters are a word's, unless its key writes it so.
    const person = nameTag(world, 'PERSON', 'bertil');
    const notes = async (...zones: string[]) => (await write(world, NO_NAMES, zones.map((zone) => ({ zone, note: 'Bertil, bertil' })), told(person))).records.map((r) => r.note);
    assert.deepEqual(await notes('Bertil'), [`${person}, bertil`]);
    for (const zones of [['bertil'], ['Bertil', 'bertil'], ['bertil', 'Bertil']]) assert.deepEqual(await notes(...zones), zones.map(() => `${person}, ${person}`), zones.join(' '));
    // A copy is no reading that carries the name: its small letters, first in the text, would be all the places it is looked for in.
    const city = nameTag(world, 'LOCATION', canonicalName('\u0130zmir', 'LOCATION')), small = 'i\u0307zmir';
    assert.deepEqual(zones(await write(world, NO_NAMES, [{ zone: 'gate \u0130zmir', note: small }, { zone: '\u0130zmir' }, { zone: small }], told(city))), [`gate ${city}`, city, city]);
    // A number that a key hides: its digits in words, and none of a field of numbers.
    const number = valueTag(world, 'driving_licence', '1042');
    assert.deepEqual((await write(world, NO_NAMES, [{ zone: '1042', note: 'Bay 1042', count: 1042 }], told(number))).records, [{ zone: number, note: `Bay ${number}`, count: 1042 }]);
});

// @lesson -- red with a key's second reading, beside what the write's other keys hide, taken for its first (recordKeys.ts, keyWritings): the first
// name that another key hides, carried into the code that holds it, or into a link of the code's, leaves the rest of the code in clear.
test('@lesson a key read again beside what another key hides hides no less than before, and in a link that it holds what the other hides', async () => {
    const world = await sealedWorld();
    const first = nameTag(world, 'PERSON', 'ada');
    for (const [value, as, tag] of [['Ada 77-B', 'driving_licence', valueTag(world, 'driving_licence', 'Ada 77-B')], ['Ada Rosmond', 'person', nameTag(world, 'PERSON', 'ada rosmond')]] as const) {
        const ner = modelBeside([{ surface: `${value}\nprice`, as }]);
        const asked = [{ zone: value }, { zone: value, price: 'none' }, { zone: 'Ada' }];
        assert.deepEqual(zones(await write(world, ner, asked, told(first))), [tag, tag, first], value);
        // Held under two tags of the whole, one that no record reads; a name read in one record is read in every one.
        const other = valueTag(world, 'username', value);
        assert.deepEqual(zones(await write(world, ner, asked, told(first, other, tag))), [as === 'person' ? tag : other, tag, first], `${value}, two`);
    }
    const link = 'Bay 7 https://intranet/staff/ada-rosmond', full = nameTag(world, 'PERSON', 'ada rosmond');
    const linked = async (ner: NerPort) => zones(await write(world, ner, [{ zone: link }, { zone: link, price: 'none' }, { zone: 'Ada Rosmond' }], told(full)));
    const code = valueTag(world, 'driving_licence', link), carried = /^Bay 7 https:\/\/intranet\/staff\/\[PERSON_[0-9a-f]{16}\]$/u;
    assert.deepEqual(await linked(modelBeside([{ surface: `${link}\nprice`, as: 'driving_licence' }])), [code, code, full]);
    assert.deepEqual((await linked(NO_NAMES)).map((zone) => carried.test(String(zone))), [true, true, false]);
});

// @lesson -- red with no entry of how a row writes its key (recordKeys.ts, keyEntries), with one that ties a hidden key to its word, or with the
// entries of another type's or field's key taken for this one's: a filter asks what no row holds, or the core learns whose word a tag is; red with
// a tag said the only one of a value that the type's rows hold under another too, or may: a filter would ask the one, and find none of the others;
// red with a tag that stands there beside signs, or beside words, said of no field: a filter by the value asks a text that no row holds, or the word
// that fewer show; red with one of two tags said so: an erasure of the other's identity would leave it.
test('@lesson a typed write\'s vocabulary says how its rows write each field of their key: the identity\'s tag that they hold whole, and whether the type\'s rows, told to the end, hold the value under no other; that the field holds it, with what stands around it in clear; the word that they show, and whether these were told so; none of a sum or of a value under two tags', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const person = identify(keys, 'PERSON', 'bertil').id;
    const of = { type: 'zone_price', field: 'zone' };
    const ner = modelBeside([{ surface: 'Bertil', as: 'person' }, { surface: '77120', as: 'amount' }]);
    /** The entries of a write that its text does not give. */
    const own = (written: Written) => { const text = new Set(maskedTextEntries(keys, written.masked).vocabulary.entries); return written.entries.filter((entry) => !text.has(entry)); };
    const tag = (alone: boolean) => keyTagEntry(keys, of, { type: 'PERSON', id: person }, 'Bertil', alone), word = (clear: string, told: boolean) => keyWordEntry(keys, of, clear, told);
    const inField = keyFieldEntry(keys, of, { type: 'PERSON', id: person });
    const both = await write(world, ner, [{ zone: 'Bertil', price: '7' }, { zone: 'LB [1042]', price: '7' }, { zone: 'LB [1042]', price: '8' }], told());
    assert.deepEqual(own(both).sort(), [tag(true), inField, word('LB [1042]', true)].sort(), 'the tag, of its value and of the field, and the word as it was written, each once');
    assert.ok(![word('Bertil', true), word('Bertil', false), entryOf(keys, 'bertil')].some((entry) => both.entries.includes(entry)), 'nothing of the word the tag hides');
    assert.deepEqual(both.entries, [...both.entries].sort(), 'in their order');
    assert.deepEqual(own(await write(world, modelBeside([{ surface: 'Bertil', as: 'person' }, { surface: 'Quennell', as: 'city' }, { surface: '77120', as: 'amount' }]), [{ zone: '77120', price: '7' }, { zone: 'Bertil, Quennell', price: '7' }], told())), [], 'none of a sum, nor of two tags');
    for (const [value, around] of [['(Bertil)', ['(', ')']], ['Bertil!', ['', '!']], ['\u27e6Bertil', ['\u27e6', '']], ['gate Bertil, 7', ['gate ', ', 7']]] as const) assert.deepEqual(own(await write(world, ner, [{ zone: value, price: '7' }], told())), [keyFieldEntry(keys, of, { type: 'PERSON', id: person }, around)], value);
    assert.deepEqual(own(await write(world, ner, [{ zone: 'LB 1042', price: '7' }], undefined)), [], 'none of a field that is no key\'s');
    const literal = `[PERSON_${'0'.repeat(16)}]`;
    for (const stored of [[], [literal]]) assert.deepEqual(own(await write(world, ner, [{ zone: literal, price: '7' }], told(...stored))), [word(literal, true)], 'a text\'s letters, as they were written and not as the text escapes them, whatever tag the rows hold');
    // Beside the type's rows: a second tag, or a part's, of the value; or rows not told to the end.
    const beside = async (cut: TypedKey['cut'], ...stored: string[]) => own(await write(world, ner, [{ zone: 'quay' }, { zone: 'Bertil' }], [{ field: 'zone', stored, ...(cut === undefined ? {} : { cut }) }]));
    for (const stored of [[], ['Quay'], ['Bertil'], [nameTag(world, 'PERSON', 'ada')], [nameTag(world, 'PERSON', 'bertil')]]) assert.deepEqual(await beside(undefined, ...stored), [tag(true), inField, word('quay', true)].sort(), stored.join());
    for (const cut of ['tags', 'words'] as const) assert.deepEqual(await beside(cut, 'quay'), [tag(false), inField, word('quay', false)].sort(), cut);
    assert.deepEqual(own(await write(world, ner, [{ zone: 'Bertil' }], told(nameTag(world, 'ORGANIZATION', 'bertil'), nameTag(world, 'PERSON', 'bertil')))), [tag(false), inField].sort());
    const halves = modelBeside([{ surface: 'Rosmond\nnote: left', as: 'person' }, { surface: 'Ada.Rosmond\nnote: clerk', as: 'username' }]);
    const [left, clerk] = ['left', 'clerk'].map((note) => ({ zone: 'Ada.Rosmond', note }));
    const login = { type: 'IDENTIFIER', id: idOf(valueTag(world, 'username', 'Ada.Rosmond')) } as const;
    const handle = (alone: boolean) => [keyTagEntry(keys, of, login, 'Ada.Rosmond', alone), keyFieldEntry(keys, of, login)].sort();
    const part = `Ada.${nameTag(world, 'PERSON', 'rosmond')}`, itsPart = keyFieldEntry(keys, of, { type: 'PERSON', id: identify(keys, 'PERSON', 'rosmond').id }, ['Ada.', '']);
    for (const [records, stored, alone, more] of [[[clerk!], [], true, []], [[left!, clerk!], [], false, [itsPart]], [[clerk!], [part], false, []]] as const) assert.deepEqual(own(await write(world, halves, records, told(...stored))), [...handle(alone), ...more].sort(), JSON.stringify([records, stored]));
    const lists = await write(world, ner, [{ zone: 'quay', stops: ['Bertil', 'quay'] }], [{ field: 'stops', stored: [] }]);
    assert.deepEqual(own(lists).sort(), [keyTagEntry(keys, { ...of, field: 'stops' }, { type: 'PERSON', id: person }, 'Bertil', true), keyFieldEntry(keys, { ...of, field: 'stops' }, { type: 'PERSON', id: person }), keyWordEntry(keys, { ...of, field: 'stops' }, 'quay', true)].sort(), 'a list\'s, item by item');
    const names = [of, { ...of, field: 'stops' }, { ...of, type: 'lamp' }];
    assert.equal(new Set(names.flatMap((name) => [true, false].flatMap((alone) => [keyWordEntry(keys, name, 'quay', alone), ...(['PERSON', 'LOCATION'] as const).flatMap((type) => [keyTagEntry(keys, name, { type, id: person }, 'quay', alone), keyFieldEntry(keys, name, { type, id: person })])]))).size, 24, 'each type\'s and field\'s own');
    // Which of the two an entry is, its reader without the key cannot tell: one form, and nothing that two tags of a field have in common.
    for (const told of [true, false]) assert.match(word('quay', told), /^2word[A-Za-z0-9_-]{16}$/u);
    const other = { type: 'PERSON', id: '0'.repeat(16) } as const;
    for (const [mine, others] of [[tag(true), keyTagEntry(keys, of, other, 'Bertil', true)], [inField, keyFieldEntry(keys, of, other)]] as const) assert.notEqual(mine.slice(-4), others.slice(-4));
    const sides = [['', ''], ['#', ''], ['', '#'], ['#', '#'], ['##', ''], ['gate ', ''], ['', 'gate ']] as const;
    assert.equal(new Set(sides.map((around) => keyFieldEntry(keys, of, other, around))).size, sides.length, 'what stands on each side');
});

// @lesson -- red with an entry of a word, or of a tag, that changes where the other comes to stand in its field (recordKeys.ts, keyEntries): of the tags
// that came with the change, the core reads which hides the word.
test('@lesson what a record says of its key in clear is the same whatever tag of the word the type\'s rows hold, and of its tag whatever word they show', async () => {
    const world = await sealedWorld();
    const code = valueTag(world, 'driving_licence', 'LB-1042');
    const says = async (ner: NerPort, ...stored: string[]) => { const { records, entries, uncounted } = await write(world, ner, [{ zone: 'LB-1042' }], told(...stored)); return { records, entries, uncounted }; };
    const [none, reads] = [NO_NAMES, modelBeside([{ surface: 'LB-1042', as: 'driving_licence' }])];
    const [word, tag] = [await says(none, 'LB-1042'), await says(reads, 'LB-1042')];
    assert.deepEqual([word.records, tag.records], [[{ zone: 'LB-1042' }], [{ zone: code }]], 'the control');
    for (const stored of [[], ['LB-1042', code], [code, 'lb-1042'], ['LB-1042', nameTag(world, 'PERSON', 'ada')]]) assert.deepEqual(await says(none, ...stored), word, stored.join());
    for (const stored of [[], [code], [code, 'LB-1042']]) assert.deepEqual(await says(reads, ...stored), tag, stored.join());
});

// @lesson -- red with the line of a key that a record shows counted among the stores' phrases (recordKeys.ts, keyEntries; ingestMask.ts): a filter would
// read it as one of a version before, which says nothing of its key; red with it left out of the text's own entries, by which a later call names it.
test('@lesson the line on which a record shows its key is no phrase that the stores count, a list\'s and a field\'s of several words too, and still vouches for the text; that of a field which is no key\'s is one', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const phrase = (text: string) => entryOf(keys, text);
    const { entries, uncounted } = await write(world, NO_NAMES, [{ zone: 'Pier 4 of the North', stops: ['quay', 'lock'], note: 'quay' }], [{ field: 'zone', stored: [] }, { field: 'stops', stored: [] }]);
    const lines = ['zone: pier 4', 'stops: quay', 'stops: lock'].map(phrase);
    assert.deepEqual([lines.filter((line) => entries.includes(line)), uncounted], [[], [...lines].sort()]);
    for (const counted of ['note: quay', 'pier 4 of', 'quay']) assert.ok(entries.includes(phrase(counted)), counted);
    assert.deepEqual([linePhrase('unit_of_measure', 'Pier 4 of the North'), linePhrase('unit_of_measure', 'quay'), linePhrase('zone', '--')], ['measure: pier 4', 'measure: quay', null]);
});

/** The masker's dependencies of a question, as a tool's call reads it. */
function questionDeps(world: World, ner: NerPort = NO_NAMES, known: ReadonlyArray<readonly [string, NameType]> = []): MaskDeps {
    return productMaskDeps({ ner, keys: keysOf(world), rootGeneration: 0, random, knownTypes: new Map(known), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE, registryGeneration: 0 });
}
/** A summary of these entries, the keys' in their own list, as the core hands it. */
const vocabularyOf = (entries: readonly string[], ids: Iterable<string> = []): QuestionVocabulary => {
    const isKey = new RegExp(VOCABULARY_KEY_ENTRY);
    return { entries: new Set(entries.filter((entry) => !isKey.test(entry))), keys: new Set(entries.filter((entry) => isKey.test(entry))), ids: new Set(ids) };
};
const idOf = (tag: string) => { const [read] = parseTags(tag); return read?.kind === 'tier12' ? read.id : ''; };

// @lesson -- red with a filter's value masked as a question of it alone (question.ts, maskFieldValue): `LB-1042` reads as a licence's number, so
// the filter asks a tag no row holds while every row shows the code; and a key the rows hide is asked in clear, or under another reading's tag.
test('@lesson a filter asks a key as its rows write it: under the tag they hold, of whichever reading, else in clear where they show the word, whatever tag of it other texts hold; and by another field, or another type, as before', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const ner = modelBeside([{ surface: 'LB-1042', as: 'driving_licence' }, { surface: 'Bertil', as: 'organization' }]);
    const licence = valueTag(world, 'driving_licence', 'LB-1042'), person = nameTag(world, 'PERSON', 'bertil'), organization = nameTag(world, 'ORGANIZATION', 'bertil');
    const ask = async (value: string, vocabulary: QuestionVocabulary, by = of) => (await maskFieldValue(by, value, questionDeps(world, ner), vocabulary, signal())).masked;
    const word = keyWordEntry(keys, of, 'LB-1042', true);
    assert.equal(await ask('LB-1042', vocabularyOf([word])), 'LB-1042');
    assert.equal(await ask('lb-1042', vocabularyOf([word], [idOf(licence)])), 'lb-1042', 'a page\'s tag of it no matter');
    for (const by of [{ ...of, field: 'note' }, { ...of, type: 'lamp' }]) assert.equal(await ask('LB-1042', vocabularyOf([word]), by), licence, JSON.stringify(by));
    // The tag the rows hold, of another reading than the question's; both held, the question's own.
    const held = (tag: string, type: NameType) => keyTagEntry(keys, of, { type, id: idOf(tag) }, 'Bertil', true);
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'PERSON'), ...maskedTextEntries(keys, 'Bertil is out').vocabulary.entries], [idOf(organization)])), person);
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'PERSON'), held(organization, 'ORGANIZATION')])), organization, 'both held: the question\'s own');
    for (const [ids, asked] of [[[], person], [[idOf(organization)], organization]] as const) assert.equal(await ask('Bertil', vocabularyOf([held(person, 'PERSON'), held(person, 'LOCATION')], ids)), asked, 'two others: one of them, or the question\'s own that the stores hold');
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'LOCATION')])), `[LOCATION_${idOf(person)}]`, 'under the type the rows hold it');
    // Brackets asked in clear are escaped as a text's: what a person writes as a tag is a text's letters, and no tag.
    for (const written of ['LB [1042]', person]) assert.equal(await ask(written, vocabularyOf([keyWordEntry(keys, of, written, true)], [idOf(person)])), escapeLiterals(written));
    assert.notEqual(escapeLiterals(person), person, 'the control');
});

// @lesson -- red with the entry of a word read as a phrase is, its white space one space (tags/vocabulary.ts, keyWordEntry): a name of two words that a
// row shows on two lines would go in clear by a filter of the one line, which that row does not answer and the row that hides it does.
test('@lesson a filter asks a word in clear where a row shows that very writing, letters\' case aside, as the store compares the two: a line\'s end is no space', async () => {
    const world = await sealedWorld();
    const [apart, name, of] = ['Sori\nTavane', 'Sori Tavane', { type: 'zone_price', field: 'zone' }];
    const ner = modelBeside([{ surface: name, as: 'person' }]);
    const [shown, hidden] = [await write(world, ner, [{ zone: apart }], told()), await write(world, ner, [{ zone: name }], told())];
    const tag = nameTag(world, 'PERSON', 'sori tavane');
    assert.deepEqual([zones(shown), zones(hidden)], [[apart], [tag]], 'the control: what the two rows hold');
    const ask = async (value: string, rows: readonly string[] = [...shown.entries, ...hidden.entries]) => (await maskFieldValue(of, value, questionDeps(world, ner), vocabularyOf(rows, [idOf(tag)]), signal())).masked;
    assert.deepEqual([await ask(name), await ask(apart), await ask('SORI\nTavane')], [tag, apart, 'SORI\nTavane']);
    assert.deepEqual([await ask(name, shown.entries), await ask(apart, shown.entries)], [tag, apart], 'beside the row that shows the other writing alone');
});

// @lesson -- red with one way asked of a key that the rows write more than one way, or may (question.ts, maskFieldValue): those that write it another
// way, a key of an earlier version's that nothing rewrites, are lost to the filter.
test('@lesson a filter by a key that its rows\' entries say both in clear and under a tag, or beside rows not told, or that a line of its field shows, by its first words, asks it as a question of it alone; of two tags, one that they say, where the stores hold none of the question\'s own', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const [value, long] = ['Bertil', 'Bertil Quay of the North'];
    const [spaced, joined] = ['Quay Nine', 'Quay_Nine'];
    const ner = modelBeside([value, long, joined].map((surface) => ({ surface, as: 'organization' as const })));
    const [tag, person] = [value, long].map((name) => nameTag(world, 'PERSON', canonicalName(name, 'PERSON'))) as [string, string];
    const own = nameTag(world, 'ORGANIZATION', 'bertil');
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    const entry = (held: string, alone: boolean, clear = value) => keyTagEntry(keys, of, { type: 'PERSON', id: idOf(held) }, clear, alone), word = (told: boolean) => keyWordEntry(keys, of, value, told);
    const ask = async (text: string, entries: readonly string[], ids: readonly string[] = [], by: AskedField = of) => (await maskFieldValue(by, text, questionDeps(world, ner), vocabularyOf(entries, ids), signal())).masked;
    assert.deepEqual([await ask(value, [entry(tag, true)]), await ask(value, [word(true)])], [tag, value], 'the controls: one way');
    for (const entries of [[word(false)], [entry(tag, true), word(true)], [entry(tag, true), word(false)], [entry(tag, false), word(true)], [entry(tag, false), word(false)], [word(true), word(false)]]) {
        assert.deepEqual([await ask(value, entries, [idOf(own)]), await ask(value, entries)], [own, value], entries.join(' '));
    }
    // Beside another tag of it, or rows that may hold one.
    assert.deepEqual([await ask(value, [entry(tag, false)]), await ask(value, [entry(tag, false)], [idOf(own)])], [tag, own]);
    assert.equal(await ask(value, [entry(tag, false), keyTagEntry(keys, of, { type: 'LOCATION', id: idOf(tag) }, value, true)], [idOf(own)]), `[LOCATION_${idOf(tag)}]`, 'the only one that a write told of every row says');
    // Shown by a row that says nothing of its key: the line of its field tells it, and no other text.
    for (const said of [[entry(tag, true)], [entry(tag, false)], [word(true)]]) {
        const [alone, beside] = [await ask(value, [...said, ...shows('Bertil is out, says the note: Bertil')], [idOf(own)]), await ask(value, [...said, ...shows('price: none\nzone: Bertil\nnote: out')], [idOf(own)])];
        assert.deepEqual([alone, beside], [said[0] === word(true) ? value : said[0] === entry(tag, true) ? tag : own, own], said.join());
    }
    const longer = [entry(person, true, long)], firm = nameTag(world, 'ORGANIZATION', canonicalName(long, 'ORGANIZATION'));
    assert.equal(await ask(long, [...longer, ...shows('zone: Bertil Dock')]), person);
    assert.equal(await ask(long, [...longer, ...shows(`zone: ${long}`)]), firm, 'the first words of a longer line');
    // A field of several words: the last of them, which each of its lines shows, and the value's first.
    const many = { ...of, field: 'unit_of_measure' }, measure = [keyTagEntry(keys, many, { type: 'PERSON', id: idOf(tag) }, value, true)];
    for (const [text, asked] of [[`unit_of_measure: ${tag}`, tag], [`unit_of_measure: ${value}`, own]] as const) assert.equal(await ask(value, [...measure, ...shows(text)], [idOf(own)], many), asked, text);
    // More than one line, as the rows' text writes them; and a value past a phrase's length, of whose line no entry says anything.
    const lines = 'Bertil\nQuay', past = 'B'.repeat(PHRASE_MOST_UNITS + 1);
    const rows = await write(world, NO_NAMES, [{ zone: lines }], undefined);
    const [under, pastTag] = [lines, past].map((name) => nameTag(world, 'PERSON', canonicalName(name, 'PERSON'))) as [string, string];
    assert.equal(await ask(lines, [entry(under, true, lines)]), under, 'the control');
    assert.notEqual(await ask(lines, [entry(under, true, lines), ...shows(rows.masked)]), under);
    assert.equal(await ask(past, [entry(pastTag, true, past)]), past);
    // Another spelling of the name, which other rows show: the entry of its tag is of the one that they hide.
    const quay = nameTag(world, 'PERSON', 'quay nine');
    for (const shown of [shows(`zone: ${joined}`), [keyWordEntry(keys, of, joined, true)]]) {
        assert.deepEqual([await ask(spaced, [entry(quay, true, spaced), ...shown]), await ask(joined, [entry(quay, true, spaced), ...shown])], [quay, joined]);
    }
    assert.equal(await ask(joined, [entry(quay, true, spaced), keyWordEntry(keys, of, joined, true)], [idOf(quay)]), joined);
});

// @lesson -- red with a part of a value asked as a whole one (question.ts, maskFieldValue): the rows that show it within a longer value are lost.
test('@lesson a filter by a part of a key asks the tag that its rows hold only where the stores show the part nowhere, on a line or not, and in clear where the rows say that they show it as a whole key', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const tag = nameTag(world, 'PERSON', 'bertil'), organization = nameTag(world, 'ORGANIZATION', 'bertil');
    const ner = modelBeside([{ surface: 'Bertil', as: 'organization' }]);
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    const ask = async (entries: readonly string[], ids: readonly string[] = []) => (await maskFieldValue({ ...of, part: true }, 'Bertil', questionDeps(world, ner), vocabularyOf(entries, ids), signal())).masked;
    const held = keyTagEntry(keys, of, { type: 'PERSON', id: idOf(tag) }, 'Bertil', true);
    for (const text of ['Bertil is out', 'zone: gate Bertil']) assert.equal(await ask([held, ...shows(text)]), 'Bertil', text);
    for (const text of ['zone: Bertillo', '']) assert.equal(await ask([held, ...shows(text)]), tag, text);
    for (const [text, asked] of [['price: 7\nBertil', 'Bertil'], ['zone: Bertil', organization]] as const) assert.equal(await ask([keyWordEntry(keys, of, 'Bertil', true), ...shows(text)], [idOf(organization)]), asked, text);
});

// @lesson -- red with a phrase that a summary cut at its bound does not hold taken for one that no store shows (heldTags.ts, storesOf): the rows
// that show a key, or those that hide it, are lost to a filter; red with every phrase of a cut summary taken for untold, one whose own word the
// summary, which tells those of one word first, does not hold: a project of many pages asks as if its keys' entries said nothing.
test('@lesson a filter asks by its key\'s entries however full the phrases\' room is; where that was cut before the words themselves, by the tag that they say, or the word where the question\'s own tag is held nowhere, and else as a question', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const ner = modelBeside([{ surface: 'Bertil', as: 'organization' }]);
    const [person, organization] = [nameTag(world, 'PERSON', 'bertil'), nameTag(world, 'ORGANIZATION', 'bertil')];
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    /** Phrases of three words, or of one, as many as make the room `n` full, beside these entries. */
    const filled = (words: 1 | 3, n: number, ...entries: string[]) => [...entries, ...Array.from({ length: n - vocabularyOf(entries).entries.size }, (_, i) => `${words}${String(i).padStart(20, '0')}`)];
    const ask = async (entries: readonly string[], ids: readonly string[] = []) => (await maskFieldValue(of, 'Bertil', questionDeps(world, ner), vocabularyOf(entries, ids), signal())).masked;
    const tag = keyTagEntry(keys, of, { type: 'PERSON', id: idOf(person) }, 'Bertil', true), word = keyWordEntry(keys, of, 'Bertil', true);
    // Their entry of its tag, of its word; and none, where the stores hold it as a handle.
    const handle = valueTag(world, 'username', 'Bertil');
    const told = [person, 'Bertil', 'Bertil', handle], cut = [person, 'Bertil', organization, organization];
    for (const [words, n, asked] of [[3, VOCABULARY_MOST_ENTRIES - 1, told], [3, VOCABULARY_MOST_ENTRIES, told], [1, VOCABULARY_MOST_ENTRIES - 1, told], [1, VOCABULARY_MOST_ENTRIES, cut]] as const) {
        const by = (...entries: string[]) => filled(words, n, ...entries);
        assert.deepEqual([await ask(by(tag)), await ask(by(word)), await ask(by(word), [idOf(organization)]), await ask(by(), [idOf(handle)])], asked, `${n} entries of ${words}`);
    }
    for (const words of [1, 3] as const) assert.equal(await ask(filled(words, VOCABULARY_MOST_ENTRIES, ...shows('Bertil is out'))), 'Bertil');
});

// @lesson -- red with the stores' own words not heard where no row says how it writes a key (question.ts, maskFieldValue): rows written before, and
// the fields that are no key, asked under a tag nobody holds beside a word that everybody reads; red with a tag they hold given up for the word.
test('@lesson where no row says how it writes a value, a filter asks what the stores hold: the question\'s own tag held, the tag; else the value where they show it whole, or on its field\'s line; else another reading\'s tag that they hold; else the question\'s', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    // A sum's sign after a number, letters in circles and a word past its bound: none is a word of the vocabulary's.
    const circled = [...'bertil'].map((letter) => String.fromCodePoint(letter.charCodeAt(0) - 97 + 0x24d0)).join('');
    const unread = [{ surface: '435 €', as: 'amount' }, { surface: '435$', as: 'amount' }, { surface: circled, as: 'person' }, { surface: '7'.repeat(PHRASE_MOST_UNITS + 1), as: 'driving_licence' }] as const;
    const ner = modelBeside([{ surface: 'LB-1042', as: 'driving_licence' }, { surface: '#435', as: 'username' }, { surface: 'Bertil', as: 'organization' }, ...unread]);
    const licence = valueTag(world, 'driving_licence', 'LB-1042');
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    const ask = async (value: string, vocabulary: QuestionVocabulary, known: ReadonlyArray<readonly [string, NameType]> = []) => (await maskFieldValue(of, value, questionDeps(world, ner, known), vocabulary, signal())).masked;
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-1042 is out'))), 'LB-1042', 'shown whole');
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-1042 is out'), [idOf(licence)])), licence, 'its tag held');
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-10 is out'))), licence, 'not shown');
    const handle = await ask('#435', vocabularyOf(shows('Bay 435 is out')));
    assert.match(handle, /^\[IDENTIFIER_[0-9a-f]{16}\]$/u, 'a value that begins with a sign, its number alone shown');
    assert.equal(await ask('#435', vocabularyOf(shows('zone: #435'))), '#435', 'shown on its field\'s line');
    assert.equal(await ask('#435', vocabularyOf(shows('zone: #435'), [idOf(handle)])), handle, 'and its tag held');
    for (const { surface } of unread) assert.match(await ask(surface, vocabularyOf([...shows('zone: 435'), ...shows(`zone: ${surface}`)])), /^\[(?:[A-Z]+_[0-9a-f]{16}(?:_1)?|REDACTED)\]$/u, surface);
    // Another reading's tag that the stores hold, a name's of the type the registry saved for it.
    const code = valueTag(world, 'username', 'LB-1042');
    assert.equal(await ask('LB-1042', vocabularyOf([], [idOf(code)])), code, 'the tag they hold, of another reading');
    assert.equal(await ask('quay', vocabularyOf([], [identify(keys, 'PERSON', 'quay').id]), [[identify(keys, 'PERSON', 'quay').id, 'LOCATION']]), nameTag(world, 'LOCATION', 'quay'));
    assert.equal(await ask('quay', vocabularyOf([], [])), 'quay');
    // But not where the stores show the words that it begins with: a value longer than a phrase, or that ends with a sign, may stand so in the field.
    for (const long of ['Friends of the Old Mill', 'Old Mill (north)']) {
        const held = nameTag(world, 'ORGANIZATION', canonicalName(long, 'ORGANIZATION')), known = [[idOf(held), 'ORGANIZATION']] as const;
        assert.deepEqual([await ask(long, vocabularyOf([], [idOf(held)]), known), await ask(long, vocabularyOf(shows(`zone: ${long}`), [idOf(held)]), known)], [held, long]);
    }
    // The ids at their bound: a tag may be among those cut, so that none is dropped.
    const many = Array.from({ length: VOCABULARY_MOST_IDS }, (_, n) => n.toString(16).padStart(16, '0'));
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-1042 is out'), many)), licence);
});

// @lesson -- red with the tag that a field holds of another spelling of its value heard by nobody (question.ts, maskFieldValue; keyFieldEntry): the rows
// that hide the one spelling are lost to a filter by the other, which other rows show, and those that hide a part of a value to one by the value that
// others show whole; red with it asked whole where the rows hold it beside the value's signs, or beside signs that no row has, or with a tag of the
// question's own that no store holds asked before it; red with a letter that no phrase reads, which the masking hides, shown among the signs.
test('@lesson a filter hears a tag that its field holds of the value, whatever is written around it: beside rows that show another spelling it asks as a question, and where the stores do not hold every tag of its own, that tag with the signs that the rows write beside it, the value\'s own, which show no letter, or none; in no other field, and never over a line that shows the value', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    const ner = modelBeside([{ surface: 'LB 1042', as: 'driving_licence' }, { surface: 'LB-1042', as: 'driving_licence' }, { surface: 'HZ449', as: 'username' }, { surface: 'Quennell', as: 'city' }, { surface: 'Ondine', as: 'city' }, { surface: '\u24c1\u24ca\u24b8\u24ce 52', as: 'person' }]);
    const ask = async (value: string, entries: readonly string[], ids: readonly string[] = [], by: AskedField = of) => (await maskFieldValue(by, value, questionDeps(world, ner), vocabularyOf(entries, ids), signal())).masked;
    // One key in two spellings: this one shown, the other hidden.
    const code = valueTag(world, 'driving_licence', 'LB-1042'), word = keyWordEntry(keys, of, 'LB 1042', true);
    const hidden = [keyTagEntry(keys, of, { type: 'IDENTIFIER', id: idOf(code) }, 'LB-1042', true), keyFieldEntry(keys, of, { type: 'IDENTIFIER', id: idOf(code) })];
    assert.deepEqual([await ask('LB 1042', [word, ...hidden], [idOf(code)]), await ask('LB 1042', [word], [idOf(code)])], [code, 'LB 1042'], 'and the control: no row of the field hides it');
    assert.equal(await ask('LB 1042', [keyWordEntry(keys, { ...of, field: 'note' }, 'LB 1042', true), ...hidden], [idOf(code)], { ...of, field: 'note' }), 'LB 1042', 'another field\'s');
    // A value with its signs, whose rows hold its word's tag between them: a tag that no store holds, the question's own, is asked of nobody.
    const place = nameTag(world, 'LOCATION', 'hz449'), login = valueTag(world, 'username', 'HZ449');
    const beside = (tag: string, signs: readonly [string, string]) => { const [held] = parseTags(tag); assert.ok(held?.kind === 'tier12'); return keyFieldEntry(keys, of, held, signs); };
    // A part of it hidden by some rows, as the question hides it by itself, beside others that show it whole; and beside other words.
    const depot = nameTag(world, 'LOCATION', 'quennell'), named = keyWordEntry(keys, of, 'Depot Quennell', true);
    assert.deepEqual(await Promise.all(['Depot ', 'Store '].map((before) => ask('Depot Quennell', [named, beside(depot, [before, ''])], [idOf(depot)]))), [`Depot ${depot}`, 'Depot Quennell']);
    const whole = beside(place, ['', '']);
    for (const [signed, signs] of [['HZ449/', ['', '/']], ['(HZ449)', ['(', ')']], ['#HZ449', ['#', '']]] as const) {
        const field = beside(place, signs), as = (written: string) => signed.replace('HZ449', written), shown = keyWordEntry(keys, of, signed, true);
        assert.deepEqual([await ask(signed, [field]), await ask(signed, [field], [idOf(login)]), await ask(signed, [field, ...shows(`zone: ${signed}`)])], [place, login, 'HZ449'].map(as), signed);
        // Held whole there, another spelling's; or beside other signs, by no row that this one could be.
        assert.deepEqual([await ask(signed, [whole]), await ask(signed, [whole, field]), await ask(signed, [beside(place, ['-', ''])])], [place, as(place), as(login)], signed);
        // Beside rows that show it: they are asked, but where a row holds what the question would ask by itself.
        assert.deepEqual([await ask(signed, [shown, whole], [idOf(place), idOf(login)]), await ask(signed, [shown, beside(login, signs)], [idOf(login)])], [signed, as(login)], signed);
    }
    // Its words alone may take a tag that the whole of it may not, a handle's, which keeps its signs.
    const handle = valueTag(world, 'username', 'HZ450');
    assert.deepEqual([await ask('#HZ450', [beside(handle, ['#', ''])]), await ask('#HZ450', [beside(handle, ['', ''])])], [`#${handle}`, '#HZ450']);
    assert.equal(await ask('HZ449/', [beside(place, ['', '/']), keyTagEntry(keys, of, { type: 'LOCATION', id: idOf(place) }, 'HZ449/', true)]), place, 'held whole by the rows of this very value');
    assert.equal(await ask('HZ449', [whole], [], { ...of, part: true }), place, 'by a part of it');
    const lucky = '\u24c1\u24ca\u24b8\u24ce ', number = valueTag(world, 'driving_licence', '52');
    assert.deepEqual([await ask(`${lucky}52`, []), await ask(`${lucky}52`, [beside(number, [lucky, ''])])].map((asked) => /^\[PERSON_[0-9a-f]{16}\]$/u.test(asked)), [true, true], 'and the control');
    // Two tags of the question's own, of which the stores hold one: no row is written by the two.
    const [name, surname, first] = [nameTag(world, 'PERSON', canonicalName('Quennell, Ondine', 'PERSON')), nameTag(world, 'LOCATION', 'quennell'), nameTag(world, 'LOCATION', 'ondine')];
    const mixed = [keyTagEntry(keys, of, { type: 'PERSON', id: idOf(name) }, 'Quennell, Ondine', false)];
    assert.deepEqual([await ask('Quennell, Ondine', mixed, [idOf(first)]), await ask('Quennell, Ondine', mixed, [idOf(first), idOf(surname)])], [name, `${surname}, ${first}`]);
    assert.equal(await ask('Quennell, Ondine', shows('Paid by Quennell, Ondine'), [idOf(first)]), `Quennell, ${first}`, 'and one of them held, whatever the stores show, stays');
});
