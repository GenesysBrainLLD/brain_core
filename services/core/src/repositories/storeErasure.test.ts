// The erasure of the stores of the ingest by document (storeErasure.ts), by person and by document, on a database made from the
// delivered DDL. The person is invented, as every value here: Avery Quill, and beside her Bo Wren, who stays. She is planted in every
// store and every field that can hold her, under the two profiles -- as her tag, and as her name left in clear with the masker's erasure
// key and her pieces' keys --, in rows of hers alone, rows she shares with Bo, and rows that name her only by a participant row or a
// role; another project holds her too, and is not hers to erase. A scan of every row of every store finds her before and nowhere after,
// and each lesson holds one rule of the erasure's: the erasure mark and the order of locks against a stage, every bound a rewritten
// field keeps, the records that keep another subject, the catalog's text and its renames, the keys below a document's root, every column
// classified (ERASURE_COLUMNS) against the catalog, the erasure by document, and no namespace outliving the rows that named it. The
// documents are written as a stage writes them (stagedDocument), or by the stages themselves on the stages' world (testing/stageWorld.ts).
// Needs a server, as the suites of this directory (testing/scratchDatabase.ts).

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { CELL_SEPARATOR, MAX_CONTENT_UNITS, STEP_PART_BYTES, alone } from '../../../../packages/masker-wire/src/index.ts';
import { DESCRIPTION_MAX, NAME_MAX } from '../../../../packages/surface/src/schemas/projects.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import type { ModelCall } from '../model/ports.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { API_KEY_NAME_MAX, APP_NAME_MAX, recordTypes } from '../schema/index.ts';
import { lexicalText, spaceKeyOf } from '../search/lexical.ts';
import { updateApp } from './apps.ts';
import { tagsOfIdentity } from './nameTags.ts';
import { postgresError } from './postgresError.ts';
import {
    ERASURE_COLUMNS, NOTHING_FOUND, eraseDocument, erasePerson, erasePersonRows, inCalls, narrowedOthers, reportsMerged, type ClearFormsRewrite, type FoundUnkeyed,
    type OthersBeside, type PersonErasureReport,
} from './storeErasure.ts';
import { aheadOf, answersHeld } from './testing/held.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { sourceFingerprint } from './testing/sourceFingerprint.ts';
import {
    WAITS, catalogChanged, claimed, embedder, firstPorts, laterDoubles, laterPorts, lockWaits, markTaken, reachedBy, receive, relayed, stageJob, stageKey, stageWorld, throughStages,
    upkeepServed, type LaterDoubles, type Received, type StageWorld,
} from './testing/stageWorld.ts';
import { sessionProof } from './testing/classesWorld.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { processMs, spentSince } from '../testing/cost.ts';

let s: ScratchDatabase;
const OWNER = 'owner-erasure';
const WRITER = 'writer-erasure';
const P = 'prj-erasure';
const OTHER = 'prj-erasure-other';
/** A project where she is erased by one kind of handle at a time. */
const THIRD = 'prj-erasure-third';
/** Projects of one document each: a stage and a commit, against an erasure; the roles that become one text. */
const STAGED = 'prj-erasure-stage';
/** A project of a receipt alone, at stage 0, never erased: its first erasure meets the row of the mark its project was made with. */
const FIRST_ERASURE = 'prj-erasure-first';
const COMMITTED = 'prj-erasure-commit';
const ROLES = 'prj-erasure-roles';
/** A project whose records write a company's name, and a person's, as a place's. */
const PLACED = 'prj-erasure-placed';
/** Projects of the lock order, each a document of Bo's naming her in one passage: a commit first, a write between, a stage first. */
const ORDER_A = 'prj-erasure-order-a';
const ORDER_B = 'prj-erasure-order-b';
const ORDER_C = 'prj-erasure-order-c';
/** A transaction that locks a row before its document, which no commit of the protocol does: the deadlock Postgres breaks. */
const ORDER_D = 'prj-erasure-order-d';
/** A value of hers in another's role; a brief's map whose keys become one. */
const ROLE_VALUES = 'prj-erasure-role-values';
const MAP = 'prj-erasure-map';
/** The erasure mark: a later stage after her erasure and its control, a new version's first stage, a document's first version, no erasure. */
const MARK_SAME = 'prj-erasure-mark-same';
const MARK_SAME_CONTROL = 'prj-erasure-mark-control';
const MARK_VERSION = 'prj-erasure-mark-version';
const MARK_FIRST = 'prj-erasure-mark-first';
const MARK_QUIET = 'prj-erasure-mark-quiet';
/** The bounds: a label at 200 and at 190, and every kind of field at its bound. */
const LABEL_200 = 'prj-erasure-label-200';
const LABEL_190 = 'prj-erasure-label-190';
const BOUNDS = 'prj-erasure-bounds';
/** The late record of a document no lock took; the subjects a record keeps; the catalog's text. */
const LATE = 'prj-erasure-late';
const SUBJECTS = 'prj-erasure-subjects';
const CATALOG = 'prj-erasure-catalog';
/**
 * A stage whose check came first and whose commit a key of its record holds; a brief's map whose key rewritten sorts before the one it
 * becomes; an erasure while its project's deletion is in flight.
 */
const HELD = 'prj-erasure-held';
const MAP_ORDER = 'prj-erasure-map-order';
const DELETING = 'prj-erasure-deleting';
/** A project where only a name of the catalog holds her: the report names her key all the same. */
const CATALOG_ONLY = 'prj-erasure-catalog-only';
/** A brief's maps and a unit key's value's map keyed by her, below their documents' roots. */
const KEYS_BELOW = 'prj-erasure-keys-below';
/** The columns a record of a document writes: its statement, its fields, its anchors, its vector, its namespace. */
const RECORD_COLUMNS = 'prj-erasure-record-columns';
/** A type of the catalog whose name holds hers, with its vocabulary's unit. */
const CATALOG_UNITS = 'prj-erasure-catalog-units';
/** Documents whose sessions alone name her, and others'. */
const SESSION_ONLY = 'prj-erasure-session-only';
/** Her rows of every store, read by the masker before the erasure takes the mark. */
const AHEAD = 'prj-erasure-ahead';
/** Her tagged document, and two that name nobody: one copying three of its values, one copying that copy of hers. */
const COPIES = 'prj-erasure-copies';
const SPACE = 'space-erasure';
/** The space's stamp a vector is written with (services/core/src/embedding/space.ts). */
const STAMP = EMBEDDING_SPACE_STAMP;

// The persons, their handles, an organisation and a place.
const AVERY = `[PERSON_${'a1'.repeat(8)}]`;
/** A second tag of hers, as the masker may know her by two. */
const AVERY_ALSO = `[PERSON_${'a5'.repeat(8)}]`;
const BO = `[PERSON_${'b2'.repeat(8)}]`;
const CARL = `[PERSON_${'c4'.repeat(8)}]`;
const ORG = `[ORGANIZATION_${'c3'.repeat(8)}]`;
const PLACE = `[LOCATION_${'c6'.repeat(8)}]`;
const AVERY_CLEAR = 'Avery Quill';
const AVERY_KEY = `ek1_${'a'.repeat(64)}`;
/** The keys of her name's two pieces, "Avery" and "Quill"; "Quill" is her brother's surname too. */
const AVERY_PIECES = [`ec1_${'1'.repeat(64)}`, `ec1_${'2'.repeat(64)}`] as const;
/** The keys of the lookup pairs of her first name and of Bo's surname, of the masker's form (ml1_). */
const LOOKUP = { hers: `ml1_${'9'.repeat(64)}`, bo: `ml1_${'8'.repeat(64)}` } as const;
const COLE_CLEAR = 'Cole Quill';
const COLE_KEY = `ek1_${'c'.repeat(64)}`;
const COLE_PIECE = `ec1_${'3'.repeat(64)}`;

const F = 'f'.repeat(64);
const doc = (c: string) => `doc_${c.repeat(32)}`;
const TAGGED = doc('1');
const CLEAR = doc('2');
/** The document of the projects of one document. */
const MEETING = doc('3');
/** A type a write of WRITER created, as a third stage writes its creator: its namespace, its document and the class it showed. */
const CREATED = { created_by_kind: 'subject', created_by: WRITER, created_by_document: MEETING, created_by_class: 'person' } as const;
/** A second document of Bo's, which does not name her. */
const OTHER_MEETING = doc('5');

/** The values of a document, each of its own namespace: hers alone, shared with Bo, nobody's to own, of no person, written with no entry, held only by a record's unit key, of a row nobody attributed. */
function valuesOf(documentId: string) {
    const ns = documentId === TAGGED ? 'd4' : 'e5';
    const value = (type: 'AMOUNT' | 'DOB' | 'ADDRESS', n: number) => `[${type}_${ns.repeat(8)}_${n}]`;
    return {
        hers: value('AMOUNT', 1), shared: value('AMOUNT', 2), unowned: value('DOB', 3), nobody: value('AMOUNT', 4), missing: value('AMOUNT', 5),
        keyed: value('AMOUNT', 6), loose: value('ADDRESS', 7),
    };
}
const T = valuesOf(TAGGED);
const C = valuesOf(CLEAR);

const memoryId = (c: string) => c.repeat(32 / c.length);
/** An entry of the vocabulary's grammar invented of a phrase: its word count, then 20 base64url characters of its digest. */
const entry = (phrase: string) => `${phrase.split(' ').length}${createHash('sha256').update(`TEST ${phrase}`).digest('base64url').slice(0, 20)}`;
/** Her phrases' entries and her tag's id, as a unit of a row that shows her holds them; Bo's beside them, and a row's of no person. */
const HER_PHRASES = ['avery', 'quill', 'avery quill', 'chair avery quill'];
const HER_ENTRIES = HER_PHRASES.map(entry);
const HER_ID = 'a1'.repeat(8);
const BO_PHRASES = ['minutes', 'signed the minutes'];
const BO_ENTRIES = BO_PHRASES.map(entry);
/** The entries that say that an identity's tag stands as a field of a record's key, of its value and of none: its id after the first character (services/masker/src/tags/vocabulary.ts, keyTagEntry, keyFieldEntry). */
const keyedBy = (id: string) => [`2${id}TEST`, `3${id}TEST`];
/** The entry that says that a word stands as a field of a record's key (keyWordEntry). */
const SHOWN_KEY = '2wordTESTTESTTESTTEST';
const BO_ID = 'b2'.repeat(8);
const vector = `[${Array.from({ length: 1536 }, () => 0.25).join(',')}]`;
/** The namespace of the derived write the records of each document name (tier3_ns), by the prefix of their ids. */
const NAMESPACE: Readonly<Record<string, string>> = { 1: 'd4'.repeat(8), 2: 'e5'.repeat(8) };

/**
 * The masker's rewrite, as a double, which answers only what the masker could: it knows the forms it was given -- hers, written [REDACTED],
 * and the others' names in clear with the keys of their words --, and hands back with each text the keys of the others' names still in clear
 * in it and the entries of those of `phrases` it shows.
 */
function maskerOf(hers: readonly string[], others: ReadonlyArray<{ readonly name: string; readonly pieces: readonly string[] }> = [],
    into?: string[], phrases: readonly string[] = [...HER_PHRASES, ...BO_PHRASES]): ClearFormsRewrite {
    return async (texts) => texts.map(({ text }) => {
        into?.push(text);
        let out = text;
        for (const form of hers) out = out.replaceAll(form, REDACTED);
        return {
            text: out, pieceKeys: [...new Set(others.filter((o) => out.includes(o.name)).flatMap((o) => o.pieces))],
            entries: phrases.filter((phrase) => out.toLowerCase().includes(phrase)).map(entry),
        };
    });
}
/** An administrator's text rewritten beside the project's other names, as a double: `rewrite`'s, unkeyed, beside none of them, each time it is asked counted in `asked`. */
function noOthers(rewrite: ClearFormsRewrite, asked: { calls: number } = { calls: 0 }): OthersBeside {
    return async (texts) => { asked.calls += 1; return rewrite(texts, [], true); };
}
/** The characters a call hands the masker: its texts' and those beside them. */
const unitsOf = (texts: Parameters<ClearFormsRewrite>[0]): number => texts.reduce((n, { before, text, after }) => n + before.length + text.length + after.length, 0);
/** What the masker was asked, by the erasure of project P. */
const asked: string[] = [];
/** Her name, and her brother's, whose surname's key is hers too. */
const rewriteClear = maskerOf([AVERY_CLEAR], [{ name: COLE_CLEAR, pieces: [COLE_PIECE, AVERY_PIECES[1]] }]);
const rewriteAsked = maskerOf([AVERY_CLEAR], [{ name: COLE_CLEAR, pieces: [COLE_PIECE, AVERY_PIECES[1]] }], asked);

/** What a third stage left of its records, with that stage alone (core.documents.records_residue): one section, read, nothing refused. */
const RESIDUE = { sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} };
/** What a second stage left of its brief, from that stage on (core.documents.brief_residue): nothing refused, nothing cut. */
const BRIEF_RESIDUE = { unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 };

/**
 * A document's row at its third stage, under the project's erasure mark 0: its mark [version, stage, mark], and what that stage wrote of
 * its tables' lines (documents_coverage_chk) and left of its records (documents_records_residue_chk), and its second of its brief.
 */
const atThirdStage = {
    received_version: 1, version: 1, stage: 3, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document', source_fingerprint: F, erasure_mark: [1, 3, 0], records_mark: 0, coverage: {}, records_residue: RESIDUE, brief_residue: BRIEF_RESIDUE,
};

type Q = postgres.Sql | postgres.TransactionSql;

/** The page's write a brief's derived write was masked from. */
const PAGE_NS = 'e'.repeat(16);
/** The namespace of a document's brief's derived write, by the document's own number: documents_brief_ns_fk names it. */
const briefNs = (documentId: string) => documentId.slice(-16);
/** That derived write, registered in its project in the brief's transaction, its provenance the page's write and its generating call. */
const briefWrite = (q: Q, project: string, documentId: string) => q`INSERT INTO core.tier3_namespaces ${q({
    project_id: project, ns: briefNs(documentId), owner_kind: 'family', cluster_id: SPACE, memory_id: '0'.repeat(32), masked_by: 'masker-test',
    sources: [PAGE_NS], generating_call: `brief:${documentId}`,
})} ON CONFLICT DO NOTHING`;

/** The namespace of the write a lesson's records of a document name (memories_tier3_ns_fk), of the project and the document. */
const recordsNs = (project: string, documentId: string) => createHash('sha256').update(`records:${project}:${documentId}`).digest('hex').slice(0, 16);
/** That write, reserved in its project in the records' transaction. */
const recordsWrite = (q: Q, project: string, documentId: string) => q`INSERT INTO core.tier3_namespaces ${q({
    project_id: project, ns: recordsNs(project, documentId), owner_kind: 'family', cluster_id: SPACE, memory_id: '0'.repeat(32), masked_by: 'masker-test',
})}`;

/**
 * A write of a stage's rows that moves no document, refused at its commit (core.written_in_a_transition, GB010) unless the session forges
 * its document's transition, as this does: what the erasure still holds against, a row of hers the net let through. No writer of the
 * protocol writes the setting.
 */
const forgedTransition = (q: Q, project: string, documentId: string) =>
    q`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${project}/${documentId}`}, true)`;

/**
 * One document of the project's Space, its handles as the profile writes her: `her` is her tag or her name in clear, `handles` what
 * the rows that name her hold of her.
 */
/** A document's passages' words as a first stage writes them (documentStages.ts, insertPassages): lexicalText's, with its row's read facts. */
async function plantLexicon(q: Q, project: string, documentId: string) {
    for (const p of await q<{ ordinal: number; text: string }[]>`SELECT ordinal, text FROM core.passages WHERE project_id = ${project} AND document_id = ${documentId}`) {
        await q`INSERT INTO core.passage_lexicon (space_key, project_id, cluster_id, document_id, ordinal, owner_kind, owner_id, space_publication, lexicon)
            SELECT md5(project_id || '/' || cluster_id), project_id, cluster_id, document_id, ${p.ordinal}, owner_kind, owner_id, space_publication, ${lexicalText(p.text)}
            FROM core.documents WHERE project_id = ${project} AND document_id = ${documentId}`;
    }
}

async function plantDocument(project: string, documentId: string, source: string, her: string, handles: { tags: string[]; keys: string[]; pieces: string[] }) {
    // One transaction, as a stage writes its rows: the document's row, its transition, first (core.written_in_a_transition).
    await s.sql.begin((q) => plantDocumentIn(q, project, documentId, source, her, handles));
}
async function plantDocumentIn(q: Q, project: string, documentId: string, source: string, her: string, handles: { tags: string[]; keys: string[]; pieces: string[] }) {
    const v = valuesOf(documentId);
    const tagged = her === AVERY;
    const hersAlone = tagged ? AVERY : AVERY_KEY;
    /** The handles of a row that names her and no one else. */
    const hersOnly = tagged ? { tags: [AVERY] } : { erasure_keys: [AVERY_KEY], piece_keys: handles.pieces };
    const values = { [v.hers]: [hersAlone], [v.shared]: [hersAlone, BO], [v.unowned]: 'unowned', [v.nobody]: 'nobody' };
    const named = { tags: [...handles.tags, BO, ORG], erasure_keys: handles.keys, piece_keys: handles.pieces };
    // The brief in the row's first statement: what the brief writes -- its period, its handles, its attribution, its derived write -- is
    // only with it.
    await briefWrite(q, project, documentId);
    await q`INSERT INTO core.documents ${q({
        project_id: project, cluster_id: SPACE, document_id: documentId, owner_kind: 'subject', owner_id: WRITER, source_doc: source,
        ...atThirdStage, brief_ns: briefNs(documentId), document_period: '[2021-01-01,2021-12-31]',
        document_period_label: `the term ${her} chaired`, ...named, value_subjects: q.json(values), personal_tags: [v.hers, v.shared, v.unowned],
        brief: q.json({
            title: `The minutes naming ${her} and ${BO}`, kind: 'minutes',
            summary: `${her} earns ${v.hers}; with ${BO} shares ${v.shared}; born ${v.unowned}; ${ORG} reports ${v.nobody}. (${documentId})`,
            parties: [{ tag: hersAlone, role: 'chair' }, { tag: BO, role: `secretary of ${her}` }, { tag: ORG, role: 'issuer' }],
            defined_terms: [{ term: 'the Chair', means: her }], sections: [{ title: `The report of ${her}`, roles: { [her]: 'chair', [BO]: 'secretary' } }],
        }),
    })}`;
    const first = `The chair ${her} earns ${v.hers}; with ${BO} she shares ${v.shared}; born ${v.unowned}; ${ORG} reports ${v.nobody}. Paid ${v.missing}.`;
    /** Where `evidence` is in the first passage's text: as many characters as the evidence (memories_evidence_chk). */
    const span = (evidence: string) => {
        const at = first.indexOf(evidence);
        assert.ok(at >= 0, evidence);
        return `[${at},${at + evidence.length})`;
    };
    await q`INSERT INTO core.passages ${q([
        { project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 1, page: 1, is_table: false, ...named, text: first },
        { project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 2, page: 1, is_table: true, ...named,
          text: `${her} | ${v.hers}\n${BO} | ${v.shared}` },
        { project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 3, page: 2, is_table: false, tags: [BO, ORG], erasure_keys: [], piece_keys: [],
          text: `Only ${BO} and ${ORG} sign.` },
    ])}`;
    await q`UPDATE core.passages SET value_subjects = ${q.json(values)} WHERE project_id = ${project} AND document_id = ${documentId} AND ordinal IN (1, 2)`;
    // The lookup pairs of the persons its first passage names by their tags: hers where she is tagged, and Bo's.
    await q`UPDATE core.passages SET mention_lookup = ${q.json([...(tagged ? [{ key: LOOKUP.hers, anchor: AVERY, component: 'first' }] : []),
        { key: LOOKUP.bo, anchor: BO, component: 'surname' }])} WHERE project_id = ${project} AND document_id = ${documentId} AND ordinal = 1`;
    // The values of its first passage the masker marked a person's: hers alone, the one she shares with Bo, and the date nobody owns.
    await q`UPDATE core.passages SET personal_tags = ${[v.hers, v.shared, v.unowned]} WHERE project_id = ${project} AND document_id = ${documentId} AND ordinal = 1`;
    // A passage nobody attributed: its value is unowned.
    await q`INSERT INTO core.passages ${q({ project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 4, page: 2, is_table: false,
        text: `${her} paid ${v.loose}.`, tags: [], erasure_keys: [], piece_keys: [], ...hersOnly })}`;
    if (!tagged) {
        // Her name in clear beside her brother's, who shares her surname: the key of that piece is his as well.
        await q`INSERT INTO core.passages ${q({ project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 5, page: 2, is_table: false,
            text: `${AVERY_CLEAR} and her brother ${COLE_CLEAR} met.`, tags: [], erasure_keys: [AVERY_KEY, COLE_KEY], piece_keys: [...AVERY_PIECES, COLE_PIECE] })}`;
    }
    await q`INSERT INTO core.table_lines ${q([
        { project_id: project, document_id: documentId, table_no: 1, line_no: 1, page: 1, ordinal: 2, cells: [her, v.hers] },
        { project_id: project, document_id: documentId, table_no: 1, line_no: 2, page: 1, ordinal: 2, cells: [BO, v.shared] },
    ])}`;
    if (tagged) {
        // Her tag as the long form, and as the short form of another's.
        await q`INSERT INTO core.written_as_one ${q([
            { project_id: project, document_id: documentId, version: 1, long_form: AVERY, short_form: 'AQ' },
            { project_id: project, document_id: documentId, version: 1, long_form: ORG, short_form: 'ACME' },
            { project_id: project, document_id: documentId, version: 1, long_form: CARL, short_form: AVERY },
        ])}`;
    }
    const prefix = tagged ? '1' : '2';
    // The derived write whose dictionary holds the records' forms, which each of them names.
    await q`INSERT INTO core.tier3_namespaces ${q({ project_id: project, ns: NAMESPACE[prefix], owner_kind: 'message', cluster_id: SPACE, memory_id: '5'.repeat(32),
        masked_by: 'TEST masker' })}`;
    // A record of hers alone, a place beside her; one she shares with Bo; one of Bo's alone on the passage that names her; one that names
    // her by a participant row alone, its texts naming nobody, as its tags hold every identity its texts name (memories_tags_hold_chk);
    // one whose only other subject is Bo's participant row.
    const record = (id: string, over: Record<string, unknown>) => ({
        project_id: project, cluster_id: SPACE, memory_id: id, owner_kind: 'subject', owner_id: WRITER, memory_type: 'event', type_version: 1,
        document_id: documentId, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0, tier3_ns: NAMESPACE[prefix], ...over,
    });
    const evidence = { a: `The chair ${her} earns ${v.hers}`, b: `with ${BO} she shares ${v.shared}; born ${v.unowned}`, c: `${ORG} reports ${v.nobody}` };
    // One statement a row: the driver takes a multi-row insert's columns from its first row, and these rows differ.
    for (const row of [
        record(memoryId(`${prefix}a`), { evidence: evidence.a, evidence_span: span(evidence.a), ...hersOnly }),
        record(memoryId(`${prefix}b`), { evidence: evidence.b, evidence_span: span(evidence.b),
            event_period: '[2021-01-01,2021-12-31]', event_period_label: `the year ${her} chaired`, tags: [...handles.tags, BO], erasure_keys: handles.keys, piece_keys: handles.pieces }),
        record(memoryId(`${prefix}c`), { evidence: evidence.c, evidence_span: span(evidence.c), tags: [BO, ORG] }),
        ...(tagged ? [record(memoryId(`${prefix}d`), { evidence: 'The deed was witnessed', tags: [BO] })] : []),
        record(memoryId(`${prefix}e`), { ...hersOnly }),
    ]) await q`INSERT INTO core.memories ${q(row)}`;
    // Each record's row of its Space's partition of the vectors, as its stage writes it: a vector where it has one, below.
    await q`INSERT INTO core.record_vectors (space_key, project_id, cluster_id, memory_id)
        SELECT md5(project_id || '/' || cluster_id), project_id, cluster_id, memory_id FROM core.memories WHERE project_id = ${project} AND document_id = ${documentId}`;
    await q`UPDATE core.memories SET value_subjects = ${q.json({ [v.hers]: [hersAlone], [v.nobody]: 'nobody' })},
            unit_key = ${q.json(['event', [hersAlone], { name: `the pay of ${her}` }])} WHERE project_id = ${project} AND memory_id = ${memoryId(`${prefix}a`)}`;
    await q`UPDATE core.memories SET value_subjects = ${q.json({ [v.shared]: [hersAlone, BO], [v.unowned]: 'unowned' })},
            unit_key = ${q.json(['event', [hersAlone, BO].sort(), { name: `the meeting ${her} chaired` }])}
            WHERE project_id = ${project} AND memory_id = ${memoryId(`${prefix}b`)}`;
    await q`UPDATE core.memories SET value_subjects = ${q.json({ [v.nobody]: 'nobody' })} WHERE project_id = ${project} AND memory_id = ${memoryId(`${prefix}c`)}`;
    // Nobody attributed this one: the value its unit key alone holds is unowned.
    await q`UPDATE core.memories SET unit_key = ${q.json(['event', [hersAlone], { name: 'the dinner', pay: v.keyed }])}
            WHERE project_id = ${project} AND memory_id = ${memoryId(`${prefix}e`)}`;
    // The columns a record of a document writes, of the record she shares with Bo: its statement and its fields naming them
    // both, with the value they share and the one nobody owns; its anchors, its tags again; its vector and the space's stamp. And, of
    // the record that names her by a participant row alone, a statement and fields of Bo's words, and a vector.
    await q`UPDATE core.memories SET content = ${`${her} chaired the meeting and ${BO} took its minutes; they share ${v.shared}; born ${v.unowned}.`},
            extracted_fields = ${q.json({ chair: her, secretary: BO, members: [her, BO], quorum: true, share: v.shared })},
            asserts = 'corrects', mark_fields = ${q.json({ secretary: her, quorum: null })},
            entity_anchors = ${[...handles.tags, BO]}
            WHERE project_id = ${project} AND memory_id = ${memoryId(`${prefix}b`)}`;
    if (tagged) {
        await q`UPDATE core.memories SET content = ${`${BO} signed the minutes.`}, extracted_fields = ${q.json({ signatory: BO })}, entity_anchors = ${[BO]}
                WHERE project_id = ${project} AND memory_id = ${memoryId(`${prefix}d`)}`;
    }
    await q`UPDATE core.record_vectors SET embedding = ${vector}, embedding_model = ${STAMP} WHERE project_id = ${project}
            AND memory_id = ANY(${[memoryId(`${prefix}b`), ...(tagged ? [memoryId(`${prefix}d`)] : [])]})`;
    for (const row of [
        { memory_id: memoryId(`${prefix}a`), ordinal: 1, participant: hersAlone, role: 'chair' },
        { memory_id: memoryId(`${prefix}a`), ordinal: 2, participant: PLACE, role: 'venue' },
        { memory_id: memoryId(`${prefix}b`), ordinal: 1, participant: hersAlone, role: 'chair', role_period: '[2021-01-01,2021-12-31]', role_period_label: `while ${her} chaired` },
        { memory_id: memoryId(`${prefix}b`), ordinal: 2, participant: BO, role: `secretary of ${her}`, role_period: '[2021-01-01,2021-12-31]', role_period_label: `while ${her} chaired` },
        { memory_id: memoryId(`${prefix}c`), ordinal: 1, participant: BO, role: 'reporter' },
        ...(tagged ? [{ memory_id: memoryId(`${prefix}d`), ordinal: 1, participant: AVERY, role: 'witness' }, { memory_id: memoryId(`${prefix}d`), ordinal: 2, participant: BO, role: 'signatory' }] : []),
        { memory_id: memoryId(`${prefix}e`), ordinal: 1, participant: hersAlone, role: 'host' },
        { memory_id: memoryId(`${prefix}e`), ordinal: 2, participant: BO, role: 'guest' },
    ]) await q`INSERT INTO core.record_participants ${q({ role_period: null, role_period_label: null, project_id: project, cluster_id: SPACE, ...row })}`;
    await plantLexicon(q, project, documentId);
    // The vectors of its first and third passages, beside their words.
    await q`UPDATE core.passage_lexicon SET embedding = ${vector}, embedding_model = ${STAMP} WHERE project_id = ${project} AND document_id = ${documentId}
            AND ordinal IN (1, 3)`;
    // The units of its vocabulary as its stages store them: its two pages and its brief, each showing her and Bo, and each record's, the
    // one of Bo's alone ('c') showing him alone; her phrases' entries where she is in clear, her tag's id where she is tagged, and with it, in
    // the record they share ('d'), that her tag stands as a field of its key, and his as another.
    const ids = (withHer: boolean) => [...(withHer && tagged ? [HER_ID] : []), BO_ID];
    const unit = (owner: Record<string, unknown>, withHer: boolean, keyed: readonly string[] = []) => q`INSERT INTO core.vocabulary_units ${q({
        project_id: project, ...owner, entries: [...(withHer && !tagged ? [...HER_ENTRIES, ...BO_ENTRIES] : BO_ENTRIES), ...keyed.flatMap(keyedBy)], ids: ids(withHer),
        audience_space: SPACE, audience_owner_kind: 'subject', audience_owner_id: WRITER, audience_published: false })}`;
    for (const page of [0, 1, 2]) await unit({ document_id: documentId, page }, true);
    for (const id of ['a', 'b', 'c', ...(tagged ? ['d'] : []), 'e']) await unit({ cluster_id: SPACE, memory_id: memoryId(`${prefix}${id}`) }, id !== 'c', id === 'd' ? [HER_ID, BO_ID] : []);
}

/**
 * A document of Bo's that names her in one passage alone, her name in clear by her key: its own row does not name her. With `her`
 * false, a document of Bo's that names nobody else. At its third stage, unless `stage` says another.
 */
async function plantMeeting(project: string, documentId = MEETING, her = true, stage = 3) {
    await s.sql.begin(async (q) => {
        await briefWrite(q, project, documentId);
        await q`INSERT INTO core.documents ${q({
            project_id: project, cluster_id: SPACE, document_id: documentId, owner_kind: 'subject', owner_id: WRITER,
            source_doc: `pdf_${documentId.slice(-1).repeat(16)}`, ...atThirdStage, stage, erasure_mark: [1, stage, 0], records_mark: stage === 3 ? 0 : null,
            coverage: stage === 3 ? {} : null, records_residue: stage === 3 ? RESIDUE : null, brief_residue: stage >= 2 ? BRIEF_RESIDUE : null,
            brief: q.json({ title: `The meeting of ${BO}` }), brief_ns: briefNs(documentId), tags: [BO],
        })}`;
        await q`INSERT INTO core.passages ${q([
            { project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 1, page: 1, is_table: false,
              text: her ? `${AVERY_CLEAR} and ${BO} met.` : `${BO} met.`, tags: [BO], erasure_keys: her ? [AVERY_KEY] : [] },
            { project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 2, page: 1, is_table: false, text: `${BO} signed.`, tags: [BO], erasure_keys: [] },
        ])}`;
        await plantLexicon(q, project, documentId);
    });
}

/** The documents that copy her values and name nobody, as a chat's facts do, each of its own write; and their copies. */
const COPYING = doc('6');
const RECOPYING = doc('7');
const copyNs = (documentId: string) => documentId.slice(-2).repeat(8);
const COPY = { hers: `[AMOUNT_${copyNs(COPYING)}_1]`, shared: `[AMOUNT_${copyNs(COPYING)}_2]`, unowned: `[DOB_${copyNs(COPYING)}_3]` } as const;
const RECOPY = `[AMOUNT_${copyNs(RECOPYING)}_1]`;

/** A document of one passage naming nobody whose values copy `copies`, [the value copied, its copy], at its third stage, as a fact's. */
async function plantCopy(project: string, documentId: string, text: string, copies: ReadonlyArray<readonly [string, string]>) {
    await s.sql.begin(async (q) => {
        await q`INSERT INTO core.tier3_namespaces ${q({ project_id: project, ns: copyNs(documentId), owner_kind: 'family', cluster_id: SPACE, memory_id: `8${'0'.repeat(31)}`,
            masked_by: 'masker-test' })}`;
        await briefWrite(q, project, documentId);
        await q`INSERT INTO core.documents ${q({
            project_id: project, cluster_id: SPACE, document_id: documentId, owner_kind: 'subject', owner_id: WRITER, source_doc: `mem_${documentId.slice(-1).repeat(32)}`,
            ...atThirdStage, brief: q.json({ title: 'TEST a fact' }), brief_ns: briefNs(documentId),
        })}`;
        await q`INSERT INTO core.passages ${q({
            project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: documentId, version: 1, ordinal: 1, page: 1, is_table: false, text, tags: [],
            erasure_keys: [], piece_keys: [], tier3_ns: copyNs(documentId), personal_tags: copies.map(([, copy]) => copy),
            copied_from: copies.map(([value]) => value), copied_as: copies.map(([, copy]) => copy),
        })}`;
        await plantLexicon(q, project, documentId);
    });
}

/** A typed write's document, between its stages: its first stage's passage, which names her, and its records in flight, one naming her in a field alone. */
const TYPED = doc('8');
async function plantTyped(project: string) {
    const text = `survey_item 1\nberth: TEST Berth 9\nfinding: TEST ${AVERY} found it silted.\n\n`;
    const fingerprint = sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text }]);
    await s.sql.begin(async (q) => {
        await q`INSERT INTO core.documents ${q({
            project_id: project, cluster_id: SPACE, document_id: TYPED, owner_kind: 'subject', owner_id: WRITER, source_doc: `mem_${'8'.repeat(32)}`,
            received_version: 1, version: 1, stage: 1, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'agent', source: 'said',
            source_fingerprint: fingerprint, erasure_mark: [1, 1, 0],
            typed_records: q.json({ type: { id: `typ_${'8'.repeat(24)}`, version: 1 }, records: [{ fields: { berth: 'TEST Berth 9', finding: `TEST ${AVERY} found it silted.` }, passage: 1 }] }),
        })}`;
        await q`INSERT INTO core.passages ${q({
            project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: TYPED, version: 1, ordinal: 1, page: 1, is_table: false,
            text, tags: [AVERY], erasure_keys: [],
        })}`;
    });
}

/**
 * A document of the project's Space at its third stage, its rows written as a stage writes them: its receipt, then one transaction whose
 * first statement moves the document's row to its version and its stage, under the project's mark, and whose next ones, `rows`, insert
 * its rows -- a record names that mark as its own.
 */
async function stagedDocument(project: string, documentId: string, rows: (tx: import('postgres').TransactionSql, mark: number) => Promise<unknown>) {
    await s.sql`INSERT INTO core.documents ${s.sql({ project_id: project, cluster_id: SPACE, document_id: documentId, owner_kind: 'subject', owner_id: WRITER,
        source_doc: `pdf_${documentId.slice(-1).repeat(16)}`, received_version: 1 })}`;
    const mark = await markOf(project);
    await s.sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document', source_fingerprint = ${F}, erasure_mark = ${[1, 3, mark]}, records_mark = ${mark}, coverage = ${tx.json({})}, records_residue = ${tx.json(RESIDUE)},
            brief_residue = ${tx.json(BRIEF_RESIDUE)} WHERE project_id = ${project} AND document_id = ${documentId}`;
        await rows(tx, mark);
    });
}

/** The projects of the fixture, each with its Space and the base vocabulary's catalog. */
const PROJECTS = [P, OTHER, THIRD, STAGED, FIRST_ERASURE, COMMITTED, ROLES, ORDER_A, ORDER_B, ORDER_C, ORDER_D, ROLE_VALUES, MAP, MARK_SAME, MARK_SAME_CONTROL,
    MARK_VERSION, MARK_FIRST, MARK_QUIET, LABEL_200, LABEL_190, BOUNDS, LATE, SUBJECTS, CATALOG, HELD, MAP_ORDER, DELETING, CATALOG_ONLY, KEYS_BELOW,
    RECORD_COLUMNS, CATALOG_UNITS, SESSION_ONLY, AHEAD, COPIES, PLACED];

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
    for (const project of PROJECTS) {
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${OWNER}, 'Erasure')`;
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, ${SPACE}, 'A Space')`;
        await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: project })));
    }
    const tagged = { tags: [AVERY], keys: [] as string[], pieces: [] as string[] };
    const clear = { tags: [], keys: [AVERY_KEY], pieces: [...AVERY_PIECES] };
    await plantDocument(AHEAD, CLEAR, `pdf_${'2'.repeat(16)}`, AVERY_CLEAR, clear);
    for (const project of [P, OTHER, THIRD]) {
        await plantDocument(project, TAGGED, `pdf_${'1'.repeat(16)}`, AVERY, tagged);
        await plantDocument(project, CLEAR, `pdf_${'2'.repeat(16)}`, AVERY_CLEAR, clear);
    }
    await plantMeeting(STAGED, MEETING, true, 2);
    await plantMeeting(HELD, MEETING, false, 2);
    await plantMeeting(DELETING);
    await plantMeeting(COMMITTED);
    await plantMeeting(ORDER_A);
    await plantMeeting(ORDER_D);
    await plantMeeting(ORDER_B);
    await plantMeeting(ORDER_B, OTHER_MEETING, false);
    await plantMeeting(ORDER_C);
    await plantMeeting(ORDER_C, OTHER_MEETING, false);
    await plantDocument(COPIES, TAGGED, `pdf_${'1'.repeat(16)}`, AVERY, tagged);
    await plantCopy(COPIES, COPYING, `TEST owes ${COPY.hers}, shares ${COPY.shared}, born ${COPY.unowned}.`, [[T.hers, COPY.hers], [T.shared, COPY.shared], [T.unowned, COPY.unowned]]);
    await plantCopy(COPIES, RECOPYING, `TEST owed ${RECOPY}.`, [[COPY.hers, RECOPY]]);
    await plantTyped(COPIES);
});
after(async () => { await s?.drop(); });

const STORES = ['documents', 'passages', 'table_lines', 'written_as_one', 'memories', 'record_participants', 'passage_lexicon', 'record_vectors'] as const;
/** Every row of each store of `project` whose whole text holds `needle`, by store, the catalog among them: a scan of every column, whatever its class. */
async function holding(project: string, needle: string): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const store of [...STORES, 'record_types', 'vocabulary_units', 'vocabulary_counts']) {
        const [{ n }] = await s.sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM core.${store} x
            WHERE x.project_id = $1 AND strpos(x::text, $2) > 0`, [project, needle]);
        if (n > 0) out[store] = n;
    }
    return out;
}
/** Her handles and her values, which no row may hold after her erasure, her tag as the BM25 text writes it among them; the keys of her name's pieces are apart. */
const HER = [AVERY, lexicalText(AVERY).trim(), AVERY_CLEAR, AVERY_KEY, T.hers, T.unowned, T.missing, T.keyed, T.loose, C.hers, C.unowned, C.missing, C.keyed, C.loose];

/** Each store's rows of a project, by their key: what each column held, as JSON. */
const KEYS: { readonly [store in typeof STORES[number]]: readonly string[] } = {
    documents: ['document_id'], passages: ['document_id', 'ordinal'], table_lines: ['document_id', 'table_no', 'line_no'],
    written_as_one: ['document_id', 'long_form', 'short_form'], memories: ['cluster_id', 'memory_id'],
    record_participants: ['cluster_id', 'memory_id', 'ordinal'], passage_lexicon: ['document_id', 'ordinal'], record_vectors: ['cluster_id', 'memory_id'],
};
type Snapshot = Record<string, Map<string, Record<string, unknown>>>;
async function snapshot(project: string): Promise<Snapshot> {
    const out: Snapshot = {};
    for (const store of STORES) {
        const rows = await s.sql.unsafe<{ row: Record<string, unknown> }[]>(`SELECT to_jsonb(x) AS row FROM core.${store} x WHERE x.project_id = $1`, [project]);
        out[store] = new Map(rows.map(({ row }) => [JSON.stringify(KEYS[store].map((k) => row[k])), row]));
    }
    return out;
}
const holdsHer = (value: unknown, needles: readonly string[] = HER) => needles.some((needle) => JSON.stringify(value ?? null).includes(needle));
/** The ids of the names a document's session holds, before the erasure: no handle of hers, the session's own. */
const SESSION_NAMES = ['00000000000005a1', '00000000000005a2'];

let before_: Snapshot;
let report: PersonErasureReport;

test('the positive control: before the erasure, she is in every store of the project, by each of her handles and values, and in the other project', async () => {
    assert.deepEqual(await holding(P, AVERY), { documents: 1, passages: 3, table_lines: 1, written_as_one: 2, memories: 3, record_participants: 5 });
    assert.deepEqual(await holding(P, AVERY_CLEAR), { documents: 1, passages: 4, table_lines: 1, memories: 2, record_participants: 2, passage_lexicon: 4 });
    assert.deepEqual(await holding(P, lexicalText(AVERY).trim()), { passage_lexicon: 3 }, 'her tag as BM25 reads it, in its store alone');
    assert.deepEqual(await holding(P, AVERY_KEY), { documents: 1, passages: 4, memories: 3, record_participants: 3 });
    for (const piece of AVERY_PIECES) assert.deepEqual(await holding(P, piece), { documents: 1, passages: 4, memories: 3 }, piece);
    for (const needle of HER) assert.ok(Object.keys(await holding(P, needle)).length > 0, needle);
    // Her phrases' entries and her tag's id, in the vocabulary's units and its counts.
    for (const needle of HER_ENTRIES) assert.deepEqual(await holding(P, needle), { vocabulary_units: 6, vocabulary_counts: 1 }, needle);
    const id = await holding(P, HER_ID);
    assert.deepEqual([id.vocabulary_units, id.vocabulary_counts], [7, 3], 'her tag\'s id, in the units of the tagged document, and as a field of a key of its, said twice');
    for (const said of keyedBy(HER_ID)) assert.deepEqual(await holding(P, said), { vocabulary_units: 1, vocabulary_counts: 1 }, 'her tag as a field of a key');
    assert.deepEqual(await holding(OTHER, AVERY), { documents: 1, passages: 3, table_lines: 1, written_as_one: 2, memories: 3, record_participants: 5 });
    // The names the documents' sessions hold, as their pages' receipts would have merged them: what the erasure clears on those it locks.
    await s.sql`UPDATE core.documents SET session_known = ${SESSION_NAMES} WHERE project_id IN (${P}, ${OTHER})`;
    before_ = await snapshot(P);
});

test('the erasure: no row of the project names her, by tag, by name, by key or by a value of hers; the others keep theirs', async (t) => {
    report = await erasePerson(s.db, { projectId: P, tags: [AVERY], erasureKeys: [AVERY_KEY], pieceKeys: [...AVERY_PIECES] }, rewriteAsked);
    // The upkeep of its Space asked in its transaction, at that transaction, numbered; served once no snapshot older than it is there, an
    // autovacuum's ANALYZE among what may put it off a while (upkeepServed).
    const [ask] = await s.sql<{ due: boolean; numbered: boolean }[]>`SELECT asked > served AS due,
        horizon::text::xid8 < pg_snapshot_xmax(pg_current_snapshot()) AS numbered FROM core.upkeep_asks WHERE kind = 'space' AND target = pg_catalog.md5(${P} || '/' || ${SPACE})`;
    assert.deepEqual([ask?.due, ask?.numbered], [true, true], 'its Space asked of the upkeep, in its own transaction');
    await upkeepServed(t, s);
    for (const needle of HER) assert.deepEqual(await holding(P, needle), {}, needle);
    // Her phrases' entries and her tag's id leave the units and the counts, but her surname's, her brother's too, on the page that shows him.
    // Bo's stay in the units of his records she is not in, of the texts her tag alone named -- the tagged document's pages, brief and records
    // that stay --, 8, and of those the masker rewrote that still show them: her brief's title and the record she shares, its minutes.
    // @lesson -- red with an entry that says that her tag stands as a field of a key left where her tag's id is taken off (storeErasure.ts):
    // it holds her id. His stays.
    for (const needle of [...HER_ENTRIES, HER_ID].filter((one) => one !== entry('quill'))) assert.deepEqual(await holding(P, needle), {}, needle);
    const left = new Map([[entry('quill'), 1], [entry('minutes'), 10], [entry('signed the minutes'), 8], [BO_ID, 13], ...keyedBy(BO_ID).map((said) => [said, 1] as const)]);
    const units = await s.sql<{ value: string; units: number }[]>`SELECT v AS value, count(*)::int AS units FROM core.vocabulary_units, unnest(entries || ids) AS v
        WHERE project_id = ${P} GROUP BY v`;
    assert.deepEqual(new Map(units.map((u) => [u.value, u.units])), left, 'the units\'');
    const counts = await s.sql<{ value: string; units: number }[]>`SELECT value, units FROM core.vocabulary_counts WHERE project_id = ${P}`;
    assert.deepEqual(new Map(counts.map((c) => [c.value, c.units])), left, 'the counts, what the units left show');
    // The key of her first name's piece is gone everywhere; her surname's stays on the one row where the masker hands it back as her
    // brother's, still in clear there, with his first name's; nothing else of the row's.
    assert.deepEqual(await holding(P, AVERY_PIECES[0]), {}, 'her first name\'s piece');
    assert.deepEqual(await holding(P, AVERY_PIECES[1]), { passages: 1 }, 'her surname\'s piece, her brother\'s too');
    const [beside] = await s.sql<{ text: string; erasure_keys: string[]; piece_keys: string[] }[]>`SELECT text, erasure_keys, piece_keys FROM core.passages
        WHERE project_id = ${P} AND document_id = ${CLEAR} AND ordinal = 5`;
    assert.deepEqual({ ...beside }, { text: `${REDACTED} and her brother ${COLE_CLEAR} met.`, erasure_keys: [COLE_KEY], piece_keys: [AVERY_PIECES[1], COLE_PIECE] });
    // Bo, the organisation, the shared values and the values of no person stay in every store that held them.
    for (const needle of [BO, ORG, T.shared, T.nobody, C.shared, C.nobody]) {
        const left = await holding(P, needle);
        assert.ok(left.documents === 1 || left.documents === 2, `${needle}: ${JSON.stringify(left)}`);
        assert.ok(left.passages !== undefined && left.memories !== undefined, `${needle}: ${JSON.stringify(left)}`);
    }
    // The records of which she was the only subject -- a place beside her is none -- are gone, with their participants; the others keep
    // Bo, and his role says nothing of her; the record that named her by a participant row alone, and the one whose other subject was
    // Bo's participant row, stay.
    const records = await s.sql<{ memory_id: string }[]>`SELECT memory_id FROM core.memories WHERE project_id = ${P} ORDER BY memory_id`;
    assert.deepEqual(records.map((r) => r.memory_id), ['1b', '1c', '1d', '1e', '2b', '2c', '2e'].map(memoryId));
    const participants = await s.sql<{ memory_id: string; ordinal: number; participant: string; role: string; role_period_label: string | null }[]>`SELECT memory_id,
        ordinal, participant, role, role_period_label FROM core.record_participants WHERE project_id = ${P} ORDER BY memory_id, ordinal`;
    assert.deepEqual(participants.map((p) => [p.memory_id, p.ordinal, p.participant, p.role, p.role_period_label]), [
        [memoryId('1b'), 2, BO, `secretary of ${REDACTED}`, `while ${REDACTED} chaired`], [memoryId('1c'), 1, BO, 'reporter', null],
        [memoryId('1d'), 2, BO, 'signatory', null], [memoryId('1e'), 2, BO, 'guest', null],
        [memoryId('2b'), 2, BO, `secretary of ${REDACTED}`, `while ${REDACTED} chaired`], [memoryId('2c'), 1, BO, 'reporter', null], [memoryId('2e'), 2, BO, 'guest', null],
    ]);
    // A shared record: the shared value keeps Bo as its subject, the unowned one is gone; its unit key, which held her handle and her name,
    // gone. @lesson -- a key she leaves keeps what is left of it, `the meeting [REDACTED] chaired` and Bo, which joins her record to
    // another's written so after another erasure. Red with a key that held her kept (storeErasure.ts, keyHeldHer): Bo's key.
    const [shared] = await s.sql<{ value_subjects: unknown; unit_key: unknown; evidence: string; evidence_span: string | null; event_period_label: string; tags: string[] }[]>`
        SELECT value_subjects, unit_key, evidence, evidence_span, event_period_label, tags FROM core.memories WHERE project_id = ${P} AND memory_id = ${memoryId('1b')}`;
    assert.deepEqual({ ...shared }, {
        value_subjects: { [T.shared]: [BO] }, unit_key: null,
        evidence: `with ${BO} she shares ${T.shared}; born ${REDACTED}`, evidence_span: null, event_period_label: `the year ${REDACTED} chaired`, tags: [BO],
    });
    // The columns its writer writes, of the record she shares: her tag and her name out of its statement and its fields, the
    // value nobody owned with them, her tag out of its anchors, its vector and its stamp gone, its namespace still named; Bo's words, his
    // tag and the value he shares kept. The record that names her by a participant row alone keeps Bo's statement, fields and vector.
    const columns = await s.sql<{ memory_id: string; content: string; extracted_fields: unknown; mark_fields: unknown; entity_anchors: string[]; cleared: boolean;
        embedding_model: string | null; tier3_ns: string }[]>`SELECT m.memory_id, m.content, m.extracted_fields, m.mark_fields, m.entity_anchors, v.embedding IS NULL AS cleared,
        v.embedding_model, m.tier3_ns FROM core.memories m JOIN core.record_vectors v USING (project_id, cluster_id, memory_id)
        WHERE m.project_id = ${P} AND m.memory_id IN (${memoryId('1b')}, ${memoryId('1d')}, ${memoryId('2b')}) ORDER BY m.memory_id`;
    const shares = (v: typeof T, prefix: string) => ({
        memory_id: memoryId(`${prefix}b`), content: `${REDACTED} chaired the meeting and ${BO} took its minutes; they share ${v.shared}; born ${REDACTED}.`,
        extracted_fields: { chair: REDACTED, secretary: BO, members: [REDACTED, BO], quorum: true, share: v.shared }, mark_fields: { secretary: REDACTED, quorum: null },
        entity_anchors: [BO], cleared: true,
        embedding_model: null, tier3_ns: NAMESPACE[prefix],
    });
    assert.deepEqual(columns.map((r) => ({ ...r })), [shares(T, '1'), {
        memory_id: memoryId('1d'), content: `${BO} signed the minutes.`, extracted_fields: { signatory: BO }, mark_fields: null, entity_anchors: [BO], cleared: false,
        embedding_model: STAMP, tier3_ns: NAMESPACE['1'],
    }, shares(C, '2')]);
    // A record nobody attributed: the value its unit key alone held is gone with her, and the key, which held her, with it.
    const [unattributed] = await s.sql<{ unit_key: unknown; value_subjects: unknown; tags: string[] }[]>`SELECT unit_key, value_subjects, tags
        FROM core.memories WHERE project_id = ${P} AND memory_id = ${memoryId('1e')}`;
    assert.deepEqual({ ...unattributed }, { unit_key: null, value_subjects: null, tags: [] });
    // A brief: the party that was she is gone whole, Bo's role rewritten, the issuer kept, her name as a key of its map rewritten; the
    // attribution as the record's.
    const [brief] = await s.sql<{ brief: { parties: unknown[]; summary: string; sections: unknown[] }; value_subjects: unknown; tags: string[]; piece_keys: string[] }[]>`
        SELECT brief, value_subjects, tags, piece_keys FROM core.documents WHERE project_id = ${P} AND document_id = ${CLEAR}`;
    assert.deepEqual(brief.brief.parties, [{ tag: BO, role: `secretary of ${REDACTED}` }, { tag: ORG, role: 'issuer' }]);
    assert.equal(brief.brief.summary, `${REDACTED} earns ${REDACTED}; with ${BO} shares ${C.shared}; born ${REDACTED}; ${ORG} reports ${C.nobody}. (${CLEAR})`);
    assert.deepEqual(brief.brief.sections, [{ title: `The report of ${REDACTED}`, roles: { [REDACTED]: 'chair', [BO]: 'secretary' } }]);
    assert.deepEqual(brief.value_subjects, { [C.shared]: [BO], [C.nobody]: 'nobody' });
    assert.deepEqual([brief.tags, brief.piece_keys], [[BO, ORG], []]);
    // Her forms, as the long form and as the short, are gone; the organisation's stays.
    assert.deepEqual((await s.sql`SELECT long_form, short_form FROM core.written_as_one WHERE project_id = ${P}`).map((f) => [f.long_form, f.short_form]), [[ORG, 'ACME']]);
    // The masker was asked for the rows that hold her name in clear and for the catalog's text, which no index finds her in: never her
    // tag, never the tagged document's brief.
    assert.ok(asked.length > 0 && asked.every((text) => !text.includes(AVERY)), 'the masker reads her name in clear, never her tag');
    assert.ok(asked.some((text) => text.includes(AVERY_CLEAR)) && asked.some((text) => text.includes(`(${CLEAR})`)));
    assert.ok(!asked.some((text) => text.includes(`(${TAGGED})`)), 'the masker is not asked for a row that holds no name of hers in clear');
    assert.ok(BASE_VOCABULARY.every((t) => asked.includes(t.description)), 'the masker read the catalog\'s text');
    // What the erasure did, counted, and what the others lose, named, each value once: of each document, her value; the values nobody
    // owned -- marked so, written with no entry, of the passage nobody attributed, and of the record's unit key nobody attributed --;
    // the value of no person and the place that her records alone took with them; her participant rows, those of her records with them;
    // her handles it found, by name; the project's mark, moved once. A table's line is counted where its cells changed, a
    // participant's row where its role or its label did: of each table, the line that names her, not Bo's.
    const { markedAt, ...did } = report;
    assert.ok(Math.abs(Date.parse(markedAt!) - Date.now()) < 60_000, `the instant it moved the mark at, by the database's clock: ${markedAt}`);
    assert.deepEqual(did, {
        mark: 1,
        deleted: { records: 2, participants: 9, forms: 2 },
        rewritten: { documents: 2, passages: 7, tableLines: 2, records: 5, participants: 2, types: 0, messages: 0, administered: 0 },
        redacted: { tags: [AVERY], erasureKeys: [AVERY_KEY] },
        valuesHers: [T.hers, C.hers].sort(),
        valuesUnowned: [T.unowned, T.missing, T.keyed, T.loose, C.unowned, C.missing, C.keyed, C.loose].sort(),
        lostWithRecords: { values: [T.nobody, C.nobody].sort(), participants: 2 },
        keysMerged: 0, renamed: { types: [], fields: 0 }, retired: [], pagesEnded: 0, attempts: 1,
        vectorsCleared: [[TAGGED, 1], [TAGGED, 2], [TAGGED, 4], [CLEAR, 1], [CLEAR, 2], [CLEAR, 4], [CLEAR, 5]].map(([documentId, ordinal]) => ({ documentId, ordinal })),
        spacesTouched: [SPACE],
        vectorSpaces: [SPACE],
        // The writes of the rows it rewrote, each document's pages' and its records' own, whose dictionaries the masker seals again without her.
        writes: ['1'.repeat(16), '2'.repeat(16), 'd4'.repeat(8), 'e5'.repeat(8)],
    });
    assert.deepEqual((await s.sql`SELECT mark FROM core.erasure_marks WHERE project_id = ${P}`).map((r) => Number(r.mark)), [1]);
});

let copiesBefore: Snapshot;
let copiesReport: PersonErasureReport;

// @lesson -- red with a copy of a value left out of the erasure of its source (storeErasure.ts, copiesOf and copyAfter): a passage naming
// nobody keeps her value, or a copy of that copy keeps it, after her erasure; or a copy of a value she shares goes; or its document is
// rewritten unlocked.
test('@lesson a passage that copies a value of hers loses it as its source does, whatever it names, and so does a copy of that copy: hers and the one nobody owned written [REDACTED], out of its marks and its copies, its write named to be sealed again; the copy of the value she shares stays; their documents locked, in an attempt of their own', async () => {
    copiesBefore = await snapshot(COPIES);
    copiesReport = await erasePerson(s.db, { projectId: COPIES, tags: [AVERY], erasureKeys: [AVERY_KEY], pieceKeys: [...AVERY_PIECES] }, rewriteClear);
    const copies = await s.sql<{ document_id: string; text: string; personal_tags: string[]; copied_from: string[]; copied_as: string[] }[]>`SELECT document_id, text,
        personal_tags, copied_from, copied_as FROM core.passages WHERE project_id = ${COPIES} AND document_id IN (${COPYING}, ${RECOPYING}) ORDER BY document_id`;
    assert.deepEqual(copies.map((r) => ({ ...r })), [
        { document_id: COPYING, text: `TEST owes ${REDACTED}, shares ${COPY.shared}, born ${REDACTED}.`, personal_tags: [COPY.shared], copied_from: [T.shared], copied_as: [COPY.shared] },
        { document_id: RECOPYING, text: `TEST owed ${REDACTED}.`, personal_tags: [], copied_from: [], copied_as: [] },
    ]);
    assert.deepEqual([copiesReport.valuesHers, copiesReport.valuesUnowned], [[T.hers, COPY.hers, RECOPY].sort(), [T.unowned, T.missing, T.keyed, T.loose, COPY.unowned].sort()],
        'each copy as the value it copies: hers, or nobody\'s');
    assert.deepEqual(copiesReport.writes.filter((ns) => ns === copyNs(COPYING) || ns === copyNs(RECOPYING)), [copyNs(COPYING), copyNs(RECOPYING)], 'their writes named');
    assert.deepEqual(copiesReport.vectorsCleared.filter((p) => p.documentId === COPYING || p.documentId === RECOPYING),
        [{ documentId: COPYING, ordinal: 1 }, { documentId: RECOPYING, ordinal: 1 }], 'their words and vectors cleared');
    assert.equal(copiesReport.attempts, 2, 'the documents of the copies, which no handle of hers finds, locked in the attempt after the one that found them');
    const lexicon = await s.sql<{ lexicon: string }[]>`SELECT lexicon FROM core.passage_lexicon WHERE project_id = ${COPIES} AND document_id = ${COPYING}`;
    assert.deepEqual(lexicon.map((r) => r.lexicon), [lexicalText(copies[0]!.text)], 'its words as BM25 reads them, rewritten');
});

/**
 * Each class of ERASURE_COLUMNS against what an erasure did to a project's rows, `before` and `after` it: the columns that disagree, and
 * the columns that held her before; her values `hers`, a copy of one among them where a row copies one.
 */
function classesHeld(before: Snapshot, after: Snapshot, erased: PersonErasureReport, hers: readonly string[] = HER): { wrong: string[]; heldHer: Set<string> } {
    const rewrittenPassages = new Set(erased.vectorsCleared.map((p) => JSON.stringify([p.documentId, p.ordinal])));
    /** What a record's vector is made of: its statement and its fields. */
    const vectorText = (row: Record<string, unknown>) => JSON.stringify([row.content, row.extracted_fields]);
    const wrong: string[] = [];
    const heldHer = new Set<string>();
    // The documents the erasure locks: those a row of which held her.
    const locked = new Set(STORES.flatMap((store) => [...before[store]!.values()].filter((row) => holdsHer(row, [...hers, ...AVERY_PIECES])).map((row) => String(row.document_id ?? ''))));
    for (const store of STORES) {
        for (const [key, row] of before[store]!) {
            const now = after[store]!.get(key);
            for (const [column, kind] of Object.entries(ERASURE_COLUMNS[store]!)) {
                const at = `${store}.${column} of ${key}`;
                if (holdsHer(row[column], [...hers, ...AVERY_PIECES])) heldHer.add(`${store}.${column}`);
                if (kind === 'key') {
                    // The row goes where the column is one of her handles.
                    if (now !== undefined && [AVERY, AVERY_KEY].includes(String(row[column]))) wrong.push(`${at}: hers, and the row stayed`);
                    continue;
                }
                if (now === undefined) continue;
                if (kind === 'none' || kind === 'owner') {
                    if (JSON.stringify(now[column]) !== JSON.stringify(row[column])) wrong.push(`${at}: ${kind}, and it changed`);
                } else if (kind === 'text' || kind === 'json' || kind === 'cells' || kind === 'handles' || kind === 'unit' || kind === 'identifier') {
                    if (holdsHer(now[column], hers)) wrong.push(`${at}: ${kind}, and it holds her still`);
                    if (kind === 'unit' && holdsHer(row[column], [...hers, ...AVERY_PIECES]) && now[column] !== null) wrong.push(`${at}: a unit key that held her, kept`);
                    // The keys of her first name's piece go wherever the masker did not hand them back.
                    if (column === 'piece_keys' && holdsHer(now[column], [AVERY_PIECES[0]])) wrong.push(`${at}: the key of a piece no name still in clear holds`);
                } else if (kind === 'derived' && store === 'documents') {
                    // The names a document's session holds: cleared on every document the erasure locked, kept on any other.
                    const cleared = locked.has(String(row.document_id));
                    if (JSON.stringify(now[column]) !== (cleared ? '[]' : JSON.stringify(row[column]))) {
                        wrong.push(`${at}: a session's names, ${cleared ? 'its document locked, and not cleared' : 'its document not locked, and it changed'}`);
                    }
                } else if (kind === 'derived' && store === 'record_vectors') {
                    // A record's vector and its stamp, made of its record's statement and fields: cleared where either was rewritten, kept
                    // where neither was.
                    const rewritten = vectorText(after.memories!.get(key) ?? {}) !== vectorText(before.memories!.get(key) ?? {});
                    if (rewritten ? now[column] !== null : JSON.stringify(now[column]) !== JSON.stringify(row[column])) {
                        wrong.push(`${at}: derived from its statement and its fields, ${rewritten ? 'rewritten, and not cleared' : 'not rewritten, and it changed'}`);
                    }
                } else if (kind === 'derived') {
                    // Cleared where the text it was computed from was rewritten: a passage's vector, and the span of an evidence on such a passage.
                    const passage = store === 'passage_lexicon' ? JSON.stringify([row.document_id, row.ordinal]) : JSON.stringify([row.document_id, row.passage_ordinal]);
                    if (rewrittenPassages.has(passage) && now[column] !== null) wrong.push(`${at}: derived from a passage rewritten, and not cleared`);
                }
            }
        }
    }
    return { wrong, heldHer };
}

test('each class of ERASURE_COLUMNS is what the erasure did to each column of its rows', async () => {
    const { wrong, heldHer } = classesHeld(before_, await snapshot(P), report);
    assert.deepEqual(wrong, []);
    // The project whose documents copy her values, which no row of P does: its copies among her values.
    const copied = classesHeld(copiesBefore, await snapshot(COPIES), copiesReport, [...HER, COPY.hers, COPY.unowned, RECOPY]);
    assert.deepEqual(copied.wrong, []);
    for (const column of copied.heldHer) heldHer.add(column);
    // Not vacuous for a session's names: its documents held some before; the other project's keep theirs.
    assert.ok([...before_.documents!.values()].every((row) => JSON.stringify(row.session_known) === JSON.stringify(SESSION_NAMES)));
    assert.deepEqual((await s.sql<{ session_known: string[] }[]>`SELECT session_known FROM core.documents WHERE project_id = ${OTHER}`).map((r) => r.session_known),
        [SESSION_NAMES, SESSION_NAMES]);
    // Not vacuous: every column of a class the erasure rewrites, or takes her out of, held her before, and a row went by each key. The
    // catalog's classes are the catalog's lesson's, which holds them against its rows too.
    const rewriting = STORES.flatMap((store) => Object.entries(ERASURE_COLUMNS[store]!)
        .filter(([, kind]) => ['text', 'json', 'cells', 'handles', 'unit', 'key'].includes(kind)).map(([column]) => `${store}.${column}`));
    assert.deepEqual(rewriting.filter((column) => !heldHer.has(column)), [], 'a column of a rewriting class that held her nowhere');
});

// The lookup pairs of a passage that names her and Bo: hers go with her tag, and Bo's stay. @lesson -- red with the erasure leaving a
// passage's pairs as they were (lookupAfter keeping hers): the passage's rewrite refused by its CHECK, her pair naming a tag it lost.
test('a passage\'s lookup pairs lose hers and keep Bo\'s', async () => {
    const pairs = await s.sql<{ document_id: string; mention_lookup: unknown }[]>`SELECT document_id, mention_lookup FROM core.passages
        WHERE project_id = ${P} AND ordinal = 1 ORDER BY document_id`;
    const bos = [{ key: LOOKUP.bo, anchor: BO, component: 'surname' }];
    assert.deepEqual(pairs.map((p) => [p.document_id, p.mention_lookup]), [[TAGGED, bos], [CLEAR, bos]].sort(([a], [b]) => String(a).localeCompare(String(b))));
});

// A passage's values the masker marked a person's: those the erasure writes [REDACTED] go from its list, the one she shares with Bo stays.
// @lesson -- red with the erasure leaving the list as it was (passageAfter): her values still listed, which her text no longer holds.
test('a passage\'s personal tags lose the values that went with her, and keep the one she shares', async () => {
    const rows = await s.sql<{ document_id: string; personal_tags: string[] }[]>`SELECT document_id, personal_tags FROM core.passages
        WHERE project_id = ${P} AND ordinal = 1 ORDER BY document_id`;
    assert.deepEqual(rows.map((p) => [p.document_id, p.personal_tags]), [[TAGGED, [T.shared]], [CLEAR, [C.shared]]].sort(([a], [b]) => String(a).localeCompare(String(b))));
});

// The brief's values marked a person's (core.documents.personal_tags), as its passages' are. @lesson -- red with the erasure leaving the
// brief's list as it was (documentAfter): her values still listed, which the brief no longer holds, a mark a later stage would read.
test('a brief\'s personal tags lose the values that went with her, and keep the one she shares', async () => {
    const rows = await s.sql<{ document_id: string; personal_tags: string[] }[]>`SELECT document_id, personal_tags FROM core.documents
        WHERE project_id = ${P} AND document_id IN (${TAGGED}, ${CLEAR}) ORDER BY document_id`;
    assert.deepEqual(rows.map((d) => [d.document_id, d.personal_tags]), [[TAGGED, [T.shared]], [CLEAR, [C.shared]]].sort(([a], [b]) => String(a).localeCompare(String(b))));
});

test('the derived: the vectors of the passages and the records rewritten are cleared and only those, the spans of the evidence on them too; no fingerprint moves', async () => {
    const vectors = await s.sql<{ document_id: string; ordinal: number; has: boolean }[]>`SELECT document_id, ordinal, embedding IS NOT NULL AS has
        FROM core.passage_lexicon WHERE project_id = ${P} ORDER BY document_id, ordinal`;
    assert.deepEqual(vectors.map((v) => [v.document_id, v.ordinal, v.has]), [
        [TAGGED, 1, false], [TAGGED, 2, false], [TAGGED, 3, true], [TAGGED, 4, false],
        [CLEAR, 1, false], [CLEAR, 2, false], [CLEAR, 3, true], [CLEAR, 4, false], [CLEAR, 5, false],
    ]);
    // A record's, made of its statement and its fields: the record she shares, whose statement and fields named her, has none; the one
    // that named her by a participant row alone, its statement and fields Bo's words, keeps its vector and its stamp.
    const recordVectors = await s.sql<{ memory_id: string; has: boolean; embedding_model: string | null }[]>`SELECT memory_id, embedding IS NOT NULL AS has,
        embedding_model FROM core.record_vectors WHERE project_id = ${P} AND (embedding IS NOT NULL OR memory_id IN (${memoryId('1b')}, ${memoryId('2b')})) ORDER BY memory_id`;
    assert.deepEqual(recordVectors.map((v) => [v.memory_id, v.has, v.embedding_model]), [
        [memoryId('1b'), false, null], [memoryId('1d'), true, STAMP], [memoryId('2b'), false, null],
    ]);
    // What refuses a stage masked before the erasure is the mark, not the fingerprint: the documents and their records keep theirs.
    const stamps = await s.sql<{ document_id: string; source_fingerprint: string; records: number; following: number }[]>`
        SELECT d.document_id, d.source_fingerprint, count(m.*)::int AS records, count(m.*) FILTER (WHERE m.source_fingerprint = d.source_fingerprint)::int AS following
        FROM core.documents d LEFT JOIN core.memories m ON m.project_id = d.project_id AND m.document_id = d.document_id
        WHERE d.project_id = ${P} GROUP BY d.document_id, d.source_fingerprint ORDER BY d.document_id`;
    assert.deepEqual(stamps.map((d) => [d.document_id, d.source_fingerprint, d.records, d.following]), [[TAGGED, F, 4, 4], [CLEAR, F, 3, 3]]);
    // Bo's record on the passage that named her: its evidence untouched, its span cleared, since the text it pointed into is another.
    const [bo] = await s.sql`SELECT evidence, evidence_span FROM core.memories WHERE project_id = ${P} AND memory_id = ${memoryId('1c')}`;
    assert.deepEqual({ ...bo }, { evidence: `${ORG} reports ${T.nobody}`, evidence_span: null });
});

// ------------------------------------------------------------------------------------------------ the erasure mark

/** The project's erasure mark, as a stage reads it before it masks, in the row its project was made with. */
async function markOf(project: string): Promise<number> {
    const rows = await s.sql`SELECT mark FROM core.erasure_marks WHERE project_id = ${project}`;
    return Number(rows[0]!.mark);
}

/** A settled transaction, as a lesson compares it: fulfilled, or rejected with its SQLSTATE. */
const outcome = (settled: PromiseSettledResult<unknown>) => (settled.status === 'fulfilled' ? 'fulfilled' : `rejected ${postgresError(settled.reason)?.code}`);

/** What a transaction ended as: its value, or its SQLSTATE. */
const ended = (run: Promise<unknown>) => run.then((value) => `committed ${String(value)}`, (error: unknown) => `refused ${postgresError(error)?.code}`);

/** The rows of `project` whose text holds `needle`, counted, of every store. */
const named = async (project: string, needle: string) => Object.values(await holding(project, needle)).reduce((a, b) => a + b, 0);

/** Shared by the mark's, the label's, the bounds' and the map order's lessons, invented: two persons, her key, a fingerprint, a document. */
const INVENTED = { person: `[PERSON_${'a8'.repeat(8)}]`, other: `[PERSON_${'b9'.repeat(8)}]`, key: `ek1_${'a'.repeat(64)}`, fingerprint: 'f'.repeat(64), document: `doc_${'a'.repeat(32)}` };

test('a later stage of a version whose brief alone named her, which read the mark before her erasure, moves no row at its transition and writes nothing; and its control, the passage naming her too', async () => {
    for (const [project, passageHasPerson] of [[MARK_SAME, false], [MARK_SAME_CONTROL, true]] as const) {
        // The rows: version 1 at stage 2 on F; the brief and its tags name her, the passage only another -- or her too. In one
        // transaction, the document's row first, as a stage writes its rows.
        await s.sql.begin(async (q) => {
            await briefWrite(q, project, INVENTED.document);
            await q`INSERT INTO core.documents ${q({ project_id: project, cluster_id: SPACE, document_id: INVENTED.document, owner_kind: 'subject', owner_id: WRITER,
                source_doc: `pdf_${'c'.repeat(16)}`, received_version: 1, version: 1, stage: 2, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document', source_fingerprint: INVENTED.fingerprint, erasure_mark: [1, 2, 0],
                brief: q.json({ title: `TEST ${INVENTED.person}` }), brief_ns: briefNs(INVENTED.document), tags: [INVENTED.person], brief_residue: BRIEF_RESIDUE })}`;
            await q`INSERT INTO core.passages ${q({ project_id: project, space_key: spaceKeyOf(project, SPACE), document_id: INVENTED.document, version: 1, ordinal: 1, page: 1, is_table: false,
                text: passageHasPerson ? `TEST ${INVENTED.person}` : `TEST ${INVENTED.other}`, tags: passageHasPerson ? [INVENTED.person] : [INVENTED.other] })}`;
        });
        // Stage 3's work read the version, the fingerprint and the mark before the erasure.
        const mark = await markOf(project);
        await erasePerson(s.db, { projectId: project, tags: [INVENTED.person], erasureKeys: [], pieceKeys: [] }, maskerOf([]));
        assert.equal(await named(project, INVENTED.person), 0, 'the positive control: the erasure took her out');
        // The stage after it: its transition, as the protocol writes it, holding the mark and naming the one it read, then a record naming her.
        const stage = await ended(s.sql.begin(async (tx) => {
            const rows = await protocolTransition(tx, project, INVENTED.document, 2, 3, mark);
            if (rows.length) {
                await recordsWrite(tx, project, INVENTED.document);
                await tx`INSERT INTO core.memories ${tx({ project_id: project, cluster_id: SPACE, memory_id: 'c'.repeat(32), owner_kind: 'subject', owner_id: WRITER,
                    memory_type: 'event', type_version: 1, document_id: INVENTED.document, document_version: 1, source_fingerprint: INVENTED.fingerprint,
                    passage_ordinal: 1, erasure_mark: mark, evidence: `TEST ${INVENTED.person}`, tags: [INVENTED.person], tier3_ns: recordsNs(project, INVENTED.document) })}`;
            }
            return rows.length;
        }));
        assert.equal(stage, 'committed 0', `passage has her: ${passageHasPerson}: no row moved, nothing written`);
        assert.equal(await named(project, INVENTED.person), 0, 'she does not return through a later stage of the same version');
    }
});

test('a first stage of a new version, and a document\'s first version, masked before her erasure, move no row at their transition and write nothing', async () => {
    const q = s.sql;
    // A new version's first stage: the document's version 1 holds her; its version 2 was masked, her in it, before her erasure. Each first
    // stage in one transaction, its row first, storing the fingerprint of its passage (core.fingerprint_holds).
    const met = `${AVERY} met ${BO}.`;
    const metAgain = `${AVERY} met ${BO} again.`;
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.documents ${tx({ project_id: MARK_VERSION, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
            source_doc: `pdf_${'3'.repeat(16)}`, received_version: 2, version: 1, stage: 1, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document', source_fingerprint: sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text: met }]),
            erasure_mark: [1, 1, 0] })}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: MARK_VERSION, space_key: spaceKeyOf(MARK_VERSION, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: met, tags: [AVERY, BO] })}`;
    });
    const read = await markOf(MARK_VERSION);
    await erasePerson(s.db, { projectId: MARK_VERSION, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, maskerOf([]));
    const replaced = await ended(s.sql.begin(async (tx) => {
        const moved = await tx`UPDATE core.documents SET version = 2, stage = 1, source_fingerprint = ${sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text: metAgain }])},
            erasure_mark = ${[2, 1, read]} WHERE project_id = ${MARK_VERSION} AND document_id = ${MEETING} AND version = 1
              AND ${read}::int8 = (SELECT m.mark FROM core.erasure_marks m WHERE m.project_id = ${MARK_VERSION} FOR SHARE) RETURNING document_id`;
        if (moved.length === 0) return 'no row moved';
        await tx`DELETE FROM core.passages WHERE project_id = ${MARK_VERSION} AND document_id = ${MEETING}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: MARK_VERSION, space_key: spaceKeyOf(MARK_VERSION, SPACE), document_id: MEETING, version: 2, ordinal: 1, page: 1, is_table: false,
            text: metAgain, tags: [AVERY, BO] })}`;
        return 'replaced';
    }));
    assert.equal(replaced, 'committed no row moved');
    assert.equal(await named(MARK_VERSION, AVERY), 0, 'she does not return through a new version masked before her erasure');
    // A document's first version: its row a receipt, at stage 0, no row of it holding her; its first stage masked before her erasure.
    await q`INSERT INTO core.documents ${q({ project_id: MARK_FIRST, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
        source_doc: `pdf_${'3'.repeat(16)}`, received_version: 1, version: 0, stage: 0 })}`;
    const readFirst = await markOf(MARK_FIRST);
    const erased = await erasePerson(s.db, { projectId: MARK_FIRST, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, maskerOf([]));
    assert.deepEqual([erased.mark, erased.rewritten.documents, erased.rewritten.passages], [1, 0, 0], 'no row held her: the mark moved all the same');
    const first = await ended(s.sql.begin(async (tx) => {
        const moved = await tx`UPDATE core.documents SET version = 1, stage = 1, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document', source_fingerprint = ${sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text: `${AVERY} chaired.` }])},
            erasure_mark = ${[1, 1, readFirst]} WHERE project_id = ${MARK_FIRST} AND document_id = ${MEETING}
              AND ${readFirst}::int8 = (SELECT m.mark FROM core.erasure_marks m WHERE m.project_id = ${MARK_FIRST} FOR SHARE) RETURNING document_id`;
        if (moved.length === 0) return 'no row moved';
        await tx`INSERT INTO core.passages ${tx({ project_id: MARK_FIRST, space_key: spaceKeyOf(MARK_FIRST, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${AVERY} chaired.`, tags: [AVERY] })}`;
        return 'first';
    }));
    assert.equal(first, 'committed no row moved');
    assert.equal(await named(MARK_FIRST, AVERY), 0, 'she does not return through a document\'s first version masked before her erasure');
});

test('a stage with no erasure between its reading of the mark and its commit commits, as it did before the mark', async () => {
    const q = s.sql;
    await q`INSERT INTO core.documents ${q({ project_id: MARK_QUIET, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
        source_doc: `pdf_${'3'.repeat(16)}`, received_version: 1, version: 0, stage: 0 })}`;
    // An erasure before the stage read the mark: the stage reads the mark it left.
    await erasePerson(s.db, { projectId: MARK_QUIET, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, maskerOf([]));
    const read = await markOf(MARK_QUIET);
    const staged = await ended(s.sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 1, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document', source_fingerprint = ${sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text: `${BO} chaired.` }])},
            erasure_mark = ${[1, 1, read]} WHERE project_id = ${MARK_QUIET} AND document_id = ${MEETING}
              AND ${read}::int8 = (SELECT m.mark FROM core.erasure_marks m WHERE m.project_id = ${MARK_QUIET} FOR SHARE)`;
        await tx`INSERT INTO core.passages ${tx({ project_id: MARK_QUIET, space_key: spaceKeyOf(MARK_QUIET, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${BO} chaired.`, tags: [BO] })}`;
        return 'stage 1';
    }));
    assert.deepEqual([read, staged], [1, 'committed stage 1']);
});

/**
 * A masker's rewrite that stops, until released, at the first call an erasure makes holding `projectId`'s mark, moved: a type changed since it read
 * ahead (catalogChanged), with her documents and the catalog locked; a row changed since, with her rows locked too.
 */
function pausedMasker(projectId: string) {
    let reached = () => {};
    let release = () => {};
    const atPause = new Promise<void>((resolve) => { reached = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const done = maskerOf([AVERY_CLEAR]);
    let paused = false;
    const rewrite: ClearFormsRewrite = async (texts, others, unkeyed) => {
        if (!paused && await markTaken(s, projectId)) {
            paused = true;
            reached();
            await gate;
        }
        return done(texts, others, unkeyed);
    };
    return { rewrite, atPause, release };
}

/**
 * Until `waiters` transactions wait on a lock the server holds for another -- `other` among them, it having reached the locks it was
 * sent to -- or `other` has ended: which of the two.
 */
async function waitingOrDone(other: Promise<unknown>, waiters = 1): Promise<'waiting' | 'done'> {
    let done = false;
    other.then(() => { done = true; }, () => { done = true; });
    for (let i = 0; i < 1500 && !done; i++) {
        if (await heldWaits(s.sql, s.name) >= waiters) return 'waiting';
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(done, 'the other transaction neither waited on a lock nor ended');
    return 'done';
}

/** A promise a test opens when it chooses: a transaction held at a point until the test lets it go on. */
function gate() {
    let open = () => {};
    const opened = new Promise<void>((resolve) => { open = resolve; });
    return { open, opened };
}

/**
 * A stage's transition as the protocol writes it: one statement that reads the project's mark FOR SHARE, before the document's row,
 * and moves the row only where the mark is the one the stage read.
 */
const protocolTransition = (q: import('postgres').TransactionSql, project: string, document: string, from: number, to: number, mark: number) => q`
    UPDATE core.documents SET stage = ${to}, erasure_mark = ${[1, to, mark]}, records_mark = ${to === 3 ? mark : null}, coverage = ${to === 3 ? q.json({}) : null}, records_residue = ${to === 3 ? q.json(RESIDUE) : null},
        brief_residue = ${to >= 2 ? q.json(BRIEF_RESIDUE) : null}
     WHERE project_id = ${project} AND document_id = ${document} AND version = 1 AND stage = ${from} AND source_fingerprint = ${F}
       AND ${mark}::int8 = (SELECT m.mark FROM core.erasure_marks m WHERE m.project_id = ${project} FOR SHARE)
    RETURNING document_id`;

test('a stage whose first statement reads the mark under its row\'s lock waits for an erasure that holds it and finds it moved: it writes nothing of her', async () => {
    // The mark's row is there: the fixture's document committed at its second stage, and its check wrote the row at 0.
    const read = await markOf(STAGED);
    const masker = pausedMasker(STAGED);
    const erasure = erasePerson(catalogChanged(s, STAGED), { projectId: STAGED, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker.rewrite);
    await masker.atPause;
    // A document's stage 3, as the stages' writer writes it: its first statement holds the mark, then its records, one of them naming her.
    const stage = s.sql.begin(async (tx) => {
        const moved = await protocolTransition(tx, STAGED, MEETING, 2, 3, read);
        if (moved.length === 0) return 'the mark it read has moved';
        await recordsWrite(tx, STAGED, MEETING);
        await tx`INSERT INTO core.memories ${tx({ project_id: STAGED, cluster_id: SPACE, memory_id: memoryId('5a'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: 'event', type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 2, erasure_mark: read,
            tags: [BO], erasure_keys: [AVERY_KEY], tier3_ns: recordsNs(STAGED, MEETING) })}`;
        await tx`INSERT INTO core.record_participants ${tx({ project_id: STAGED, cluster_id: SPACE, memory_id: memoryId('5a'), ordinal: 1, participant: AVERY_KEY, role: 'guest' })}`;
        return 'committed';
    });
    // It waits on the mark's row, which the erasure wrote before its transaction: never on a row it cannot see.
    assert.equal(await waitingOrDone(stage), 'waiting');
    masker.release();
    const [erased, staged] = await Promise.allSettled([erasure, stage]);
    assert.equal(erased.status, 'fulfilled', JSON.stringify(erased));
    assert.deepEqual(staged, { status: 'fulfilled', value: 'the mark it read has moved' });
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(STAGED, needle), {}, needle);
});

test('the project\'s first erasure, like any other: a document\'s first stage that reads the mark under its lock waits on the row its project was made with, which the erasure holds, and finds it moved', async () => {
    const q = s.sql;
    await q`INSERT INTO core.documents ${q({ project_id: FIRST_ERASURE, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
        source_doc: `pdf_${'3'.repeat(16)}`, received_version: 1, version: 0, stage: 0 })}`;
    assert.deepEqual((await q`SELECT mark FROM core.erasure_marks WHERE project_id = ${FIRST_ERASURE}`).map((r) => Number(r.mark)), [0],
        'the positive control: the row its project was made with, no erasure yet');
    const read = await markOf(FIRST_ERASURE);
    const masker = pausedMasker(FIRST_ERASURE);
    const erasure = erasePerson(catalogChanged(s, FIRST_ERASURE), { projectId: FIRST_ERASURE, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker.rewrite);
    await masker.atPause;
    // The document's first stage, masked before the erasure, its passage naming her in clear: its first statement moves the row from
    // the receipt under the mark it read, and holds the mark.
    const stage = s.sql.begin(async (tx) => {
        const moved = await tx`UPDATE core.documents SET version = 1, stage = 1, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document', erasure_mark = ${[1, 1, read]},
                source_fingerprint = ${sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text: `${AVERY_CLEAR} chaired.` }])}
            WHERE project_id = ${FIRST_ERASURE} AND document_id = ${MEETING} AND version = 0 AND stage = 0
              AND ${read}::int8 = (SELECT m.mark FROM core.erasure_marks m WHERE m.project_id = ${FIRST_ERASURE} FOR SHARE)
            RETURNING document_id`;
        if (moved.length === 0) return 'the mark it read has moved';
        await tx`INSERT INTO core.passages ${tx({ project_id: FIRST_ERASURE, space_key: spaceKeyOf(FIRST_ERASURE, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${AVERY_CLEAR} chaired.`, tags: [], erasure_keys: [AVERY_KEY] })}`;
        return 'committed';
    });
    // It waits on the row the erasure moved, as for any erasure after the first.
    assert.equal(await waitingOrDone(stage), 'waiting');
    masker.release();
    const [erased, staged] = await Promise.allSettled([erasure, stage]);
    assert.deepEqual([outcome(erased), erased.status === 'fulfilled' ? erased.value.mark : null], ['fulfilled', 1]);
    assert.deepEqual(staged, { status: 'fulfilled', value: 'the mark it read has moved' });
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(FIRST_ERASURE, needle), {}, needle);
});

test('a stage whose transition holds the mark until it commits, its commit held by a key of its record: the erasure waits for it, then erases its record', async () => {
    // Its transition holds the mark FOR SHARE; its commit then checks the record's key to its type (memories_type_fk), which waits on a
    // transaction that holds the type's row. An erasure that comes then, whose rows of her no index shows yet, must wait for that commit,
    // not move the mark under it.
    const q = s.sql;
    const read = await markOf(HELD);
    const xHeld = gate();
    const xGo = gate();
    const x = q.begin(async (tx) => {
        await tx`SELECT 1 FROM core.record_types WHERE project_id = ${HELD} AND type_name = 'event' AND version = 1 FOR UPDATE`;
        xHeld.open();
        await xGo.opened;
    });
    await xHeld.opened;
    const stage = q.begin(async (tx) => {
        assert.equal((await protocolTransition(tx, HELD, MEETING, 2, 3, read)).length, 1, 'its transition, holding the mark');
        await recordsWrite(tx, HELD, MEETING);
        await tx`INSERT INTO core.memories ${tx({ project_id: HELD, cluster_id: SPACE, memory_id: memoryId('ab'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: 'event', type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 2, erasure_mark: read,
            evidence: `${AVERY} signed.`, tags: [AVERY], tier3_ns: recordsNs(HELD, MEETING) })}`;
        return 'stage 3';
    });
    assert.equal(await waitingOrDone(stage), 'waiting', 'the positive control: the stage\'s commit waits on the type\'s row');
    const erasure = erasePerson(s.db, { projectId: HELD, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, maskerOf([]));
    assert.equal(await waitingOrDone(erasure, 2), 'waiting', 'the erasure waits for the stage that holds the mark');
    xGo.open();
    await x;
    const [staged, erased] = await Promise.allSettled([stage, erasure]);
    assert.deepEqual([outcome(staged), outcome(erased)], ['fulfilled', 'fulfilled']);
    assert.equal(erased.status === 'fulfilled' ? erased.value.deleted.records : null, 1, 'the stage\'s record of hers, erased');
    assert.deepEqual(await holding(HELD, AVERY), {});
});

test('an erasure while its project\'s deletion is in flight waits for it, and ends with nothing to erase and no mark, never an error', async () => {
    // Its move of the mark waits on the deletion, which takes the row with the project and commits: then no row moved and no project read.
    const project = DELETING;
    const held = gate();
    const go = gate();
    const deletion = s.sql.begin(async (tx) => {
        await tx`DELETE FROM core.projects WHERE project_id = ${project}`;
        held.open();
        await go.opened;
    });
    await held.opened;
    const erasure = erasePerson(s.db, { projectId: project, tags: [AVERY], erasureKeys: [AVERY_KEY], pieceKeys: [] }, rewriteClear);
    assert.equal(await waitingOrDone(erasure), 'waiting', `${project}: the erasure waits for the deletion`);
    go.open();
    const [deleted, erased] = await Promise.allSettled([deletion, erasure]);
    assert.deepEqual([outcome(deleted), outcome(erased), erased.status === 'fulfilled' ? erased.value.mark : 'no report'], ['fulfilled', 'fulfilled', null], project);
    assert.deepEqual(await holding(project, AVERY_CLEAR), {}, project);
});

// @lesson -- under the project's mark, against every write of it, the masker is asked nothing that has not changed since it read ahead: red with a document, a passage
// or a record her key is on, or the catalog, left to the transaction (storeErasure.ts, readAhead), a call of the masker each with the mark held, which past a thousand rows
// outlasted every writer's wait; and red with the catalog asked in one call (typesRead), which past a million characters outlasted the masker's, at each try.
test('her rows of every store and the catalog are read by the masker before the erasure takes the project\'s mark, the catalog in calls of one text\'s bound each; none of them under it', async () => {
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, period, succession, subject)
        SELECT ${AHEAD}, 'declared_' || i, 1, 'declared', rpad('TEST Type ' || i || ' of ' || CASE WHEN i = 7 THEN ${AVERY_CLEAR} ELSE 'the yard' END || '.', 1900, ' Its note.'),
            '[{"name": "label", "type": "string", "description": "TEST its label", "required": false}]', '[]', NULL, 'each', '[]' FROM generate_series(1, 30) AS i`;
    // Her record beside a place stays, and is written again: the registry holds the place as a company.
    await s.sql`INSERT INTO core.entity_identity ${s.sql({ project_id: AHEAD, entity_id: PLACE.slice(-17, -1), entity_class: 'name', entity_type: 'ORGANIZATION', commitment: 'c6'.repeat(32) })}`;
    const asked: Array<{ readonly units: number; readonly held: boolean }> = [];
    const inner = maskerOf([AVERY_CLEAR]);
    const masker: ClearFormsRewrite = async (texts, others, unkeyed) => {
        asked.push({ units: unitsOf(texts), held: await markTaken(s, AHEAD) });
        return inner(texts, others, unkeyed);
    };
    const { rewritten } = await erasePerson(s.db, { projectId: AHEAD, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [...AVERY_PIECES] }, masker);
    assert.deepEqual([rewritten.types, rewritten.documents, rewritten.passages, rewritten.tableLines, rewritten.records], [1, 1, 4, 1, 3], 'the control: her rows of each store');
    assert.deepEqual(asked.filter(({ held }) => held), []);
    const most = Math.max(...asked.map(({ units }) => units));
    assert.ok(most <= MAX_CONTENT_UNITS && most > MAX_CONTENT_UNITS / 2, `a call of ${most} characters`);
});

// @lesson -- red with a call's texts gathered whatever they carry beside them (storeErasure.ts, inCalls, `beside`): an administrator's texts rewritten beside the
// other names each reads, every one together, past a call's bytes.
test('texts go in as few calls as hold them by their characters and by the bytes each carries beside it, STEP_PART_BYTES at the most, one past it alone', () => {
    const place = alone('TEST A Space of the yard.');
    const asked = [0.4, 0.4, 0.4, 1.5, 0.1].map((share, at) => ({ place, at, bytes: Math.round(share * STEP_PART_BYTES) }));
    assert.deepEqual(inCalls(asked, ({ bytes }) => bytes).map((call) => call.map(({ at }) => at)), [[0, 1], [2], [3], [4]]);
    assert.deepEqual(inCalls(asked).map((call) => call.map(({ at }) => at)), [[0, 1, 2, 3, 4]], 'the control: by their characters alone, one call');
});

// @lesson -- red with a rewrite handed more other names than a part holds whole (storeErasure.ts, narrowedOthers), with a text no name of hers stands in read
// all the same, or with a text it changed rewritten beside none of the names a stretch of it reads.
test('a rewrite beside more other names than a part holds asks each text beside none first, then hands those it changed to a reading of the names in parts, which rewrites them once', async () => {
    // Twenty thousand names, past a part: her name, Velrin, inside another's whole name in two texts, each of which reads half of them; none of hers in the third.
    const keys = Array.from({ length: 20_000 }, (_, n) => `ek1_${n.toString(16).padStart(64, '0')}`);
    const texts = ['TEST Dara Velrin signed.', 'TEST The yard.', 'TEST Ama Velrin Toss wrote.'].map(alone);
    const reads = new Map([[texts[0]!.text, keys.slice(0, 10_000)], [texts[1]!.text, []], [texts[2]!.text, keys.slice(10_000)]]);
    const asked: Array<readonly [readonly string[], number]> = [];
    const read: string[][] = [];
    const rewrite = narrowedOthers(async (places, others) => {
        asked.push([places.map(({ text }) => text), others.length]);
        const beside = new Set(others);
        // Her name stays where a name its text reads is beside it, and goes where none is.
        return places.map(({ text }) => ({ text: reads.get(text)!.some((key) => beside.has(key)) ? text : text.replace('Velrin', REDACTED), pieceKeys: [], entries: [] }));
    }, async (places, lots) => {
        read.push(places.map(({ text }) => text));
        const among = new Set<string>();
        await lots(async (part) => { for (const key of part) among.add(key); });
        assert.equal(among.size, keys.length, 'each read beside every name');
        // The masker's reading: each text rewritten once beside the names a stretch of it reads.
        return places.map(({ text }) => ({ text: reads.get(text)!.some((key) => among.has(key)) ? text : text.replace('Velrin', REDACTED), pieceKeys: [], entries: [] }));
    });
    assert.deepEqual((await rewrite(texts, keys, false)).map(({ text }) => text), texts.map(({ text }) => text), 'another\'s whole name left whole in both');
    assert.deepEqual([read, asked], [[[texts[0]!.text, texts[2]!.text]], [[texts.map(({ text }) => text), 0]]],
        'the texts asked beside none first, then those it changed handed the reading, once');
    // The control: within a part, one call beside them all, nothing read.
    [asked.length, read.length] = [0, 0];
    await rewrite(texts, keys.slice(0, 100), false);
    assert.deepEqual([read, asked], [[], [[texts.map(({ text }) => text), 100]]]);
});

// @lesson -- red with a row's texts kept in one call whatever they hold together (storeErasure.ts, inCalls): a type of the catalog, a brief or a record alone may hold more than one text of the
// wire, and its call outlasted the masker's at each try; red with a call's answers given to the texts of another (remembering): a type's fields took one another's words.
test('a type, a brief and a record of more characters each than a call holds are read in as many calls as hold their texts, each text with its own answer and another\'s whole name left in it', WAITS, async () => {
    const WIDE = 'prj-erasure-wide';
    await crowded(WIDE, 1);
    /** The `n`th of a row's texts, of 900 characters or the 500 a field's description holds: her name in two, another's whole name holding hers in one. */
    const wide = (n: number, length = 900) => `TEST Text ${n} ${n === 3 || n === 41 ? AVERY_CLEAR : n === 20 ? `${AVERY_CLEAR} Harbor` : 'of the yard'}.`.padEnd(length, ' x');
    const texts = Array.from({ length: 48 }, (_, n) => n);
    const left = (length?: number) => texts.map((n) => (n === 20 ? wide(n, length) : wide(n, length).replace(AVERY_CLEAR, REDACTED)));
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, period, succession, subject, created_by_kind, created_by_document, created_by_class)
        VALUES (${WIDE}, 'wide', 1, 'auto', 'TEST A wide type.', ${s.sql.json(texts.map((n) => ({ name: `field_${n}`, type: 'string', description: wide(n, 500), required: false })))}, '[]', NULL, 'each', '[]',
            'subject', ${MEETING}, 'person')`;
    // The other's name whole in clear on a row of the document, and her key on its brief and its record.
    await s.sql`UPDATE core.passages SET erasure_keys = ${[COLE_KEY]} WHERE project_id = ${WIDE} AND ordinal = 2`;
    await briefWrite(s.sql, WIDE, MEETING);
    await s.sql`UPDATE core.documents SET brief = ${s.sql.json({ title: 'TEST Wide', sections: texts.map((n) => wide(n)) })}, brief_ns = ${briefNs(MEETING)}, erasure_keys = ${[AVERY_KEY]} WHERE project_id = ${WIDE}`;
    await s.sql`UPDATE core.memories SET extracted_fields = ${s.sql.json({ notes: texts.map((n) => wide(n)) })}, erasure_keys = ${[AVERY_KEY]} WHERE project_id = ${WIDE}`;
    const calls: number[] = [];
    await erasePerson(s.db, { projectId: WIDE, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, async (asked, others) => {
        calls.push(unitsOf(asked));
        return asked.map(({ text }) => ({ text: others.includes(COLE_KEY) && text.includes(`${AVERY_CLEAR} Harbor`) ? text : text.replaceAll(AVERY_CLEAR, REDACTED), pieceKeys: [], entries: [] }));
    });
    assert.deepEqual(calls.filter((units) => units > MAX_CONTENT_UNITS), [], `the calls held ${calls.join(', ')} characters`);
    const [row] = await s.sql<Array<{ fields: string[]; sections: string[]; notes: string[] }>>`SELECT (SELECT array_agg(f ->> 'description' ORDER BY n) FROM core.record_types t, jsonb_array_elements(t.fields) WITH ORDINALITY AS x(f, n)
            WHERE t.project_id = ${WIDE} AND t.type_name = 'wide') AS fields, ARRAY(SELECT jsonb_array_elements_text(d.brief -> 'sections')) AS sections,
        ARRAY(SELECT jsonb_array_elements_text(m.extracted_fields -> 'notes') FROM core.memories m WHERE m.project_id = d.project_id) AS notes FROM core.documents d WHERE d.project_id = ${WIDE}`;
    assert.deepEqual([row!.fields, row!.sections, row!.notes], [left(500), left(), left()]);
});

test('a commit that locks the document and then its passage, while an erasure holds them, waits for it rather than deadlock', async () => {
    // Paused at the rewrite of a passage written again since it read ahead: the mark moved, her document and her rows locked.
    const masker = pausedMasker(COMMITTED);
    const changed = aheadOf(s.db, 2, async () => { await s.sql`UPDATE core.passages SET text = ${`${AVERY_CLEAR} and ${BO} met again.`} WHERE project_id = ${COMMITTED} AND ordinal = 1`; });
    const erasure = erasePerson(changed, { projectId: COMMITTED, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker.rewrite);
    await masker.atPause;
    // A commit of no stage: the document's row first, then its passage, as every commit of a document's rows.
    const commit = s.sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET stage = stage WHERE project_id = ${COMMITTED} AND document_id = ${MEETING}`;
        await tx`UPDATE core.passages SET page = page WHERE project_id = ${COMMITTED} AND document_id = ${MEETING} AND ordinal = 1`;
        return 'committed';
    });
    assert.equal(await waitingOrDone(commit), 'waiting');
    masker.release();
    const outcomes = (await Promise.allSettled([erasure, commit])).map(outcome);
    assert.deepEqual(outcomes, ['fulfilled', 'fulfilled']);
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(COMMITTED, needle), {}, needle);
});

test('another participant\'s two roles that become one text -- by two handles of hers, or by two erasures -- stay two rows, each with its period and its label', async () => {
    const q = s.sql;
    // The document's rows in one transaction, its row first, as its stages write them.
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.documents ${tx({
            project_id: ROLES, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${'4'.repeat(16)}`, ...atThirdStage,
        })}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: ROLES, space_key: spaceKeyOf(ROLES, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false, text: 'A family.' })}`;
        await recordsWrite(tx, ROLES, MEETING);
        await tx`INSERT INTO core.memories ${tx({
            project_id: ROLES, cluster_id: SPACE, memory_id: memoryId('6a'), owner_kind: 'subject', owner_id: WRITER, memory_type: 'event', type_version: 1,
            document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0, tags: [AVERY, AVERY_ALSO, BO, CARL],
            tier3_ns: recordsNs(ROLES, MEETING),
        })}`;
        // Bo, the parent of each of three children, each for a period of its own: the report's case, two periods that must survive.
        for (const [ordinal, participant, role, period, label] of [
            [1, AVERY, 'child', null, null], [2, CARL, 'child', null, null],
            [3, BO, `parent of ${AVERY}`, '[2010-01-01,2016-01-01)', 'until 2015'], [4, BO, `parent of ${AVERY_ALSO}`, '[2016-01-01,)', 'since 2016'],
            [5, BO, `parent of ${CARL}`, '[2018-01-01,)', 'since 2018'],
        ] as const) {
            await tx`INSERT INTO core.record_participants ${tx({ project_id: ROLES, cluster_id: SPACE, memory_id: memoryId('6a'), ordinal, participant, role,
                role_period: period, role_period_label: label })}`;
        }
    });
    const roles = async () => (await q<{ ordinal: number; participant: string; role: string; role_period: string | null; role_period_label: string | null }[]>`
        SELECT ordinal, participant, role, role_period::text AS role_period, role_period_label FROM core.record_participants
        WHERE project_id = ${ROLES} ORDER BY ordinal`).map((p) => [p.ordinal, p.participant, p.role, p.role_period, p.role_period_label]);
    const avery = await erasePerson(s.db, { projectId: ROLES, tags: [AVERY, AVERY_ALSO], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    assert.deepEqual([avery.rewritten.participants, avery.deleted.participants], [2, 1]);
    assert.deepEqual(await roles(), [
        [2, CARL, 'child', null, null],
        [3, BO, `parent of ${REDACTED}`, '[2010-01-01,2016-01-01)', 'until 2015'], [4, BO, `parent of ${REDACTED}`, '[2016-01-01,)', 'since 2016'],
        [5, BO, `parent of ${CARL}`, '[2018-01-01,)', 'since 2018'],
    ]);
    const carl = await erasePerson(s.db, { projectId: ROLES, tags: [CARL], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    assert.deepEqual([carl.rewritten.participants, carl.deleted.participants], [1, 1]);
    assert.deepEqual(await roles(), [
        [3, BO, `parent of ${REDACTED}`, '[2010-01-01,2016-01-01)', 'until 2015'], [4, BO, `parent of ${REDACTED}`, '[2016-01-01,)', 'since 2016'],
        [5, BO, `parent of ${REDACTED}`, '[2018-01-01,)', 'since 2018'],
    ]);
});

test('a commit that holds her document when an erasure starts is waited for: the document locked before any row of it, in one attempt', async () => {
    // The commit locks the document's row, as every stage's first statement does, then its passage, once the erasure waits on it.
    const held = gate();
    const go = gate();
    const commit = s.sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET stage = stage WHERE project_id = ${ORDER_A} AND document_id = ${MEETING}`;
        held.open();
        await go.opened;
        await tx`UPDATE core.passages SET page = page WHERE project_id = ${ORDER_A} AND document_id = ${MEETING} AND ordinal = 1`;
        return 'committed';
    });
    await held.opened;
    const erasure = erasePerson(s.db, { projectId: ORDER_A, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, rewriteClear);
    await waitingOrDone(erasure);
    go.open();
    const [erased, committed] = await Promise.allSettled([erasure, commit]);
    assert.deepEqual([outcome(erased), outcome(committed)], ['fulfilled', 'fulfilled']);
    // Read row by row first, the erasure would hold the passage and wait for the document: a deadlock, or a second attempt.
    assert.equal(erased.status === 'fulfilled' ? erased.value.attempts : 0, 1, 'the documents locked first, in the attempt that erased her');
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(ORDER_A, needle), {}, needle);
});

test('a row of hers written, while an erasure reads, in a document no lock took is caught by the search after the reads: a second attempt locks it first', async () => {
    // A transaction that holds her passage of the first document, which nothing in the protocol does: it only widens the window
    // between the erasure's search for her documents and its read of her rows.
    const held = gate();
    const release = gate();
    const blocker = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.passages WHERE project_id = ${ORDER_B} AND document_id = ${MEETING} AND ordinal = 1 FOR UPDATE`;
        held.open();
        await release.opened;
    });
    await held.opened;
    const erasure = erasePerson(s.db, { projectId: ORDER_B, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, rewriteClear);
    await waitingOrDone(erasure);
    // A write of the other document commits in the window, no stage's transition: a passage naming her in clear, and a record of hers,
    // which the schema refuses at the commit unless the session forges its document's transition (forgedTransition), as here.
    await s.sql.begin(async (tx) => {
        await forgedTransition(tx, ORDER_B, OTHER_MEETING);
        await tx`INSERT INTO core.passages ${tx({ project_id: ORDER_B, space_key: spaceKeyOf(ORDER_B, SPACE), document_id: OTHER_MEETING, version: 1, ordinal: 3, page: 1, is_table: false,
            text: `${AVERY_CLEAR} paid.`, tags: [], erasure_keys: [AVERY_KEY] })}`;
        await recordsWrite(tx, ORDER_B, OTHER_MEETING);
        await tx`INSERT INTO core.memories ${tx({ project_id: ORDER_B, cluster_id: SPACE, memory_id: memoryId('7a'), owner_kind: 'subject',
            owner_id: WRITER, memory_type: 'event', type_version: 1, document_id: OTHER_MEETING, document_version: 1, source_fingerprint: F,
            passage_ordinal: 2, erasure_mark: 0, tags: [BO], erasure_keys: [AVERY_KEY], tier3_ns: recordsNs(ORDER_B, OTHER_MEETING) })}`;
    });
    release.open();
    await blocker;
    const report = await erasure;
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(ORDER_B, needle), {}, needle);
    assert.deepEqual([report.attempts, report.rewritten.passages, report.rewritten.records], [2, 2, 1]);
});

test('a stage that read the mark first, under its row\'s lock, commits first: the erasure\'s move waits for it, then erases what it wrote; a stage the erasure\'s next attempt passes writes nothing', async () => {
    // The blocker holds her passage of the first document, so that the erasure is caught between its reads and its search again.
    const held = gate();
    const release = gate();
    const blocker = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.passages WHERE project_id = ${ORDER_C} AND document_id = ${MEETING} AND ordinal = 1 FOR UPDATE`;
        held.open();
        await release.opened;
    });
    await held.opened;
    const erasure = erasePerson(s.db, { projectId: ORDER_C, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, rewriteClear);
    assert.equal(await waitingOrDone(erasure), 'waiting');
    // A record of hers on the other document commits in the window, no stage's, its transition forged (forgedTransition); then the first
    // stage of that document's version 2, as the protocol writes it, reads the mark FOR SHARE in its first statement: the erasure's first
    // attempt holds it, and the stage waits, the erasure's wait beside it.
    await s.sql.begin(async (tx) => {
        await forgedTransition(tx, ORDER_C, OTHER_MEETING);
        await recordsWrite(tx, ORDER_C, OTHER_MEETING);
        await tx`INSERT INTO core.memories ${tx({ project_id: ORDER_C, cluster_id: SPACE, memory_id: memoryId('8a'), owner_kind: 'subject',
            owner_id: WRITER, memory_type: 'event', type_version: 1, document_id: OTHER_MEETING, document_version: 1, source_fingerprint: F,
            passage_ordinal: 2, erasure_mark: 0, tags: [BO], erasure_keys: [AVERY_KEY], tier3_ns: recordsNs(ORDER_C, OTHER_MEETING) })}`;
    });
    const stageHeld = gate();
    const go = gate();
    const read = await markOf(ORDER_C);
    const stage = s.sql.begin(async (tx) => {
        const moved = await tx`UPDATE core.documents SET received_version = 2, version = 2, stage = 1, erasure_mark = ${[2, 1, read]}, records_mark = NULL,
            coverage = NULL, records_residue = NULL, brief_residue = NULL, brief = NULL, brief_ns = NULL, tags = '{}',
            source_fingerprint = ${sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text: `${AVERY_CLEAR} signed again.` }])}
            WHERE project_id = ${ORDER_C} AND document_id = ${OTHER_MEETING}
              AND ${read}::int8 = (SELECT m.mark FROM core.erasure_marks m WHERE m.project_id = ${ORDER_C} FOR SHARE)
            RETURNING document_id`;
        stageHeld.open();
        await go.opened;
        if (moved.length === 0) return 'the mark it read has moved';
        // The version before goes whole, the record of hers with its passage; the new version names her in clear.
        await tx`DELETE FROM core.passages WHERE project_id = ${ORDER_C} AND document_id = ${OTHER_MEETING}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: ORDER_C, space_key: spaceKeyOf(ORDER_C, SPACE), document_id: OTHER_MEETING, version: 2, ordinal: 1, page: 1, is_table: false,
            text: `${AVERY_CLEAR} signed again.`, tags: [], erasure_keys: [AVERY_KEY] })}`;
        return 'staged';
    });
    assert.equal(await waitingOrDone(stage, 2), 'waiting');
    // The blocker goes: the erasure's first attempt finds the record of a document no lock took, and starts again, letting the mark go;
    // the stage, which waited first, reads it unmoved and holds it; the second attempt's move waits for the stage, which commits; and the
    // erasure then finds what it wrote.
    release.open();
    await blocker;
    await stageHeld.opened;
    // Postgres hands the freed mark to whichever asks for it first, the woken stage or the erasure's next attempt: the stage took it,
    // the erasure's move waits for its commit and erases what it wrote; the erasure took it, the stage reads it moved and writes nothing.
    const order = await waitingOrDone(erasure);
    go.open();
    const [erased, staged] = await Promise.allSettled([erasure, stage]);
    assert.deepEqual([outcome(erased), outcome(staged)], ['fulfilled', 'fulfilled']);
    assert.deepEqual(staged.status === 'fulfilled' ? staged.value : null, order === 'waiting' ? 'staged' : 'the mark it read has moved');
    assert.deepEqual(erased.status === 'fulfilled' ? erased.value.attempts : null, 2);
    if (order === 'waiting') assert.deepEqual(erased.status === 'fulfilled' ? erased.value.rewritten.passages : null, 2);
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(ORDER_C, needle), {}, needle);
});

test('a deadlock Postgres breaks in an erasure is tried again: a transaction that locks a row before its document, the erasure waiting first', async () => {
    // The transaction holds her passage, then asks for its document, which the erasure holds while it waits for the passage: Postgres
    // ends the transaction that waited first, the erasure, which starts again once the other has its document and commits.
    const held = gate();
    const go = gate();
    const crossing = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.passages WHERE project_id = ${ORDER_D} AND document_id = ${MEETING} AND ordinal = 1 FOR UPDATE`;
        held.open();
        await go.opened;
        await tx`UPDATE core.documents SET stage = stage WHERE project_id = ${ORDER_D} AND document_id = ${MEETING}`;
        return 'committed';
    });
    await held.opened;
    const erasure = erasePerson(s.db, { projectId: ORDER_D, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, rewriteClear);
    await waitingOrDone(erasure);
    go.open();
    const [erased, crossed] = await Promise.allSettled([erasure, crossing]);
    assert.deepEqual([outcome(erased), outcome(crossed)], ['fulfilled', 'fulfilled']);
    assert.equal(erased.status === 'fulfilled' ? erased.value.attempts : 0, 2, 'the deadlock broken in the first attempt, the second erasing her');
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(ORDER_D, needle), {}, needle);
});

test('in every attempt a row of hers is locked only after its document -- the attempt that starts again included', async () => {
    // A document D at its third stage naming nobody, and, once the erasure has locked the documents it found, a record of hers written
    // on D by a write that is no stage's transition.
    const A8 = `[PERSON_${'a8'.repeat(8)}]`;
    const D = `doc_${'b'.repeat(32)}`;
    await s.sql.begin(async (q) => {
        await briefWrite(q, LATE, D);
        await q`INSERT INTO core.documents ${q({ project_id: LATE, cluster_id: SPACE, document_id: D, owner_kind: 'subject', owner_id: WRITER,
            source_doc: `pdf_${'d'.repeat(16)}`, ...atThirdStage, brief: q.json({ title: 'TEST anonymous' }), brief_ns: briefNs(D) })}`;
        await q`INSERT INTO core.passages ${q({ project_id: LATE, space_key: spaceKeyOf(LATE, SPACE), document_id: D, version: 1, ordinal: 1, page: 1, is_table: false, text: 'TEST anonymous' })}`;
    });
    let completed = 0;
    let injected = false;
    const seen: Array<{ documentUnlocked: boolean; recordLocked: boolean }> = [];
    /** At every statement's end: is D's row free to lock, and is the record's? Taken NOWAIT by another connection, and let go at once. */
    const look = async () => {
        const free = async (statement: string) => s.sql.begin((tx) => tx.unsafe(statement)).then(() => true, (error: unknown) => {
            if (postgresError(error)?.code !== '55P03') throw error;
            return false;
        });
        const documentUnlocked = await free(`SELECT 1 FROM core.documents WHERE project_id = '${LATE}' AND document_id = '${D}' FOR UPDATE NOWAIT`);
        const recordLocked = !(await free(`SELECT 1 FROM core.memories WHERE project_id = '${LATE}' AND document_id = '${D}' FOR UPDATE NOWAIT`));
        seen.push({ documentUnlocked, recordLocked });
    };
    const afterSelect = async () => {
        completed += 1;
        // After the search and the documents' lock: the late record, committed by a write of its own, its transition forged
        // (forgedTransition), which the net would refuse.
        if (completed === 2 && !injected) {
            injected = true;
            await s.sql.begin(async (tx) => {
                await forgedTransition(tx, LATE, D);
                await recordsWrite(tx, LATE, D);
                await tx`INSERT INTO core.memories ${tx({ project_id: LATE, cluster_id: SPACE, memory_id: 'd'.repeat(32), owner_kind: 'subject',
                    owner_id: WRITER, memory_type: 'event', type_version: 1, document_id: D, document_version: 1, source_fingerprint: F, passage_ordinal: 1,
                    erasure_mark: 0, evidence: `TEST ${A8}`, tags: [A8], tier3_ns: recordsNs(LATE, D) })}`;
            });
        }
        await look();
    };
    // Instrument only the statements' ends: the erasure's SQL and its function are as they are.
    const wrap = (builder: object): object => new Proxy(builder, {
        get(target, p) {
            if (p === 'then') {
                return (resolve: (v: unknown) => void, reject: (e: unknown) => void) => Promise.resolve(target as PromiseLike<unknown>)
                    .then(async (rows) => { await afterSelect(); return rows; }).then(resolve, reject);
            }
            const v = Reflect.get(target, p, target) as unknown;
            if (typeof v !== 'function') return v;
            return (...args: unknown[]) => {
                const r = (v as (...a: unknown[]) => unknown).apply(target, args);
                return r !== null && typeof r === 'object' ? wrap(r) : r;
            };
        },
    });
    const db = new Proxy(s.db, {
        get(target, p) {
            if (p === 'transaction') {
                return (fn: (tx: unknown) => Promise<unknown>) => target.transaction((tx) => fn(new Proxy(tx, {
                    get(t, k) {
                        if (k === 'select') return (fields: object) => wrap(t.select(fields as never));
                        const v = Reflect.get(t, k, t) as unknown;
                        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
                    },
                })));
            }
            const v = Reflect.get(target, p, target) as unknown;
            return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
        },
    });
    const erased = await erasePerson(db as typeof s.db, { projectId: LATE, tags: [A8], erasureKeys: [], pieceKeys: [] }, maskerOf([]));
    assert.ok(injected && seen.length > 0, 'the positive control: the late record was written, and the locks were looked at');
    assert.ok(seen.some((x) => x.documentUnlocked), 'the first attempt read with D unlocked');
    assert.ok(seen.some((x) => x.recordLocked), 'the second attempt locked the record, D locked before it');
    assert.deepEqual(seen.filter((x) => x.documentUnlocked && x.recordLocked), [], 'never a record locked while its document was not');
    assert.deepEqual([erased.attempts, erased.deleted.records], [2, 1]);
});

test('a label at the schema\'s bound, 200 characters, holding her name in clear, is erased, and below it at 190: the rewrite fits the bound', async () => {
    // A period's label holding the short name "Za", which the masker writes [REDACTED], 8 characters longer.
    for (const [project, length] of [[LABEL_200, 200], [LABEL_190, 190]] as const) {
        const q = s.sql;
        const label = `TEST ${'x'.repeat(length - 8)} Za`;
        await s.sql.begin(async (tx) => {
            await briefWrite(tx, project, INVENTED.document);
            await tx`INSERT INTO core.documents ${tx({ project_id: project, cluster_id: SPACE, document_id: INVENTED.document, owner_kind: 'subject', owner_id: WRITER,
                source_doc: `pdf_${'c'.repeat(16)}`, received_version: 1, version: 1, stage: 2, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document', source_fingerprint: INVENTED.fingerprint, erasure_mark: [1, 2, 0],
                brief: tx.json({ title: 'TEST Za' }), brief_ns: briefNs(INVENTED.document), erasure_keys: [INVENTED.key], document_period: '[2020-01-01,2021-01-01)',
                document_period_label: label, brief_residue: BRIEF_RESIDUE })}`;
        });
        assert.equal(label.length, length, 'the positive control: the label at the length the schema admits');
        await erasePerson(s.db, { projectId: project, tags: [], erasureKeys: [INVENTED.key], pieceKeys: [] }, maskerOf(['Za']));
        const [row] = await q`SELECT char_length(document_period_label)::int AS raw, brief::text LIKE '%Za%' OR document_period_label LIKE '%Za%' AS still
            FROM core.documents WHERE project_id = ${project}`;
        assert.deepEqual({ ...row }, { raw: length + 8, still: false }, `a label of ${length}`);
    }
});

test('every bound of a field the erasure rewrites holds for the rewritten value: each kind of field at its bound, her name in clear in it', async () => {
    const q = s.sql;
    const Za = 'Za';
    /** `n` characters, her short name last. */
    const upTo = (n: number) => `${'x'.repeat(n - 3)} ${Za}`;
    const persons = Array.from({ length: 15 }, (_, i) => `[PERSON_${(10 + i).toString(16).repeat(16).slice(0, 16)}]`);
    const value = `[AMOUNT_${'f7'.repeat(8)}_1]`;
    // A line of 200 cells, the most a line holds, one of them her name: the count is kept, the cell rewritten.
    const cells = [Za, ...Array.from({ length: 198 }, (_, i) => String(i)), BO];
    // A record she shares with Bo: its evidence and its period's label at their bounds, and its unit key, her name in clear in it; a value
    // of 16 subjects, she among them; Bo's role and its label at theirs.
    const key = ['event', [], { name: `${'x'.repeat(2042 - 3)} ${Za}` }];
    // The document's rows in one transaction, its row first, as its stages write them.
    await s.sql.begin(async (tx) => {
        await briefWrite(tx, BOUNDS, MEETING);
        await tx`INSERT INTO core.documents ${tx({ project_id: BOUNDS, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
            source_doc: `pdf_${'3'.repeat(16)}`, ...atThirdStage, brief: tx.json({ title: 'TEST bounds' }), brief_ns: briefNs(MEETING), tags: [BO] })}`;
        await tx`INSERT INTO core.passages ${tx([
            { project_id: BOUNDS, space_key: spaceKeyOf(BOUNDS, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false, text: upTo(20000), tags: [BO], erasure_keys: [INVENTED.key] },
            { project_id: BOUNDS, space_key: spaceKeyOf(BOUNDS, SPACE), document_id: MEETING, version: 1, ordinal: 2, page: 1, is_table: true, text: cells.join(CELL_SEPARATOR), tags: [BO], erasure_keys: [INVENTED.key] },
        ])}`;
        await tx`INSERT INTO core.table_lines ${tx({ project_id: BOUNDS, document_id: MEETING, table_no: 1, line_no: 1, page: 1, ordinal: 2, cells })}`;
        await recordsWrite(tx, BOUNDS, MEETING);
        await tx`INSERT INTO core.memories ${tx({ project_id: BOUNDS, cluster_id: SPACE, memory_id: memoryId('9b'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: 'event', type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0,
            evidence: upTo(2000), event_period: '[2021-06-01,2021-06-01]', event_period_label: upTo(200), unit_key: tx.json(key),
            value_subjects: tx.json({ [value]: [INVENTED.key, ...persons] }), tags: [BO, ...persons], erasure_keys: [INVENTED.key], tier3_ns: recordsNs(BOUNDS, MEETING) })}`;
        await tx`INSERT INTO core.record_participants ${tx({ project_id: BOUNDS, cluster_id: SPACE, memory_id: memoryId('9b'), ordinal: 1, participant: BO,
            role: upTo(200), role_period: '[2019-01-01,)', role_period_label: upTo(200) })}`;
    });
    const report = await erasePerson(s.db, { projectId: BOUNDS, tags: [], erasureKeys: [INVENTED.key], pieceKeys: [] }, maskerOf([Za]));
    assert.deepEqual([report.rewritten.passages, report.rewritten.tableLines, report.rewritten.records, report.rewritten.participants], [2, 1, 1, 1]);
    const [passage] = await q`SELECT char_length(text)::int AS n FROM core.passages WHERE project_id = ${BOUNDS} AND ordinal = 1`;
    const [line] = await q`SELECT cardinality(cells)::int AS cells, cells[1] AS first FROM core.table_lines WHERE project_id = ${BOUNDS}`;
    // The unit key, which held her name in a field's value: gone, whatever its measure.
    const [record] = await q`SELECT char_length(evidence)::int AS evidence, char_length(event_period_label)::int AS label, unit_key IS NULL AS keyless,
        jsonb_array_length(value_subjects -> ${value})::int AS subjects FROM core.memories WHERE project_id = ${BOUNDS}`;
    const [role] = await q`SELECT char_length(role)::int AS role, char_length(role_period_label)::int AS role_label FROM core.record_participants
        WHERE project_id = ${BOUNDS}`;
    // Each past its raw bound by the placeholder's 8, within it by the erasure's measure; the line's cells still 200; the value's subjects
    // the 15 others.
    assert.deepEqual({ passage: passage!.n, ...line, ...record, ...role }, {
        passage: 20008, cells: 200, first: REDACTED, evidence: 2008, label: 208, keyless: true, subjects: 15, role: 208, role_label: 208,
    });
    assert.equal(await named(BOUNDS, Za), 0);
});

// @lesson -- red with a record's subjects told by their tags' text alone (storeErasure.ts, isSubject, subjectsAsPlaces): a record she shared with a
// company that a card's line had first shown as a place went whole, the company's part with it.
test('@lesson a record that writes a company or a person as a place stays where the registry holds them so, in its tags or as a participant alone; one whose place is a place\'s, or nobody\'s, goes', async () => {
    const placed = (c: string) => `[LOCATION_${c.repeat(8)}]`;
    const [company, person, inPart, place, elsewhere, unnamed] = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map(placed) as [string, string, string, string, string, string];
    const held = (project: string, tag: string, type: string, partsOnly = false) => s.sql`INSERT INTO core.entity_identity ${s.sql({
        project_id: project, entity_id: tag.slice(-17, -1), entity_class: 'name', entity_type: type, commitment: tag.slice(-17, -1).repeat(4), parts_only: partsOnly })}`;
    await held(PLACED, AVERY, 'PERSON');
    await held(PLACED, company, 'ORGANIZATION');
    await held(PLACED, unnamed, 'ORGANIZATION');
    await held(PLACED, person, 'PERSON');
    await held(PLACED, inPart, 'ORGANIZATION', true);
    await held(PLACED, place, 'LOCATION');
    await held(PLACED, ORG, 'LOCATION');
    await held(OTHER, elsewhere, 'ORGANIZATION');
    const avery = placed('a1');
    // Each record's other name, as its tags write it, and whether it is a participant of it.
    const records = {
        company: { tags: [company], roles: [company] }, person: { tags: [person], roles: [] }, inPart: { tags: [inPart], roles: [inPart] },
        participant: { tags: [], roles: [unnamed] }, organization: { tags: [ORG], roles: [ORG] },
        place: { tags: [place], roles: [place] }, elsewhere: { tags: [elsewhere], roles: [elsewhere] }, herself: { tags: [avery], roles: [avery] },
    };
    const ids = Object.fromEntries(Object.keys(records).map((name, i) => [name, memoryId(`c${i}`)]));
    const evidence = (who: string, tags: readonly string[]) => `${[who, ...tags].join(' and ')} confirmed the fit-out for stand B.`;
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.documents ${tx({ project_id: PLACED, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
            source_doc: `pdf_${'3'.repeat(16)}`, ...atThirdStage })}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: PLACED, space_key: spaceKeyOf(PLACED, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${AVERY} confirmed it.`, tags: [AVERY] })}`;
        await recordsWrite(tx, PLACED, MEETING);
        for (const [name, r] of Object.entries(records)) {
            await tx`INSERT INTO core.memories ${tx({ project_id: PLACED, cluster_id: SPACE, memory_id: ids[name], owner_kind: 'subject', owner_id: WRITER,
                memory_type: 'event', type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0,
                evidence: evidence(AVERY, r.tags), tags: [AVERY, ...r.tags], tier3_ns: recordsNs(PLACED, MEETING) })}`;
            for (const [i, participant] of [AVERY, ...r.roles].entries()) {
                await tx`INSERT INTO core.record_participants ${tx({ project_id: PLACED, cluster_id: SPACE, memory_id: ids[name], ordinal: i + 1, participant, role: 'party' })}`;
            }
        }
    });
    const report = await erasePerson(s.db, { projectId: PLACED, tags: tagsOfIdentity('PERSON', HER_ID), erasureKeys: [], pieceKeys: [] }, rewriteClear);
    const left = await s.sql<{ memory_id: string; evidence: string; tags: string[]; participants: string[] }[]>`SELECT memory_id, evidence, tags, ARRAY(
        SELECT p.participant FROM core.record_participants p WHERE p.project_id = m.project_id AND p.memory_id = m.memory_id) AS participants
        FROM core.memories m WHERE project_id = ${PLACED} ORDER BY memory_id`;
    assert.deepEqual(left.map((r) => [r.memory_id, r.evidence, r.tags, r.participants]),
        (['company', 'person', 'inPart', 'participant', 'organization'] as const).map((name) => [ids[name], evidence(REDACTED, records[name].tags), records[name].tags, records[name].roles]));
    assert.deepEqual([report.deleted.records, report.rewritten.records], [3, 5]);
    for (const tag of [AVERY, avery]) assert.equal(await named(PLACED, tag), 0, tag);
});

test('a record that keeps another subject, a person or an organization, stays, her written [REDACTED]; one whose other names are a place or an e-mail address goes', async () => {
    const q = s.sql;
    const EMAIL = `[EMAIL_${'e8'.repeat(8)}]`;
    const records = {
        organization: { tags: [AVERY, ORG], evidence: `${ORG} hired ${AVERY}`, others: [[ORG, 'employer']] },
        person: { tags: [AVERY, BO], evidence: `${BO} met ${AVERY}`, others: [[BO, 'host']] },
        alone: { tags: [AVERY], evidence: `${AVERY} was born`, others: [] },
        place: { tags: [AVERY, PLACE], evidence: `${AVERY} lives in ${PLACE}`, others: [[PLACE, 'home']] },
        email: { tags: [AVERY, EMAIL], evidence: `${AVERY} writes from ${EMAIL}`, others: [[EMAIL, 'address']] },
    } as const;
    const ids = Object.fromEntries(Object.keys(records).map((name, i) => [name, memoryId(`c${i}`)]));
    // The document's rows in one transaction, its row first, as its stages write them.
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.documents ${tx({ project_id: SUBJECTS, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
            source_doc: `pdf_${'3'.repeat(16)}`, ...atThirdStage })}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: SUBJECTS, space_key: spaceKeyOf(SUBJECTS, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${ORG} hired ${AVERY}.`, tags: [AVERY, ORG] })}`;
        await recordsWrite(tx, SUBJECTS, MEETING);
        for (const [name, r] of Object.entries(records)) {
            await tx`INSERT INTO core.memories ${tx({ project_id: SUBJECTS, cluster_id: SPACE, memory_id: ids[name], owner_kind: 'subject', owner_id: WRITER,
                memory_type: 'event', type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0,
                evidence: r.evidence, tags: [...r.tags], tier3_ns: recordsNs(SUBJECTS, MEETING) })}`;
            for (const [i, [participant, role]] of [[AVERY, 'subject'], ...r.others].entries()) {
                await tx`INSERT INTO core.record_participants ${tx({ project_id: SUBJECTS, cluster_id: SPACE, memory_id: ids[name], ordinal: i + 1, participant, role })}`;
            }
        }
    });
    const report = await erasePerson(s.db, { projectId: SUBJECTS, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    const left = await q<{ memory_id: string; evidence: string }[]>`SELECT memory_id, evidence FROM core.memories WHERE project_id = ${SUBJECTS} ORDER BY memory_id`;
    assert.deepEqual(left.map((r) => [r.memory_id, r.evidence]), [
        [ids.organization, `${ORG} hired ${REDACTED}`], [ids.person, `${BO} met ${REDACTED}`],
    ]);
    // What they lose is counted: the place's row and the address's, which went with the records of which she was the only subject.
    assert.deepEqual([report.deleted.records, report.rewritten.records, report.lostWithRecords.participants], [3, 2, 2]);
    assert.equal(await named(SUBJECTS, AVERY), 0);
});

test('the catalog\'s text: a type whose name, description and field hold her name in clear is rewritten, the names renamed, its records following, hers and Bo\'s', async () => {
    const q = s.sql;
    // Her name as the masker knows it in clear, and as a name of the catalog writes it.
    const masker = maskerOf([AVERY_CLEAR, 'avery_quill']);
    const estate = 'avery_quill_estate';
    const fields = [
        { name: 'avery_quill_share', type: 'string', description: `What ${AVERY_CLEAR} holds of it.`, required: false },
        { name: 'holder', type: 'entity', description: 'Who holds it.', required: false },
    ];
    /** A type's members of occurrences that stand alone, `reference` their own number. */
    const alone = (reference: string | null = null) => ({ unit_key: q.json([]), subject: q.json([]), succession: 'each', reference });
    // A type a name of hers renamed before, which the new name must not take; two versions of hers; and the base vocabulary, untouched.
    await q`INSERT INTO core.record_types ${q({ project_id: CATALOG, type_name: 'redacted_1', version: 1, origin: 'auto', ...CREATED, description: 'A type renamed before.',
        fields: q.json([{ name: 'holder', type: 'entity', description: 'Who.', required: false }]), ...alone(), personal_values: q.json([]), period: null })}`;
    // Her field in the estate's key and its subject, which follow its rename.
    for (const version of [1, 2]) {
        await q`INSERT INTO core.record_types ${q({ project_id: CATALOG, type_name: estate, version, origin: 'auto', ...CREATED, description: `The estate ${AVERY_CLEAR} left, version ${version}.`,
            fields: q.json(fields), unit_key: q.json(['avery_quill_share', 'holder']), subject: q.json([['avery_quill_share', 'holder']]), succession: 'state',
            personal_values: q.json([{ field: 'avery_quill_share', person: 'holder' }]), period: null })}`;
    }
    // A type whose field named after her is in both its versions, the second already holding a field redacted_1: one new name for
    // her field in both, free in both. And a type whose description opens a bracket her name closes once written [REDACTED]: no tag,
    // as record_types_no_tag_or_key_chk reads it, the placeholder counted as none.
    const terms = { name: 'avery_quill_terms', type: 'identifier', description: 'Its terms.', required: false };
    const holder = { name: 'holder', type: 'entity', description: 'Who holds it.', required: false };
    // The loan note's reference is her field, which follows its rename.
    for (const [version, versionFields] of [[1, [holder, terms]], [2, [{ name: 'redacted_1', type: 'string', description: 'A field renamed before.', required: false }, holder, terms]]] as const) {
        await q`INSERT INTO core.record_types ${q({ project_id: CATALOG, type_name: 'loan_note', version, origin: 'auto', ...CREATED, description: 'A loan note.',
            fields: q.json(versionFields), ...alone('avery_quill_terms'), personal_values: q.json([]), period: null })}`;
    }
    await q`INSERT INTO core.record_types ${q({ project_id: CATALOG, type_name: 'bracket_note', version: 1, origin: 'auto', ...CREATED, description: `TEST [X_ ${AVERY_CLEAR}`,
        fields: q.json([holder]), ...alone(), personal_values: q.json([]), period: null })}`;
    // A type whose field named after her is its second version's alone, its default holding her name in clear.
    const clause = { name: 'avery_quill_clause', type: 'string', description: 'Its clause.', required: false, default: `TEST ${AVERY_CLEAR} clause` };
    for (const [version, versionFields] of [[1, [holder]], [2, [holder, clause]]] as const) {
        await q`INSERT INTO core.record_types ${q({ project_id: CATALOG, type_name: 'pledge', version, origin: 'auto', ...CREATED, description: 'TEST a pledge.',
            fields: q.json(versionFields), ...alone(), personal_values: q.json([]), period: null })}`;
    }
    // The document's rows in one transaction, its row first, as its stages write them.
    await s.sql.begin(async (q) => {
        // A record of the type, of Bo's alone, in a document of its own: it names no handle of hers, and follows the type's names.
        await q`INSERT INTO core.documents ${q({ project_id: CATALOG, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER,
            source_doc: `pdf_${'3'.repeat(16)}`, ...atThirdStage })}`;
        await q`INSERT INTO core.passages ${q({ project_id: CATALOG, space_key: spaceKeyOf(CATALOG, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false, text: `${BO} holds it.`, tags: [BO] })}`;
        await recordsWrite(q, CATALOG, MEETING);
        const write = recordsNs(CATALOG, MEETING);
        await q`INSERT INTO core.memories ${q({ project_id: CATALOG, cluster_id: SPACE, memory_id: memoryId('ae'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: estate, type_version: 2, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0,
            tags: [BO], unit_key: q.json([estate, [BO], { avery_quill_share: 'a half', holder: BO }]), tier3_ns: write })}`;
        // A record of the type she shares with Bo, by her name in clear: it stays, rewritten, its unit key's field named after her renamed with
        // the type's field -- the masker reads its values, never its fields' names, which no rewrite may leave out of their form.
        await q`INSERT INTO core.memories ${q({ project_id: CATALOG, cluster_id: SPACE, memory_id: memoryId('af'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: estate, type_version: 2, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0,
            tags: [BO], erasure_keys: [AVERY_KEY], evidence: `${AVERY_CLEAR} left a half to ${BO}.`,
            unit_key: q.json([estate, [BO], { avery_quill_share: 'a half', holder: BO }]), tier3_ns: write })}`;
        // Records keyed otherwise than their version: one of the estate's first version with a field named after her that no version has,
        // and one of the pledge's first version with the field of its second; each takes the type's name for the field, one name a field
        // across the type's versions and records. And Bo's record of the loan note, whose field alone is renamed: it has no fields, and keeps
        // its type.
        const ofHers = (id: string, memoryType: string, typeVersion: number, evidence: string, unit: [string, string[], Record<string, string>]) => q`INSERT INTO core.memories ${q({
            project_id: CATALOG, cluster_id: SPACE, memory_id: memoryId(id), owner_kind: 'subject', owner_id: WRITER, memory_type: memoryType, type_version: typeVersion,
            document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0, tags: [BO], erasure_keys: [AVERY_KEY], evidence,
            unit_key: q.json(unit), tier3_ns: write })}`;
        await ofHers('a0', estate, 1, `${AVERY_CLEAR} named a reference.`, [estate, [BO], { avery_quill_share: 'a third', holder: BO, avery_quill_ref: 'TEST-REF-1' }]);
        await ofHers('a2', 'pledge', 1, `${AVERY_CLEAR} pledged.`, ['pledge', [BO], { holder: BO, avery_quill_clause: 'TEST clause' }]);
        await q`INSERT INTO core.memories ${q({ project_id: CATALOG, cluster_id: SPACE, memory_id: memoryId('a3'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: 'loan_note', type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0,
            tags: [BO], tier3_ns: write })}`;
        // The columns a record of a document writes: Bo's record of the estate's second version, its fields keyed by the type's field
        // named after her, with a vector made of them; and Bo's record of the loan note's first version, in a document of its own written as a
        // stage writes it, its fields keyed by the loan note's field named after her, with a vector. Each one's fields follow the rename, its
        // vector cleared with its stamp, its type renamed or not.
        await q`UPDATE core.memories SET extracted_fields = ${q.json({ avery_quill_share: 'a half', holder: BO })}, asserts = 'ends', mark_fields = ${q.json({ avery_quill_share: null })}
                WHERE project_id = ${CATALOG} AND memory_id = ${memoryId('ae')}`;
        await q`INSERT INTO core.record_vectors ${q({ space_key: spaceKeyOf(CATALOG, SPACE), project_id: CATALOG, cluster_id: SPACE, memory_id: memoryId('ae'),
            embedding_model: STAMP, embedding: vector })}`;
    });
    await stagedDocument(CATALOG, OTHER_MEETING, async (tx, mark) => {
        await tx`INSERT INTO core.passages ${tx({ project_id: CATALOG, space_key: spaceKeyOf(CATALOG, SPACE), document_id: OTHER_MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${BO} holds the note.`, tags: [BO] })}`;
        await recordsWrite(tx, CATALOG, OTHER_MEETING);
        await tx`INSERT INTO core.memories ${tx({ project_id: CATALOG, cluster_id: SPACE, memory_id: memoryId('a4'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: 'loan_note', type_version: 1, document_id: OTHER_MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: mark,
            tags: [BO], content: `${BO} holds the note.`, extracted_fields: tx.json({ avery_quill_terms: 'TEST terms', holder: BO }), entity_anchors: [BO],
            tier3_ns: recordsNs(CATALOG, OTHER_MEETING) })}`;
        await tx`INSERT INTO core.record_vectors ${tx({ space_key: spaceKeyOf(CATALOG, SPACE), project_id: CATALOG, cluster_id: SPACE, memory_id: memoryId('a4'),
            embedding_model: STAMP, embedding: vector })}`;
    });
    assert.ok(await named(CATALOG, 'avery_quill') > 0 && await named(CATALOG, AVERY_CLEAR) > 0, 'the positive control: the catalog holds her');
    // Each document's change row as its stages left it: her erasure's rewrite moves the row of the document whose records it rewrote, and
    // the type's rename, which keeps every type's id, no other (documentChanges.ts). @lesson -- red with the documents the erasure locked for
    // a name renamed alone written `erased` (storeErasure.ts, changesErased).
    const changed = async () => (await q<{ document_id: string; change: string; changes: number; type_ids: string[] }[]>`SELECT document_id, change, changes, type_ids
        FROM core.document_changes WHERE project_id = ${CATALOG} ORDER BY document_id`).map((c) => [c.document_id, c.change, c.changes, c.type_ids]);
    // Each record's type by its id, as its stage 3 writes it.
    await q`UPDATE core.memories m SET type_id = r.type_id FROM core.record_types r WHERE m.project_id = ${CATALOG} AND r.project_id = m.project_id
        AND r.type_name = m.memory_type AND r.version = m.type_version`;
    await q`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, version, stage, change, changes, source, speaker, version_at,
            type_ids, type_ids_ever)
        SELECT d.project_id, d.cluster_id, d.document_id, d.owner_kind, d.owner_id, d.version, d.stage, 'stage', 3, d.source, d.speaker, d.version_at, t.ids, t.ids
        FROM core.documents d CROSS JOIN LATERAL (SELECT ARRAY(SELECT DISTINCT m.type_id FROM core.memories m WHERE m.project_id = d.project_id
            AND m.document_id = d.document_id ORDER BY 1) AS ids) t WHERE d.project_id = ${CATALOG} AND d.document_id IN (${MEETING}, ${OTHER_MEETING})`;
    const typed = (await changed()).map((row) => row[3]);
    assert.ok(typed.every((ids) => (ids as string[]).length > 0), 'the control: each row its records\' types');
    const beforeCatalog = await snapshot(CATALOG);
    const idsOf = async (typeName: string) => (await q<{ version: number; type_id: string }[]>`SELECT version, type_id FROM core.record_types
        WHERE project_id = ${CATALOG} AND type_name = ${typeName} ORDER BY version`).map((t) => [t.version, t.type_id]);
    const estateIds = await idsOf(estate);
    const report = await erasePerson(s.db, { projectId: CATALOG, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker);
    assert.deepEqual(await idsOf('redacted_2'), estateIds, 'the type renamed keeps its id, in every version');
    assert.deepEqual(classesHeld(beforeCatalog, await snapshot(CATALOG), report).wrong, [], 'each class held to what the erasure did, a type renamed');
    assert.deepEqual([report.rewritten.types, report.renamed, report.rewritten.records, report.deleted.records], [6, { types: ['redacted_2'], fields: 5 }, 3, 0]);
    assert.equal(report.attempts, 1, 'Bo\'s document, whose records follow a name renamed, locked in the first attempt by the catalog as read ahead');
    assert.deepEqual(await changed(), [[MEETING, 'erased', 4, typed[0]], [OTHER_MEETING, 'stage', 3, typed[1]]],
        'her document\'s row moved, its types\' ids kept; Bo\'s, its records\' type renamed alone, as it was');
    assert.deepEqual(report.redacted, { tags: [], erasureKeys: [AVERY_KEY] }, 'the report names the key whose name the catalog held');
    for (const needle of [AVERY_CLEAR, 'avery_quill']) assert.deepEqual(await holding(CATALOG, needle), {}, needle);
    const loans = await q<{ version: number; fields: Array<{ name: string }>; reference: string }[]>`SELECT version, fields, reference FROM core.record_types
        WHERE project_id = ${CATALOG} AND type_name = 'loan_note' ORDER BY version`;
    assert.deepEqual(loans.map((t) => [t.version, t.fields.map((f) => f.name), t.reference]), [[1, ['holder', 'redacted_2'], 'redacted_2'],
        [2, ['redacted_1', 'holder', 'redacted_2'], 'redacted_2']], 'her field is one name across the type\'s versions, its reference renamed with it');
    const [pledge] = await q<{ fields: unknown }[]>`SELECT fields FROM core.record_types WHERE project_id = ${CATALOG} AND type_name = 'pledge' AND version = 2`;
    assert.deepEqual(pledge!.fields, [holder, { ...clause, name: 'redacted_1', default: `TEST ${REDACTED} clause` }], 'a default\'s text rewritten as a description is');
    const [bracket] = await q`SELECT description FROM core.record_types WHERE project_id = ${CATALOG} AND type_name = 'bracket_note'`;
    assert.equal(bracket!.description, `TEST [X_ ${REDACTED}`);
    const types = await q`SELECT type_name, version, description, fields, unit_key, personal_values, subject FROM core.record_types
        WHERE project_id = ${CATALOG} AND type_name LIKE 'redacted%' ORDER BY type_name, version`;
    assert.deepEqual(types.map((t) => ({ ...t })), [
        { type_name: 'redacted_1', version: 1, description: 'A type renamed before.', fields: [{ name: 'holder', type: 'entity', description: 'Who.', required: false }],
          unit_key: [], personal_values: [], subject: [] },
        ...[1, 2].map((version) => ({
            type_name: 'redacted_2', version, description: `The estate ${REDACTED} left, version ${version}.`,
            fields: [{ name: 'redacted_1', type: 'string', description: `What ${REDACTED} holds of it.`, required: false }, { name: 'holder', type: 'entity', description: 'Who holds it.', required: false }],
            unit_key: ['redacted_1', 'holder'], personal_values: [{ field: 'redacted_1', person: 'holder' }], subject: [['redacted_1', 'holder']],
        })),
    ]);
    const records = await q`SELECT memory_id, memory_type, type_version, unit_key, evidence, erasure_keys
        FROM core.memories WHERE project_id = ${CATALOG} ORDER BY memory_id`;
    assert.deepEqual(records.map((r) => ({ ...r })), [
        { memory_id: memoryId('a0'), memory_type: 'redacted_2', type_version: 1, unit_key: ['redacted_2', [BO], { redacted_1: 'a third', holder: BO, redacted_2: 'TEST-REF-1' }],
          evidence: `${REDACTED} named a reference.`, erasure_keys: [] },
        { memory_id: memoryId('a2'), memory_type: 'pledge', type_version: 1, unit_key: ['pledge', [BO], { holder: BO, redacted_1: 'TEST clause' }],
          evidence: `${REDACTED} pledged.`, erasure_keys: [] },
        { memory_id: memoryId('a3'), memory_type: 'loan_note', type_version: 1, unit_key: null, evidence: null, erasure_keys: [] },
        { memory_id: memoryId('a4'), memory_type: 'loan_note', type_version: 1, unit_key: null, evidence: null, erasure_keys: [] },
        { memory_id: memoryId('ae'), memory_type: 'redacted_2', type_version: 2, unit_key: ['redacted_2', [BO], { redacted_1: 'a half', holder: BO }],
          evidence: null, erasure_keys: [] },
        { memory_id: memoryId('af'), memory_type: 'redacted_2', type_version: 2, unit_key: ['redacted_2', [BO], { redacted_1: 'a half', holder: BO }],
          evidence: `${REDACTED} left a half to ${BO}.`, erasure_keys: [] },
    ]);
    // The fields that held a name renamed follow it, as the unit keys do, one name a field, and so do those a mark names; their vectors and stamps gone.
    const followed = await q<{ memory_id: string; extracted_fields: unknown; mark_fields: unknown; cleared: boolean; embedding_model: string | null }[]>`SELECT m.memory_id,
        m.extracted_fields, m.mark_fields, v.embedding IS NULL AS cleared, v.embedding_model FROM core.memories m JOIN core.record_vectors v USING (project_id, cluster_id, memory_id)
        WHERE m.project_id = ${CATALOG} AND m.memory_id IN (${memoryId('a4')}, ${memoryId('ae')}) ORDER BY m.memory_id`;
    assert.deepEqual(followed.map((r) => ({ ...r })), [
        { memory_id: memoryId('a4'), extracted_fields: { redacted_2: 'TEST terms', holder: BO }, mark_fields: null, cleared: true, embedding_model: null },
        { memory_id: memoryId('ae'), extracted_fields: { redacted_1: 'a half', holder: BO }, mark_fields: { redacted_1: null }, cleared: true, embedding_model: null },
    ]);
    // The base vocabulary's types, which held nothing of hers, are as they were.
    const base = await q`SELECT count(*)::int AS n FROM core.record_types WHERE project_id = ${CATALOG} AND type_name = ANY(${BASE_VOCABULARY.map((t) => t.typeName)})`;
    assert.equal(base[0]!.n, BASE_VOCABULARY.length);
    // A project where a type's name alone holds her: the report names her key, which the masker wrote [REDACTED] there.
    await q`INSERT INTO core.record_types ${q({ project_id: CATALOG_ONLY, type_name: 'avery_quill_minutes', version: 1, origin: 'auto', ...CREATED,
        description: 'TEST minutes.', fields: q.json([holder]), ...alone(), personal_values: q.json([]), period: null })}`;
    const only = await erasePerson(s.db, { projectId: CATALOG_ONLY, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker);
    assert.deepEqual([only.rewritten.types, only.renamed, only.redacted], [1, { types: ['redacted_1'], fields: 0 }, { tags: [], erasureKeys: [AVERY_KEY] }]);
});

// @lesson -- red with a type's standard left out of the texts its erasure reads (storeErasure.ts, typeTexts, catalogAfter): a name of hers it held
// stood in the catalog, which every member's list reads, past her erasure.
test('@lesson a type whose standard alone holds her name: the erasure reads it with the type\'s texts and drops the alignment, its column holding a schema.org name alone', async () => {
    const q = s.sql;
    await q`INSERT INTO core.record_types ${q({ project_id: CATALOG_ONLY, type_name: 'berth_note', version: 1, origin: 'auto', ...CREATED, standard: 'schema.org/AveryQuill',
        description: 'TEST a note on a berth.', fields: q.json([{ name: 'holder', type: 'entity', description: 'Who holds it.', required: false }]), unit_key: q.json([]),
        subject: q.json([]), succession: 'each', personal_values: q.json([]), period: null })}`;
    const done = await erasePerson(s.db, { projectId: CATALOG_ONLY, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, maskerOf(['AveryQuill']));
    const [row] = await q<Array<{ type_name: string; standard: string | null }>>`SELECT type_name, standard FROM core.record_types WHERE project_id = ${CATALOG_ONLY}
        AND type_name = 'berth_note'`;
    assert.deepEqual([row, done.rewritten.types >= 1], [{ type_name: 'berth_note', standard: null }, true], 'its alignment gone, its name kept');
});

// @lesson -- red with the unit of a type renamed in a statement of its own (storeErasure.ts, the versions' rename): the rename of a name its
// unit's key holds is refused, and no erasure of her can pass; red with every entry of the masker's answer kept, its new name's, which the
// catalog holds as redacted_<n>, among them; red with the units of what it rewrites left as they were.
test('@lesson a type\'s version whose text the erasure rewrites keeps its unit, under its name after, with what it counted that the stored texts still show', async () => {
    const q = s.sql;
    const masker = maskerOf([AVERY_CLEAR, 'avery_quill'], [], undefined, [...HER_PHRASES, ...BO_PHRASES, 'ledger', 'holder', 'note']);
    await q`INSERT INTO core.record_types ${q({ project_id: CATALOG_UNITS, type_name: 'avery_quill_ledger', version: 1, origin: 'auto', ...CREATED, description: `What ${AVERY_CLEAR} kept with the minutes.`,
        fields: q.json([{ name: 'holder', type: 'entity', description: 'Who holds it.', required: false }]), unit_key: q.json([]), subject: q.json([]), succession: 'each',
        personal_values: q.json([]), period: null })}`;
    await q`INSERT INTO core.vocabulary_units ${q({ project_id: CATALOG_UNITS, type_name: 'avery_quill_ledger', type_version: 1, entries: [...HER_ENTRIES, ...['minutes', 'ledger', 'holder'].map(entry)], ids: [] })}`;
    // A type whose description alone holds her name: rewritten, not renamed, its unit rewritten all the same.
    await q`INSERT INTO core.record_types ${q({ project_id: CATALOG_UNITS, type_name: 'ledger_note', version: 1, origin: 'auto', ...CREATED, description: `A note ${AVERY_CLEAR} wrote.`,
        fields: q.json([{ name: 'holder', type: 'entity', description: 'Who holds it.', required: false }]), unit_key: q.json([]), subject: q.json([]), succession: 'each',
        personal_values: q.json([]), period: null })}`;
    await q`INSERT INTO core.vocabulary_units ${q({ project_id: CATALOG_UNITS, type_name: 'ledger_note', type_version: 1, entries: [...HER_ENTRIES, entry('ledger')], uncounted: [entry('note')], ids: [] })}`;
    await q`INSERT INTO core.vocabulary_units ${q({ project_id: CATALOG_UNITS, type_name: 'event', type_version: 1, entries: BO_ENTRIES, ids: [] })}`;
    assert.deepEqual(await holding(CATALOG_UNITS, HER_ENTRIES[0]!), { vocabulary_units: 2, vocabulary_counts: 1 }, 'the positive control');
    const report = await erasePerson(s.db, { projectId: CATALOG_UNITS, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker)
        .catch((error: unknown) => assert.fail(`her erasure refused: ${postgresError(error)?.constraint}`));
    assert.deepEqual([report.rewritten.types, report.renamed.types], [2, ['redacted_1']]);
    for (const needle of [AVERY_CLEAR, 'avery_quill', ...HER_ENTRIES]) assert.deepEqual(await holding(CATALOG_UNITS, needle), {}, needle);
    const left = await q<{ type_name: string; entries: string[]; uncounted: string[] }[]>`SELECT type_name, entries, uncounted FROM core.vocabulary_units
        WHERE project_id = ${CATALOG_UNITS} ORDER BY type_name`;
    const of = (...phrases: string[]) => phrases.map(entry).sort();
    assert.deepEqual(left.map((u) => [u.type_name, [...u.entries].sort(), [...u.uncounted].sort()]), [
        ['event', [...BO_ENTRIES].sort(), []],
        // Its name still shows a word it counted; the word it kept apart stays apart, with one its unit never held.
        ['ledger_note', of('ledger'), of('note', 'holder')],
        // The word its name before alone showed is gone: no stored text shows it.
        ['redacted_1', of('minutes', 'holder'), []],
    ], 'each unit under its name, the base type\'s, which held nothing of hers, as it was');
});

test('a value of hers in another participant\'s role goes with her, and one nobody owned there too; each named', async () => {
    const LOAN = `[AMOUNT_${'f6'.repeat(8)}_1]`;
    const REPAID = `[DOB_${'f6'.repeat(8)}_2]`;
    const q = s.sql;
    // The document's rows in one transaction, its row first, as its stages write them.
    await s.sql.begin(async (q) => {
        await briefWrite(q, ROLE_VALUES, MEETING);
        await q`INSERT INTO core.documents ${q({
            project_id: ROLE_VALUES, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${'6'.repeat(16)}`,
            ...atThirdStage, brief: q.json({ title: 'A loan' }), brief_ns: briefNs(MEETING), tags: [AVERY, BO],
        })}`;
        await q`INSERT INTO core.passages ${q({ project_id: ROLE_VALUES, space_key: spaceKeyOf(ROLE_VALUES, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${AVERY} borrowed ${LOAN}; ${BO} guaranteed it.`, tags: [AVERY, BO], value_subjects: q.json({ [LOAN]: [AVERY] }) })}`;
        await recordsWrite(q, ROLE_VALUES, MEETING);
        await q`INSERT INTO core.memories ${q({
            project_id: ROLE_VALUES, cluster_id: SPACE, memory_id: memoryId('9a'), owner_kind: 'subject', owner_id: WRITER, memory_type: 'event',
            type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0, evidence: `${AVERY} borrowed ${LOAN}`,
            tags: [AVERY, BO], value_subjects: q.json({ [LOAN]: [AVERY] }), tier3_ns: recordsNs(ROLE_VALUES, MEETING),
        })}`;
        for (const row of [
            { ordinal: 1, participant: AVERY, role: 'borrower', role_period: null, role_period_label: null },
            { ordinal: 2, participant: BO, role: `guarantor of ${LOAN} for ${AVERY}`, role_period: '[2021-01-01,2021-12-31]', role_period_label: `until ${REPAID} was repaid` },
        ]) await q`INSERT INTO core.record_participants ${q({ project_id: ROLE_VALUES, cluster_id: SPACE, memory_id: memoryId('9a'), ...row })}`;
    });
    const report = await erasePerson(s.db, { projectId: ROLE_VALUES, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    const [bo] = await q<{ role: string; role_period_label: string }[]>`SELECT role, role_period_label FROM core.record_participants
        WHERE project_id = ${ROLE_VALUES} AND participant = ${BO}`;
    assert.deepEqual({ ...bo }, { role: `guarantor of ${REDACTED} for ${REDACTED}`, role_period_label: `until ${REDACTED} was repaid` });
    assert.deepEqual([report.valuesHers, report.valuesUnowned], [[LOAN], [REPAID]]);
    for (const needle of [AVERY, LOAN, REPAID]) assert.deepEqual(await holding(ROLE_VALUES, needle), {}, needle);
});

test('a key of a brief\'s map that, rewritten, is one the map holds goes into it, counted: two erasures, one map', async () => {
    const q = s.sql;
    await briefWrite(q, MAP, MEETING);
    await q`INSERT INTO core.documents ${q({
        project_id: MAP, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${'7'.repeat(16)}`,
        received_version: 1, version: 1, stage: 2, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document', source_fingerprint: F, erasure_mark: [1, 2, 0], tags: [AVERY, BO, CARL], brief_ns: briefNs(MEETING), brief_residue: BRIEF_RESIDUE,
        brief: q.json({ title: 'The board', sections: [{ title: 'Its officers', roles: { [CARL]: 'treasurer', [AVERY]: 'chair', [BO]: 'secretary' } }] }),
    })}`;
    const roles = async () => (await q<{ roles: unknown }[]>`SELECT brief -> 'sections' -> 0 -> 'roles' AS roles FROM core.documents
        WHERE project_id = ${MAP}`)[0]!.roles;
    const carl = await erasePerson(s.db, { projectId: MAP, tags: [CARL], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    assert.deepEqual([carl.keysMerged, await roles()], [0, { [REDACTED]: 'treasurer', [AVERY]: 'chair', [BO]: 'secretary' }]);
    // Her key becomes "[REDACTED]", which the map holds since Carl's erasure: the entry the map held first stays, hers goes, counted.
    const avery = await erasePerson(s.db, { projectId: MAP, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    assert.deepEqual([avery.keysMerged, await roles()], [1, { [REDACTED]: 'treasurer', [BO]: 'secretary' }]);
});

test('a key of a brief\'s map rewritten into one the map holds keeps the entry the map held, whatever the order of their keys; a key named __proto__ stays a key', async () => {
    const q = s.sql;
    // Her name in clear, "Za", which the masker writes [REDACTED], precedes "[REDACTED]" in jsonb's order of keys, the shorter first;
    // "__proto__", which a writer may store, is a key as any other.
    await briefWrite(q, MAP_ORDER, MEETING);
    await q`INSERT INTO core.documents ${q({
        project_id: MAP_ORDER, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${'7'.repeat(16)}`,
        received_version: 1, version: 1, stage: 2, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document', source_fingerprint: F, erasure_mark: [1, 2, 0], tags: [BO], erasure_keys: [INVENTED.key], brief_ns: briefNs(MEETING), brief_residue: BRIEF_RESIDUE,
        brief: q.json({ title: 'The board', sections: [{ title: 'Its officers', roles: {
            Za: 'TEST chair', [REDACTED]: `TEST treasurer, ${BO}'s deputy`, ['__proto__']: `TEST role of ${BO}` } }] }),
    })}`;
    const report = await erasePerson(s.db, { projectId: MAP_ORDER, tags: [], erasureKeys: [INVENTED.key], pieceKeys: [] }, maskerOf(['Za']));
    const [row] = await q<{ roles: unknown }[]>`SELECT brief -> 'sections' -> 0 -> 'roles' AS roles FROM core.documents WHERE project_id = ${MAP_ORDER}`;
    assert.deepEqual([report.keysMerged, row!.roles], [1, { [REDACTED]: `TEST treasurer, ${BO}'s deputy`, ['__proto__']: `TEST role of ${BO}` }]);
});

test('every key below a document\'s root is rewritten as its strings are -- a brief\'s maps --, the root\'s, its shape, never; a unit key holding her as a map\'s key goes', async () => {
    // Maps keyed by her tag, her name in clear and a value of hers, below a brief's six keys and below a unit key's fields' names,
    // which the schema reads: an erasure that rewrites none of them leaves her in the row for good, her handles gone from its lists.
    const q = s.sql;
    const VALUE = `[AMOUNT_${'f7'.repeat(8)}_1]`;
    // The document's rows in one transaction, its row first, as its stages write them.
    await s.sql.begin(async (q) => {
        await briefWrite(q, KEYS_BELOW, MEETING);
        await q`INSERT INTO core.documents ${q({
            project_id: KEYS_BELOW, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${'8'.repeat(16)}`,
            ...atThirdStage, tags: [AVERY, BO], erasure_keys: [AVERY_KEY], value_subjects: q.json({ [VALUE]: [AVERY] }), brief_ns: briefNs(MEETING),
            brief: q.json({
                title: 'TEST minutes', defined_terms: { [AVERY]: 'TEST the Chair', [BO]: 'TEST the Secretary' },
                parties: { [AVERY]: 'TEST chair', [BO]: 'TEST secretary' },
                sections: [{ title: 'TEST votes', votes: { [AVERY_CLEAR]: 'TEST aye', [BO]: 'TEST nay' }, amounts: { [VALUE]: 'TEST owed' },
                    roles: { [BO]: { [AVERY]: 'TEST deputy of' } } }],
            }),
        })}`;
        await q`INSERT INTO core.passages ${q({ project_id: KEYS_BELOW, space_key: spaceKeyOf(KEYS_BELOW, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false, text: `${BO} met.`, tags: [BO] })}`;
        await recordsWrite(q, KEYS_BELOW, MEETING);
        await q`INSERT INTO core.memories ${q({ project_id: KEYS_BELOW, cluster_id: SPACE, memory_id: memoryId('b5'), owner_kind: 'subject', owner_id: WRITER,
            memory_type: 'event', type_version: 1, document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: 0,
            tags: [AVERY, BO], unit_key: q.json(['event', [BO], { name: { participants: { [AVERY]: 'TEST chair', [BO]: 'TEST secretary' } } }]),
            tier3_ns: recordsNs(KEYS_BELOW, MEETING) })}`;
    });
    assert.ok(await named(KEYS_BELOW, AVERY) > 0 && await named(KEYS_BELOW, AVERY_CLEAR) > 0 && await named(KEYS_BELOW, VALUE) > 0, 'the positive control');
    const report = await erasePerson(s.db, { projectId: KEYS_BELOW, tags: [AVERY], erasureKeys: [AVERY_KEY], pieceKeys: [] }, rewriteClear);
    for (const needle of [AVERY, AVERY_CLEAR, AVERY_KEY, VALUE]) assert.deepEqual(await holding(KEYS_BELOW, needle), {}, needle);
    const [doc] = await q<{ brief: unknown }[]>`SELECT brief FROM core.documents WHERE project_id = ${KEYS_BELOW}`;
    assert.deepEqual(doc!.brief, {
        title: 'TEST minutes', defined_terms: { [REDACTED]: 'TEST the Chair', [BO]: 'TEST the Secretary' }, parties: { [REDACTED]: 'TEST chair', [BO]: 'TEST secretary' },
        sections: [{ title: 'TEST votes', votes: { [REDACTED]: 'TEST aye', [BO]: 'TEST nay' }, amounts: { [REDACTED]: 'TEST owed' },
            roles: { [BO]: { [REDACTED]: 'TEST deputy of' } } }],
    });
    const [record] = await q<{ unit_key: unknown }[]>`SELECT unit_key FROM core.memories WHERE project_id = ${KEYS_BELOW}`;
    assert.deepEqual(record!.unit_key, null, 'the key, which held her as a map\'s key, gone');
    assert.deepEqual([report.keysMerged, report.valuesHers, report.rewritten.records], [0, [VALUE], 1]);
});

// ------------------------------------------------------------------------------------------------ the columns a record writes

// @lesson -- red with a mark's wrong values not read for her values (storeErasure.ts, recordTexts): the value only a correction names stays
// in its mark, never named; red with a field's name only a mark names left as written (recordAfter, the mark's strays): her name in it; red
// with the mark's texts out of what the record's unit shows (recordAfter, `shown`): the unit loses the words its mark alone shows.
test('the columns a record of a document writes: a record she shares has her tag, her name and her value rewritten in its statement, its fields\' values, its mark and a field\'s name, her handles out of its anchors, its vector and its stamp cleared and listed, its unit what its texts still show; Bo\'s words and tags stay', async () => {
    const HERS = `[AMOUNT_${'f3'.repeat(8)}_1]`;
    const SHARED = `[AMOUNT_${'f3'.repeat(8)}_2]`;
    /** A value its attribution does not name: nobody owns it, and it goes with her. */
    const LOOSE = `[ADDRESS_${'f3'.repeat(8)}_3]`;
    /** A value its mark's wrong value alone holds, which its attribution does not name either. */
    const WRONG = `[AMOUNT_${'f3'.repeat(8)}_4]`;
    const NS = 'f3'.repeat(8);
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: RECORD_COLUMNS, ns: NS, owner_kind: 'message', cluster_id: SPACE, memory_id: '6'.repeat(32),
        masked_by: 'TEST masker' })}`;
    // The record she shares with Bo: her tag, her name in clear, a value of hers and one nobody owns in its statement and its fields' values,
    // her name in a field's name its type has none of, Bo's words and a value the two share beside them; its correction's wrong values a value
    // nobody owns and Bo's minutes, under a name of hers no other text of it holds, and its unit. A record of Bo's alone; and one she shares whose
    // evidence alone names her, its statement and fields Bo's words. Each with a vector, the space's stamp and the derived write's namespace.
    await stagedDocument(RECORD_COLUMNS, MEETING, async (tx, mark) => {
        const record = (id: string, over: Record<string, unknown>) => ({
            project_id: RECORD_COLUMNS, cluster_id: SPACE, memory_id: memoryId(id), owner_kind: 'subject', owner_id: WRITER, memory_type: 'event', type_version: 1,
            document_id: MEETING, document_version: 1, source_fingerprint: F, passage_ordinal: 1, erasure_mark: mark, tier3_ns: NS, ...over,
        });
        await tx`INSERT INTO core.passages ${tx({ project_id: RECORD_COLUMNS, space_key: spaceKeyOf(RECORD_COLUMNS, SPACE), document_id: MEETING, version: 1, ordinal: 1, page: 1, is_table: false,
            text: `${AVERY} leased the flat from ${BO}.`, tags: [AVERY, BO] })}`;
        // One statement a row: the driver takes a multi-row insert's columns from its first row, and these rows differ.
        await tx`INSERT INTO core.memories ${tx(record('e1', {
            evidence: `${AVERY} leased the flat from ${BO}`, tags: [AVERY, BO], erasure_keys: [AVERY_KEY],
            value_subjects: tx.json({ [HERS]: [AVERY], [SHARED]: [AVERY, BO] }),
            content: `${AVERY} leased the flat from ${BO}; ${AVERY_CLEAR} pays ${HERS} from ${LOOSE}, and the two share ${SHARED}.`,
            extracted_fields: tx.json({ tenant: AVERY, landlord: BO, guarantor: AVERY_CLEAR, rent: HERS, paid_from: LOOSE, deposit: SHARED,
                signatories: [AVERY, BO], avery_quill_clause: `${BO} keeps the keys`, furnished: true }),
            asserts: 'corrects', mark_fields: tx.json({ deposit: WRONG, avery_quill_terms: `TEST as ${BO} signed the minutes` }),
            entity_anchors: [AVERY, BO],
        }))}`;
        await tx`INSERT INTO core.vocabulary_units ${tx({ project_id: RECORD_COLUMNS, cluster_id: SPACE, memory_id: memoryId('e1'), entries: [...HER_ENTRIES, BO_ENTRIES[0]!, SHOWN_KEY], uncounted: [BO_ENTRIES[1]!], ids: [],
            audience_space: SPACE, audience_owner_kind: 'subject', audience_owner_id: WRITER, audience_published: false })}`;
        await tx`INSERT INTO core.memories ${tx(record('e2', { tags: [BO], content: `${BO} owns the flat.`, extracted_fields: tx.json({ owner: BO }), entity_anchors: [BO] }))}`;
        await tx`INSERT INTO core.memories ${tx(record('e3', {
            evidence: `${AVERY} leased the flat`, tags: [AVERY, BO], content: `${BO} signed the lease.`, extracted_fields: tx.json({ signatory: BO }),
            entity_anchors: [AVERY, BO],
        }))}`;
        await tx`INSERT INTO core.record_vectors (space_key, project_id, cluster_id, memory_id, embedding_model, embedding)
            SELECT md5(project_id || '/' || cluster_id), project_id, cluster_id, memory_id, ${STAMP}, ${vector}::extensions.vector FROM core.memories
            WHERE project_id = ${RECORD_COLUMNS} AND document_id = ${MEETING}`;
    });
    // Her name as the masker knows it in clear, and as a field's name writes it.
    const masker = maskerOf([AVERY_CLEAR, 'avery_quill']);
    const before = await snapshot(RECORD_COLUMNS);
    for (const needle of [AVERY, AVERY_CLEAR, 'avery_quill', HERS, LOOSE, WRONG]) assert.ok(await named(RECORD_COLUMNS, needle) > 0, `the positive control: ${needle}`);
    const recordColumns = await erasePerson(s.db, { projectId: RECORD_COLUMNS, tags: [AVERY], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker);
    for (const needle of [AVERY, AVERY_CLEAR, AVERY_KEY, 'avery_quill', HERS, LOOSE, WRONG]) assert.deepEqual(await holding(RECORD_COLUMNS, needle), {}, needle);
    const rows = await s.sql<{ memory_id: string; content: string; extracted_fields: unknown; mark_fields: unknown; entity_anchors: string[]; tags: string[]; value_subjects: unknown;
        cleared: boolean; embedding_model: string | null; tier3_ns: string }[]>`SELECT m.memory_id, m.content, m.extracted_fields, m.mark_fields, m.entity_anchors, m.tags,
        m.value_subjects, v.embedding IS NULL AS cleared, v.embedding_model, m.tier3_ns FROM core.memories m JOIN core.record_vectors v USING (project_id, cluster_id, memory_id)
        WHERE m.project_id = ${RECORD_COLUMNS} ORDER BY m.memory_id`;
    // Hers rewritten -- her field's name the first redacted_<n> no field of its type has, nor of the record's, and her mark's field's name the
    // next --, Bo's kept; the two records whose statement and fields name Bo alone keep their vectors; each its namespace.
    const kept = { mark_fields: null, value_subjects: null, cleared: false, embedding_model: STAMP, tier3_ns: NS };
    assert.deepEqual(rows.map((r) => ({ ...r })), [
        { memory_id: memoryId('e1'), content: `${REDACTED} leased the flat from ${BO}; ${REDACTED} pays ${REDACTED} from ${REDACTED}, and the two share ${SHARED}.`,
          extracted_fields: { tenant: REDACTED, landlord: BO, guarantor: REDACTED, rent: REDACTED, paid_from: REDACTED, deposit: SHARED,
              signatories: [REDACTED, BO], redacted_1: `${BO} keeps the keys`, furnished: true },
          mark_fields: { deposit: REDACTED, redacted_2: `TEST as ${BO} signed the minutes` },
          entity_anchors: [BO], tags: [BO], value_subjects: { [SHARED]: [BO] }, cleared: true, embedding_model: null, tier3_ns: NS },
        { memory_id: memoryId('e2'), content: `${BO} owns the flat.`, extracted_fields: { owner: BO }, entity_anchors: [BO], tags: [BO], ...kept },
        { memory_id: memoryId('e3'), content: `${BO} signed the lease.`, extracted_fields: { signatory: BO }, entity_anchors: [BO], tags: [BO], ...kept },
    ]);
    // Her value and those nobody owned named, the mark's among them; the two records she shares rewritten.
    assert.deepEqual([recordColumns.valuesHers, recordColumns.valuesUnowned, recordColumns.rewritten.records], [[HERS], [LOOSE, WRONG].sort(), 2]);
    // Its unit keeps what its texts still show: Bo's minutes, which its mark alone shows; her phrases gone, and what it said of its key, whose line,
    // apart until then, is counted.
    const [unit] = await s.sql<{ entries: string[]; uncounted: string[] }[]>`SELECT entries, uncounted FROM core.vocabulary_units
        WHERE project_id = ${RECORD_COLUMNS} AND memory_id = ${memoryId('e1')}`;
    assert.deepEqual([[...unit!.entries].sort(), unit!.uncounted], [[...BO_ENTRIES].sort(), []], 'the unit of the record she shares');
    assert.deepEqual(classesHeld(before, await snapshot(RECORD_COLUMNS), recordColumns).wrong, [], 'each class held to what the erasure did to these rows');
});

test('a record whose statement or fields an erasure rewrites has its vector cleared; one whose evidence alone it rewrote keeps its vector', async () => {
    const rows = await s.sql<{ memory_id: string; evidence: string; cleared: boolean }[]>`
        SELECT m.memory_id, m.evidence, v.embedding IS NULL AS cleared FROM core.memories m JOIN core.record_vectors v USING (project_id, cluster_id, memory_id)
        WHERE m.project_id = ${RECORD_COLUMNS} AND m.memory_id IN (${memoryId('e1')}, ${memoryId('e3')}) ORDER BY m.memory_id`;
    assert.deepEqual(rows.map((r) => ({ ...r })), [
        { memory_id: memoryId('e1'), evidence: `${REDACTED} leased the flat from ${BO}`, cleared: true },
        { memory_id: memoryId('e3'), evidence: `${REDACTED} leased the flat`, cleared: false },
    ]);
});

test('a document whose session alone names her, its rows holding nothing of hers, is locked and its names cleared; one whose session names only others keeps them', async () => {
    const bare = async (documentId: string, known: readonly string[]) => s.sql`INSERT INTO core.documents ${s.sql({ project_id: SESSION_ONLY, cluster_id: SPACE,
        document_id: documentId, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${documentId.slice(-1).repeat(16)}`, received_version: 1, session_known: [...known] })}`;
    await bare(doc('6'), [SESSION_NAMES[0]!, HER_ID]);
    await bare(doc('7'), SESSION_NAMES);
    const erased = await erasePerson(s.db, { projectId: SESSION_ONLY, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    assert.equal(erased.mark, 1);
    const sessions = await s.sql<{ document_id: string; session_known: string[] }[]>`SELECT document_id, session_known FROM core.documents
        WHERE project_id = ${SESSION_ONLY} ORDER BY document_id`;
    assert.deepEqual(sessions.map((row) => [row.document_id, row.session_known]), [[doc('6'), []], [doc('7'), SESSION_NAMES]]);
    assert.deepEqual(await holding(SESSION_ONLY, HER_ID), {}, 'her id, in no row of the project');
});

test('the other project, which also names her, is untouched', async () => {
    assert.deepEqual(await holding(OTHER, AVERY), { documents: 1, passages: 3, table_lines: 1, written_as_one: 2, memories: 3, record_participants: 5 });
    assert.deepEqual(await holding(OTHER, AVERY_KEY), { documents: 1, passages: 4, memories: 3, record_participants: 3 });
    const [{ n }] = await s.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM core.passage_lexicon WHERE project_id = ${OTHER} AND embedding IS NOT NULL`;
    assert.equal(n, 4);
    assert.equal(await markOf(OTHER), 0, 'its mark, unmoved');
});

test('a person the masker knows by one kind of handle alone, her keys or her tags, is erased by it, and the other kind is left', async () => {
    // Her names left in clear alone: the document that holds her tag keeps it, and the masker is asked again.
    const byKeys = await erasePerson(s.db, { projectId: THIRD, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [...AVERY_PIECES] }, rewriteClear);
    assert.deepEqual([byKeys.deleted.records, byKeys.redacted], [1, { tags: [], erasureKeys: [AVERY_KEY] }]);
    for (const needle of [AVERY_CLEAR, AVERY_KEY]) assert.deepEqual(await holding(THIRD, needle), {}, needle);
    assert.deepEqual([await holding(THIRD, AVERY_PIECES[0]), await holding(THIRD, AVERY_PIECES[1])], [{}, { passages: 1 }]);
    assert.deepEqual(await holding(THIRD, AVERY), { documents: 1, passages: 3, table_lines: 1, written_as_one: 2, memories: 3, record_participants: 5 });
    // Her tags alone: the rest of her goes.
    const byTags = await erasePerson(s.db, { projectId: THIRD, tags: [AVERY], erasureKeys: [], pieceKeys: [] }, rewriteClear);
    assert.deepEqual([byTags.deleted.records, byTags.redacted, byTags.mark], [1, { tags: [AVERY], erasureKeys: [] }, 2]);
    for (const needle of HER) assert.deepEqual(await holding(THIRD, needle), {}, needle);
});

test('every column of every store is classified for an erasure, as the catalog holds them, a chat\'s thread\'s among them', async () => {
    const stores = [...STORES, 'record_types', 'conversation_messages'];
    const columns = await s.sql<{ table_name: string; column_name: string }[]>`SELECT c.relname AS table_name, a.attname AS column_name
        FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'core' AND c.relname = ANY(${stores}) AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1, 2`;
    const catalog = Object.fromEntries(stores.map((store) => [store, columns.filter((c) => c.table_name === store).map((c) => c.column_name).sort()]));
    const classified = Object.fromEntries(stores.map((store) => [store, Object.keys(ERASURE_COLUMNS[store] ?? {}).sort()]));
    assert.deepEqual(classified, catalog);
    assert.deepEqual(Object.keys(ERASURE_COLUMNS).sort(), [...stores].sort());
});

test('the erasure by document takes every row of it, in every store, and nothing of another document', async () => {
    const counts = async (project: string, documentId?: string) => Object.fromEntries(await Promise.all(STORES.map(async (store) => {
        // A participant row is of its record's document.
        const [{ n }] = await s.sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM core.${store} x WHERE x.project_id = $1
            AND ($2::text IS NULL OR coalesce(to_jsonb(x) ->> 'document_id', (SELECT m.document_id FROM core.memories m WHERE m.project_id = x.project_id
                AND m.cluster_id = (to_jsonb(x) ->> 'cluster_id') AND m.memory_id = (to_jsonb(x) ->> 'memory_id'))) = $2)`, [project, documentId ?? null]);
        return [store, n] as const;
    })));
    const kept = await counts(P);
    const clear = await counts(OTHER, CLEAR);
    assert.deepEqual(await counts(OTHER, TAGGED), { documents: 1, passages: 4, table_lines: 2, written_as_one: 3, memories: 5, record_participants: 9, passage_lexicon: 4,
        record_vectors: 5 });
    assert.deepEqual(clear, { documents: 1, passages: 5, table_lines: 2, written_as_one: 0, memories: 4, record_participants: 7, passage_lexicon: 5, record_vectors: 4 });
    assert.deepEqual(await eraseDocument(s.db, { projectId: OTHER, documentId: TAGGED }), { erased: true });
    assert.deepEqual(await counts(OTHER, TAGGED), { documents: 0, passages: 0, table_lines: 0, written_as_one: 0, memories: 0, record_participants: 0, passage_lexicon: 0,
        record_vectors: 0 });
    assert.deepEqual(await counts(OTHER, CLEAR), clear, 'the project\'s other document is untouched');
    assert.deepEqual(await eraseDocument(s.db, { projectId: OTHER, documentId: TAGGED }), { erased: false }, 'no document, nothing erased');
    assert.deepEqual(await counts(P), kept, 'another project\'s document of the same id is untouched');
});

// ------------------------------------------------------------------------------------------------ the writes no row names after an erasure

/** Two persons of the stages' world, by their tags: the model double names those a call's prompt shows. */
const DORA = `[PERSON_${'d6'.repeat(8)}]`;
const ELI = `[PERSON_${'e7'.repeat(8)}]`;

/** A namespace of a project: whether it is reserved, the pieces of its dictionary, and the rows that name it -- passages, records, briefs. */
async function writeNamed(projectId: string, ns: string) {
    const [row] = await s.sql<Array<{ reserved: number; pieces: number; passages: number; records: number; briefs: number }>>`SELECT
        (SELECT count(*)::int FROM core.tier3_namespaces WHERE project_id = ${projectId} AND ns = ${ns}) AS reserved,
        (SELECT count(*)::int FROM core.family_tier3_dictionaries WHERE project_id = ${projectId} AND ns = ${ns}) AS pieces,
        (SELECT count(*)::int FROM core.passages WHERE project_id = ${projectId} AND tier3_ns = ${ns}) AS passages,
        (SELECT count(*)::int FROM core.memories WHERE project_id = ${projectId} AND tier3_ns = ${ns}) AS records,
        (SELECT count(*)::int FROM core.documents WHERE project_id = ${projectId} AND brief_ns = ${ns}) AS briefs`;
    return row!;
}

/** A write received and run through its version's three stages, each committed. */
async function staged(w: StageWorld, content: string, doubles: ReturnType<typeof laterDoubles>): Promise<Received> {
    const written = await receive(s, w, { content });
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the control: the version through its third stage');
    return written;
}

/** The namespaces a document's rows name: its passages' -- its pages' writes --, its brief's, its records' -- its sections' writes. */
async function writesOf(w: StageWorld, documentId: string): Promise<string[]> {
    return (await s.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${documentId}
        UNION SELECT brief_ns FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${documentId} AND brief_ns IS NOT NULL
        UNION SELECT tier3_ns FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${documentId} ORDER BY 1`)
        .map((row) => row.ns);
}

/** A project's namespaces no row names -- no passage, no record, no brief, no held page --, each with its dictionary's pieces. */
async function unnamedWrites(w: StageWorld) {
    return [...await s.sql<Array<{ ns: string; pieces: number }>>`SELECT n.ns, (SELECT count(*)::int FROM core.family_tier3_dictionaries d
        WHERE d.project_id = n.project_id AND d.ns = n.ns) AS pieces FROM core.tier3_namespaces n WHERE n.project_id = ${w.projectId}
        AND NOT EXISTS (SELECT 1 FROM core.passages p WHERE p.project_id = n.project_id AND p.tier3_ns = n.ns)
        AND NOT EXISTS (SELECT 1 FROM core.memories m WHERE m.project_id = n.project_id AND m.tier3_ns = n.ns)
        AND NOT EXISTS (SELECT 1 FROM core.documents d WHERE d.project_id = n.project_id AND d.brief_ns = n.ns)
        AND NOT EXISTS (SELECT 1 FROM core.ingest_jobs j WHERE j.project_id = n.project_id AND j.tier3_ns = n.ns) ORDER BY n.ns`];
}

/** An erasure by her tag alone asks the masker nothing. */
const askedNothing: ClearFormsRewrite = async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); };

// A records section's derived write is named by its records alone (stageThree.ts): an erasure that deletes every record of such a
// section -- she is its only subject -- takes the last row that named the write, and retires it with its dictionary, which seals the
// forms of her name, in its own transaction. A section whose record she shares keeps its write, named by the record that stays.
// @lesson -- an erasure retires the writes of the records it deleted where no row names them, which no replacement of the document would.
test('an erasure that deletes every record of a section retires the section\'s derived write with its dictionary, in its own transaction: no row names it any more; a section whose record stays keeps its write', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([DORA, ELI]);
    const alone = await staged(w, `TEST The meeting of the board, which ${DORA} chaired alone.`, doubles);
    const shared = await staged(w, `TEST ${DORA} and ${ELI} met the auditors.`, doubles);
    const sectionOf = async (written: Received) => {
        const records = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
        assert.equal(records.length, 1, 'the control: one record of the document');
        return records[0]!.tier3_ns;
    };
    const [hers, theirs] = [await sectionOf(alone), await sectionOf(shared)];
    for (const ns of [hers, theirs]) {
        const before = await writeNamed(w.projectId, ns);
        assert.deepEqual([before.reserved, before.records], [1, 1], 'the control: each section\'s write reserved, named by its record');
        assert.ok(before.pieces >= 1, 'the control: its dictionary saved');
    }
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [DORA], erasureKeys: [], pieceKeys: [] }, askedNothing);
    assert.deepEqual([report.deleted.records, report.rewritten.records], [1, 1], 'the control: her record of her alone deleted, the one she shares rewritten');
    assert.deepEqual(report.retired, [hers], 'the report names the write retired');
    assert.deepEqual(await writeNamed(w.projectId, hers), { reserved: 0, pieces: 0, passages: 0, records: 0, briefs: 0 },
        'the write of the section whose records went retired with its dictionary: no row named it any more');
    const kept = await writeNamed(w.projectId, theirs);
    assert.deepEqual([kept.reserved, kept.records], [1, 1], 'the write of the section whose record stays, still named by it, kept');
    assert.ok(kept.pieces >= 1, 'with its dictionary');
    assert.deepEqual(await unnamedWrites(w), [], 'no namespace of the project that no row names');
});

/**
 * The stages' doubles, the records' answer two records of the one section a page of one passage makes: one of hers alone, one she shares
 * with him, each a unit of its own, both naming the section's derived write.
 */
function twoRecordsOfOneSection(doubles: LaterDoubles, second: 'shared' | 'his' = 'shared'): LaterDoubles {
    const inner = doubles.model.model;
    const model = {
        async completeJson(call: ModelCall): Promise<unknown> {
            const answer = await inner.completeJson(call);
            if (!call.caller.startsWith(RECORDS_CALLER)) return answer;
            const { records: [record], ...rest } = answer as { readonly records: ReadonlyArray<Record<string, unknown>> };
            const fields = (name: string) => ({ ...(record!.fields as Record<string, unknown>), name });
            return {
                ...rest,
                records: [
                    { ...record, fields: fields('TEST the board'), participants: [{ tag: DORA, role: 'chair' }], statement: `TEST ${DORA} chaired the board alone.` },
                    second === 'shared' ? {
                        ...record, fields: fields('TEST the audit'), participants: [{ tag: DORA, role: 'attendee' }, { tag: ELI, role: 'attendee' }],
                        statement: `TEST ${DORA} and ${ELI} met the auditors.`,
                    } : { ...record, fields: fields('TEST the audit'), participants: [{ tag: ELI, role: 'attendee' }], statement: `TEST ${ELI} met the auditors.` },
                ],
            };
        },
    };
    return { ...doubles, model: { ...doubles.model, model } };
}

// A records section's derived write named by two records, one of hers alone and one she shares with him: the erasure deletes the one and
// rewrites the other. The write is kept, with its dictionary, which the erasure's runner reseals without her forms: the record that stays
// still names it. @lesson -- the retirement tests each write against the records that stay (documentStages.ts, retireUnnamed): a write
// a record still names is never deleted under it (memories_tier3_ns_fk).
test('an erasure that deletes one record of a section and rewrites the other keeps the section\'s derived write: the record that stays still names it', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = twoRecordsOfOneSection(laterDoubles([DORA, ELI]));
    const written = await staged(w, `TEST ${DORA} chaired the board alone, then ${DORA} and ${ELI} met the auditors.`, doubles);
    const records = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
    assert.deepEqual([records.length, new Set(records.map((r) => r.tier3_ns)).size], [2, 1], 'the control: two records of the document, one section\'s write naming both');
    const ns = records[0]!.tier3_ns;
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [DORA], erasureKeys: [], pieceKeys: [] }, askedNothing);
    assert.deepEqual([report.deleted.records, report.rewritten.records, report.retired], [1, 1, []],
        'her record of her alone deleted, the one she shares rewritten, no write retired');
    const kept = await writeNamed(w.projectId, ns);
    assert.deepEqual([kept.reserved, kept.records], [1, 1], 'the section\'s write kept, named by the record that stays');
    assert.ok(kept.pieces >= 1, 'with its dictionary');
    assert.deepEqual(await unnamedWrites(w), [], 'no namespace of the project that no row names');
});

test('an erasure names among the writes it seals again every derived write masked from one of them: a brief and a section whose rows name only another', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await staged(w, `TEST ${DORA} and ${ELI} met the auditors.`, laterDoubles([ELI]));
    const [doc] = await s.sql<Array<{ brief_ns: string; tags: string[] }>>`SELECT brief_ns, tags FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
    const records = await s.sql<Array<{ tier3_ns: string; tags: string[] }>>`SELECT tier3_ns, tags FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
    assert.ok(doc!.brief_ns !== null && records.length > 0, 'the control: a brief and a record written');
    assert.ok(![doc!.tags, ...records.map((r) => r.tags)].some((tags) => tags.includes(DORA)), 'the control: no row of theirs names her');
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [DORA], erasureKeys: [], pieceKeys: [] }, askedNothing);
    const derived = [doc!.brief_ns, ...new Set(records.map((r) => r.tier3_ns))];
    assert.deepEqual(derived.filter((ns) => !report.writes.includes(ns)), [], 'each derived write of her page, whose dictionary may seal her forms, sealed again');
});

test('an erasure that deletes her record of a section and leaves the other, his alone, names the section\'s write among those it rewrote: its dictionary is sealed again without her', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await staged(w, `TEST ${DORA} chaired the board alone, then ${ELI} met the auditors.`, twoRecordsOfOneSection(laterDoubles([DORA, ELI]), 'his'));
    const records = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
    assert.deepEqual([records.length, new Set(records.map((r) => r.tier3_ns)).size], [2, 1], 'the control: two records of the document, one section\'s write naming both');
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [DORA], erasureKeys: [], pieceKeys: [] }, askedNothing);
    assert.deepEqual([report.deleted.records, report.rewritten.records, report.retired], [1, 0, []], 'her record deleted, his untouched, no write retired');
    assert.ok(report.writes.includes(records[0]!.tier3_ns), 'the section\'s write, whose dictionary seals her forms, among the writes sealed again');
});

// A document erased by document is deleted with every row of it, by the keys (eraseDocument): the namespaces those rows named -- its
// pages' writes, which its passages name, its brief's derived write and its sections' -- are retired in the same transaction, with
// their dictionaries, where no row names them; another document's writes stay. @lesson -- red with the erasure by document retiring
// nothing: its three writes stay reserved with their dictionaries, named by no row, nothing saying which document they are of.
test('a document erased by document leaves no namespace and no dictionary that no row names: its pages\', its brief\'s and its sections\' writes retired with it; another document\'s kept', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([DORA, ELI]);
    const erased = await staged(w, `TEST ${DORA} signed the lease of the depot.`, doubles);
    const other = await staged(w, `TEST ${ELI} renewed the lease of the yard.`, doubles);
    const [writes, otherWrites] = [await writesOf(w, erased.documentId), await writesOf(w, other.documentId)];
    assert.equal(writes.length, 3, 'the control: its page\'s write, its brief\'s and its section\'s, each named by its rows');
    assert.deepEqual(await unnamedWrites(w), [], 'the control: every namespace of the project named by a row');
    assert.equal((await eraseDocument(s.db, { projectId: w.projectId, documentId: erased.documentId })).erased, true);
    assert.deepEqual(await Promise.all(writes.map(async (ns) => {
        const after = await writeNamed(w.projectId, ns);
        return [after.reserved, after.pieces];
    })), writes.map(() => [0, 0]), 'each write its rows named retired, its dictionary with it');
    assert.deepEqual(await unnamedWrites(w), [], 'no namespace of the project that no row names');
    assert.deepEqual(await Promise.all(otherWrites.map(async (ns) => (await writeNamed(w.projectId, ns)).reserved)), otherWrites.map(() => 1),
        'the other document\'s writes kept');
    assert.equal((await eraseDocument(s.db, { projectId: w.projectId, documentId: erased.documentId })).erased, false, 'no document, nothing erased');
});

// A document erased by document while the first stage of its version holds its COMMIT, every row of that version written: the erasure
// waits for the stage -- on the document's row, which it takes first, and on its held page's, which the stage ends --, then reads the
// namespaces the committed version names -- its page's write, which its passage names --, deletes the document and retires them. Either
// lock orders the two here; the document's alone is held by the lessons of a third stage below.
test('a document erased by document while its first stage holds its COMMIT waits for the stage, then retires the writes of the version it committed', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${DORA} let the depot for a year.` });
    const [stage] = await claimed(s, [stageJob(written, 1)]);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const attempt = runStageOne(firstPorts(w, db, embedder()), stage!);
    attempt.catch(() => {});
    await reachedBy(held, attempt, 'the first stage\'s COMMIT, held at the relay');
    const erasure = eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId });
    erasure.catch(() => {});
    await lockWaits(t, s, 1, 'the erasure, on the document\'s row', erasure);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await attempt, { kind: 'committed', written: 1 }, 'the control: the stage committed first');
    assert.equal((await erasure).erased, true, 'then the erasure, the document there');
    assert.deepEqual(await unnamedWrites(w), [], 'no namespace of the project that no row names: the committed page\'s write retired with the document');
});

// A third stage's commit holds the document's row, which a deletion takes first: it then reads the section's write the stage's records
// name and retires it. @lesson -- red with the document's row read under no lock (storeErasure.ts, eraseDocument and askedDocument): the
// deletion read no record, waited at its delete, and left the section's write reserved, named by no row.
for (const asked of [false, true]) {
    test(`a document ${asked ? 'an administrator deletes' : 'erased by document'} while its third stage holds its COMMIT waits for the stage, then retires the section's write its records name`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const doubles = laterDoubles([DORA]);
        const written = await receive(s, w, { content: `TEST ${DORA} signed the lease of the depot.` });
        const three = await throughStages(s, w, written, 3, doubles);
        const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
        relay.hold(true);
        const held = relay.nextHeld();
        const attempt = runStageThree(laterPorts(w, db, doubles), three);
        attempt.catch(() => {});
        await reachedBy(held, attempt, 'the third stage\'s COMMIT, held at the relay');
        const by = asked ? { asked: { proof: await sessionProof(s, w.owner, 'admin', Date.now()), clusterId: w.clusterId } } : {};
        const deletion = eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId, ...by });
        deletion.catch(() => {});
        await lockWaits(t, s, 1, 'the deletion, on the document\'s row', deletion);
        relay.hold(false);
        relay.release();
        const committed = await attempt;
        assert.ok(committed.kind === 'committed' && committed.written > 0, `the control: the stage committed its records first, ${JSON.stringify(committed)}`);
        assert.equal((await deletion).erased, true, 'then the deletion, the document there');
        assert.deepEqual(await unnamedWrites(w), [], 'no namespace of the project that no row names: the section\'s write retired with the document');
    });
}

/** What names a memory replaced on a document's row, and on its page's job, by their columns. */
const replacementsOf = async (written: Received) => ({
    document: (await s.sql<Array<{ replaces: string | null }>>`SELECT replaces_document AS replaces FROM core.documents WHERE document_id = ${written.documentId}`)[0]!.replaces,
    job: { ...(await s.sql`SELECT replaces_document AS replaces, replaces_version AS version, replaces_because AS because FROM core.ingest_jobs WHERE job_id = ${written.jobId}`)[0] },
});

// A first stage of a write that replaces a memory holds its document's row and its page's job, its COMMIT held, as that memory is deleted.
// @lesson -- red with a deletion that locks no document a held page's job binds to the memory it takes (storeErasure.ts, heldWithBinders'
// jobs): it waited on nothing, or on the job alone, and the binding the stage committed meanwhile stayed on the document.
for (const asked of [false, true]) {
    test(`a memory ${asked ? 'an administrator deletes' : 'erased by document'} while a first stage of a write that replaces it holds its COMMIT waits on that write's document, then clears the binding the stage committed`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const replaced = await receive(s, w, { content: 'TEST The lift is out of order.' });
        const [first] = await claimed(s, [stageJob(replaced, 1)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), first!), { kind: 'committed', written: 1 });
        await claimed(s, [stageJob(replaced, 2)]);
        const replacing = await receive(s, w, { content: 'TEST The lift works again.', replaces: { document: replaced.documentId, because: 'changed' } });
        const [stage] = await claimed(s, [stageJob(replacing, 1)]);
        const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
        relay.hold(true);
        const held = relay.nextHeld();
        const attempt = runStageOne(firstPorts(w, db, embedder()), stage!);
        await reachedBy(held, attempt, 'its COMMIT, held at the relay');
        const by = asked ? { asked: { proof: await sessionProof(s, w.owner, 'admin', Date.now()), clusterId: w.clusterId } } : {};
        const deletion = eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId, ...by });
        deletion.catch(() => {});
        await lockWaits(t, s, 1, 'the deletion, on the replacing document\'s row', deletion);
        relay.hold(false);
        relay.release();
        assert.deepEqual(await attempt, { kind: 'committed', written: 1 }, 'the control: the stage committed first');
        assert.equal((await deletion).erased, true, 'then the deletion');
        assert.deepEqual(await replacementsOf(replacing), { document: null, job: { replaces: null, version: null, because: 'changed' } }, 'what the stage committed, cleared');
    });
}

/** Holds a namespace's row FOR KEY SHARE, as a write that names it holds it, until `release` or the lesson's end. */
async function namedMeanwhile(t: TestContext, projectId: string, ns: string): Promise<{ release(): void; readonly done: Promise<unknown> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = s.sql.begin(async (q) => {
        await q`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${projectId} AND ns = ${ns} FOR KEY SHARE`;
        taken();
        await released;
    });
    done.catch(() => {});
    t.after(async () => {
        release();
        await done.catch(() => {});
    });
    await Promise.race([held, done.then(() => { throw new Error('the holder ended before it held the row'); })]);
    return { release, done };
}

// A document erased by document whose retirement of the writes its rows named fails -- one write's row held by another transaction, and
// the erasure cancelled while it waits on it --: the erasure is one transaction, its deletion rolled back with its retirement, the
// document whole, so that it is never gone while the writes its rows named stay reserved, named by no row.
// @lesson -- red with each of its statements a transaction of its own: the document gone, its three writes left reserved,
// named by no row.
test('a document erased by document whose retirement fails is rolled back whole: the document and the writes its rows name as they were', WAITS, async (t) => {
    const w = await stageWorld(s);
    const erased = await staged(w, `TEST ${DORA} signed the lease of the yard.`, laterDoubles([DORA]));
    const writes = await writesOf(w, erased.documentId);
    assert.equal(writes.length, 3, 'the control: its page\'s write, its brief\'s and its section\'s, each named by its rows');
    const holder = await namedMeanwhile(t, w.projectId, writes[0]!);
    const erasure = eraseDocument(s.db, { projectId: w.projectId, documentId: erased.documentId });
    erasure.catch(() => {});
    await lockWaits(t, s, 1, 'the erasure\'s retirement, on a write\'s row', erasure);
    await s.sql`SELECT pg_catalog.pg_cancel_backend(pid) FROM pg_catalog.unnest(${(await heldWaiters(s.sql, s.name)).map((w) => w.pid)}::int[]) AS pid`;
    await assert.rejects(erasure, (error: unknown) => postgresError(error)?.code === '57014', 'the erasure cancelled at its retirement');
    holder.release();
    await holder.done;
    assert.deepEqual(await writesOf(w, erased.documentId), writes, 'the document whole: its rows name its three writes as before');
    assert.deepEqual(await unnamedWrites(w), [], 'no namespace of the project that no row names');
});

/**
 * A trigger of the lesson's own on the deletes of the project's documents, each counted by a sequence, which a rollback leaves, and refused
 * as `refusing` says of its count `n`, as Postgres refuses a deadlock's victim: how many deletes a document's deletion tried.
 */
async function triedDeletes(t: TestContext, projectId: string, refusing: string): Promise<() => Promise<number>> {
    await s.sql.unsafe(`CREATE SEQUENCE core.lesson_deletes;
        CREATE FUNCTION core.lesson_delete() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE n pg_catalog.int8; BEGIN
            IF OLD.project_id = '${projectId}' THEN n := pg_catalog.nextval('core.lesson_deletes'); ${refusing} END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_delete BEFORE DELETE ON core.documents FOR EACH ROW EXECUTE FUNCTION core.lesson_delete()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER IF EXISTS lesson_delete ON core.documents; DROP FUNCTION IF EXISTS core.lesson_delete(); DROP SEQUENCE IF EXISTS core.lesson_deletes'));
    return async () => {
        const [{ value, called }] = await s.sql<Array<{ value: number; called: boolean }>>`SELECT last_value::int AS value, is_called AS called FROM core.lesson_deletes`;
        return called ? value : 0;
    };
}

/** Whether the document is there. */
const documentThere = async (w: StageWorld, documentId: string) => (await s.sql`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${documentId}`).length > 0;

const VICTIM = `RAISE EXCEPTION 'a deadlock''s victim' USING ERRCODE = '40P01';`;

// @lesson -- red with a document's deletion tried once (storeErasure.ts, eraseDocument, ATTEMPTS): Postgres ended it as a deadlock's victim
// and its request failed, where an attempt on a snapshot after the deadlock's break deletes the document.
test('a document\'s deletion that Postgres ends as a deadlock\'s victim twice is tried again in its call, and deletes the document at its third attempt', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await staged(w, `TEST ${DORA} signed the lease of the mill.`, laterDoubles([DORA]));
    const deletes = await triedDeletes(t, w.projectId, `IF n <= 2 THEN ${VICTIM} END IF;`);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId }), { erased: true }, 'deleted in its call');
    assert.deepEqual([await deletes(), await documentThere(w, written.documentId)], [3, false], 'ended twice, deleted at its third attempt');
});

// @lesson -- red with a document's deletion tried past ATTEMPTS, or once (storeErasure.ts, eraseDocument, its loop): a contention that ends
// a third attempt holds the request's connection for a fourth, and more; or its first deadlock is the request's failure.
test('a document\'s deletion that Postgres ends as a deadlock\'s victim at each attempt fails after its third, the deadlock thrown, the document kept', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await staged(w, `TEST ${DORA} signed the lease of the kiln.`, laterDoubles([DORA]));
    // A fourth attempt refused apart, by a code no retry answers, so that a loop past the third ends there.
    const deletes = await triedDeletes(t, w.projectId, `IF n <= 3 THEN ${VICTIM} END IF; RAISE EXCEPTION 'a fourth attempt' USING ERRCODE = 'P0001';`);
    await assert.rejects(eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId }), (error: unknown) => postgresError(error)?.code === '40P01',
        'the third deadlock thrown');
    assert.deepEqual([await deletes(), await documentThere(w, written.documentId)], [3, true], 'three attempts, the document kept');
});

// @lesson -- red with a document's deletion tried again whatever ended it (storeErasure.ts, eraseDocument, TRIED_AGAIN): a statement past its
// bound ran twice more on the request's connection, where no retry answers it.
test('a document\'s deletion that fails with a code no retry answers fails at its first attempt, the document kept', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await staged(w, `TEST ${DORA} signed the lease of the forge.`, laterDoubles([DORA]));
    const deletes = await triedDeletes(t, w.projectId, `RAISE EXCEPTION 'past its bound' USING ERRCODE = '57014';`);
    await assert.rejects(eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId }), (error: unknown) => postgresError(error)?.code === '57014',
        'its failure thrown');
    assert.deepEqual([await deletes(), await documentThere(w, written.documentId)], [1, true], 'one attempt, the document kept');
});

/** A project of one document whose first passage holds her name by its key, its second and its `records` records Bo and Dora alone, two participants a record. */
async function crowded(projectId: string, records: number): Promise<void> {
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${OWNER}, 'Crowded')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, ${SPACE}, 'A Space')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((type) => ({ ...type, projectId })));
    await s.sql`INSERT INTO core.documents ${s.sql({ project_id: projectId, cluster_id: SPACE, document_id: MEETING, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${'6'.repeat(16)}`, received_version: 1, version: 0, stage: 0 })}`;
    const of = { project_id: projectId, document_id: MEETING, version: 1, page: 1, is_table: false, space_key: spaceKeyOf(projectId, SPACE) };
    await s.sql.begin(async (q) => {
        await q`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document', source_fingerprint = ${F}, erasure_mark = ${[1, 3, 0]},
            records_mark = 0, coverage = '{}', records_residue = ${q.json(RESIDUE)}, brief_residue = ${q.json(BRIEF_RESIDUE)} WHERE project_id = ${projectId} AND document_id = ${MEETING}`;
        await q`INSERT INTO core.passages ${q([{ ...of, ordinal: 1, text: `TEST ${AVERY_CLEAR} opened the meeting.`, erasure_keys: [AVERY_KEY], tags: [] }, { ...of, ordinal: 2, text: `TEST ${BO} met ${DORA}.`, erasure_keys: [], tags: [BO, DORA] }])}`;
        await recordsWrite(q, projectId, MEETING);
        await q`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, type_version, document_id, document_version, source_fingerprint, passage_ordinal, erasure_mark, content, tags, tier3_ns)
            SELECT ${projectId}, ${SPACE}, md5('crowded' || i), 'subject', ${WRITER}, 'event', 1, ${MEETING}, 1, ${F}, 2, 0, 'TEST They met, for the ' || i || 'th time.', ${[BO, DORA]}, ${recordsNs(projectId, MEETING)}
            FROM generate_series(1, ${records}::int) AS i`;
        await q`INSERT INTO core.record_participants (project_id, cluster_id, memory_id, ordinal, participant, role)
            SELECT ${projectId}, ${SPACE}, md5('crowded' || i), n, (ARRAY[${BO}::text, ${DORA}::text])[n], 'attendee' FROM generate_series(1, ${records}::int) AS i, generate_series(1, 2) AS n`;
    });
}

// @lesson -- red with each record of a document the masker reads whole compared with every participant of it (storeErasure.ts, hersAmong): over ten
// thousand records, none of them hers, an erasure held its project's mark, and its process, for half a minute. Four times the rows cost four times
// as much where the work is linear, sixteen where it is their square: red past eight, on the process's own clock (testing/cost.ts), read once an
// erasure of as many records as the larger has paid what the process pays once. Past the bound, each size is read again, twice at most: the least
// kept. And red with a document's texts asked in one call (inCalls), whose answer passes what a call may hold, or its time: such a document's
// erasure never ended.
test('an erasure\'s own work grows with the records of the documents it reads, never with their square, and the masker is asked their texts in calls of one text\'s bound each', { timeout: 120_000 }, async (t) => {
    const asked: number[] = [];
    let projects = 0;
    const spent = async (records: number): Promise<number> => {
        const projectId = `prj-erasure-crowd-${projects++}`;
        await crowded(projectId, records);
        const inner = maskerOf([AVERY_CLEAR]);
        const masker: ClearFormsRewrite = (texts, others, unkeyed) => { asked.push(unitsOf(texts)); return inner(texts, others, unkeyed); };
        const started = processMs();
        const report = await erasePerson(s.db, { projectId, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker);
        const ms = spentSince(started);
        assert.deepEqual([report.rewritten.passages, report.rewritten.records, report.deleted.records], [1, 0, 0], 'none of the records hers');
        return ms;
    };
    await spent(4_800);
    let few = await spent(1_200);
    let many = await spent(4_800);
    for (let round = 1; round < 3 && many >= 8 * few; round++) {
        few = Math.min(few, await spent(1_200));
        many = Math.min(many, await spent(4_800));
    }
    t.diagnostic(`1,200 records ${few.toFixed(0)} ms, 4,800 ${many.toFixed(0)} ms`);
    assert.ok(many < 8 * few, `${(many / few).toFixed(1)} times as much for four times the records`);
    assert.ok(Math.max(...asked) <= MAX_CONTENT_UNITS && Math.max(...asked) > MAX_CONTENT_UNITS / 2, `calls of ${asked.join(', ')} characters`);
});

/** `n` characters of an administrator's text, her short name last, which the masker writes [REDACTED], 8 characters more. */
const endingInZa = (n: number) => `TEST ${'x'.repeat(n - 8)} Za`;
/** The texts an administrator wrote of `w`'s project, each by its table, its row and its column. */
const administeredTexts = async (w: StageWorld) => (await s.sql<Array<{ at: string; text: string | null }>>`
    SELECT 'projects.project_name' AS at, project_name AS text FROM core.projects WHERE project_id = ${w.projectId}
    UNION ALL SELECT 'clusters.cluster_name/' || cluster_id, cluster_name FROM core.clusters WHERE project_id = ${w.projectId}
    UNION ALL SELECT 'clusters.description/' || cluster_id, description FROM core.clusters WHERE project_id = ${w.projectId}
    UNION ALL SELECT 'apps.name/' || app_id, name FROM core.apps WHERE project_id = ${w.projectId}
    UNION ALL SELECT 'api_keys.name/' || key_id, name FROM core.api_keys WHERE project_id = ${w.projectId} ORDER BY 1`).map((row) => [row.at, row.text] as const);

// @lesson -- red with an administrator's text a reading found her in left as it is (storeErasure.ts, administeredAfter), or written past the most its writer bounds it
// to (ADMINISTERED): a key's or an app's name past its CHECK's refused the erasure at each attempt, a project's or a Space's passed what its creation takes; and red
// with one that fits its most to the character written [REDACTED] whole, her keys not named in the report, or the rows it wrote not counted, in a pass or two (reportsMerged).
test('an administrator\'s text a reading found her in is rewritten: one past its most once rewritten written [REDACTED] whole, one that still fits rewritten in its place', async () => {
    const w = await stageWorld(s);
    const [first, second] = [await stageKey(s, w), await stageKey(s, w)];
    await s.sql`UPDATE core.projects SET project_name = ${endingInZa(NAME_MAX)} WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.clusters SET cluster_name = ${endingInZa(NAME_MAX)}, description = ${endingInZa(DESCRIPTION_MAX)} WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.apps SET name = ${endingInZa(APP_NAME_MAX)} WHERE app_id = ${first.appId}`;
    await s.sql`UPDATE core.api_keys SET name = ${endingInZa(API_KEY_NAME_MAX)} WHERE key_id = ${first.keyId}`;
    await s.sql`UPDATE core.api_keys SET name = ${endingInZa(API_KEY_NAME_MAX - 8)} WHERE key_id = ${second.keyId}`;
    const before = new Map(await administeredTexts(w));
    assert.equal(before.get(`apps.name/${second.appId}`), 'a suite\'s app', 'the control: a text that holds no name of hers');
    const administered: FoundUnkeyed['administered'] = [['projects', w.projectId], ['clusters', w.clusterId], ['apps', first.appId], ['apps', second.appId], ['api_keys', first.keyId],
        ['api_keys', second.keyId]];
    const report = await erasePersonRows(s.db, { projectId: w.projectId, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, maskerOf(['Za']), undefined, { unkeyed: { found: { ...NOTHING_FOUND, administered }, others: noOthers(maskerOf(['Za'])) } })
        .then((done) => done, (error: unknown) => error);
    assert.ok(!(report instanceof Error), `the erasure ended: ${String(report)}`);
    assert.deepEqual(await administeredTexts(w), [
        ['api_keys.name/' + first.keyId, REDACTED], ['api_keys.name/' + second.keyId, `TEST ${'x'.repeat(API_KEY_NAME_MAX - 16)} ${REDACTED}`],
        ['apps.name/' + first.appId, REDACTED], ['apps.name/' + second.appId, 'a suite\'s app'],
        ['clusters.cluster_name/' + w.clusterId, REDACTED], ['clusters.description/' + w.clusterId, REDACTED], ['projects.project_name', REDACTED],
    ].sort((a, b) => (a[0]! < b[0]! ? -1 : 1)));
    const { rewritten, redacted } = report as PersonErasureReport;
    assert.deepEqual([rewritten.administered, redacted.erasureKeys], [5, [AVERY_KEY]], 'the rows it wrote, and every key of hers named');
    assert.equal(reportsMerged(report as PersonErasureReport, report as PersonErasureReport).rewritten.administered, 10, 'two passes of the stores\' step counted together');
});

// @lesson -- red with the texts an administrator wrote read and written again though a reading found none of them (storeErasure.ts, administeredAfter):
// every person's erasure read the project's other names, and sent each of their tables a read and a write more, for nothing.
test('an erasure that found no text of an administrator holding her sends their tables no statement and reads no other name; one that found an app\'s, a read and a write, its other names read once', async () => {
    const w = await stageWorld(s);
    const { appId } = await stageKey(s, w);
    let executed = 0;
    const counted = answersHeld(s.db, '', async () => { executed += 1; });
    const erasure = { projectId: w.projectId, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] };
    const read = { calls: 0 };
    await erasePersonRows(counted, erasure, maskerOf(['Za']), undefined, { unkeyed: { found: NOTHING_FOUND, others: noOthers(maskerOf(['Za']), read) } });
    assert.deepEqual([executed, read.calls], [0, 0], 'none found, none sent, no other name read');
    await erasePersonRows(counted, erasure, maskerOf(['Za']), undefined, { unkeyed: { found: { ...NOTHING_FOUND, administered: [['apps', appId]] }, others: noOthers(maskerOf(['Za']), read) } });
    assert.deepEqual([executed, read.calls], [2, 1], 'the control: its row read and written, the project\'s other names read once');
});

// @lesson -- red with a row of an administrator's text written again whatever it holds by then (storeErasure.ts, administeredWritten): a name or a description an
// administrator wrote again while the masker read it lost what the administrator wrote, each column of each table alike.
test('an administrator\'s text written again while the masker reads it keeps what was written again: the erasure writes a row only where its texts are still as read', async () => {
    const w = await stageWorld(s);
    await searchWorld(s).space(w.projectId, 'annex');
    const { appId, keyId } = await stageKey(s, w);
    const was = (at: string) => `TEST The ${at} of Za`;
    await s.sql`UPDATE core.projects SET project_name = ${was('project')} WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.clusters SET cluster_name = ${was('yard')} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    await s.sql`UPDATE core.clusters SET description = ${was('annex')} WHERE project_id = ${w.projectId} AND cluster_id = 'annex'`;
    await s.sql`UPDATE core.apps SET name = ${was('agent')} WHERE app_id = ${appId}`;
    await s.sql`UPDATE core.api_keys SET name = ${was('key')} WHERE key_id = ${keyId}`;
    // What an administrator writes again of each, the moment the masker reads it.
    const again: Readonly<Record<string, () => Promise<unknown>>> = {
        [was('project')]: () => s.sql`UPDATE core.projects SET project_name = 'TEST The project, renamed' WHERE project_id = ${w.projectId}`,
        [was('yard')]: () => s.sql`UPDATE core.clusters SET cluster_name = 'TEST The yard, renamed' WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`,
        [was('annex')]: () => s.sql`UPDATE core.clusters SET description = 'TEST The annex, described anew' WHERE project_id = ${w.projectId} AND cluster_id = 'annex'`,
        [was('agent')]: () => s.sql`UPDATE core.apps SET name = 'TEST The agent, renamed' WHERE app_id = ${appId}`,
        [was('key')]: () => s.sql`UPDATE core.api_keys SET name = 'TEST The key, renamed' WHERE key_id = ${keyId}`,
    };
    const inner = maskerOf(['Za']);
    const masker: ClearFormsRewrite = async (texts, others, unkeyed) => {
        for (const { text } of texts) if (text in again) await again[text]!();
        return inner(texts, others, unkeyed);
    };
    const administered: FoundUnkeyed['administered'] = [['projects', w.projectId], ['clusters', w.clusterId], ['clusters', 'annex'], ['apps', appId], ['api_keys', keyId]];
    const report = await erasePersonRows(s.db, { projectId: w.projectId, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, masker, undefined, { unkeyed: { found: { ...NOTHING_FOUND, administered }, others: noOthers(masker) } });
    assert.deepEqual(await administeredTexts(w), [
        ['api_keys.name/' + keyId, 'TEST The key, renamed'], ['apps.name/' + appId, 'TEST The agent, renamed'], ['clusters.cluster_name/annex', 'A Space'],
        ['clusters.cluster_name/' + w.clusterId, 'TEST The yard, renamed'], ['clusters.description/annex', 'TEST The annex, described anew'], ['clusters.description/' + w.clusterId, null],
        ['projects.project_name', 'TEST The project, renamed'],
    ].sort((a, b) => (a[0]! < b[0]! ? -1 : 1)));
    assert.equal(report.rewritten.administered, 0, 'none of them written');
});

// @lesson -- red with an administrator's text written again with its row's token left as it was (storeErasure.ts, administeredWritten): an app's update
// naming the revision read before her erasure writes her name back, not refused revision_mismatch.
test('an erasure\'s write of an administrator\'s text moves its row\'s token: an app\'s update naming the revision read before it is refused', async () => {
    const w = await stageWorld(s);
    const { appId } = await stageKey(s, w);
    await s.sql`UPDATE core.apps SET name = 'TEST The agent of Za' WHERE app_id = ${appId}`;
    await s.sql`UPDATE core.clusters SET cluster_name = 'TEST The yard of Za' WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const revision = async () => (await s.sql<Array<{ revision: number }>>`SELECT revision FROM core.apps WHERE app_id = ${appId}`)[0]!.revision;
    const before = await revision();
    const administered: FoundUnkeyed['administered'] = [['apps', appId], ['clusters', w.clusterId]];
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [], erasureKeys: [AVERY_KEY], pieceKeys: [] }, maskerOf(['Za']), undefined, { unkeyed: { found: { ...NOTHING_FOUND, administered }, others: noOthers(maskerOf(['Za'])) } });
    assert.equal(await revision(), before + 1, 'one revision more of the app');
    // A console that read the app before her erasure sends back what it read, with the revision it read.
    const update = await updateApp(s.db, await sessionProof(s, w.owner, 'admin', Date.now()), w.projectId, appId, before, { name: 'TEST The agent of Za' });
    assert.deepEqual([update.updated, update.currentRevision, update.noHost], [null, before + 1, false], 'revision_mismatch');
    assert.deepEqual((await administeredTexts(w)).filter(([at]) => at === `apps.name/${appId}` || at === `clusters.cluster_name/${w.clusterId}`).map(([, text]) => text),
        [`TEST The agent of ${REDACTED}`, `TEST The yard of ${REDACTED}`]);
});
