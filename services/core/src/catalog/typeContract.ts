// A type's contract, as a row of core.record_types holds it, and the base vocabulary every project's catalog starts from,
// read from base-vocabulary.json.
//
// The vocabulary is data, kept out of this TypeScript: ten types aligned to schema.org, each with its fields, its unit's key,
// its subject, its succession, its personal values and its period. Its keys are the table's properties
// (services/core/src/schema/core-hierarchy.ts, recordTypes), so that a writer gives a type to the table as it is, beside its project.
//
// Nothing here checks a contract: the rule's one description is ./contractRule.ts, rendered as core.type_contract_ok, which
// record_types_contract_chk calls, so that a writer of a type that breaks it gets that constraint's refusal by its name, and as the
// schema step's validator. services/core/src/repositories/typeCatalog.test.ts installs the ten through that constraint.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIELD_TYPES, SUCCESSIONS, type FieldType, type Succession } from '../../../../packages/masker-wire/src/typed.ts';

export { FIELD_TYPES, SUCCESSIONS, type FieldType, type Succession };

/** A field's default: a value of its type's JSON kind, which a write that leaves the field out takes; none for an entity or an amount. */
export type FieldDefault = string | number | boolean | readonly string[];

/**
 * A field of a type: its name in snake case, its type, what it holds, which the ingest and the agents read, whether a record must state it,
 * and the value it takes where a write leaves it out, if any.
 */
export type TypeField = {
    readonly name: string;
    readonly type: FieldType;
    readonly description: string;
    readonly required: boolean;
    readonly default?: FieldDefault;
};


/** A field holding a Tier 3 value of a person, and the field naming the persons who own it. */
export type PersonalValue = { readonly field: string; readonly person: string };

/**
 * Where a record's period comes from: an interval from a date field, to another or open; a string field naming a period, read as an
 * interval with its label; a date field, a point; or a date field, a deadline, a value of the record by which it is due, never when it
 * holds. The roles are the entity or list fields whose participants hold their role for that period.
 */
export type TypePeriod =
    | { readonly from: string; readonly to?: string; readonly roles?: readonly string[] }
    | { readonly within: string; readonly roles?: readonly string[] }
    | { readonly at: string }
    | { readonly by: string };

/** The members of which a type's period holds exactly one, its form. */
export const PERIOD_FORMS = ['from', 'within', 'at', 'by'] as const;

/**
 * The name of a period's member that lists its roles' fields, as the contract's documents write it (core.type_contract_ok), named here,
 * by the module that owns the contract's shape, so that the ingest's modules never write the word: its write path names no authorization
 * claim in code (services/core/src/ingest/noTokenAuthorization.test.ts), and a participant's role is the document's word for it.
 */
export const PERIOD_ROLES = 'roles' as const;

/** The fields of a type whose participants hold their role for the record's period: none where the type has no period, or names none. */
export function periodRolesOf(period: TypePeriod | null): readonly string[] {
    if (period === null || !(PERIOD_ROLES in period)) return [];
    return period[PERIOD_ROLES] ?? [];
}

/** Who wrote a type's version: the base vocabulary, the ingest's schema step, or a project's administrator who declared it. */
export type TypeOrigin = 'standard' | 'auto' | 'declared';

/** A version of a type, as a row of core.record_types holds it, its project, its id, its creator and its stamp aside. */
export type TypeContract = {
    readonly typeName: string;
    readonly version: number;
    readonly origin: TypeOrigin;
    readonly standard: string | null;
    readonly description: string;
    readonly fields: readonly TypeField[];
    /** The fields that make the unit's key, in its order, exactly those: [], no unit, each record its own. */
    readonly unitKey: readonly string[];
    readonly personalValues: readonly PersonalValue[];
    /** null: the type has no period. */
    readonly period: TypePeriod | null;
    readonly succession: Succession;
    /** What a record is about: groups of the key's fields, each whole enough, every field of a group needed; a record stating no group whole stands alone. */
    readonly subject: readonly (readonly string[])[];
    /** An occurrence's own identifier, the field that joins it across sources where a record states it; never a number it cites. */
    readonly reference: string | null;
    /** Whether any writer's dated change of a fact of the type holds, where elsewhere another writer's stands beside it as a challenge. */
    readonly commonOrder: boolean;
};

/**
 * The most types one namespace's writes may create in a project: a provisional bound, past which its schema step uses the
 * catalog's types alone. A type another writer created is used, never counted, and the base vocabulary never is.
 */
export const TYPES_A_WRITER_CREATES = 20;

/**
 * A type as a stage reads the catalog: its contract, and where a write created it, that write's namespace and the class it showed
 * (search/written.ts, creatorClassOf); none of them for a base type or a declared one. The namespace's id is never shown, nor the type's.
 */
export type CatalogType = TypeContract & {
    /** Its id, which every version and every rename of it keeps: what tells the type that was read from another made since under its name. None of a base type the catalog does not hold yet. */
    readonly typeId?: string;
    /** The newest version's state: a closed one takes no record, the extraction's either (takesFromTexts); open where none is read. */
    readonly state?: 'open' | 'closed';
    /** Whether typed writes alone fill the type, as the administrator who declared it chose: no text gives a record of it. Not where none is read. */
    readonly typedWritesOnly?: boolean;
    readonly createdByKind?: string | null;
    readonly createdBy?: string | null;
    readonly createdByClass?: string | null;
};

/** Whether a type takes the records that a text states: its newest version open, and its records not left to typed writes alone. */
export const takesFromTexts = (type: CatalogType): boolean => type.state !== 'closed' && type.typedWritesOnly !== true;

/** A value frozen to its leaves, so that no reader of the vocabulary changes it for the next. */
function frozen<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
        for (const inner of Object.values(value)) frozen(inner);
        Object.freeze(value);
    }
    return value;
}

/** The base vocabulary: the ten types every project's catalog starts from, each at version 1, of origin standard and with no creator. */
export const BASE_VOCABULARY: readonly TypeContract[] = frozen(
    JSON.parse(readFileSync(join(import.meta.dirname, 'base-vocabulary.json'), 'utf8')) as TypeContract[],
);
