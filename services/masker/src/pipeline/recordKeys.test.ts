// A typed record's key written one way (recordKeys.ts), through the call that masks a typed write, on a model that reads a word by what
// stands beside it; the entries by which the vocabulary says how the rows write a key; and a filter's value asked as they write it
// (question.ts, maskFieldValue). Every name, code and place here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, escapeLiterals, parseTags } from '../../../../packages/gbtag/src/index.ts';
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
import { entryOf, keyTagEntry, keyWordEntry, maskedTextEntries, PHRASE_MOST_UNITS } from '../tags/vocabulary.ts';
import type { MaskDeps } from './mask.ts';
import { modelValueCanonical } from './modelValues.ts';
import { productMaskDeps } from './product.ts';
import { maskFieldValue, type QuestionVocabulary } from './question.ts';

const signal = () => new AbortController().signal;
const NO_NAMES = nerDouble();

const FIELDS: readonly TypedField[] = [
    { name: 'zone', type: 'string', required: true }, { name: 'price', type: 'string', required: false }, { name: 'note', type: 'string', required: false },
    { name: 'stops', type: 'list', required: false }, { name: 'count', type: 'number', required: false },
];

type Written = { readonly records: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly entries: readonly string[]; readonly masked: string };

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
    return { records: answer.request.typed!.records, entries: answer.vocabulary.entries, masked: answer.masked };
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

// @lesson -- red with the rows' writing not taken (recordKeys.ts, keyWriting, heldWritings): a tag turns into a word, or into another reading's
// tag, in a project whose rows hide the key: a second unit each time.
test('@lesson a key\'s value whose tag the type\'s rows hold takes it in every record, whatever a record reads, of another type too, and in the words that they show beside it', async () => {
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
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'gate Bertil' }, { zone: 'gate Ada' }], told(`gate ${person}`))), [`gate ${person}`, 'gate Ada'], 'the part they hide, in the words they show');
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'dock Bertil' }], told(`gate ${person}`))), ['dock Bertil'], 'in no other words');
});

// @lesson -- red with the rows' writing taken where its second tag is another word's (recordKeys.ts, heldWritings), or with a stored value that
// holds a counted tag read for its identity's alone (readRows): a key takes another's tag, or shows in clear what its rows hide.
test('@lesson of a value under two tags the rows\' writing is taken whole or not at all: each tag one that its piece may take, and none of a value that holds a counted tag', async () => {
    const world = await sealedWorld();
    const [ada, bo, cleo] = ['ada', 'bo', 'cleo'].map((name) => nameTag(world, 'PERSON', name));
    const zone = async (...stored: string[]) => zones(await write(world, NO_NAMES, [{ zone: 'Ada and Bo' }], told(...stored)))[0];
    for (const stored of [[`${ada} and ${bo}`], [`${ada} and ${cleo}`, `${ada} and ${bo}`]]) assert.equal(await zone(...stored), `${ada} and ${bo}`);
    for (const second of [cleo, `[ADDRESS_${'b'.repeat(16)}_1]`]) assert.equal(await zone(`${ada} and ${second}`), 'Ada and Bo', second);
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

// @lesson -- red with one of two tags that the rows hold taken for every record (recordKeys.ts, staysAsRead): the rows under the other, which a
// filter found as a question, are lost to it.
test('@lesson a key\'s value that the type\'s rows hold under two tags stays as each record reads it, whatever another key of its write hides', async () => {
    const world = await sealedWorld();
    const ner = modelBeside([{ surface: 'LB-1042\nprice', as: 'driving_licence' }]);
    const records = [{ zone: 'LB-1042', note: 'idle' }, { zone: 'LB-1042', price: 'none' }];
    const licence = valueTag(world, 'driving_licence', 'LB-1042'), handle = valueTag(world, 'username', 'LB-1042');
    const firm = nameTag(world, 'ORGANIZATION', canonicalName('LB-1042', 'ORGANIZATION'));
    for (const stored of [[licence, handle], [handle, licence], [firm, handle], [handle, firm]]) assert.deepEqual(zones(await write(world, ner, records, told(...stored))), ['LB-1042', licence], stored.join(' '));
    assert.deepEqual(zones(await write(world, ner, records, told(handle))), [handle, handle], 'the control: under one');
    // Beside another field of the key whose rows hold one of them.
    const stops = [{ zone: 'LB-1042', stops: ['LB-1042'] }];
    const rows = (...zone: string[]): TypedKey[] => [{ field: 'zone', stored: zone }, { field: 'stops', stored: [handle] }];
    assert.deepEqual((await write(world, NO_NAMES, stops, rows(handle, firm))).records, stops);
    assert.deepEqual((await write(world, NO_NAMES, stops, rows())).records, [{ zone: handle, stops: [handle] }], 'the control: in neither');
});

// @lesson -- red with rows not told to the end taken for the whole of them (recordKeys.ts, staysAsRead and keyWriting): one of those not told may show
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

// @lesson -- red with a writing of the rows', or of one record, taken over a wider one (recordKeys.ts, covers): a surname that a record hides
// left in clear in every row; red with the wider then written in each record (staysAsRead): those that read the key as the rows hold it leave
// their unit, and a filter that finds these.
test('@lesson a key never shows what a record\'s own reading hides: the rows\' tag of a part gives way to a reading of the whole, and of two records\' readings the wider is written in both', async () => {
    const world = await sealedWorld();
    const whole = nameTag(world, 'PERSON', 'ada rosmond'), part = `${nameTag(world, 'PERSON', 'ada')} Rosmond`;
    const ner = modelBeside([{ surface: 'Ada Rosmond\nprice: 1040', as: 'person' }, { surface: 'Ada\u0020Rosmond', as: 'person', where: beside('whole') }, { surface: 'Ada', as: 'person' }]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Ada Rosmond', note: 'whole' }], told(part))), [whole]);
    assert.deepEqual(zones(await write(world, ner, [{ zone: 'Ada Rosmond', price: '1' }], told(part))), [part], 'the control: as they hold it');
    // Letters in circles are letters: a row that shows them hides less than the record does.
    const circled = `${[...'ADA'].map((letter) => String.fromCodePoint(letter.charCodeAt(0) - 65 + 0x24b6)).join('')} Rosmond`;
    const shown = `${circled.slice(0, 3)} ${nameTag(world, 'PERSON', 'rosmond')}`;
    assert.deepEqual(zones(await write(world, modelBeside([{ surface: circled, as: 'person' }]), [{ zone: circled }], told(shown))), [whole]);
    assert.deepEqual(zones(await write(world, NO_NAMES, [{ zone: circled }], told(shown))), [shown], 'the control: as they hold it');
    // A code hidden whole in the record that a price follows, the rows its name alone: each record as it reads it.
    const code = valueTag(world, 'driving_licence', 'LB-1042 Bertil'), records = [{ zone: 'LB-1042 Bertil' }, { zone: 'LB-1042 Bertil', price: 'none' }];
    const priced = modelBeside([{ surface: 'LB-1042 Bertil\nprice', as: 'driving_licence' }]);
    assert.deepEqual(zones(await write(world, priced, records, told(`LB-1042 ${nameTag(world, 'PERSON', 'bertil')}`))), ['LB-1042 Bertil', code]);
    assert.deepEqual(zones(await write(world, priced, records, told())), [code, code], 'the control: the rows hold none');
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

// @lesson -- red with a record's reading taken over another's of another type (recordKeys.ts, covers): the name that one record hides leaves in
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

// @lesson -- red with a key's second reading, beside what the write's other keys hide, taken for its first (recordKeys.ts, keyWriting): the first
// name that another key hides, carried into the code that holds it, leaves the rest of the code in clear; red with its first kept where the second
// hides that name in a link: the link would show it beside its tag.
test('@lesson a key read again beside what another key hides hides no less than before, and in a link that it holds what the other hides', async () => {
    const world = await sealedWorld();
    const first = nameTag(world, 'PERSON', 'ada');
    for (const [value, as, tag] of [['Ada 77-B', 'driving_licence', valueTag(world, 'driving_licence', 'Ada 77-B')], ['Ada Rosmond', 'person', nameTag(world, 'PERSON', 'ada rosmond')]] as const) {
        const ner = modelBeside([{ surface: `${value}\nprice`, as }]);
        assert.deepEqual(zones(await write(world, ner, [{ zone: value }, { zone: value, price: 'none' }, { zone: 'Ada' }], told(first))), [tag, tag, first], value);
    }
    const beside = zones(await write(world, modelBeside([{ surface: 'Bertil', as: 'person' }]), [{ zone: 'Ada Rosmond' }, { zone: 'Bertil https://intranet/staff/ada-rosmond' }], told(nameTag(world, 'PERSON', 'ada rosmond'))));
    assert.match(String(beside[1]), /^\[PERSON_[0-9a-f]{16}\] https:\/\/intranet\/staff\/\[PERSON_[0-9a-f]{16}\]$/u);
});

// @lesson -- red with no entry of how a row writes its key (recordKeys.ts, keyEntries), with one that ties a hidden key to its word, or with the
// entries of another type's or field's key taken for this one's: a filter asks what no row holds, or the core learns whose word a tag is; red with
// an entry that says one way of a value which the type's rows write another way too, or may: a filter would ask the one, and find none of the others.
test('@lesson a typed write\'s vocabulary says how its rows write each field of their key: the identity\'s tag that they hold whole, the word that they show, and of each whether the type\'s rows, told to the end, write the value so alone; none of a sum or of a value masked in part', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const person = identify(keys, 'PERSON', 'bertil').id;
    const of = { type: 'zone_price', field: 'zone' };
    const ner = modelBeside([{ surface: 'Bertil', as: 'person' }, { surface: '77120', as: 'amount' }]);
    /** The entries of a write that its text does not give. */
    const own = (written: Written) => { const text = new Set(maskedTextEntries(keys, written.masked).vocabulary.entries); return written.entries.filter((entry) => !text.has(entry)); };
    const tag = (alone: boolean) => keyTagEntry(keys, of, { type: 'PERSON', id: person }, 'Bertil', alone), word = (clear: string, alone: boolean) => keyWordEntry(keys, of, clear, alone);
    const both = await write(world, ner, [{ zone: 'Bertil', price: '7' }, { zone: 'LB [1042]', price: '7' }, { zone: 'LB [1042]', price: '8' }], told());
    assert.deepEqual(own(both).sort(), [tag(true), word('LB [1042]', true)].sort(), 'the tag, and the word as it was written, each once');
    assert.ok(![word('Bertil', true), word('Bertil', false), entryOf(keys, 'bertil')].some((entry) => both.entries.includes(entry)), 'nothing of the word the tag hides');
    assert.deepEqual(both.entries, [...both.entries].sort(), 'in their order');
    assert.deepEqual(own(await write(world, ner, [{ zone: '77120', price: '7' }, { zone: 'gate Bertil', price: '7' }], told())), [], 'none of a sum, nor of a part');
    assert.deepEqual(own(await write(world, ner, [{ zone: 'LB 1042', price: '7' }], undefined)), [], 'none of a field that is no key\'s');
    const literal = `[PERSON_${'0'.repeat(16)}]`;
    for (const stored of [[], [literal]]) assert.deepEqual(own(await write(world, ner, [{ zone: literal, price: '7' }], told(...stored))), [word(literal, true)], 'a text\'s letters, as they were written and not as the text escapes them, whatever tag the rows hold');
    // Beside the type's rows: as they write it, or not told to the end.
    const beside = async (cut: TypedKey['cut'], ...stored: string[]) => own(await write(world, ner, [{ zone: 'quay' }, { zone: 'Bertil' }], [{ field: 'zone', stored, ...(cut === undefined ? {} : { cut }) }]));
    for (const stored of [[], ['Quay'], [nameTag(world, 'PERSON', 'ada')], [nameTag(world, 'PERSON', 'bertil')]]) assert.deepEqual(await beside(undefined, ...stored), [tag(true), word('quay', true)].sort(), stored.join());
    for (const cut of ['tags', 'words'] as const) assert.deepEqual(await beside(cut, 'quay'), [tag(false), word('quay', false)].sort(), cut);
    // They write it otherwise too: the word that a tag of theirs hides, the tag of a word they show, a second tag, a tag beside the words of a part.
    const location = nameTag(world, 'LOCATION', 'quay');
    for (const stored of [[location, 'quay'], ['quay', location]]) assert.deepEqual(own(await write(world, ner, [{ zone: 'Quay' }], told(...stored))), [word('quay', false)], stored.join());
    for (const stored of [['bertil'], [nameTag(world, 'ORGANIZATION', 'bertil'), nameTag(world, 'PERSON', 'bertil')]]) assert.deepEqual(own(await write(world, ner, [{ zone: 'Bertil' }], told(...stored))), [tag(false)], stored.join());
    const halves = modelBeside([{ surface: 'Rosmond\nnote: left', as: 'person' }, { surface: 'Ada.Rosmond\nnote: clerk', as: 'username' }]);
    const [left, clerk] = ['left', 'clerk'].map((note) => ({ zone: 'Ada.Rosmond', note }));
    const handle = (alone: boolean) => keyTagEntry(keys, of, { type: 'IDENTIFIER', id: idOf(valueTag(world, 'username', 'Ada.Rosmond')) }, 'Ada.Rosmond', alone);
    const part = `Ada.${nameTag(world, 'PERSON', 'rosmond')}`;
    for (const [records, stored, alone] of [[[clerk!], [], true], [[left!, clerk!], [], false], [[clerk!], [part], false]] as const) assert.deepEqual(own(await write(world, halves, records, told(...stored))), [handle(alone)], JSON.stringify([records, stored]));
    const lists = await write(world, ner, [{ zone: 'quay', stops: ['Bertil', 'quay'] }], [{ field: 'stops', stored: [] }]);
    assert.deepEqual(own(lists).sort(), [keyTagEntry(keys, { ...of, field: 'stops' }, { type: 'PERSON', id: person }, 'Bertil', true), keyWordEntry(keys, { ...of, field: 'stops' }, 'quay', true)].sort(), 'a list\'s, item by item');
    const names = [of, { ...of, field: 'stops' }, { ...of, type: 'lamp' }];
    assert.equal(new Set(names.flatMap((name) => [true, false].flatMap((alone) => [keyWordEntry(keys, name, 'quay', alone), ...(['PERSON', 'LOCATION'] as const).map((type) => keyTagEntry(keys, name, { type, id: person }, 'quay', alone))]))).size, 18, 'each type\'s and field\'s own');
    // Which of the two an entry is, its reader without the key cannot tell: one form, and nothing that two tags of a field have in common.
    for (const alone of [true, false]) assert.match(word('quay', alone), /^2word[A-Za-z0-9_-]{16}$/u);
    assert.notEqual(tag(true).slice(-4), keyTagEntry(keys, of, { type: 'PERSON', id: '0'.repeat(16) }, 'Bertil', true).slice(-4));
});

/** The masker's dependencies of a question, as a tool's call reads it. */
function questionDeps(world: World, ner: NerPort = NO_NAMES, known: ReadonlyArray<readonly [string, NameType]> = []): MaskDeps {
    return productMaskDeps({ ner, keys: keysOf(world), rootGeneration: 0, random, knownTypes: new Map(known), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE, registryGeneration: 0 });
}
const vocabularyOf = (entries: Iterable<string>, ids: Iterable<string> = []): QuestionVocabulary => ({ entries: new Set(entries), ids: new Set(ids) });
const idOf = (tag: string) => { const [read] = parseTags(tag); return read?.kind === 'tier12' ? read.id : ''; };

// @lesson -- red with a filter's value masked as a question of it alone (question.ts, maskFieldValue): `LB-1042` reads as a licence's number, so
// the filter asks a tag no row holds while every row shows the code; and a key the rows hide is asked in clear, or under another reading's tag.
test('@lesson a filter asks a key as its rows write it: under the tag they hold, of whichever reading, else in clear where they show the word, whatever tag of it other texts hold and whatever line of another type\'s shows it; and by another field, or another type, as before', async () => {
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
    const line = maskedTextEntries(keys, 'zone: Bertil').vocabulary.entries;
    for (const shown of [[], line]) assert.equal(await ask('Bertil', vocabularyOf([held(person, 'PERSON'), ...shown], [idOf(organization)])), person);
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'PERSON'), held(organization, 'ORGANIZATION')])), organization, 'both held: the question\'s own');
    assert.equal(await ask('Bertil', vocabularyOf([held(person, 'LOCATION')])), `[LOCATION_${idOf(person)}]`, 'under the type the rows hold it');
    // Brackets asked in clear are escaped as a text's: what a person writes as a tag is a text's letters, and no tag.
    for (const written of ['LB [1042]', person]) assert.equal(await ask(written, vocabularyOf([keyWordEntry(keys, of, written, true)], [idOf(person)])), escapeLiterals(written));
    assert.notEqual(escapeLiterals(person), person, 'the control');
});

// @lesson -- red with one way asked of a key that the rows write more than one way (question.ts, maskFieldValue): those that write it another way,
// a key of an earlier version's that nothing rewrites, are lost to the filter.
test('@lesson a filter by a key whose rows\' entries say more than one way asks it as a question of it alone; but by a tag that other rows hold alone, where its field\'s line, by its first three words, stands nowhere in the stores', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const [value, long] = ['Bertil', 'Bertil Quay of the North'];
    const ner = modelBeside([value, long].map((surface) => ({ surface, as: 'organization' as const })));
    const [tag, person] = [value, long].map((name) => nameTag(world, 'PERSON', canonicalName(name, 'PERSON'))) as [string, string];
    const own = nameTag(world, 'ORGANIZATION', 'bertil');
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    const entry = (held: string, alone: boolean, clear = value) => keyTagEntry(keys, of, { type: 'PERSON', id: idOf(held) }, clear, alone), word = (alone: boolean) => keyWordEntry(keys, of, value, alone);
    const ask = async (text: string, entries: readonly string[]) => (await maskFieldValue(of, text, questionDeps(world, ner), vocabularyOf(entries), signal())).masked;
    assert.deepEqual([await ask(value, [entry(tag, true)]), await ask(value, [word(true)])], [tag, value], 'the controls: one way');
    for (const entries of [[entry(tag, false)], [word(false)], [entry(tag, true), word(true)], [entry(tag, true), word(false)], [entry(tag, false), word(true)], [entry(tag, false), word(false)], [word(true), word(false)]]) {
        assert.equal(await ask(value, entries), own, entries.join(' '));
    }
    // Hidden alone by the rows of one write, and not so by those of a later: the line of its field tells whether one shows it.
    const two = [entry(tag, true), entry(tag, false)];
    for (const [text, asked] of [['Bertil is out, says the note: Bertil', tag], ['price: none\nzone: Bertil\nnote: out', value]] as const) assert.equal(await ask(value, [...two, ...shows(text)]), asked, text);
    const longer = [entry(person, true, long), entry(person, false, long)];
    assert.equal(await ask(long, [...longer, ...shows('zone: Bertil Dock')]), person);
    assert.equal(await ask(long, [...longer, ...shows(`zone: ${long}`)]), nameTag(world, 'ORGANIZATION', canonicalName(long, 'ORGANIZATION')), 'the first three words of a longer line');
    // More than one line, as the rows' text writes them; and a value past a phrase's length, of whose line no entry says anything.
    const lines = 'Bertil\nQuay', past = 'B'.repeat(PHRASE_MOST_UNITS + 1);
    const rows = await write(world, NO_NAMES, [{ zone: lines }], told());
    const [under, pastTag] = [lines, past].map((name) => nameTag(world, 'PERSON', canonicalName(name, 'PERSON'))) as [string, string];
    const mixed = (tag: string, clear: string) => [entry(tag, true, clear), entry(tag, false, clear)];
    assert.equal(await ask(lines, mixed(under, lines)), under, 'the control');
    assert.notEqual(await ask(lines, [...mixed(under, lines), ...shows(rows.masked)]), under);
    assert.deepEqual([await ask(past, [entry(pastTag, true, past)]), await ask(past, mixed(pastTag, past))], [pastTag, past]);
    // Another spelling of the name, which the rows of a version before show on their line: the entry of its tag is of the one they hide.
    const [spaced, joined] = ['Quay Nine', 'Quay_Nine'], quay = nameTag(world, 'PERSON', 'quay nine');
    for (const [asked, by] of [[quay, spaced], [joined, joined]] as const) assert.equal(await ask(by, [entry(quay, true, spaced), ...shows(`zone: ${joined}`)]), asked);
});

// @lesson -- red with a part of a value asked as a whole one (question.ts, maskFieldValue): the rows that show it within a longer value are lost.
test('@lesson a filter by a part of a key asks the tag that its rows hold only where the stores show the part nowhere, on a line or not, and in clear where the rows show it as a whole key', async () => {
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
    assert.equal(await ask([keyWordEntry(keys, of, 'Bertil', true), ...shows('zone: Bertil')], [idOf(organization)]), 'Bertil');
});

// @lesson -- red with an entry that a summary cut at its bound does not hold taken for one that no store gave (question.ts, maskFieldValue): the rows
// that show a key, or those that hide it, are lost to a filter of whose entries one alone was handed.
test('@lesson in a summary at its bound a filter asks as a question what an entry alone would decide, and in clear only what a phrase shows', async () => {
    const world = await sealedWorld();
    const keys = keysOf(world);
    const of = { type: 'zone_price', field: 'zone' };
    const ner = modelBeside([{ surface: 'Bertil', as: 'organization' }]);
    const [person, organization] = [nameTag(world, 'PERSON', 'bertil'), nameTag(world, 'ORGANIZATION', 'bertil')];
    const shows = (text: string) => maskedTextEntries(keys, text).vocabulary.entries;
    const filled = (n: number, ...entries: string[]) => [...entries, ...Array.from({ length: n - entries.length }, (_, i) => `3${String(i).padStart(20, '0')}`)];
    const ask = async (entries: readonly string[], ids: readonly string[] = []) => (await maskFieldValue(of, 'Bertil', questionDeps(world, ner), vocabularyOf(entries, ids), signal())).masked;
    const tag = keyTagEntry(keys, of, { type: 'PERSON', id: idOf(person) }, 'Bertil', true), word = keyWordEntry(keys, of, 'Bertil', true);
    // Their entry of its tag, of its word; and none, where the stores hold it as a handle.
    const handle = valueTag(world, 'username', 'Bertil');
    for (const [n, asked] of [[VOCABULARY_MOST_ENTRIES - 1, [person, 'Bertil', handle]], [VOCABULARY_MOST_ENTRIES, [organization, organization, organization]]] as const) {
        assert.deepEqual([await ask(filled(n, tag)), await ask(filled(n, word)), await ask(filled(n), [idOf(handle)])], asked, `${n} entries`);
    }
    assert.equal(await ask(filled(VOCABULARY_MOST_ENTRIES, ...shows('Bertil is out'))), 'Bertil');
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
    // The ids at their bound: a tag may be among those cut, so that none is dropped.
    const many = Array.from({ length: VOCABULARY_MOST_IDS }, (_, n) => n.toString(16).padStart(16, '0'));
    assert.equal(await ask('LB-1042', vocabularyOf(shows('Lift LB-1042 is out'), many)), licence);
});
