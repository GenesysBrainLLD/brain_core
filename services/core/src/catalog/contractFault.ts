// The validator of a type's contract: written by ./tools/emit-ddl from the rule's one description (./contractRule.ts), as
// core.type_contract_ok is (services/core/db/type_contract_ok.sql), and held to it by gate 15: never edited here. An argument
// undefined is SQL's NULL, a null JSON's; a text counts [REDACTED] as one, so that an erasure keeps a type admitted.

import { dateHolds, numberDigits } from '../../../../packages/masker-wire/src/typed.ts';
import type { ContractPart } from './contractRule.ts';

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const memberOf = (value: unknown, name: string): unknown => (isPlain(value) && Object.hasOwn(value, name) ? value[name] : undefined);
const erasable = (text: string): number => [...text.replaceAll("[REDACTED]", '_')].length;
const holds = (list: readonly unknown[], other: readonly unknown[]): boolean => other.every((one) => list.includes(one));

/** Which document or member of a type's contract fails the rule first, in the rule's order, or null where they are one contract. */
export function contractFault(fields: unknown, unitKey: unknown, personalValues: unknown, period: unknown, succession: unknown, subject: unknown, reference: unknown): ContractPart | null {
    const fieldNames: string[] = [];
    const fieldTypes: string[] = [];
    const days: string[] = [];
    const periodWords: string[] = [];
    const keyNames: string[] = [];
    const seen: string[] = [];
    const keptGroups: Array<readonly unknown[]> = [];
    // fields
    if (!(Array.isArray(fields) && (fields as readonly unknown[]).length >= 1 && (fields as readonly unknown[]).length <= 64)) return 'fields';
    for (const field of fields as readonly unknown[]) {
        if (!(isPlain(field) && (["name","type","description","required"] as readonly string[]).every((k) => Object.hasOwn(field as object, k)) && Object.keys(field as object).every((k) => (["name","type","description","required","default"] as readonly string[]).includes(k)))) return 'fields';
        if (!(typeof memberOf(field, "required") === 'boolean')) return 'fields';
        if (!(typeof memberOf(field, "name") === 'string' && new RegExp("^[a-z][a-z0-9_]{0,62}$", 'u').test((memberOf(field, "name") as string)))) return 'fields';
        if (!!(typeof memberOf(field, "name") === 'string' && fieldNames.includes((memberOf(field, "name") as string)))) return 'fields';
        if (!(typeof memberOf(field, "type") === 'string' && (["string","number","date","entity","amount","identifier","boolean","list"] as readonly string[]).includes((memberOf(field, "type") as string)))) return 'fields';
        if (!(typeof memberOf(field, "description") === 'string' && erasable((memberOf(field, "description") as string)) >= 1 && erasable((memberOf(field, "description") as string)) <= 500)) return 'fields';
        if ((isPlain(field) && Object.hasOwn(field as object, "default"))) {
            if ((typeof memberOf(field, "type") === 'string' && (["string","identifier"] as readonly string[]).includes((memberOf(field, "type") as string)))) {
                if (!(typeof memberOf(field, "default") === 'string' && erasable((memberOf(field, "default") as string)) >= 1 && erasable((memberOf(field, "default") as string)) <= 500)) return 'fields';
            }
            if ((typeof memberOf(field, "type") === 'string' && (["date"] as readonly string[]).includes((memberOf(field, "type") as string)))) {
                if (!(typeof memberOf(field, "default") === 'string' && dateHolds((memberOf(field, "default") as string)))) return 'fields';
            }
            if ((typeof memberOf(field, "type") === 'string' && (["number"] as readonly string[]).includes((memberOf(field, "type") as string)))) {
                if (!(typeof memberOf(field, "default") === 'number' && numberDigits(memberOf(field, "default") as number) !== null)) return 'fields';
            }
            if ((typeof memberOf(field, "type") === 'string' && (["boolean"] as readonly string[]).includes((memberOf(field, "type") as string)))) {
                if (!(typeof memberOf(field, "default") === 'boolean')) return 'fields';
            }
            if ((typeof memberOf(field, "type") === 'string' && (["list"] as readonly string[]).includes((memberOf(field, "type") as string)))) {
                if (!(Array.isArray(memberOf(field, "default")) && (memberOf(field, "default") as readonly unknown[]).length >= 0 && (memberOf(field, "default") as readonly unknown[]).length <= 64)) return 'fields';
                for (const listed of memberOf(field, "default") as readonly unknown[]) {
                    if (!(typeof listed === 'string' && erasable((listed as string)) >= 1 && erasable((listed as string)) <= 500)) return 'fields';
                }
            }
            if ((typeof memberOf(field, "type") === 'string' && (["entity","amount"] as readonly string[]).includes((memberOf(field, "type") as string)))) {
                return 'fields';
            }
        }
        fieldNames.push(memberOf(field, "name") as string);
        fieldTypes.push(memberOf(field, "type") as string);
    }
    // personal_values
    if (!Array.isArray(personalValues)) return 'personal_values';
    seen.length = 0;
    for (const personal of personalValues as readonly unknown[]) {
        if (!(isPlain(personal) && (["field","person"] as readonly string[]).every((k) => Object.hasOwn(personal as object, k)) && Object.keys(personal as object).every((k) => (["field","person"] as readonly string[]).includes(k)))) return 'personal_values';
        if (!((typeof memberOf(personal, "field") === 'string' && fieldNames.includes((memberOf(personal, "field") as string))) && (typeof memberOf(personal, "person") === 'string' && fieldNames.includes((memberOf(personal, "person") as string))))) return 'personal_values';
        if (!!(typeof memberOf(personal, "field") === 'string' && typeof memberOf(personal, "person") === 'string' && memberOf(personal, "field") === memberOf(personal, "person"))) return 'personal_values';
        if (!!(typeof memberOf(personal, "field") === 'string' && seen.includes((memberOf(personal, "field") as string)))) return 'personal_values';
        if (!(typeof fieldTypes[fieldNames.indexOf(memberOf(personal, "field") as string)] === 'string' && (["amount","date","string","number"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(memberOf(personal, "field") as string)] as string)))) return 'personal_values';
        if (!(typeof fieldTypes[fieldNames.indexOf(memberOf(personal, "person") as string)] === 'string' && (["entity","list","string"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(memberOf(personal, "person") as string)] as string)))) return 'personal_values';
        seen.push(memberOf(personal, "field") as string);
    }
    // period
    if (!(period === undefined)) {
        if (!(isPlain(period) && ([] as readonly string[]).every((k) => Object.hasOwn(period as object, k)) && Object.keys(period as object).every((k) => (["from","within","at","by","to","roles"] as readonly string[]).includes(k)))) return 'period';
        if (!(isPlain(period) && (["from","within","at","by"] as readonly string[]).filter((k) => Object.hasOwn(period as object, k)).length === 1)) return 'period';
        if (!!((isPlain(period) && Object.hasOwn(period as object, "to")) && !(isPlain(period) && Object.hasOwn(period as object, "from")))) return 'period';
        if (!!((isPlain(period) && Object.hasOwn(period as object, "roles")) && !((isPlain(period) && Object.hasOwn(period as object, "from")) || (isPlain(period) && Object.hasOwn(period as object, "within"))))) return 'period';
        if ((isPlain(period) && Object.hasOwn(period as object, "from"))) {
            if (!(typeof memberOf(period, "from") === 'string' && fieldNames.includes((memberOf(period, "from") as string)))) return 'period';
            if (!(typeof fieldTypes[fieldNames.indexOf(memberOf(period, "from") as string)] === 'string' && (["date"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(memberOf(period, "from") as string)] as string)))) return 'period';
            days.push(memberOf(period, "from") as string);
        }
        if ((isPlain(period) && Object.hasOwn(period as object, "within"))) {
            if (!(typeof memberOf(period, "within") === 'string' && fieldNames.includes((memberOf(period, "within") as string)))) return 'period';
            if (!(typeof fieldTypes[fieldNames.indexOf(memberOf(period, "within") as string)] === 'string' && (["string"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(memberOf(period, "within") as string)] as string)))) return 'period';
            periodWords.push(memberOf(period, "within") as string);
        }
        if ((isPlain(period) && Object.hasOwn(period as object, "at"))) {
            if (!(typeof memberOf(period, "at") === 'string' && fieldNames.includes((memberOf(period, "at") as string)))) return 'period';
            if (!(typeof fieldTypes[fieldNames.indexOf(memberOf(period, "at") as string)] === 'string' && (["date"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(memberOf(period, "at") as string)] as string)))) return 'period';
            days.push(memberOf(period, "at") as string);
        }
        if ((isPlain(period) && Object.hasOwn(period as object, "by"))) {
            if (!(typeof memberOf(period, "by") === 'string' && fieldNames.includes((memberOf(period, "by") as string)))) return 'period';
            if (!(typeof fieldTypes[fieldNames.indexOf(memberOf(period, "by") as string)] === 'string' && (["date"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(memberOf(period, "by") as string)] as string)))) return 'period';
            days.push(memberOf(period, "by") as string);
        }
        if ((isPlain(period) && Object.hasOwn(period as object, "to"))) {
            if (!(typeof memberOf(period, "to") === 'string' && fieldNames.includes((memberOf(period, "to") as string)))) return 'period';
            if (!(typeof fieldTypes[fieldNames.indexOf(memberOf(period, "to") as string)] === 'string' && (["date"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(memberOf(period, "to") as string)] as string)))) return 'period';
            days.push(memberOf(period, "to") as string);
        }
        if (!!(typeof memberOf(period, "from") === 'string' && typeof memberOf(period, "to") === 'string' && memberOf(period, "from") === memberOf(period, "to"))) return 'period';
        if ((isPlain(period) && Object.hasOwn(period as object, "roles"))) {
            if (!(Array.isArray(memberOf(period, "roles")) && (memberOf(period, "roles") as readonly unknown[]).length >= 1)) return 'period';
            seen.length = 0;
            for (const role of memberOf(period, "roles") as readonly unknown[]) {
                if (!(typeof role === 'string' && fieldNames.includes((role as string)))) return 'period';
                if (!(typeof fieldTypes[fieldNames.indexOf(role as string)] === 'string' && (["entity","list"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(role as string)] as string)))) return 'period';
                if (!!(typeof role === 'string' && seen.includes((role as string)))) return 'period';
                seen.push(role as string);
            }
        }
    }
    // succession
    if (!(typeof succession === 'string' && (["state","each"] as readonly string[]).includes((succession as string)))) return 'succession';
    // unit_key
    if (!Array.isArray(unitKey)) return 'unit_key';
    for (const keyField of unitKey as readonly unknown[]) {
        if (!(typeof keyField === 'string' && fieldNames.includes((keyField as string)))) return 'unit_key';
        if (!!(typeof keyField === 'string' && keyNames.includes((keyField as string)))) return 'unit_key';
        if (!!(typeof fieldTypes[fieldNames.indexOf(keyField as string)] === 'string' && (["amount","number","boolean"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(keyField as string)] as string)))) return 'unit_key';
        if ((typeof succession === 'string' && (["state"] as readonly string[]).includes((succession as string)))) {
            if (!!(typeof fieldTypes[fieldNames.indexOf(keyField as string)] === 'string' && (["list"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(keyField as string)] as string)))) return 'unit_key';
            if (!!(typeof keyField === 'string' && days.includes((keyField as string)))) return 'unit_key';
        }
        keyNames.push(keyField as string);
    }
    if ((typeof succession === 'string' && (["state"] as readonly string[]).includes((succession as string)))) {
        if (!!(keyNames.length === 0)) return 'unit_key';
    }
    // subject
    if (!(((Array.isArray(subject) && (subject as readonly unknown[]).length >= 0 && (subject as readonly unknown[]).length <= 0) && (keyNames.length === 0)) || ((Array.isArray(subject) && (subject as readonly unknown[]).length >= 1) && !(keyNames.length === 0)))) return 'subject';
    for (const subjectGroup of subject as readonly unknown[]) {
        if (!(Array.isArray(subjectGroup) && (subjectGroup as readonly unknown[]).length >= 1)) return 'subject';
        seen.length = 0;
        for (const groupField of subjectGroup as readonly unknown[]) {
            if (!(typeof groupField === 'string' && keyNames.includes((groupField as string)))) return 'subject';
            if (!!(typeof groupField === 'string' && seen.includes((groupField as string)))) return 'subject';
            if (!(typeof fieldTypes[fieldNames.indexOf(groupField as string)] === 'string' && (["entity","list","string","identifier"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(groupField as string)] as string)))) return 'subject';
            if (!!(typeof groupField === 'string' && periodWords.includes((groupField as string)))) return 'subject';
            seen.push(groupField as string);
        }
        if (keptGroups.some((kept) => holds(kept, (subjectGroup as readonly unknown[])) || holds((subjectGroup as readonly unknown[]), kept))) return 'subject';
        keptGroups.push((subjectGroup as readonly unknown[]));
    }
    // reference
    if (!(reference === undefined)) {
        if (!(typeof succession === 'string' && (["each"] as readonly string[]).includes((succession as string)))) return 'reference';
        if (!(typeof reference === 'string' && fieldNames.includes((reference as string)))) return 'reference';
        if (!(typeof fieldTypes[fieldNames.indexOf(reference as string)] === 'string' && (["identifier"] as readonly string[]).includes((fieldTypes[fieldNames.indexOf(reference as string)] as string)))) return 'reference';
        if (!!(typeof reference === 'string' && keyNames.includes((reference as string)))) return 'reference';
    }
    return null;
}
