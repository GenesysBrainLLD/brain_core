// The CHECKs a row the generation shapes meets when the stage runner writes it, mirrored rule for rule so that the lessons hold
// every row to them without a database, each by its constraint's name in services/core/src/schema/core-hierarchy.ts and, for a
// function a CHECK calls, by its file in services/core/db/. A mirror answers what its constraint answers on the rows the
// generation writes -- a period of days and its label, a span of characters, a key of strings --, and says which rule failed,
// so that a lesson's message names it. The columns the runner adds -- a version, a fingerprint, a mark -- are the runner's.

import { REDACTED, parseTags } from '../../../../../../packages/gbtag/src/index.ts';
import type { TypeContract } from '../../../catalog/typeContract.ts';
import { ERASURE_KEY, IDENTITY_TAG, PIECE_KEY, type ElementGrammar } from '../../../schema/columns.ts';
import { RECORD_ASSERTS } from '../../../schema/core-hierarchy.ts';
import type { DocumentBrief, DocumentPeriod } from '../brief.ts';
import type { Period } from '../periods.ts';
import type { RecordRow } from '../records.ts';
import type { ValueSubjects } from '../subjects.ts';

/** A text's length as char_length counts it, each REDACTED one (columns.ts, erasableLength): code points. */
const erasable = (text: string): number => [...text.replaceAll(REDACTED, '_')].length;

/** An element of a list held to its grammar as core.all_match holds it: its pattern, and its length in characters in the range. */
function matches(value: string, grammar: ElementGrammar): boolean {
    const range = /^\[(\d+),(\d*)\]$/u.exec(grammar.lengths);
    const length = [...value].length;
    const within = range !== null && length >= Number(range[1]) && (range[2] === '' || length <= Number(range[2]));
    return within && new RegExp(grammar.pattern, 'u').test(value);
}

/** handlesIn (core-hierarchy.ts): an empty list, or a set -- core.all_distinct -- of its grammar's handles -- core.all_match. */
export const handlesIn = (list: readonly string[], grammar: ElementGrammar): boolean =>
    list.length === 0 || (new Set(list).size === list.length && list.every((h) => matches(h, grammar)));

/** documents_handles_chk, memories_handles_chk and passages_handles_chk: each list of handles a set of its own kind. */
export const handlesChk = (row: { readonly tags: readonly string[]; readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[] }): boolean =>
    handlesIn(row.tags, IDENTITY_TAG) && handlesIn(row.erasureKeys, ERASURE_KEY) && handlesIn(row.pieceKeys, PIECE_KEY);

/** A day as Postgres reads one, YYYY-MM-DD and on its calendar. */
const isDay = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/u.test(text) && new Date(`${text}T00:00:00Z`).toISOString().startsWith(text);

/**
 * periodWithLabel (core-hierarchy.ts), on a period as the generation hands it: a period and its label, or neither; never an empty
 * range, and an unbounded end never a bound at infinity, which a day never is; the label of 1 to 200 characters by the erasure's measure.
 */
export function periodWithLabel(period: Period | null): string | null {
    if (period === null) return null;
    if (period.from === null && period.to === null) return 'an unbounded range is no period: NULL is';
    for (const bound of [period.from, period.to]) if (bound !== null && !isDay(bound)) return `a bound that is no day: ${bound}`;
    if (period.from !== null && period.to !== null && period.from >= period.to) return 'an empty range';
    const length = erasable(period.label);
    return length >= 1 && length <= 200 ? null : `a label of ${length} characters`;
}

/** core.value_subjects_ok (services/core/db/value_subjects_ok.sql), with the row's handles, its tags and its erasure keys: null, or why not. */
export function valueSubjectsOk(attribution: ValueSubjects | null, persons: readonly string[]): string | null {
    if (attribution === null) return null;
    if (typeof attribution !== 'object' || Array.isArray(attribution)) return 'no object';
    for (const [value, entry] of Object.entries(attribution)) {
        if (!/^\[(AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\]$/u.test(value)) return `a key that is no Tier 3 tag: ${value}`;
        if (typeof entry === 'string') {
            if (entry !== 'nobody' && entry !== 'unowned') return `an entry of no form: ${entry}`;
            continue;
        }
        if (!Array.isArray(entry) || entry.length < 1 || entry.length > 16) return `${value}: a list of ${Array.isArray(entry) ? entry.length : 'no'} subjects`;
        const seen = new Set<string>();
        for (const subject of entry) {
            if (typeof subject !== 'string' || !/^(\[PERSON_[0-9a-f]{16}\]|ek1_[a-f0-9]{64})$/u.test(subject) || seen.has(subject)) return `${value}: a subject of no form`;
            if (!persons.includes(subject)) return `${value}: ${subject} is no handle of the row`;
            seen.add(subject);
        }
    }
    return null;
}

/** documents_brief_chk (core-hierarchy.ts), at a stage that has its brief: an object of the brief's six keys and no other. */
export function documentsBriefChk(brief: DocumentBrief | null): string | null {
    if (brief === null) return null;
    if (typeof brief !== 'object' || Array.isArray(brief)) return 'no object';
    const extra = Object.keys(brief).filter((k) => !['title', 'kind', 'summary', 'parties', 'defined_terms', 'sections'].includes(k));
    return extra.length === 0 ? null : `keys of no brief: ${extra.join(', ')}`;
}

/** documents_period_chk on a document's period: periodWithLabel, both its ends a day. */
export const documentsPeriodChk = (period: DocumentPeriod | null): string | null => periodWithLabel(period);

/** core.ascending_set (services/core/db/ascending_set.sql): strings, each after the one before it in byte order, which for ASCII is code point order. */
export function ascendingSet(list: unknown): boolean {
    if (!Array.isArray(list)) return false;
    const bytes = (s: string) => Buffer.from(s, 'utf8');
    return list.every((v, i) => typeof v === 'string' && (i === 0 || Buffer.compare(bytes(v), bytes(list[i - 1] as string)) > 0));
}

/** A value as Postgres writes jsonb's text: an array's elements apart by ", ", a string as JSON escapes it. */
const jsonbText = (v: unknown): string => (Array.isArray(v) ? `[${v.map(jsonbText).join(', ')}]` : JSON.stringify(v));

/**
 * memories_unit_key_chk (core-hierarchy.ts): NULL, or [type, participants, fields] -- the type the record's own and a type version
 * set, the participants among the row's handles, an ascending set, at most 64 fields each named as a field of the catalog, and the
 * participants' jsonb text and the array of the fields' values within 2,048 bytes, each REDACTED one.
 */
export function unitKeyChk(row: Pick<RecordRow, 'unitKey' | 'memoryType' | 'typeVersion' | 'tags' | 'erasureKeys'>): string | null {
    const key = row.unitKey;
    if (key === null) return null;
    if (!Number.isInteger(row.typeVersion)) return 'no type version';
    if (!Array.isArray(key) || key.length !== 3) return 'no key of three';
    const [type, participants, fields] = key;
    if (typeof type !== 'string' || !Array.isArray(participants) || typeof fields !== 'object' || fields === null || Array.isArray(fields)) return 'a key of another shape';
    if (type !== row.memoryType) return 'a key of another type';
    const handles = new Set([...row.tags, ...row.erasureKeys]);
    if (!participants.every((p) => handles.has(p))) return 'a participant that is no handle of the row';
    if (!ascendingSet(participants)) return 'participants out of their canonical order';
    const names = Object.keys(fields);
    if (names.length > 64) return 'past 64 fields';
    if (names.some((n) => !/^[a-z][a-z0-9_]{0,62}$/u.test(n))) return 'a field of no field\'s name';
    const octets = Buffer.byteLength(`${jsonbText(participants)}${jsonbText(Object.values(fields))}`.replaceAll(REDACTED, '_'), 'utf8');
    return octets <= 2048 ? null : `${octets} bytes`;
}

/**
 * memories_evidence_chk (core-hierarchy.ts): the evidence of its passage, of 1 to 2,000 characters by the erasure's measure; its span
 * only with it, not empty, its bounds finite, from 0, and as many characters long as the evidence, code points as char_length counts.
 */
export function evidenceChk(row: Pick<RecordRow, 'evidence' | 'evidenceSpan' | 'passageOrdinal'>): string | null {
    if (row.evidence !== null) {
        if (!(row.passageOrdinal >= 1)) return 'evidence of no passage';
        const length = erasable(row.evidence);
        if (length < 1 || length > 2000) return `evidence of ${length} characters`;
    }
    const span = row.evidenceSpan;
    if (span === null) return null;
    if (row.evidence === null) return 'a span of no evidence';
    if (!(span.start >= 0 && span.end > span.start)) return 'an empty span, or one before 0';
    return span.end - span.start === [...row.evidence].length ? null : 'a span of another length than its evidence';
}

/** record_participants' four CHECKs (core-hierarchy.ts): the identity's tag or a person's erasure key, its place from 1, its role's bounds, its period. */
export function participantChk(row: RecordRow['participants'][number]): string | null {
    if (!matches(row.participant, IDENTITY_TAG) && !matches(row.participant, ERASURE_KEY)) return `no identity: ${row.participant}`;
    if (!(row.ordinal >= 1)) return 'a place before 1';
    const length = erasable(row.role);
    if (length < 1 || length > 200) return `a role of ${length} characters`;
    return periodWithLabel(row.rolePeriod);
}

/**
 * Every CHECK a record's row and its participants' rows meet, the parts of them the generation writes: memories_document_chk's,
 * memories_type_version_chk, memories_evidence_chk, memories_event_period_chk, memories_unit_key_chk, memories_handles_chk,
 * memories_value_subjects_chk, record_participants', and the tags holding every identity its texts name.
 */
export function recordChk(row: RecordRow): string | null {
    if (!/^doc_[a-f0-9]{32}$/u.test(row.documentId) || !(row.passageOrdinal >= 1) || !(row.typeVersion >= 1)) return 'memories_document_chk';
    const evidence = evidenceChk(row);
    if (evidence !== null) return `memories_evidence_chk: ${evidence}`;
    const period = periodWithLabel(row.eventPeriod);
    if (period !== null) return `memories_event_period_chk: ${period}`;
    const key = unitKeyChk(row);
    if (key !== null) return `memories_unit_key_chk: ${key}`;
    if (!handlesChk(row)) return 'memories_handles_chk';
    if (!(RECORD_ASSERTS as readonly string[]).includes(row.asserts) || (row.asserts === 'ends' || row.asserts === 'corrects') !== (row.markFields !== null)
        || Object.keys(row.markFields ?? {}).some((name) => !/^[a-z][a-z0-9_]{0,62}$/u.test(name))) return 'memories_mark_chk';
    const subjects = valueSubjectsOk(row.valueSubjects, [...row.tags, ...row.erasureKeys]);
    if (subjects !== null) return `memories_value_subjects_chk: ${subjects}`;
    const ordinals = row.participants.map((p) => p.ordinal);
    if (new Set(ordinals).size !== ordinals.length) return 'record_participants_pk';
    for (const p of row.participants) {
        const fault = participantChk(p);
        if (fault !== null) return `record_participants: ${fault}`;
    }
    const texts = [row.statement, ...Object.values(row.fields).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : [])),
        ...Object.values(row.markFields ?? {}).filter((v): v is string => v !== null),
        ...(row.evidence === null ? [] : [row.evidence]), ...row.participants.map((p) => p.role), ...row.participants.map((p) => p.participant)];
    const named = texts.flatMap((t) => parseTags(t).filter((g) => g.kind === 'tier12').map((g) => t.slice(g.start, g.end)));
    const missing = named.filter((tag) => !row.tags.includes(tag));
    return missing.length === 0 ? null : `the tags' CHECK, an identity its texts name and its tags lack: ${missing.join(', ')}`;
}

/**
 * record_types' CHECKs (core-hierarchy.ts) on a type the schema step creates, but its contract's, which core.type_contract_ok holds and the
 * schema step's validator, both rendered of one rule (catalog/contractRule.ts); among the CHECKs here a standard schema.org's or none, a
 * description's length by the erasure's measure, and no tag or key in its texts, each REDACTED a space.
 */
export function recordTypesChk(type: TypeContract): string | null {
    if (!/^[a-z][a-z0-9_]{2,62}$/u.test(type.typeName)) return 'record_types_type_name_format_chk';
    if (type.typeName === 'table_line') return 'record_types_type_name_reserved_chk';
    if (!(type.version >= 1)) return 'record_types_version_chk';
    if (!['standard', 'auto', 'declared'].includes(type.origin)) return 'record_types_origin_chk';
    if (type.standard !== null && !/^schema\.org\/[A-Z][A-Za-z]{1,63}$/u.test(type.standard)) return 'record_types_standard_chk';
    const length = erasable(type.description);
    if (length < 1 || length > 2000) return 'record_types_description_chk';
    const tagOrKey = /\[[A-Z][A-Z0-9]*_[^\]]*\]|(ml1|ek1|ec1)_[a-f0-9]{64}/u;
    const fieldsText = JSON.stringify(type.fields);
    for (const text of [type.typeName, type.description, fieldsText]) if (tagOrKey.test(text.replaceAll(REDACTED, ' '))) return 'record_types_no_tag_or_key_chk';
    return null;
}
