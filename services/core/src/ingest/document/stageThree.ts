// A version's third stage: the types its records are written under, chosen by one schema step from the project's catalog and the
// brief; its records, each section read by sectionParts.ts and its records masked as their source was, with their periods, their unit's
// key, their values' subjects (subjects.ts) and their participants; the coverage of its tables; a vector each record; in one transaction
// that moves the document's row from stage 2 to stage 3 on the fingerprint the stage read. A proposed type's derived write is never
// saved: a type holding a tag, a key or a name in clear is refused (schemaStep.ts), so a type that is kept names nobody, and no row
// would name its namespace.
// A RECORD IS COMPOSED AS IT IS STORED: the section's texts are retyped by the registry's types before any rule reads them
// (derivedWrite.ts), so that its vector is its stored text's; a correction between that read and the claim is read again
// (TypesCorrected), and a records write claims only the identities its kept records name. What the stage dropped or left unread, and the
// types it refused, are counted on its version (RecordsResidue). Its lessons: services/core/src/repositories/documentStageRecords.test.ts.

import { createHash } from 'node:crypto';
import { TYPED_RECORDS_MOST, inReservedForm } from '../../../../../packages/masker-wire/src/index.ts';
import { spacePublicationOf } from '../../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY, TYPES_A_WRITER_CREATES, type CatalogType, type TypeContract } from '../../catalog/typeContract.ts';
import { EMBEDDING_SPACE_STAMP } from '../../embedding/space.ts';
import {
    CatalogMoved, StageEpochStale, StageRefused, StageStoreFailure, readStageLaterSource, runStage, type StageJob, type TypeNamed, type TypeWriter,
} from '../../repositories/documentStages.ts';
import { readTypeMap } from '../../repositories/ingestJobs.ts';
import { keysHeld } from '../../repositories/writtenKeys.ts';
import { creatorClassOf } from '../../search/written.ts';
import type { DocumentBrief } from './brief.ts';
import { TypesCorrected, derivedFamily, derivedMasker, heldAsRead, namedOnly, withinSourceBudget, type MaskedDerivedWrite } from './derivedWrite.ts';
import { daterangeText } from './periods.ts';
import {
    RECORDS_CALLER, RECORDS_WRITE_UNITS, TYPED_COUNTS, askForRecords, coverageOf, inOtherWriting, markedIn, maskRecords, sectionsOf, sourceOfSection, subjectsOf, typedRows, type Answered,
    type Marked, type PassageSaid, type Read, type RecordCounts, type RecordRow, type SectionInput, type SectionRecords, type TypedCount, type WriteUnits,
} from './records.ts';
import { SCHEMA_CALLER, chooseTypes, joins, type SchemaCounts, type TypeRefusal } from './schemaStep.ts';
import { PartTooLate, endsAll, readSections, type Reading, type ToRead } from './sectionParts.ts';
import { STAGE_RESTARTS, StageKeptMoving, endedUnwritten, type StageOutcome } from './stageOne.ts';
import type { StageLaterPorts } from './stageTwo.ts';
import type { GeneratingModel } from './derived.ts';
import type { ModelCallFailure } from '../../../../../packages/model-client/src/index.ts';
import { INGEST_JOB_ATTEMPTS } from '../../schema/index.ts';

/** A record's memory id: of the core's reserved form, the record's place in its version. */
export function recordMemoryId(documentId: string, version: number, index: number): string {
    return inReservedForm(createHash('sha256').update(`record:${documentId}:${version}:${index}`, 'utf8').digest('hex').slice(0, 32));
}

/** The project's catalog with the base vocabulary where it holds none of a type yet: what the schema step reads, and what the stage writes of it. */
function catalogOf(stored: readonly CatalogType[]): { readonly catalog: readonly CatalogType[]; readonly seeded: readonly TypeContract[] } {
    const names = new Set(stored.map((type) => type.typeName));
    const seeded = BASE_VOCABULARY.filter((type) => !names.has(type.typeName));
    return { catalog: [...stored, ...seeded], seeded };
}

/** The stop a section meets where another of its attempt met what ends them all: no masking of it is asked of the masker. */
class SectionsEnded extends Error {
    constructor() {
        super('another section of the attempt met what ends it: no masking more');
        this.name = 'SectionsEnded';
    }
}

/** Each call it is handed run once the one before it has settled, in the order handed: a stage's maskings one at a time. */
function oneAtATime(): <T>(call: () => Promise<T>) => Promise<T> {
    let last: Promise<unknown> = Promise.resolve();
    return <T>(call: () => Promise<T>): Promise<T> => {
        const next = last.then(call, call);
        last = next.catch(() => undefined);
        return next;
    };
}

/** One vector each, in order, of the embedding space. */
type Embed = (texts: readonly string[]) => Promise<readonly (readonly number[])[]>;

/** What a third stage is given: a later stage's ports, the port that embeds its records, and what its sections' calls go by. */
export type StageThreePorts = StageLaterPorts & {
    readonly embedRecords: Embed;
    /** What is left of the attempt's time before the last `share` of it, in milliseconds. */
    readonly leftMs: (share: number) => number;
    /** A wait, which rejects where the attempt ends meanwhile, or what it waits for, whose end `ended` says. */
    readonly pause: (ms: number, ended: AbortSignal) => Promise<void>;
    /** How far the first of several parts goes before the others (sectionParts.ts, PART_LEAD_MS): none where no cache holds what they share. */
    readonly leadMs: number;
};

/** The sections one third stage reads, within its job's deadline: those past it are unread, counted. Provisional. */
export const MAX_RECORD_SECTIONS = 8;

/** The most records a version's third stage writes in its one transaction, whatever its text states: as many as a typed write's. */
export const MAX_VERSION_RECORDS = TYPED_RECORDS_MOST;

/**
 * The last of an attempt's time no call for records is given, for those that came to be masked, embedded and written; and the last no masking is
 * begun in, for those masked: an attempt writes what it read, rather than lose it to its deadline. Provisional.
 */
export const AFTER_CALLS = 0.15;
export const AFTER_MASKINGS = 0.05;

/** What a version's third stage left of its records, by why, as its row holds it (core.documents.records_residue). */
export type RecordsResidue = {
    /**
     * The version's sections, and those the stage read nothing of: past MAX_RECORD_SECTIONS, past the masker's budget on a source, the switch
     * off, every one when the schema step left no type to read them with, or one no call read.
     */
    readonly sections: number;
    readonly unread: number;
    /**
     * The sections read in part: past a version's bound of records, past the attempt's time, where a call was cut at one line or sentence or refused for
     * good, or where what an answer left is not known; and the records answered past a bound, an answer's or the version's.
     */
    readonly saturated: number;
    readonly beyondBound: number;
    /** The records refused at a bound -- a unit key's, a value's subjects', a value of another write's --, past the masker's alone, of no record's shape. */
    readonly refused: number;
    readonly tooLong: number;
    readonly dropped: number;
    /** 1 where the schema step read its writer's types at their bound, proposing none it could create, else 0. */
    readonly typesAtBound: number;
    /** The proposals refused, counted by why, the schema step's and those its insert left past the bound: a kind of fact no type was created for. */
    readonly typesRefused: SchemaCounts['refused'];
};

/** One reading of a section as an attempt holds it, a typed write's records all in one of no section. */
type Piece = { readonly read: SectionRecords; readonly of: ToRead | null };

/**
 * What an attempt extracted, kept for the next where only its catalog moved (CatalogMoved): of its mark, its fingerprint and the registry's
 * generation its maskings read first; the types it creates; the schema step's refusals; its sections' readings and their records' vectors;
 * the sections unread or read in part; and the records dropped since their reading, their type refused.
 */
type Extracted = {
    readonly mark: number;
    readonly fingerprint: string;
    readonly generation: number;
    readonly created: readonly TypeContract[];
    readonly vocabularyOfCreated: ReadonlyMap<string, { readonly entries: readonly string[]; readonly uncounted: readonly string[] }>;
    readonly typesRefused: SchemaCounts['refused'];
    /** Whether the schema step read its writer's types at their bound. */
    readonly atBound: boolean;
    readonly pieces: readonly Piece[];
    /** The sections read nothing of, those some of whose text no call read, and those the version's bound cut records of, by their places; and what left one so, where the model did. */
    readonly unread: ReadonlySet<number>;
    readonly inPart: ReadonlySet<number>;
    readonly cut: ReadonlySet<number>;
    readonly failure: ModelCallFailure | null;
    readonly vectors: ReadonlyMap<RecordRow, readonly number[]>;
    readonly refusedSince: number;
    /** The versions that took none of a text's records at the last attempt's commit (CatalogMoved). */
    readonly stopped: readonly TypeNamed[];
    /** The id of each type of the catalog the attempt read, by its name: what its records were read under, whatever bears that name since. */
    readonly readUnder: ReadonlyMap<string, string>;
};

/**
 * Whether what an attempt read may be kept, its catalog having moved: each type of the catalog that its records were read under is there still, its name not
 * another's; and the name of none of theirs is by now of a type that typed writes alone fill. Where not, the text is read again whole, its facts chosen for anew
 * under the types there are: with the records of such a type left out alone, what the text states of its things would be recorded nowhere.
 */
const standsUnder = ({ pieces, readUnder }: Pick<Extracted, 'pieces' | 'readUnder'>, catalog: ReadonlyMap<string, CatalogType>): boolean =>
    pieces.every((piece) => piece.read.records.every(({ memoryType }) => {
        const holder = catalog.get(memoryType);
        return holder?.typedWritesOnly !== true && (!readUnder.has(memoryType) || readUnder.get(memoryType) === holder?.typeId);
    }));

/** The residue of the readings a stage kept, summed: its beyondBound, refused, tooLong and dropped are its recordsDropped, by why. */
function residueOf(sections: number, unread: number, inPart: number, pieces: readonly Piece[], typesRefused: SchemaCounts['refused'], refusedSince: number, atBound: boolean): RecordsResidue {
    const sum = (count: (c: RecordCounts) => number): number => pieces.reduce((n, piece) => n + count(piece.read.counts), 0);
    return {
        sections, unread, saturated: inPart,
        beyondBound: sum((c) => c.beyondBound), refused: sum((c) => c.unitKeyRefused + c.subjectsRefused + c.foreignValueRefused) + refusedSince,
        tooLong: sum((c) => c.tooLong), dropped: sum((c) => c.malformed + c.unknownType + c.noPassage + c.noStatement), typesAtBound: atBound ? 1 : 0, typesRefused,
    };
}

/** Refusals counted by why, the second's added to the first's. */
function refusalsOf(first: SchemaCounts['refused'], more: SchemaCounts['refused']): SchemaCounts['refused'] {
    const out: Partial<Record<TypeRefusal, number>> = { ...first };
    for (const [reason, n] of Object.entries(more) as Array<[TypeRefusal, number]>) out[reason] = (out[reason] ?? 0) + n;
    return out;
}

/** What a reading counted of the types `names`, by why, summed. */
function countsOf(read: SectionRecords, names: ReadonlySet<string>): Record<TypedCount, number> {
    const out = Object.fromEntries(TYPED_COUNTS.map((why) => [why, 0])) as Record<TypedCount, number>;
    for (const name of names) for (const why of TYPED_COUNTS) out[why] += read.typed.get(name)?.[why] ?? 0;
    return out;
}

/** A reading whose records of `names` are refused: those records out, counted refused by the caller, and what it dropped of them standing. */
function refusing(piece: Piece, names: ReadonlySet<string>): Piece {
    const gone = piece.read.records.filter((record) => names.has(record.memoryType)).length;
    if (gone === 0) return piece;
    const { counts } = piece.read;
    return {
        ...piece,
        read: { ...piece.read, records: piece.read.records.filter((record) => !names.has(record.memoryType)), counts: { ...counts, answered: counts.answered - gone, kept: counts.kept - gone } },
    };
}

/** A reading less the types `names`, read again: their records and every count of them out, for the reading of them again to give. */
function replacing(piece: Piece, names: ReadonlySet<string>): Piece {
    const of = countsOf(piece.read, names);
    if (of.answered === 0) return piece;
    const { counts } = piece.read;
    return {
        ...piece,
        read: {
            ...piece.read, records: piece.read.records.filter((record) => !names.has(record.memoryType)),
            counts: { ...counts, ...Object.fromEntries(TYPED_COUNTS.map((why) => [why, counts[why] - of[why]])) } as RecordCounts,
        },
    };
}

/** A reading again of the types `names` alone: what its answer gave of any other type, or of none, is the first reading's to count. */
function onlyOf(piece: Piece, names: ReadonlySet<string>): Piece {
    const of = countsOf(piece.read, names);
    return {
        ...piece,
        read: {
            ...piece.read, counts: { ...piece.read.counts, ...of, malformed: 0 },
            typed: new Map([...piece.read.typed].filter(([name]) => names.has(name))),
        },
    };
}

/**
 * The readings' records up to a version's bound, shared by them: where they are more, each keeps its first ones, as many as the others but where it has fewer, in the
 * text's order; those past it dropped, counted, and the sections they were of read in part.
 */
function bounded(pieces: readonly Piece[]): { readonly pieces: readonly Piece[]; readonly cut: readonly number[] } {
    const of = pieces.map((piece) => piece.read.records.length);
    let [level, room, left] = [Number.POSITIVE_INFINITY, MAX_VERSION_RECORDS, of.length];
    if (of.reduce((sum, n) => sum + n, 0) > room) {
        for (const n of [...of].sort((a, b) => a - b)) {
            level = Math.floor(room / left);
            if (n > level) break;
            room -= n;
            left -= 1;
        }
    }
    const cut: number[] = [];
    const out = pieces.map((piece) => {
        const { records, counts } = piece.read;
        const past = Math.max(0, records.length - level);
        if (past === 0) return piece;
        if (piece.of !== null) cut.push(piece.of.at);
        return { ...piece, read: { ...piece.read, records: records.slice(0, level), counts: { ...counts, kept: counts.kept - past, beyondBound: counts.beyondBound + past } } };
    });
    return { pieces: out, cut };
}

/** A version's third stage, its attempt whole, extracting at most `options.sections` of its sections (MAX_RECORD_SECTIONS). */
export async function runStageThree(ports: StageThreePorts, job: StageJob, options: { readonly sections?: number } = {}): Promise<StageOutcome> {
    const limit = options.sections ?? MAX_RECORD_SECTIONS;
    // What an attempt extracted where only its catalog moved, for the next attempt, which generates again only what that moved.
    let moved: Extracted | null = null;
    // What the model answered, by what it was asked under which mark: started again under that mark, the stage asks again only what its source,
    // read again, makes otherwise, and no answer that came is paid for twice. Under another, a text generated before it is read nowhere.
    const answers = new Map<string, unknown>();
    const answering = (model: GeneratingModel, mark: number): GeneratingModel => ({
        completeJson: async (call) => {
            const asked = `${mark} ${call.purpose} ${call.prompt}`;
            if (!answers.has(asked)) answers.set(asked, await model.completeJson(call));
            return answers.get(asked);
        },
    });
    for (let restart = 0; restart < STAGE_RESTARTS; restart++) {
        const source = await readStageLaterSource(ports.db, job);
        if (source === null) return endedUnwritten(ports, job, 'left');
        const { document } = source;
        if (document.version !== job.version) return endedUnwritten(ports, job, 'left');
        if (document.stage >= 3) return endedUnwritten(ports, job, 'done');
        if (document.stage !== 2 || document.sourceFingerprint === null) return endedUnwritten(ports, job, 'left');
        const { mark } = document;
        const fingerprint = document.sourceFingerprint;
        const masker = derivedMasker(ports.masker, job, source.material, ports.signal, (ids, whole) => readTypeMap(ports.db, job.projectId, ids, whole));
        const brief = (source.brief?.brief ?? null) as DocumentBrief | null;
        const briefWrite = source.brief?.briefNs ?? null;
        const briefPersonal = source.brief?.personalTags ?? [];
        const briefSubjects = source.brief?.valueSubjects ?? null;
        const { catalog, seeded } = catalogOf(source.catalog);
        const holders = new Map(catalog.map((type) => [type.typeName, type] as const));
        const ids = new Map(source.catalog.flatMap((type) => (type.typeId === undefined ? [] : [[type.typeName, type.typeId] as const])));
        // The writer of what the stage creates, its class read of its version's speaker and host; its own types, which its bound counts.
        const writer: TypeWriter = {
            kind: job.owner.kind, id: job.owner.id, document: job.documentId,
            class: creatorClassOf({ ownerKind: job.owner.kind, ownerId: job.owner.id, speaker: document.speaker, host: document.host }),
        };
        const all = sectionsOf(source.passages);
        const withBrief = (section: (typeof all)[number]) => withinSourceBudget(source.material, sourceOfSection(section, brief, briefWrite, source.briefEntries));
        const day = document.dayAttested === true ? document.statedDay : null;
        // The sections asked read as sectionParts.ts says, within the attempt's time but its last; their maskings one at a time, so that an attempt
        // asks the masker for one masking at once, and none once one met what ends them all, the masker asked of nothing the attempt will not keep,
        // or once the time left is the writing's. A section's writes are of families named by its place, a later reading's by it too (`label`).
        const readAll = async (asked: readonly ToRead[], label: string): Promise<Reading> => {
            const masking = oneAtATime();
            const ended = { now: false };
            const model = answering(ports.model, mark);
            const units: WriteUnits = { most: RECORDS_WRITE_UNITS };
            // A section with the brief where its source holds it, else its own pages alone (withBrief).
            const input = (section: ToRead['section']): SectionInput => ({
                section, documentId: job.documentId, day,
                ...(withBrief([...section]) ? { brief, briefWrite, briefEntries: source.briefEntries, briefPersonal, briefSubjects } : { brief: null, briefWrite: null }),
            });
            // A record whose key has marks around a reference takes the writing without them where the project holds that one and not the record's own: looked
            // for once every section has answered, in one statement for them all, and in none where no key has such marks.
            const marked: Marked[] = [];
            let others: Promise<ReadonlyMap<Read, Read>> | null = null;
            const asHeld = async (): Promise<ReadonlyMap<Read, Read>> => {
                const held = await keysHeld(ports.db, job.projectId, marked.flatMap(({ record, written, other }) => [written, other].map((key) => ({ key, version: record.type.version }))));
                return new Map(marked.flatMap(({ record, without }, k) => (!held[2 * k]! && held[2 * k + 1]! ? [[record, without] as const] : [])));
            };
            const keyed = async (answered: Answered, answeredAll: Promise<void>): Promise<Answered> => {
                const of = markedIn(answered, day);
                if (of.length === 0) return answered;
                marked.push(...of);
                await answeredAll;
                return inOtherWriting(answered, await (others ??= asHeld()));
            };
            return readSections(asked, {
                ask: async ({ of, ...call }, timeoutMs) => askForRecords(model, {
                    ...input(of.section), types: of.types, project: ports.project, timeoutMs, asked: { ...call, said: document.source === 'said' },
                }).catch((error: unknown) => {
                    ended.now ||= endsAll(error);
                    throw error;
                }),
                // A write past the masker's bounds, or past its time, is cut smaller there (records.ts, maskedInChunks); any other refusal ends the attempt.
                mask: async ({ at, section }, answered, answeredAll) => {
                    let chunk = 0;
                    try {
                        return await maskRecords((derived, from) => {
                            const family = derivedFamily(job.documentId, job.version, `records:${at}${label}:${chunk++}`);
                            return masking(() => (ended.now ? Promise.reject(new SectionsEnded()) : ports.leftMs(AFTER_MASKINGS) <= 0 ? Promise.reject(new PartTooLate())
                                : masker(family, `${RECORDS_CALLER}${job.documentId}`, derived, from)));
                        }, input(section), await keyed(answered, answeredAll), units);
                    } catch (error) {
                        if (!(error instanceof PartTooLate)) ended.now = true;
                        throw error;
                    }
                },
                leftMs: () => ports.leftMs(AFTER_CALLS), pause: ports.pause, leadMs: ports.leadMs, triedAgain: job.attempt < INGEST_JOB_ATTEMPTS,
            }, MAX_VERSION_RECORDS);
        };
        // What was read, its records within a version's bound, each with its vector: of its texts as they are stored, retyped when the masker answered, asked once.
        const vectored = async (read: Omit<Extracted, 'vectors'>, held: Extracted['vectors'] = new Map()): Promise<Extracted> => {
            const { pieces, cut } = bounded(read.pieces);
            const records = pieces.flatMap((piece) => piece.read.records).filter((record) => !held.has(record));
            const vectors = records.length === 0 ? [] : await ports.embedRecords(records.map((record) => record.vectorText));
            return { ...read, pieces, cut: new Set([...read.cut, ...cut]), vectors: new Map([...held, ...records.map((record, index) => [record, vectors[index]!] as const)]) };
        };
        // Kept under the mark and the source it read, while the records' switch is on and each of their types stands (standsUnder); else read again whole.
        const kept = moved !== null && moved.mark === mark && moved.fingerprint === fingerprint && source.recordExtraction && standsUnder(moved, holders) ? moved : null;
        moved = null;
        let extracted: Extracted;
        const typedRecords = document.typedRecords;
        if (typedRecords !== null) {
            // A typed write: its records in flight under their version, no schema step and no model; a version gone since writes none, counted.
            const read = source.typedContract === null ? null : typedRows({
                type: source.typedContract, records: typedRecords.records, passages: source.passages, documentId: job.documentId,
                day,
            });
            const pieces = read === null ? [] : [{ of: null, read }];
            extracted = await vectored({
                mark, fingerprint, generation: source.material.registryGeneration, created: [], vocabularyOfCreated: new Map(), typesRefused: {},
                atBound: false, pieces, unread: new Set(), inPart: new Set(), cut: new Set(), failure: null, refusedSince: read === null ? typedRecords.records.length : 0,
                stopped: [], readUnder: ids,
            });
        } else if (kept === null) {
            // The schema step on the catalog read, then the sections read with the types it chose.
            let created: readonly TypeContract[] = [];
            let vocabularyOfCreated: Extracted['vocabularyOfCreated'] = new Map();
            let typesRefused: SchemaCounts['refused'] = {};
            let atBound = false;
            let pieces: Piece[] = [];
            const everySection = all.map((_, at) => at);
            let unread: readonly number[] = source.recordExtraction ? [] : everySection;
            let inPart: readonly number[] = [];
            let failure: ModelCallFailure | null = null;
            if (source.recordExtraction && source.passages.length > 0) {
                const own = catalog.filter((type) => type.createdByKind === writer.kind && type.createdBy === writer.id).length;
                atBound = own >= TYPES_A_WRITER_CREATES;
                let proposal = 0;
                const choice = await chooseTypes({
                    model: answering(ports.model, mark),
                    maskDerived: (derived, from) => masker(derivedFamily(job.documentId, job.version, `type:${proposal++}`), `${SCHEMA_CALLER}${job.documentId}`, derived, from),
                    sourceWithin: (from) => withinSourceBudget(source.material, from),
                }, {
                    catalog, brief, passages: source.passages, documentId: job.documentId, project: ports.project, briefWrite, briefEntries: source.briefEntries,
                    room: Math.max(0, TYPES_A_WRITER_CREATES - own),
                });
                created = choice.create;
                vocabularyOfCreated = choice.vocabulary;
                typesRefused = choice.counts.refused;
                const byName = new Map(catalog.map((type) => [`${type.typeName}:${type.version}`, type]));
                const types = [...choice.use.map((ref) => byName.get(`${ref.typeName}:${ref.version}`)!).filter((type) => type !== undefined), ...choice.create];
                if (types.length > 0) {
                    // A section is read with the brief where its source holds the brief and every page the brief names (sourceOfSection),
                    // without it where its own pages alone are within the masker's budget, as a version's sections are whose brief is past
                    // it (brief.ts); past the stage's limit, or its own pages past the budget, it is unread: counted, and no model asked.
                    const readable = everySection.filter((at) => at < limit && (withBrief(all[at]!) || withinSourceBudget(source.material, sourceOfSection(all[at]!, null, null))));
                    const reading = readable.length === 0 ? null : await readAll(readable.map((at) => ({ at, section: all[at]!, types })), '');
                    pieces = (reading?.read ?? []).map(({ of, records }) => ({ of, read: records }));
                    unread = everySection.filter((at) => !readable.includes(at) || reading?.unread.includes(at) === true);
                    inPart = reading?.inPart ?? [];
                    failure = reading?.failure ?? null;
                } else {
                    // No type to read a section with -- none used, every proposal refused, or none made --: every section unread, counted.
                    unread = everySection;
                }
            }
            extracted = await vectored({
                mark, fingerprint, generation: source.material.registryGeneration, created, vocabularyOfCreated, typesRefused, atBound, pieces, unread: new Set(unread),
                inPart: new Set(inPart), cut: new Set(), failure, refusedSince: 0, stopped: [], readUnder: ids,
            });
        } else {
            // Only the catalog moved since the attempt kept: its records of a contract the catalog still holds, and takes a text's records under, are
            // kept as read, their maskings, epochs and claims held at the commit as any. A type it creates whose name another stage took is joined
            // where their contracts agree (schemaStep.ts, joins), else refused and its records dropped, counted; so are those of a version closed
            // since, but where the type has a later one open, under which they are read. The records of each name joined, or whose version is
            // another, are generated again alone, each of their sections with those types.
            const again = new Map<string, CatalogType>();
            const refused = new Map<string, TypeRefusal>();
            const records = kept.pieces.flatMap((piece) => piece.read.records);
            const creates = new Map(kept.created.map((type) => [type.typeName, type] as const));
            for (const [name, version] of new Map([...kept.created.map((type) => [type.typeName, type.version] as const), ...records.map((record) => [record.memoryType, record.typeVersion] as const)])) {
                const [holder, created] = [holders.get(name), creates.get(name)];
                if (holder === undefined) continue;
                // What they were read under stands where the stage did not create it and it is open: the newest version by the state read, one before it unless the commit said closed.
                const stands = created === undefined && (holder.version === version ? holder.state !== 'closed' : !kept.stopped.some((one) => one.typeName === name && one.version === version));
                if (stands) continue;
                if (holder.state === 'closed') refused.set(name, 'closed');
                else if (created !== undefined && !joins(holder, created)) refused.set(name, 'incompatible_contract');
                else again.set(name, holder);
            }
            const gone = new Set(refused.keys());
            const changed = new Set([...again.keys(), ...gone]);
            const refusedNow: Partial<Record<TypeRefusal, number>> = {};
            for (const why of refused.values()) refusedNow[why] = (refusedNow[why] ?? 0) + 1;
            // Each section holding a record of a name joined, with those names: read again for them alone, its first reading less them. What a first reading
            // said of the passages stands beside what this one says.
            const names = new Map(kept.pieces.map((piece) => [piece, new Set(piece.read.records.map((record) => record.memoryType).filter((name) => again.has(name)))] as const));
            const asked = kept.pieces.flatMap((piece) => (piece.of === null || names.get(piece)!.size === 0 ? [] : [{ ...piece.of, types: [...names.get(piece)!].map((name) => again.get(name)!) }]));
            const reading = asked.length === 0 ? null : await readAll(asked, `:again:${restart}`);
            const regenerated = (reading?.read ?? []).map(({ of, records: read }) => onlyOf({ of, read }, new Set(of.types.map((type) => type.typeName))));
            const keptPieces = kept.pieces.map((piece) => (names.get(piece)!.size === 0 ? refusing(piece, gone) : replacing(refusing(piece, gone), names.get(piece)!)));
            extracted = await vectored({
                ...kept, created: kept.created.filter((type) => !changed.has(type.typeName)),
                typesRefused: refusalsOf(kept.typesRefused, refusedNow),
                // What the first reading gave of a section holds of its other types: one whose names were not read again is read in part.
                inPart: new Set([...kept.inPart, ...reading?.unread ?? [], ...reading?.inPart ?? []]), failure: reading?.failure ?? kept.failure,
                pieces: [...keptPieces, ...regenerated], refusedSince: kept.refusedSince + records.filter((record) => refused.has(record.memoryType)).length, stopped: [],
                readUnder: ids,
            }, kept.vectors);
        }
        const publication = document.spacePublication as { readonly sourceDigest?: string } | null;
        const [unread, inPart] = [extracted.unread.size, new Set([...extracted.inPart, ...extracted.cut]).size];
        try {
            const committed = await runStage(ports.db, job, ports.now, mark, async (stage) => {
                // The types first, under the writer's lock, so that the records and the residue the version's row holds are of those admitted: a
                // typed write's none, its version the catalog's, which its source reads alone (no base type to seed).
                const { inserted, taken, bound } = await stage.insertTypes(typedRecords === null ? seeded : [], extracted.created, writer);
                const asRead = extracted.pieces.flatMap((piece) => piece.read.records);
                // A type it creates whose name another stage took: the contract its records were extracted under is no longer the catalog's --
                // the stage reads again (above).
                if (taken.length > 0) throw new CatalogMoved();
                // A type past its writer's bound, which another of the writer's stages reached since this one read the catalog: refused, counted;
                // its records dropped, counted; the others written.
                const past = new Set(bound);
                const pieces = extracted.pieces.map((piece) => refusing(piece, past));
                const records = pieces.flatMap((piece) => piece.read.records);
                const refusedSince = extracted.refusedSince + asRead.length - records.length;
                const typesRefused = refusalsOf(extracted.typesRefused, past.size === 0 ? {} : { bound: past.size });
                const coverage = Object.fromEntries(coverageOf(source.passages, records)
                    .map((table) => [String(table.tableNo), { lines: table.lines, numbered: table.numbered, recorded: table.recorded }]));
                const recordsResidue = residueOf(all.length, unread, inPart, pieces, typesRefused, refusedSince, extracted.atBound);
                // A records write saved where a record of it is kept, its records naming it: one none of whose records is kept -- each refused
                // after its masking, its unit key past its bounds, a value of a write the core never sent, or its type refused -- saves none, so
                // that no namespace is reserved that no row names, which no replacement would find (documentStages.ts, replaceVersion); and one
                // saved claims the identities its kept records name, and no other (above, A RECORD IS COMPOSED AS IT IS STORED).
                const writes = [...new Set(extracted.pieces.flatMap((piece) => piece.read.writes))].flatMap((write) => {
                    const named = records.filter((record) => record.tier3Ns === write.namespace);
                    return named.length === 0 ? [] : [namedOnly(write as MaskedDerivedWrite, named.flatMap((record) => record.tags))];
                });
                const recordsDropped = pieces.reduce((dropped, piece) => dropped + piece.read.counts.answered - piece.read.counts.kept, 0) + refusedSince;
                // A version whose row moved since the stage read it commits none of the types it inserted: the stage reads again.
                if (!await stage.transitionToLater(3, mark, fingerprint, { coverage, recordsResidue, typedRecords: null }, extracted.generation, records.length === 0 ? 'none' : 'written')) {
                    return inserted.length === 0 ? null : stage.unmovedAfterWriting(mark);
                }
                await stage.gate(writes.map((write) => write.epoch));
                // Each section's derived write saved, its claim's verdict the one its records were retyped and embedded by, or the
                // stage reads again: a type corrected since the stage read the registry's (above, A RECORD IS COMPOSED AS IT IS STORED).
                for (const write of writes) if (!heldAsRead(write, await stage.saveDerivedWrite(write))) throw new TypesCorrected();
                const rows = records.map((record, index) => recordRow(job, index, record, extracted.vectors.get(record)!, mark, fingerprint, publication));
                // A text's records, where each of their types is the one they were read under and still takes them, held to the commit; a typed write's as its door admitted them.
                await stage.insertRecords(rows.map((row) => ({ ...row.memory, source: document.source })), rows.flatMap((row) => row.participants), typedRecords === null ? extracted.readUnder : null);
                // Each kept record's vocabulary and each created type's this stage inserted: the base vocabulary was masked by no call, and has none.
                const ofCreated = new Set(extracted.created.map((type) => `${type.typeName}:${type.version}`));
                await stage.recordsVocabulary(rows.map((row, index) => ({ memoryId: row.memory.memoryId, ...records[index]!.vocabulary, tags: row.memory.tags })),
                    inserted.filter((type) => ofCreated.has(`${type.typeName}:${type.version}`))
                        .map((type) => ({ typeName: type.typeName, version: type.version, ...(extracted.vocabularyOfCreated.get(type.typeName) ?? { entries: [], uncounted: [] }) })));
                // Whose the values of each passage are, by all that the attempt's readings said of it, together, and by whether a call read the whole of its section.
                const heard = new Map<number, PassageSaid[]>();
                for (const piece of extracted.pieces) for (const [ordinal, said] of piece.read.passages) heard.set(ordinal, [...heard.get(ordinal) ?? [], said]);
                const short = new Set(extracted.pieces.flatMap(({ of }) => (of !== null && extracted.inPart.has(of.at) ? of.section.map(({ ordinal }) => ordinal) : [])));
                await stage.attributePassages(new Map(source.passages.flatMap((passage) => (heard.has(passage.ordinal)
                    ? [[passage.ordinal, subjectsOf(passage, heard.get(passage.ordinal)!, !short.has(passage.ordinal))] as const] : []))));
                // A typed write left with no record in flight, each taken by an erasure (storeErasure.ts, leftInPlace), says so.
                return { written: records.length, recordsDropped, ...(typedRecords?.records.length === 0 ? { taken: true as const } : {}) };
            });
            if (committed.kind === 'marked' || committed.kind === 'moved') continue;
            if (committed.kind !== 'committed') return { kind: committed.kind };
            const { written, recordsDropped } = committed.value;
            return {
                kind: 'committed', written, ...(recordsDropped === 0 ? {} : { recordsDropped }),
                ...(unread + inPart === 0 ? {} : { unread: { sections: all.length, unread, inPart, failure: extracted.failure } }),
            };
        } catch (error) {
            if (error instanceof StageRefused) return { kind: 'refused', outcome: { reason: error.reason } };
            // A contract some of its records were extracted under no longer the catalog's, or no longer a text's: the stage reads again, generating those alone;
            // and everything where the type is left to typed writes (standsUnder), or is gone, as where the records' keys refuse the commit for it (below).
            if (error instanceof CatalogMoved) {
                if (!error.withdrawn) moved = { ...extracted, stopped: error.stopped };
                continue;
            }
            // A rotation of the Space's epoch, or a type corrected since the stage read it: the stage reads and generates again.
            if (error instanceof StageEpochStale || error instanceof TypesCorrected) continue;
            if (error instanceof StageStoreFailure && (error.code === 'GB002' || error.code === '57014')) continue;
            // A type its records name withdrawn by a deletion that left it no user, its row gone at this stage's commit: the stage reads
            // its catalog again, and its schema step chooses or creates again (repositories/createdTypes.ts).
            if (error instanceof StageStoreFailure && error.code === '23503' && (error.constraint === 'memories_type_fk' || error.constraint === 'memories_type_id_fk')) continue;
            throw error;
        }
    }
    throw new StageKeptMoving();
}

/** A record as its rows: core.memories with the record's contract, and its participants, each on its own row by its place. */
function recordRow(job: StageJob, index: number, record: RecordRow, vector: readonly number[], mark: number, fingerprint: string, publication: { readonly sourceDigest?: string } | null) {
    const memoryId = recordMemoryId(job.documentId, job.version, index);
    const spacePublication = publication === null || typeof publication.sourceDigest !== 'string' ? null
        : spacePublicationOf({ projectId: job.projectId, clusterId: job.clusterId, ownerId: job.owner.id, memoryId, sourceDigest: publication.sourceDigest });
    return {
        memory: {
            projectId: job.projectId, clusterId: job.clusterId, memoryId, ownerKind: job.owner.kind, ownerId: job.owner.id,
            memoryType: record.memoryType, typeVersion: record.typeVersion, content: record.statement, extractedFields: record.fields,
            entityAnchors: [...record.tags], spacePublication, tier3Ns: record.tier3Ns,
            documentId: job.documentId, documentVersion: job.version, sourceFingerprint: fingerprint, passageOrdinal: record.passageOrdinal,
            evidence: record.evidence, evidenceSpan: record.evidenceSpan === null ? null : `[${record.evidenceSpan.start},${record.evidenceSpan.end})`,
            eventPeriod: record.eventPeriod === null ? null : daterangeText(record.eventPeriod), eventPeriodLabel: record.eventPeriod?.label ?? null,
            unitKey: record.unitKey, valueSubjects: record.valueSubjects, tags: [...record.tags], erasureKeys: [...record.erasureKeys], pieceKeys: [...record.pieceKeys],
            asserts: record.asserts, markFields: record.markFields, recordMac: record.recordMac ?? null,
            erasureMark: mark, vector: [...vector], embeddingModel: EMBEDDING_SPACE_STAMP,
        },
        participants: record.participants.map((p) => ({
            projectId: job.projectId, clusterId: job.clusterId, memoryId, ordinal: p.ordinal, participant: p.participant, role: p.role,
            rolePeriod: p.rolePeriod === null ? null : daterangeText(p.rolePeriod), rolePeriodLabel: p.rolePeriod?.label ?? null,
        })),
    };
}
