// Stage 3's schema step (schemaStep.ts), driven by the model double and the masker double on an invented lease:
// its call; each proposal of a new name held to a type's shape -- the rule of a type's contract (catalog/contractRule.ts) --, masked as a derived write of its
// own, and refused where what comes back holds a tag, a key or an identifier the masker says holds masked material; the guard; its
// writer's bound; the catalog's created types named by their writer's class; and every type it creates held to record_types' CHECKs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { REDACTED } from '../../../../../packages/gbtag/src/index.ts';
import { MAX_SOURCE_WRITES, UNSET_PROFILE } from '../../../../../packages/masker-wire/src/index.ts';
import { contractFault } from '../../catalog/contractFault.ts';
import { BASE_VOCABULARY, TYPES_A_WRITER_CREATES, type CatalogType, type TypeContract } from '../../catalog/typeContract.ts';
import type { DerivedMaterial } from '../../repositories/documentStages.ts';
import type { DocumentBrief } from './brief.ts';
import { MASKED_TEXT_RULES, textsOf } from './derived.ts';
import { withinSourceBudget } from './derivedWrite.ts';
import {
    CREATED_TYPES_RULE, MAX_TYPES, SCHEMA_CALLER, SCHEMA_TIMEOUT_MS, chooseTypes, heldInType, joins, schemaPrompt,
} from './schemaStep.ts';
import { recordTypesChk } from './testing/checks.ts';
import { MASKER_DOUBLE, MODEL_DOUBLE, maskerDouble, modelDouble, type MaskerScript } from './testing/doubles.ts';
import { CLEAR_NAME_KEY, CLEAR_PIECE_KEY, DOCUMENT_ID, FORMS, GUARANTOR, LANDLORD, LEASE, PAGE_ONE, PAGE_TWO, PROJECT, RENT, TENANT } from './testing/fixtures.ts';
import { DerivedPastBounds, type DerivedSource, type MaskDerived } from './types.ts';

/** The lease's brief, as stage 2 stored it, masked. */
const BRIEF: DocumentBrief = {
    title: 'Lease of the depot', kind: 'commercial lease', summary: `${TENANT} leases the depot from ${LANDLORD}, guaranteed by ${GUARANTOR}.`,
    parties: [{ tag: TENANT, role: 'tenant' }, { tag: LANDLORD, role: 'landlord' }], defined_terms: [], sections: ['Rent', 'Guarantee'],
};
const BRIEF_WRITE = 'c3c3c3c3c3c3c3c3';

/** A proposal as the strict answer writes one: every member, a period of nullable members. */
const proposal = (name: string, more: Record<string, unknown> = {}) => ({
    name, standard: null, description: 'A clause that lets a party end a lease before its term, with its notice.',
    fields: [
        { name: 'party', type: 'entity', description: 'who may end it' }, { name: 'notice', type: 'string', description: 'the notice required' },
        { name: 'break_date', type: 'date', description: 'when it may end' },
    ],
    succession: 'each', subject: [['party']], unit_key: ['party', 'break_date'], reference: null, personal_values: [],
    period: { from: null, to: null, within: null, at: 'break_date', by: null, roles: null }, ...more,
});

/** The step on the doubles, its source within the masker's budget unless `within` says not or `weigh` weighs it past, each source it weighs kept. */
async function choose(answer: unknown, options: { readonly forms?: Record<string, readonly string[]>; readonly catalog?: readonly CatalogType[]; readonly room?: number;
    readonly clear?: readonly string[]; readonly keys?: MaskerScript['keys']; readonly within?: boolean; readonly weigh?: (source: Pick<DerivedSource, 'texts' | 'writes' | 'macs'>) => boolean } = {}) {
    const model = modelDouble(answer);
    const masker = maskerDouble({ forms: options.forms ?? FORMS, ...(options.clear === undefined ? {} : { clear: options.clear }), ...(options.keys === undefined ? {} : { keys: options.keys }) });
    const weighed: Array<Pick<DerivedSource, 'texts' | 'writes' | 'macs'>> = [];
    const sourceWithin = (source: Pick<DerivedSource, 'texts' | 'writes' | 'macs'>) => { weighed.push(source); return options.weigh?.(source) ?? options.within ?? true; };
    const choice = await chooseTypes({ model: model.model, maskDerived: masker.maskDerived, sourceWithin }, {
        catalog: options.catalog ?? BASE_VOCABULARY, brief: BRIEF, passages: LEASE, documentId: DOCUMENT_ID, project: PROJECT, briefWrite: BRIEF_WRITE,
        room: options.room ?? TYPES_A_WRITER_CREATES,
    });
    return { choice, model, masker, weighed };
}

// @lesson -- a type the schema step proposes holding a name or a key never enters the catalog: every reader of the project reads the
// catalog. Red with the masked texts' check taken out (schemaStep.ts, heldInType): the guarantee naming its guarantor, the one holding a
// key and the one holding the rent are created; red with the identifiers' verdict taken out: the type named after the tenant is created.
test('a proposed type that comes back holding a tag, a key, or an identifier the masker says holds masked material is refused and counted; a clean one is created', async () => {
    const { choice, masker } = await choose({
        use: [],
        create: [
            proposal('lease_break_clause'),
            proposal('personal_guarantee', { description: 'A guarantee Corvane Ashby gives for a lease.' }),
            proposal('erasable_note', { description: `A note on the name whose key is ${CLEAR_NAME_KEY}.` }),
            proposal('ysolde_marrick_guarantee', { description: 'A guarantee given for a lease, with its terms.' }),
            proposal('rent_review', { fields: [{ name: 'party', type: 'entity', description: `who reviews ${RENT}` }, { name: 'notice', type: 'string', description: 'its notice' }, { name: 'break_date', type: 'date', description: 'when' }] }),
        ],
    });
    assert.deepEqual(choice.refused, [
        { name: 'personal_guarantee', reason: 'holds_tag' }, { name: 'erasable_note', reason: 'holds_key' },
        { name: 'ysolde_marrick_guarantee', reason: 'identifier_masked' }, { name: 'rent_review', reason: 'holds_tag' },
    ]);
    assert.deepEqual(choice.counts.refused, { holds_tag: 2, holds_key: 1, identifier_masked: 1 });
    assert.deepEqual(choice.create.map((t) => [t.typeName, t.version, t.origin, t.period, t.unitKey]), [['lease_break_clause', 1, 'auto', { at: 'break_date' }, ['party', 'break_date']]]);
    assert.equal(choice.counts.created, 1);
    // Each proposal the masker read was a derived write of its own; nothing of a refused one reached the catalog.
    assert.equal(masker.calls.length, 5, MASKER_DOUBLE);
    assert.equal(choice.writes.length, 5);
    assert.ok(!JSON.stringify(choice.create).includes('Ashby') && !JSON.stringify(choice.create).includes('ek1_'));
});

// A proposed type whose identifier holds a name the masking keeps in clear -- its source shows it so -- is refused as one holding masked
// material is: every reader of the project reads the catalog, and an erasure rewrites it only afterwards. @lesson -- red with the
// identifiers' `holdsClear` not read (schemaStep.ts, identifier_clear): the type named after the name kept in clear is created.
test('a proposed type whose identifier holds a name the masking keeps in clear is refused and counted, as one holding masked material', async () => {
    const { choice } = await choose({
        use: [],
        create: [proposal('lease_break_clause'), proposal('quenvale_tenancy_terms', { description: 'The terms of a tenancy, with its dates.' })],
    }, { clear: ['Quenvale'] });
    assert.deepEqual(choice.refused, [{ name: 'quenvale_tenancy_terms', reason: 'identifier_clear' }]);
    assert.deepEqual(choice.counts.refused, { identifier_clear: 1 });
    assert.deepEqual(choice.create.map((t) => t.typeName), ['lease_break_clause'], 'the control: the type that names nobody is created');
});

// @lesson -- red with the prose's keys not read (schemaStep.ts, description_clear): the type whose description keeps a name in clear,
// and the one whose field's description does, are created; red with the identifiers' keys not read: the type named after the name is.
test('a proposed type that derived.mask keys as keeping a name in clear -- in its description, a field\'s description or its names -- is refused and counted; unkeyed, each is created', async () => {
    const [named, surname] = ['TEST Haldis Varro', 'Quillon'];
    const keys = { [named]: { erasureKeys: [CLEAR_NAME_KEY], pieceKeys: [CLEAR_PIECE_KEY] }, [surname]: { erasureKeys: [`ek1_${'7'.repeat(64)}`], pieceKeys: [] } };
    const fields = (who: string) => [{ name: 'party', type: 'entity', description: who }, { name: 'notice', type: 'string', description: 'its notice' },
        { name: 'break_date', type: 'date', description: 'when it may end' }];
    const answer = {
        use: [],
        create: [
            proposal('witnessed_break_clause', { description: `A clause that ends a lease, witnessed as ${named} did.` }),
            proposal('notice_of_break', { fields: fields(`who gives notice, as ${named} did`) }),
            proposal('quillon_break_terms', { description: 'The terms on which a lease ends, with its notice.' }),
            proposal('lease_break_clause'),
        ],
    };
    const { choice } = await choose(answer, { keys });
    assert.deepEqual(choice.refused, [
        { name: 'witnessed_break_clause', reason: 'description_clear' }, { name: 'notice_of_break', reason: 'description_clear' },
        { name: 'quillon_break_terms', reason: 'identifier_clear' },
    ]);
    assert.deepEqual(choice.counts.refused, { description_clear: 2, identifier_clear: 1 });
    assert.deepEqual(choice.create.map((t) => t.typeName), ['lease_break_clause'], 'the type no text of which is keyed is created');
    // The control: the same proposals, derived.mask handing back no key, are all created -- the name in clear with them.
    const unkeyed = await choose(answer);
    assert.deepEqual(unkeyed.choice.create.map((t) => t.typeName), ['witnessed_break_clause', 'notice_of_break', 'quillon_break_terms', 'lease_break_clause']);
    assert.ok(JSON.stringify(unkeyed.choice.create).includes(named));
});

// @lesson -- red with a proposal's bounds not held before the masker (schemaStep.ts, too_long): the type of thirty fields of 500
// characters, 30,070 UTF-16 units with its description, went to derived.mask, which refuses it whole; red with the port's refusal past a
// bound failing the step: the proposal after it lost.
test('a proposed type past the masker\'s bounds is refused, too_long, before it is sent or where derived.mask refuses it, and the step goes on', async () => {
    // Five hundred characters, each of two UTF-16 units: within a field's description's bound, its units twice that.
    const fields = Array.from({ length: 30 }, (_, i) => ({ name: `part_${i}`, type: 'string', description: String.fromCodePoint(0x1d4b3).repeat(500) }));
    const { choice, masker } = await choose({ use: [], create: [proposal('lease_schedule', { fields, subject: [], unit_key: [], period: null }), proposal('lease_break_clause')] });
    assert.deepEqual(choice.refused, [{ name: 'lease_schedule', reason: 'too_long' }]);
    assert.deepEqual(choice.create.map((t) => t.typeName), ['lease_break_clause'], 'the step goes on: the other proposal created');
    assert.equal(masker.calls.length, 1, `${MASKER_DOUBLE}: the proposal past the bounds never sent`);
    // A proposal within the units that derived.mask refuses past a bound it alone counts, its tokens: refused alike, the step going on.
    const double = maskerDouble({ forms: FORMS });
    const maskDerived: MaskDerived = async (derived, source) => {
        if (derived.some((d) => 'identifiers' in d && d.identifiers.includes('lease_refused_terms'))) throw new DerivedPastBounds('content_too_long');
        return double.maskDerived(derived, source);
    };
    const step = await chooseTypes({
        model: modelDouble({ use: [], create: [proposal('lease_refused_terms'), proposal('lease_break_clause')] }).model, maskDerived, sourceWithin: () => true,
    }, { catalog: BASE_VOCABULARY, brief: BRIEF, passages: LEASE, documentId: DOCUMENT_ID, project: PROJECT, briefWrite: BRIEF_WRITE, room: TYPES_A_WRITER_CREATES });
    assert.deepEqual([step.refused, step.create.map((t) => t.typeName)], [[{ name: 'lease_refused_terms', reason: 'too_long' }], ['lease_break_clause']]);
});

// @lesson -- red with a proposal masked whatever its source weighs (schemaStep.ts, sourceWithin): a source past the masker's budget once the
// pages its brief's write names are counted goes to derived.mask, which refuses it, source_too_large, and the stage fails.
test('@lesson a schema step whose source -- the head\'s pages and the brief\'s write, weighed once -- is past the masker\'s budget refuses each proposal too_long before it is sent, and keeps the types it uses', async () => {
    const answer = { use: ['event'], create: [proposal('lease_break_clause'), proposal('lease_renewal_option', { description: 'An option a tenant holds to renew a lease, with its notice.' })] };
    const past = await choose(answer, { within: false });
    assert.deepEqual([past.choice.refused, past.choice.create, past.choice.use.map((u) => u.typeName), past.masker.calls.length],
        [[{ name: 'lease_break_clause', reason: 'too_long' }, { name: 'lease_renewal_option', reason: 'too_long' }], [], ['event'], 0]);
    assert.deepEqual(past.weighed.map((source) => source.writes), [[PAGE_ONE, PAGE_TWO, BRIEF_WRITE]], 'weighed once, the brief\'s write among its writes');
    const within = await choose(answer);
    assert.deepEqual([within.choice.refused, within.masker.calls.length], [[], 2], 'the control: within it, each masked, none refused');
});

// @lesson -- red with the schema step's source weighed up to the masker's writes (derivedWrite.ts, withinSourceBudget): a proposal masked
// with the head's pages, the brief and the pages it names, MAX_SOURCE_WRITES writes, is saved naming them all, past what a later call carries.
test('@lesson a schema step weighs its source -- the head\'s pages, the brief\'s write and the pages it names -- within one write fewer than a call carries: at MAX_SOURCE_WRITES - 1 writes its proposal is masked, at MAX_SOURCE_WRITES refused too_long before it is sent', async () => {
    const answer = { use: [], create: [proposal('lease_break_clause')] };
    const run = (writes: number) => {
        // The head's two pages and the brief's write, which names them and the other pages.
        const others = Array.from({ length: writes - 3 }, (_, i) => (i + 1).toString(16).padStart(16, '0'));
        const row = (ns: string, sources: readonly string[] = []) => [ns, { ns, memoryId: 'f'.repeat(32), space: 'TEST_space', pieces: ['AAAA'], sources }] as const;
        const material: DerivedMaterial = {
            currentEpoch: 0, roots: [], epochKeys: [], sourceKeys: [], known: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE,
            writes: new Map([row(PAGE_ONE), row(PAGE_TWO), row(BRIEF_WRITE, [PAGE_ONE, PAGE_TWO, ...others]), ...others.map((ns) => row(ns))]),
        };
        return choose(answer, { weigh: (source) => withinSourceBudget(material, source) });
    };
    const within = await run(MAX_SOURCE_WRITES - 1);
    assert.deepEqual([within.choice.refused, within.masker.calls.length], [[], 1], 'masked');
    const past = await run(MAX_SOURCE_WRITES);
    assert.deepEqual([past.choice.refused, past.masker.calls.length], [[{ name: 'lease_break_clause', reason: 'too_long' }], 0], 'refused, never sent');
});

test('a masked text holds a tag -- strict, REDACTED, the CHECK\'s near form -- or a key; a general text holds none', () => {
    assert.equal(heldInType('A sum of money paid for a service.'), null);
    for (const t of [`paid to ${TENANT}`, `paid ${REDACTED}`, 'paid [AMOUNT_x]', 'see [NOTE_A b]']) assert.equal(heldInType(t), 'holds_tag', t);
    for (const t of [CLEAR_NAME_KEY, `ml1_${'0'.repeat(64)}`, `ec1_${'a'.repeat(64)}`]) assert.equal(heldInType(`by ${t}`), 'holds_key', t);
});

test('a name reserved or of no type\'s form, a field the kernel reserves, a standard of no schema.org form: refused before the masker reads them; a schema.org address is its class', async () => {
    const { choice, masker } = await choose({
        use: [],
        create: [
            proposal('table_line'), proposal('Lease_Break'), proposal('ab'),
            proposal('lease_summary', { fields: [{ name: 'summary', type: 'string', description: 'its gist' }] }),
            proposal('lease_origin', { fields: [{ name: 'source', type: 'string', description: 'where from' }] }),
            proposal('lease_term', { standard: 'Lease of a depot' }),
        ],
    });
    assert.deepEqual(choice.refused.map((r) => r.reason), ['name_reserved', 'name_format', 'name_format', 'field_reserved', 'field_reserved', 'standard']);
    assert.equal(masker.calls.length, 0, MASKER_DOUBLE);
    const addressed = await choose({ use: [], create: [proposal('lease_break_clause', { standard: 'https://schema.org/Lease' })] });
    assert.equal(addressed.choice.create[0]?.standard, 'schema.org/Lease');
    // The class is read as an identifier with the names: a class holding a name is refused as one.
    assert.deepEqual(addressed.masker.calls[0]?.derived[0], { identifiers: ['lease_break_clause', 'party', 'notice', 'break_date', 'Lease'] });
});

/** A proposal bearing a type's name, as the strict answer writes one: the type's own contract, `more` changing a member. */
const asProposal = (t: TypeContract, more: Record<string, unknown> = {}) => ({
    name: t.typeName, standard: t.standard, description: t.description, fields: t.fields.map(({ name, type, description }) => ({ name, type, description })),
    succession: t.succession, subject: t.subject, unit_key: t.unitKey, reference: t.reference, personal_values: t.personalValues,
    period: t.period === null ? null : { from: null, to: null, within: null, at: null, by: null, roles: null, ...t.period }, ...more,
});
const PERSON_ROLE = BASE_VOCABULARY.find((t) => t.typeName === 'person_role')!;
const plain = (fields: TypeContract['fields']) => fields.map(({ name, type, description }) => ({ name, type, description }));

// @lesson -- a proposal absorbed into the type bearing its name whatever its contract has its records keyed and closed by a contract they
// were not extracted for; one absorbed into a near type joins two kinds of fact. Red with the contract's check out of the guard
// (schemaStep.ts, joins): each proposal differing in one member joins; red with a near one merged by its nearness: no type of its own.
test('the guard: a proposal bearing a type\'s name joins it where their contracts agree, used, nothing masked nor created; one differing in one member is refused incompatible_contract and counted; a near one of another name is a type of its own', async () => {
    const differing = [
        asProposal(PERSON_ROLE, { unit_key: ['holder', 'role'] }),
        asProposal(PERSON_ROLE, { fields: plain(PERSON_ROLE.fields).map((f) => (f.name === 'organization' ? { ...f, type: 'string' } : f)),
            period: { from: 'start_date', to: 'end_date', within: null, at: null, roles: ['holder'] } }),
        asProposal(PERSON_ROLE, { succession: 'each' }),
        asProposal(PERSON_ROLE, { period: { from: null, to: null, within: null, at: 'start_date', roles: null } }),
    ];
    const agreeing = asProposal(PERSON_ROLE, { fields: [...plain(PERSON_ROLE.fields), { name: 'note', type: 'string', description: 'a note' }],
        unit_key: ['holder', 'role', 'organization', 'note'], description: 'A role, by another description.' });
    const { choice, masker } = await choose({ use: [], create: [...differing, agreeing] });
    assert.deepEqual(choice.refused.map((r) => r.reason), new Array(4).fill('incompatible_contract'), 'a key field missing, of another type, a succession, a period\'s form');
    assert.deepEqual(choice.counts.refused, { incompatible_contract: 4 });
    assert.deepEqual([choice.use, choice.create, choice.counts.joined], [[{ typeName: 'person_role', version: 1 }], [], 1], 'the agreeing proposal joins the type: used');
    assert.equal(masker.calls.length, 0, `${MASKER_DOUBLE}: a proposal bearing a type's name is never masked`);
    // A proposal near a type, of another name, is created: the model that read the catalog chose it; a later one bearing its name joins it.
    const near = await choose({ use: ['agreement'], create: [proposal('service_contract'), proposal('service_contract'), proposal('service_contract', { succession: 'state', unit_key: ['party'] })] });
    assert.deepEqual(near.choice.create.map((t) => t.typeName), ['service_contract']);
    assert.deepEqual([near.choice.counts.joined, near.choice.counts.refused], [1, { incompatible_contract: 1 }], 'the same name twice in one answer: joined, or refused');
    assert.deepEqual(near.choice.use, [{ typeName: 'agreement', version: 1 }]);
});

// @lesson -- the ingest absorbing a proposal into a type an administrator declared changes what the administrator's contract holds. Red
// with the declared type's rule out of the guard (schemaStep.ts, joins): the proposal bearing its name joined it.
test('a declared type is never joined by a proposal bearing its name, whatever their contracts: it is refused incompatible_contract, the type used only where the answer uses it', async () => {
    const declared: TypeContract = { ...PERSON_ROLE, typeName: 'site_visit', origin: 'declared' };
    const { choice } = await choose({ use: [], create: [asProposal(declared)] }, { catalog: [...BASE_VOCABULARY, declared] });
    assert.deepEqual([choice.refused, choice.use, choice.create], [[{ name: 'site_visit', reason: 'incompatible_contract' }], [], []]);
    const used = await choose({ use: ['site_visit'], create: [] }, { catalog: [...BASE_VOCABULARY, declared] });
    assert.deepEqual(used.choice.use, [{ typeName: 'site_visit', version: 1 }], 'the control: used by name, as any catalog type');
});

// @lesson -- red with a closed type offered to the call or used (schemaStep.ts, chooseTypes's open), or with a proposal bearing its name
// joined or created rather than refused closed: a closed version takes no record, the extraction's either.
test('@lesson a closed type takes no extracted record: the call never reads it, a use of it is unknown, a proposal bearing its name is refused closed', async () => {
    const closed: CatalogType = { ...PERSON_ROLE, typeName: 'site_visit', origin: 'declared', state: 'closed' };
    const { choice, model } = await choose({ use: ['site_visit'], create: [asProposal(closed)] }, { catalog: [...BASE_VOCABULARY, closed] });
    assert.deepEqual([choice.refused, choice.use, choice.create, choice.counts.unknownUse], [[{ name: 'site_visit', reason: 'closed' }], [], [], 1]);
    assert.ok(!model.calls[0]!.prompt.includes('site_visit'), 'the call reads the open types alone');
    const opened = await choose({ use: ['site_visit'], create: [] }, { catalog: [...BASE_VOCABULARY, { ...closed, state: 'open' }] });
    assert.deepEqual(opened.choice.use, [{ typeName: 'site_visit', version: 1 }], 'the control: open, it is used');
});

/** A ticket's type, its records left to the writes of the app that keeps them, whatever its version's state. */
const ELSEWHERE: CatalogType = { ...PERSON_ROLE, typeName: 'support_ticket', description: 'A support ticket: where it stands.', origin: 'declared', typedWritesOnly: true };

// @lesson -- red with a type that typed writes alone fill offered to the call, or not told of: used, or made again under another name; red with its words where no such
// type is, which every schema step of every project would pay for. Red with words that have the model leave out what such a type holds: of one of wide words, a note's or an
// observation's, that is nearly all that a text states, and its facts go with the ticket's; or with words that name kinds of fact, for what they do not name is then left out.
test('@lesson a type that typed writes alone fill is told of in few words and never offered, in the lines the project\'s documents share, and takes no fact of the text away; a catalog with none has no word of it', async () => {
    const head = '=== Page 1 ===\nThe lease of the depot.';
    const plain = schemaPrompt(BASE_VOCABULARY, BRIEF, head);
    assert.deepEqual(schemaPrompt(BASE_VOCABULARY, BRIEF, head, MAX_TYPES, []), plain, 'none: the prompt as it was, to the byte');
    for (const state of ['open', 'closed'] as const) {
        const { model } = await choose({ use: [], create: [] }, { catalog: [...BASE_VOCABULARY, { ...ELSEWHERE, state }] });
        const { prompt, cacheBreaks, schema } = model.calls[0]!;
        const [at] = cacheBreaks as [number];
        const shared = prompt.slice(0, at);
        const told = `\n${JSON.stringify([{ name: 'support_ticket', description: ELSEWHERE.description, fields: PERSON_ROLE.fields.map((f) => f.name) }])}\n`;
        assert.deepEqual([shared.split(told).length, prompt.split('support_ticket').length], [2, 2], `${state}: its name, its description and its fields' names, once, before the break`);
        assert.ok(!JSON.stringify(schema).includes('support_ticket'), 'the answer\'s schema names the others alone');
        const words = shared.slice(shared.indexOf(told) + told.length, shared.indexOf('\n\nTHE DOCUMENT\'S BRIEF:')).replaceAll('\n', ' ');
        assert.match(words, /^Use none of these, and propose none that stands for one under another name\. They take no fact away from the document: what it says of the very things that these are about goes under the types above,/u, state);
        assert.doesNotMatch(words, /leave out|omit|skip|ignore|except/iu, `${state}: nothing of the document is to be left`);
        assert.deepEqual(BASE_VOCABULARY.filter((type) => words.includes(type.typeName)), [], `${state}: no kind of fact named`);
    }
    // Its words: what a schema step of the project pays for one such type more, beside what it pays for a type it is offered; and what it pays once for them all.
    const one = (only: boolean, n: number) => ({ ...ELSEWHERE, typeName: `ticket_${n}`, typedWritesOnly: only });
    const length = (catalog: readonly CatalogType[], elsewhere: readonly CatalogType[]) => schemaPrompt(catalog, BRIEF, head, MAX_TYPES, elsewhere).breaks[0]!;
    const [bare, told, toldTwo, offered] = [length(BASE_VOCABULARY, []), length(BASE_VOCABULARY, [one(true, 1)]), length(BASE_VOCABULARY, [one(true, 1), one(true, 2)]), length([...BASE_VOCABULARY, one(false, 1)], [])];
    assert.ok((toldTwo - told) * 2 < offered - bare && told - bare - (toldTwo - told) < 480, `${toldTwo - told} characters a type, ${offered - bare} where it is offered, and ${told - bare - (toldTwo - told)} once`);
});

// @lesson -- red with such a type's use taken, or a proposal by its name refused and counted beside the answer's other types (chooseTypes, `elsewhere`): a record of it, or a text told as not
// read whole; red with that proposal taking a place of the six; red with nothing refused where the answer has no other type (`leftOut`): a text that nothing is read of, and nobody told.
test('@lesson a type that typed writes alone fill, used all the same or proposed by its name, however the answer writes it, is left out: no use, no type, no refusal, and no place of the document\'s six taken; the rest of the answer stands, and where there is none each is refused', async () => {
    const catalog = [...BASE_VOCABULARY, ELSEWHERE, { ...ELSEWHERE, typeName: 'closed_ticket', state: 'closed' as const }];
    const names = ['break_clause', 'step_in_right', 'rent_review', 'repair_duty', 'deposit_hold'];
    const { choice, masker } = await choose({
        use: ['event', 'support_ticket', 'closed_ticket'], create: [asProposal(ELSEWHERE), { ...asProposal(ELSEWHERE), name: 'closed_ticket' }, ...names.map((name) => proposal(name))],
    }, { catalog });
    assert.deepEqual([choice.use.map((u) => u.typeName), choice.create.map((t) => t.typeName), choice.refused], [['event'], names, []]);
    assert.deepEqual([choice.counts.elsewhere, choice.counts.unknownUse, choice.counts.proposed, choice.counts.beyondBound, choice.counts.refused], [4, 0, 5, 0, {}]);
    assert.equal(masker.calls.length, names.length, 'its text read by no masker');
    const offered = await choose({ use: ['support_ticket'], create: [] }, { catalog: [...BASE_VOCABULARY, { ...ELSEWHERE, typedWritesOnly: false }] });
    assert.deepEqual(offered.choice.use, [{ typeName: 'support_ticket', version: 1 }], 'the control: filled by texts too, it is used');
    // Its name written otherwise than the catalog has it, which no type may bear, is its name all the same; the name of another type that has its letters is that type's.
    const written = ['Support_Ticket', 'support-ticket', 'support_ticket ', 'SupportTicket', '\uff53upport_ticket'];
    const otherwise = await choose({ use: written, create: written.map((name) => ({ ...asProposal(ELSEWHERE), name })) }, { catalog });
    assert.deepEqual([otherwise.choice.use, otherwise.choice.create, otherwise.choice.counts.elsewhere, otherwise.choice.counts.refused], [[], [], 2 * written.length, { incompatible_contract: 2 * written.length }]);
    assert.deepEqual(otherwise.choice.refused, [...written, ...written].map((name) => ({ name, reason: 'incompatible_contract' })));
    const open = { ...ELSEWHERE, typeName: 'supportticket', typedWritesOnly: false };
    assert.deepEqual((await choose({ use: ['supportticket'], create: [] }, { catalog: [...catalog, open] })).choice.use, [{ typeName: 'supportticket', version: 1 }]);
});

test('joins: the type\'s key fields among the proposal\'s, each of one type, the succession and the period\'s form alike; never a declared type', () => {
    const own = { fields: PERSON_ROLE.fields, unitKey: PERSON_ROLE.unitKey, succession: PERSON_ROLE.succession, period: PERSON_ROLE.period };
    assert.equal(joins(PERSON_ROLE, own), true);
    assert.equal(joins(PERSON_ROLE, { ...own, unitKey: [...own.unitKey, 'end_date'] }), true, 'a finer key');
    assert.equal(joins(PERSON_ROLE, { ...own, period: { from: 'end_date' } }), true, 'another field, the same form');
    assert.equal(joins(PERSON_ROLE, { ...own, unitKey: ['holder', 'role'] }), false);
    assert.equal(joins(PERSON_ROLE, { ...own, fields: own.fields.map((f) => (f.name === 'role' ? { ...f, type: 'identifier' } : f)) }), false);
    assert.equal(joins(PERSON_ROLE, { ...own, succession: 'each' }), false);
    assert.equal(joins(PERSON_ROLE, { ...own, period: { within: 'role' } }), false);
    assert.equal(joins(PERSON_ROLE, { ...own, period: null }), false);
    assert.equal(joins({ ...PERSON_ROLE, origin: 'declared' }, own), false);
});

/** A duty to file by a deadline, as the strict answer proposes one, its period's members `period`. */
const duty = (name: string, period: Record<string, unknown>) => proposal(name, {
    description: 'A duty to file a document with an authority, by a deadline.',
    fields: [{ name: 'party', type: 'entity', description: 'who must file' }, { name: 'document', type: 'string', description: 'what is filed' },
        { name: 'due_on', type: 'date', description: 'by when' }, { name: 'filed_on', type: 'date', description: 'when it was filed' }],
    succession: 'state', subject: [['party']], unit_key: ['party', 'document'], period: { from: null, to: null, within: null, at: null, by: null, roles: null, ...period },
});

// @lesson -- a deadline read as when its record holds: with no form for a date that is a value of its record, a step writes a duty's
// deadline as its point. Red with by out of the answer's schema or the prompt (schemaStep.ts, schemaAnswerSchema, schemaRest), or out of
// the rule's forms (contractRule.ts): the duty refused; red with the rule blind to by beside roles or beside to: those created.
test('@lesson a proposed type whose period is a deadline, by a date field, is created with it; by beside roles or beside to is refused, period, before the masker; the answer\'s schema asks by, and the prompt says it is a value of the record, never when it holds', async () => {
    const { choice, model, masker } = await choose({ use: [], create: [duty('filing_duty', { by: 'due_on' }), duty('filing_duty_held', { by: 'due_on', roles: ['party'] }),
        duty('filing_duty_until', { by: 'due_on', to: 'filed_on' })] });
    assert.deepEqual(choice.create.map((t) => [t.typeName, t.period]), [['filing_duty', { by: 'due_on' }]]);
    assert.deepEqual(choice.refused, [{ name: 'filing_duty_held', reason: 'period' }, { name: 'filing_duty_until', reason: 'period' }]);
    assert.equal(masker.calls.length, 1, `${MASKER_DOUBLE}: a refused proposal is never masked`);
    const [call] = model.calls;
    const period = (call!.schema!.schema as { properties: { create: { items: { properties: { period: { anyOf: Array<{ required?: string[]; properties?: object }> } } } } } })
        .properties.create.items.properties.period.anyOf[0]!;
    assert.ok(period.required?.includes('by') && Object.hasOwn(period.properties ?? {}, 'by'), 'the answer\'s schema asks by');
    assert.ok(call!.prompt.replace(/\s+/gu, ' ').includes('{"by": a date field, a deadline: the day by which what the record states is due, a value of it, never when it holds, the others null}'));
});

// @lesson -- a deadline read as when its record holds: a proposal writing the requirement's deadline as its point joins it, its records
// written by a contract of another form. Red with by out of the guard's forms (schemaStep.ts, comparedOf, periodForm): the proposal of the
// requirement's own deadline refused, or the one of its point joined.
test('@lesson the guard tells a deadline from a point: a proposal bearing the requirement\'s name joins it with its deadline by, and is refused incompatible_contract with it at', async () => {
    const requirement = BASE_VOCABULARY.find((t) => t.typeName === 'requirement')!;
    const point = { from: null, to: null, within: null, at: 'deadline', by: null, roles: null };
    const { choice } = await choose({ use: [], create: [asProposal(requirement), asProposal(requirement, { period: point })] });
    assert.deepEqual([choice.use, choice.counts.joined, choice.refused], [[{ typeName: 'requirement', version: 1 }], 1, [{ name: 'requirement', reason: 'incompatible_contract' }]]);
    const own = { fields: requirement.fields, unitKey: requirement.unitKey, succession: requirement.succession };
    assert.deepEqual([joins(requirement, { ...own, period: { by: 'deadline' } }), joins(requirement, { ...own, period: { at: 'deadline' } })], [true, false]);
});

test('the call: the schema\'s purpose, its caller, no model of its own -- the settings\' --, its budget, its schema and its break; the prompt holds the catalog, the brief, the head and the rules; at most MAX_TYPES types', async () => {
    const { choice, model } = await choose({
        use: ['agreement', 'person_role', 'event', 'unknown_type', 'agreement'],
        create: [proposal('a_one'), proposal('a_two'), proposal('a_three'), proposal('a_four')],
    });
    const [call] = model.calls;
    assert.deepEqual([call!.caller, call!.purpose, call!.model, call!.temperature, call!.timeoutMs, call!.project], [`${SCHEMA_CALLER}${DOCUMENT_ID}`, 'schema', null, null, SCHEMA_TIMEOUT_MS, PROJECT], MODEL_DOUBLE);
    const use = (call!.schema!.schema as { properties: { use: { items: { enum: string[] } } } }).properties.use.items.enum;
    assert.deepEqual(use, BASE_VOCABULARY.map((t) => t.typeName));
    for (const part of [MASKED_TEXT_RULES, BRIEF.summary, '=== Page 1 ===', LEASE[0]!.text, 'never a type for the document', `At most ${MAX_TYPES} types`, '"finding"']) {
        assert.ok(call!.prompt.includes(part), part);
    }
    assert.deepEqual(call!.cacheBreaks, [call!.prompt.indexOf('THE DOCUMENT\'S BRIEF:\n') + 'THE DOCUMENT\'S BRIEF:\n'.length], 'one break, after the lines its project\'s documents repeat');
    assert.deepEqual(choice.use.map((u) => u.typeName), ['agreement', 'person_role', 'event']);
    assert.equal(choice.counts.unknownUse, 1);
    assert.deepEqual([choice.create.length, choice.counts.beyondBound], [3, 1], 'three used and three created: six');
});

/** The schema step's prompt of the lease's brief and a head under the base catalog, as its bytes' hash: what the schema's model reads. */
const SCHEMA_PROMPT_READ = '1ff510680708506d49d5a8db68302f78014c8559726fc18ae33786997c4c5eb6';

// @lesson -- the prompt rebuilt to say where its break falls: one byte moved would change what the schema's model reads, and only the
// prompt's own bytes show it.
test('@lesson the schema step\'s prompt is these bytes, and its break ends the lines every document of the project repeats while its catalog holds: the rules and the catalog, through the line that opens the brief', () => {
    const head = '=== Page 1 ===\nThe lease of the depot, its rent and its guarantee.';
    const { prompt, breaks } = schemaPrompt(BASE_VOCABULARY, BRIEF, head);
    assert.equal(createHash('sha256').update(prompt).digest('hex'), SCHEMA_PROMPT_READ);
    assert.equal(breaks.length, 1);
    const [at] = breaks as [number];
    assert.ok(prompt.slice(0, at).endsWith('}]\n\nTHE DOCUMENT\'S BRIEF:\n') && prompt.slice(at).startsWith(JSON.stringify(BRIEF)), 'the catalog\'s lines, then the brief');
    const other = schemaPrompt(BASE_VOCABULARY, null, '=== Page 1 ===\nAnother document.');
    assert.deepEqual([other.breaks, other.prompt.slice(0, at)], [breaks, prompt.slice(0, at)], 'another document of the project, the same lines up to the break');
    assert.ok(other.prompt.slice(at).startsWith('(none)\n'), 'a document with no brief');
    assert.notEqual(schemaPrompt(BASE_VOCABULARY.slice(1), BRIEF, head).prompt.slice(0, at), prompt.slice(0, at), 'another catalog, other lines');
});

test('each proposal is masked as a derived write of its own: its descriptions as prose, its names as one list of identifiers; its source the head the call read and the brief, its context the head', async () => {
    const { masker } = await choose({ use: [], create: [proposal('lease_break_clause')] });
    const [call] = masker.calls;
    assert.deepEqual(call!.derived, [
        { identifiers: ['lease_break_clause', 'party', 'notice', 'break_date'] },
        { text: proposal('x').description }, { text: 'who may end it' }, { text: 'the notice required' }, { text: 'when it may end' },
    ]);
    assert.deepEqual(call!.source.texts, [...LEASE.map((p) => p.text), ...textsOf(BRIEF).map((t) => t.text)]);
    assert.deepEqual(call!.source.writes, [PAGE_ONE, PAGE_TWO, BRIEF_WRITE]);
    assert.equal(call!.source.context, LEASE[0]!.text);
});

test('every type the step creates holds to record_types\' CHECKs and to its contract, as the stage writes it', async () => {
    const { choice } = await choose({
        use: [],
        create: [
            proposal('lease_break_clause'),
            proposal('deposit_return', {
                standard: 'schema.org/MonetaryAmount', description: 'The return of a deposit at the end of a lease, its sum and its date.',
                fields: [{ name: 'payer', type: 'entity', description: 'who returns it' }, { name: 'payee', type: 'entity', description: 'who is repaid' },
                    { name: 'sum', type: 'amount', description: 'the sum returned' }, { name: 'returned_on', type: 'date', description: 'when' }],
                succession: 'state', subject: [['payee']], unit_key: ['payer', 'payee'], personal_values: [{ field: 'sum', person: 'payee' }],
                period: { from: null, to: null, within: null, at: 'returned_on', roles: null },
            }),
        ],
    });
    assert.equal(choice.create.length, 2);
    for (const t of choice.create) {
        assert.equal(recordTypesChk(t), null, t.typeName);
        assert.equal(contractFault(t.fields, t.unitKey, t.personalValues, t.period ?? undefined, t.succession, t.subject, t.reference ?? undefined), null, t.typeName);
    }
});

// @lesson -- a writer whose ingest creates a type for each kind of fact it meets fills the catalog every step reads. Red with the bound's
// refusal out of the step (schemaStep.ts, room): the step at its bound created both proposals.
test('past its writer\'s bound the step creates no type: the prompt says how many it may still create, none at the bound; a new name past it refused bound and counted before the masker; a proposal bearing a type\'s name still joins it', async () => {
    const answer = { use: ['agreement'], create: [proposal('lease_break_clause'), proposal('rent_review_clause'), asProposal(PERSON_ROLE)] };
    const none = await choose(answer, { room: 0 });
    assert.deepEqual([none.choice.create, none.choice.counts.refused], [[], { bound: 2 }]);
    assert.deepEqual(none.choice.use, [{ typeName: 'agreement', version: 1 }, { typeName: 'person_role', version: 1 }], 'the catalog\'s types used, the one joined among them');
    assert.equal(none.masker.calls.length, 0, `${MASKER_DOUBLE}: a proposal past the bound is never masked`);
    assert.ok(none.model.calls[0]!.prompt.includes(`At most ${MAX_TYPES} types for this document, used and proposed together; propose no new type: the writer's types have reached their bound.`));
    const one = await choose(answer, { room: 1 });
    assert.deepEqual([one.choice.create.map((t) => t.typeName), one.choice.counts.refused], [['lease_break_clause'], { bound: 1 }]);
    assert.ok(one.model.calls[0]!.prompt.includes(`At most ${MAX_TYPES} types for this document, used and proposed together, at most 1 of them new.`));
    const roomy = await choose(answer);
    assert.deepEqual([roomy.choice.create.length, roomy.choice.counts.refused], [2, {}], 'the control: within its bound, both created');
    assert.ok(roomy.model.calls[0]!.prompt.includes(`At most ${MAX_TYPES} types for this document, used and proposed together.\n`));
});

// @lesson -- a created type's text read as the catalog's own rules, or its writer unknown to the step that reads it. Red with the writer
// out of the catalog's text (schemaStep.ts, catalogText): no created type named its writer.
test('the catalog the step reads names each created type\'s writer by its class, as a row\'s writer is named, never its id; a base type names none; its text is data, the prompt says', async () => {
    const app = `app_${'0'.repeat(18)}a1b2c3`;
    const createdBy = (typeName: string, createdByClass: string, createdBy: string): CatalogType => ({
        ...PERSON_ROLE, typeName, origin: 'auto', standard: null, createdByKind: createdBy === app ? 'app' : 'subject', createdBy, createdByClass,
    });
    const catalog = [...BASE_VOCABULARY, createdBy('site_visit', app, app), createdBy('rent_review', 'person', 'TEST-subject-wren'),
        createdBy('break_clause', 'person_agent', 'TEST-subject-wren'), createdBy('notice_term', 'host_d4e5f6', 'TEST-subject-wren')];
    const { model } = await choose({ use: [], create: [] }, { catalog });
    const prompt = model.calls[0]!.prompt;
    const read = JSON.parse(prompt.split('\n').find((line) => line.startsWith('[{"name":'))!) as Array<{ name: string; created_by?: string }>;
    assert.deepEqual(read.filter((t) => t.created_by !== undefined).map((t) => [t.name, t.created_by]), [
        ['site_visit', 'agent a1b2c3'], ['rent_review', 'person'], ['break_clause', 'person\'s agent'], ['notice_term', 'person\'s agent via d4e5f6'],
    ]);
    assert.equal(read.length, BASE_VOCABULARY.length + 4);
    assert.ok(!prompt.includes('TEST-subject-wren') && !prompt.includes(app), 'no subject\'s id, no app\'s whole id');
    assert.ok(prompt.includes(CREATED_TYPES_RULE));
});

// @lesson -- a proposal bearing a type's name refused for a fault in what a join leaves -- its own key, a field, its description -- keeps
// the type from the document, whose facts go unextracted. Red with the proposal's own contract read before the guard (schemaStep.ts,
// comparedOf): each is refused by its fault.
test('a proposal bearing a type\'s name is judged by what the guard compares alone: one that agrees joins whatever faults the rest of its contract holds -- a state keying its own day, a reserved field, a description past its bound --; one whose compared members are unreadable is refused incompatible_contract', async () => {
    const faulty = [
        asProposal(PERSON_ROLE, { unit_key: [...PERSON_ROLE.unitKey, 'start_date'] }),
        asProposal(PERSON_ROLE, { fields: [...plain(PERSON_ROLE.fields), { name: 'source', type: 'string', description: 'a reserved name' }] }),
        asProposal(PERSON_ROLE, { description: 'x'.repeat(2001) }),
    ];
    for (const [i, proposed] of faulty.entries()) {
        const { choice, masker } = await choose({ use: [], create: [proposed] });
        assert.deepEqual([choice.use, choice.create, choice.counts.joined, choice.counts.refused], [[{ typeName: 'person_role', version: 1 }], [], 1, {}], `case ${i}`);
        assert.equal(masker.calls.length, 0, `${MASKER_DOUBLE}: case ${i} never masked`);
    }
    const unreadable = [{ unit_key: 'holder' }, { fields: 'holder, role' }, { fields: [null] }, { period: 'from start_date' },
        { period: { from: null, to: 'end_date', within: null, at: null, roles: null } }, { period: { from: null, to: null, within: null, at: null, roles: ['holder'] } },
        { period: { from: 'start_date', to: null, within: null, at: 'end_date', roles: null } }, { period: { from: null, to: null, within: null, at: null, roles: null } }];
    for (const [i, members] of unreadable.entries()) {
        // The step's answer, or what it threw: a proposal it cannot read fails no stage.
        const outcome = await choose({ use: [], create: [asProposal(PERSON_ROLE, members)] }).then(({ choice }) => [choice.use, choice.counts.refused], (error: unknown) => error);
        assert.deepEqual(outcome, [[], { incompatible_contract: 1 }], `unreadable or of another form ${i}: ${JSON.stringify(members)}`);
    }
    // A type with no period: a proposal writing its period null, or each of its members null, of no form either.
    const PRODUCT = BASE_VOCABULARY.find((t) => t.typeName === 'product')!;
    for (const period of [null, { from: null, to: null, within: null, at: null, roles: null }]) {
        const { choice } = await choose({ use: [], create: [asProposal(PRODUCT, { period })] });
        assert.deepEqual([choice.use, choice.counts.joined], [[{ typeName: 'product', version: 1 }], 1], JSON.stringify(period));
    }
    const numbered = await choose({ use: [], create: [asProposal(PRODUCT, { period: 5 })] });
    assert.deepEqual([numbered.choice.use, numbered.choice.counts.refused], [[], { incompatible_contract: 1 }], 'a period that is no object, unreadable');
});
