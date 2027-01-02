// A project's declared types: what an administrator declares, what a version's state is, who fills a type, and what the catalog's list shows of a
// version (packages/surface/src/operations/types.ts). The contract's members are the catalog's own (services/core/src/catalog/typeContract.ts):
// its fields, each of the eight kinds, with whether a record must state it and the default a write that leaves it out takes; its unit's
// key and subject; its succession, its occurrence's reference and its common order; its personal values and its period. Whether typed writes alone
// fill the type is none of the contract's, which a version fixes: it is the type's, and an answer holds it where it is so, and only there.

import { FIELD_TYPES, SUCCESSIONS, TYPE_NAME, FIELD_NAME } from '../../../masker-wire/src/index.ts';
import { z, annotate, component } from '../zod.ts';
import { TYPE_ID } from './common.ts';

/** A schema.org type's name, as the catalog writes one: schema.org/ and a class's name. */
const STANDARD = /^schema\.org\/[A-Z][A-Za-z]{1,63}$/;

const fieldName = () => z.string().regex(FIELD_NAME);

export const TypeField = component('TypeField', annotate(z.strictObject({
    name: annotate(fieldName(), { description: 'Its name in snake case, 1 to 63 characters, once a type.' }),
    type: annotate(z.enum(FIELD_TYPES), { description: 'Its kind: a string, a number, a date, an entity, an amount, an identifier, a boolean or a list of strings.' }),
    description: annotate(z.string().min(1).max(500), { description: 'What it holds, which the agents and the ingest read: general words, never a name or a value.' }),
    required: annotate(z.boolean(), { description: 'Whether a record must state it.' }),
    default: annotate(z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]), {
        description: "The value a record that leaves it out takes, of its kind's JSON form; none for an entity or an amount.",
    }).optional(),
}), { description: "A field of a type: its name, its kind, what it holds, whether a record must state it, and its default." }));

/** A period's form, one of four, which the catalog's rule holds (services/core/src/catalog/contractRule.ts): an object of fields' names. */
const TypePeriod = annotate(z.record(z.string(), z.unknown()), {
    description: "Where a record's period comes from, its fields by name: {from, to?, roles?}, {within, roles?}, {at} or {by}, a deadline; null, none. "
        + "Another form is 400 invalid_request, its contract's fault named.",
});

/** The contract's members, as a declaration states them and the list shows them. */
const contract = {
    description: annotate(z.string().min(1).max(2000), { description: 'What a record of the type states, in general words: never a name or a value.' }),
    standard: annotate(z.string().regex(STANDARD).nullable(), { description: 'The schema.org type it is aligned to, schema.org/ and its name; null, none.' }),
    fields: annotate(z.array(TypeField).min(1).max(64), { description: 'Its fields, 1 to 64, each name once.' }),
    unitKey: annotate(z.array(fieldName()), {
        description: "The fields that make its unit's key, in order: [] for none, each record its own unit. Never a field of type amount, number or "
            + 'boolean, and with succession state never a list or a day its period names, and one field at least.',
    }),
    subject: annotate(z.array(z.array(fieldName()).min(1)), { description: "What a record is about: groups of the key's fields, each whole enough; [] with no key." }),
    succession: annotate(z.enum(SUCCESSIONS), { description: 'state: one value at a time, a later one replacing it; each: occurrences, none replacing another.' }),
    reference: annotate(fieldName().nullable(), { description: "An occurrence's own identifier, a field of its own outside the key; null, none." }),
    commonOrder: annotate(z.boolean(), {
        description: "Whether any writer's dated change of the type's facts holds, such as an item one agent leaves open and another closes; without "
            + "it another writer's close stands beside the item as a challenge. Given by whoever declares the type; a later version keeps it.",
    }),
    personalValues: annotate(z.array(z.strictObject({ field: fieldName(), person: fieldName() })), { description: "Fields holding a person's Tier 3 value, each with the field naming her." }),
    period: TypePeriod.nullable(),
};

export const TypeDeclaration = component('TypeDeclaration', annotate(z.strictObject({
    typeId: annotate(z.string().regex(TYPE_ID), {
        description: "A type of the catalog by its id, for its next version: the newest version's contract with optional fields added, each with its "
            + "default, and nothing else -- anything else is a new type; a type a write created is adopted so, under its id. Never with a name.",
    }).optional(),
    name: annotate(z.string().regex(TYPE_NAME), {
        description: "A new type's name, in snake case, 3 to 63 characters, no type of the catalog's: its version 1, its id minted. Never with a typeId.",
    }).optional(),
    ...contract,
    standard: contract.standard.optional(),
    reference: contract.reference.optional(),
    commonOrder: contract.commonOrder.optional(),
    personalValues: contract.personalValues.optional(),
    period: contract.period.optional(),
    typedWritesOnly: annotate(z.boolean(), {
        description: "Whether typed writes alone fill the type: true, no record of it is read out of a text -- a document, a memory, a turn of a chat --, whose "
            + 'passages are stored and searched as any, and whose facts are recorded under other types; false, texts fill it too, as they do where nobody says. It is '
            + "the type's, the same for all its versions: given, it holds whatever stood before; left out, the one that stands is kept. closeType changes it with no new version.",
    }).optional(),
}), { description: "A type an administrator declares: a new type by its name, or the next version of a type of the catalog by its id, and its contract." }));

export const TypeVersion = component('TypeVersion', annotate(z.looseObject({
    typeId: annotate(z.string().regex(TYPE_ID), { description: 'Its id, typ_ and 24 lowercase hex, which every version and every rename keeps: what a typed write names.' }),
    name: annotate(z.string(), { description: 'Its name, as a filter and a tool call write it.' }),
    version: annotate(z.int().min(1), { description: 'Its number, from 1: a record keeps the version it was written under.' }),
    origin: annotate(z.enum(['standard', 'auto', 'declared']), { description: "standard: the base vocabulary's; auto: a write's schema step created it; declared: an administrator." }),
    state: annotate(z.enum(['open', 'closed']), { description: 'open: it takes new records; closed: none, its records standing.' }),
    typedWritesOnly: annotate(z.boolean(), {
        description: "true where typed writes alone fill the type, whatever its version: no record of it is read out of a text. Left out where texts fill it too.",
    }).optional(),
    creator: annotate(z.string().nullable(), {
        description: "Who wrote it, by its class, never a subject's id: administrator for a declared version; for a type a write created, that write's "
            + "writer, an app's id, person, person_agent, or host_ and six hex digits; null for the base vocabulary.",
    }),
    ...contract,
}), { description: "A version of a type of the project's catalog: its id, name and number, its origin, its state, whether typed writes alone fill its type, who wrote it, and its contract." }));

export const TypePage = component('TypePage', annotate(z.looseObject({
    data: z.array(TypeVersion),
    nextCursor: z.string().nullable(),
}), { description: "A page of the catalog's versions, by name and number." }));

export const TypeStateChange = component('TypeStateChange', annotate(z.strictObject({
    version: annotate(z.int().min(1), { description: 'The version of the type whose state it sets: given with state, and never without it.' }).optional(),
    state: annotate(z.enum(['open', 'closed']), {
        description: 'closed: the version takes no new record, a typed write refused before the masker; open: again. Given with version, and never without it.',
    }).optional(),
    typedWritesOnly: annotate(z.boolean(), {
        description: "Whether typed writes alone fill the type, every version of it: true, no record of it is read out of a text from now on; false, texts fill it too. "
            + 'Given alone, or beside a version and its state.',
    }).optional(),
}), { description: "What an administrator sets on a type with no new version: a version's state, whether typed writes alone fill the type, or both." }));
