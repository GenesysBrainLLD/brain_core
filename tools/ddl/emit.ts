// `./tools/emit-ddl` -- writes services/core/db/ddl.sql and grants.sql from the schema.
//
// The schema in services/core/src/schema/ is the source; these two files are its rendering, and services/core/src/schema/emit.ts is
// the one place that renders them. This module only reads the inputs that are not tables -- the functions the CHECKs call and the
// mutual foreign keys -- and writes the result. Run it after any change to the schema and commit what it writes: gate 15
// (`./tools/check-ddl`) refuses a committed pair that is not this output, byte for byte. Deterministic: same schema, same bytes.
//
// Before it writes, it reads the schema's text as gate 15's fourth check does (./escapes.ts): a backslash JavaScript consumes before
// Drizzle sees the text stops it at its file, line and column, and nothing is written. The emission of such a schema holds the loss
// byte for byte, so that the first three checks would pass it, and gate 15 would refuse it only once it was written.

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emitDdl, emitGrants, type DeferredForeignKey, type DeferredTrigger } from '../../services/core/src/schema/emit.ts';
import { CONTRACT_SQL, CONTRACT_TS, VECTORS_SQL, contractSql, contractTypeScript, contractVectors, vectorsSql } from './contract.ts';
import { escapeFailures } from './escapes.ts';

/** The schema's directory: the emitter loads its entry point, and the emitter and gate 15 read its text for a lost backslash. */
export const SCHEMA_DIR = 'services/core/src/schema';

export const DDL = 'services/core/db/ddl.sql';
export const GRANTS = 'services/core/db/grants.sql';

/** core.all_distinct(text[]): SQL copied into the DDL as it is. */
export const ALL_DISTINCT = 'services/core/db/all_distinct.sql';

/** core.all_match(text[], text, int4range): SQL copied into the DDL as it is. */
export const ALL_MATCH = 'services/core/db/all_match.sql';

/** core.distinct_within(text[], integer): how many distinct values two lists name together, bounded. SQL copied as it is. */
export const DISTINCT_WITHIN = 'services/core/db/distinct_within.sql';

/** core.raise_gb(text, text): the refusals the ingest's statements raise from inside themselves. SQL copied as it is. */
export const RAISE_GB = 'services/core/db/raise_gb.sql';

/** core.type_contract_ok(jsonb, jsonb, jsonb, jsonb, text, jsonb, text): the rules of a type's contract a CHECK cannot write inline, rendered of their description (./contract.ts). */
export const TYPE_CONTRACT_OK = CONTRACT_SQL;

/** core.value_subjects_ok(jsonb, text[]): the form of a row's attribution of its Tier 3 values, its subjects among the row's handles. SQL copied as it is. */
export const VALUE_SUBJECTS_OK = 'services/core/db/value_subjects_ok.sql';

/** core.mention_lookup_ok(jsonb, text[]): the form of a passage's lookup pairs, each its person among the row's tags. SQL copied as it is. */
export const MENTION_LOOKUP_OK = 'services/core/db/mention_lookup_ok.sql';

/** core.ascending_set(jsonb): a JSON array of strings in its canonical order, each once -- a unit key's participants. SQL copied as it is. */
export const ASCENDING_SET = 'services/core/db/ascending_set.sql';

/** core.erasure_mark_born(): the function of the projects' constraint trigger that writes a project's row of its erasure mark at its commit. SQL copied as it is. */
export const ERASURE_MARK_BORN = 'services/core/db/erasure_mark_born.sql';

/** core.deletion_counter_born(): the function of the Spaces' constraint trigger that writes a Space's row of its deletion counter at its commit. SQL copied as it is. */
export const DELETION_COUNTER_BORN = 'services/core/db/deletion_counter_born.sql';

/** core.tags_hold(text[], text[], text): whether a row's tags hold every identity its texts name, the CHECKs' pattern given. SQL copied as it is. */
export const TAGS_HOLD = 'services/core/db/tags_hold.sql';

/** core.source_fingerprint(text, text): the fingerprint of the passages a document holds, in its one recipe. SQL copied as it is. */
export const SOURCE_FINGERPRINT = 'services/core/db/source_fingerprint.sql';

/** core.fingerprint_holds(): the function of the documents' constraint triggers that hold a first stage's fingerprint to its passages. SQL copied as it is. */
export const FINGERPRINT_HOLDS = 'services/core/db/fingerprint_holds.sql';

/** core.transition_noted(): the function of the documents' constraint triggers that note a transition in its transaction. SQL copied as it is. */
export const TRANSITION_NOTED = 'services/core/db/transition_noted.sql';

/** core.written_in_a_transition(): the function of the stores' constraint triggers, a row of a stage against its document's transition. SQL copied as it is. */
export const WRITTEN_IN_A_TRANSITION = 'services/core/db/written_in_a_transition.sql';

/** core.space_lexicon_made(), _gone() and _tidied(key): a Space's partitions of core.passage_lexicon and core.record_vectors, and its BM25 index. SQL copied as it is. */
export const SPACE_LEXICON = 'services/core/db/space_lexicon.sql';

/** core.index_leftover_dropped(text): what a concurrent rebuild of an index, cut short, left beside it, dropped by the service's upkeep. SQL copied as it is. */
export const INDEX_LEFTOVER = 'services/core/db/index_leftover.sql';

/** core.lexical_query(text): a question's words, each lexeme once, as the search statement hands them to BM25. SQL copied as it is. */
export const LEXICAL_QUERY = 'services/core/db/lexical_query.sql';

/** core.vocabulary_counted(): the function of the units' constraint triggers that keep a project's vocabulary's counts at the commit. SQL copied as it is. */
export const VOCABULARY_COUNTED = 'services/core/db/vocabulary_counted.sql';

/** core.change_ticketed(): the function of the change rows' constraint triggers that stamp a change with its project's commit order. SQL copied as it is. */
export const CHANGE_TICKETED = 'services/core/db/change_ticketed.sql';

/** core.document_fence_key(...), the digest a deleted document's fence names its source by; core.document_fence_refuses(...) and core.document_fenced(...), whether the fence refuses a write, on its statement's snapshot and on one of its own. SQL copied as it is. */
export const DOCUMENT_FENCED = 'services/core/db/document_fenced.sql';

/** core.unit_front(...) and core.replacements_held(jsonb): what holds of a unit at a day by the rule of proof, which the reads of what holds call once a unit. SQL copied as it is. */
export const UNIT_FRONT = 'services/core/db/unit_front.sql';

/** The functions the CHECKs, the triggers and the ingest's statements call, in the order the DDL creates them. */
export const FUNCTIONS = [
    ALL_DISTINCT, ALL_MATCH, DISTINCT_WITHIN, RAISE_GB, TYPE_CONTRACT_OK, VALUE_SUBJECTS_OK, MENTION_LOOKUP_OK, ASCENDING_SET, ERASURE_MARK_BORN, DELETION_COUNTER_BORN, TAGS_HOLD, SOURCE_FINGERPRINT,
    FINGERPRINT_HOLDS, TRANSITION_NOTED, WRITTEN_IN_A_TRANSITION, SPACE_LEXICON, INDEX_LEFTOVER, LEXICAL_QUERY, VOCABULARY_COUNTED, CHANGE_TICKETED, DOCUMENT_FENCED, UNIT_FRONT,
];

/** The foreign keys checked at COMMIT, which Drizzle cannot declare: each entry's note says why. */
export const DEFERRED = 'services/core/db/deferred-foreign-keys.json';

/** The constraint triggers, which Drizzle cannot declare: a row against another table's row at the commit. */
export const TRIGGERS = 'services/core/db/deferred-triggers.json';

/**
 * The repository whose schema services/core/src/schema/emit.ts imports. The inputs are read from
 * the same tree, never from the working directory: the tables come from where that module lives,
 * and a gate that read the files of one tree against the tables of another would compare nothing.
 */
export const REPO = join(import.meta.dirname, '..', '..');

/** What the schema emits, by the path it is committed at; and the rule of a type's contract, its two validators and its vectors' rows. */
export function emitted(repo: string = REPO): Map<string, string> {
    const contract = contractSql();
    const functions = FUNCTIONS.map((file) => (file === TYPE_CONTRACT_OK ? contract : readFileSync(join(repo, file), 'utf8')));
    const deferred: unknown = JSON.parse(readFileSync(join(repo, DEFERRED), 'utf8'));
    if (!Array.isArray(deferred)) throw new Error(`${DEFERRED}: expected an array of foreign keys`);
    const triggers: unknown = JSON.parse(readFileSync(join(repo, TRIGGERS), 'utf8'));
    if (!Array.isArray(triggers)) throw new Error(`${TRIGGERS}: expected an array of constraint triggers`);
    return new Map([
        [DDL, emitDdl({ functions, deferred: deferred as DeferredForeignKey[], triggers: triggers as DeferredTrigger[] })],
        [GRANTS, emitGrants()],
        [TYPE_CONTRACT_OK, contract],
        [CONTRACT_TS, contractTypeScript()],
        [VECTORS_SQL, vectorsSql(contractVectors(repo))],
    ]);
}

// Run as a script, not when imported, compared as real paths: see the same guard in ./check.ts.
const invoked = process.argv[1];
if (invoked !== undefined && existsSync(invoked) && realpathSync(invoked) === realpathSync(import.meta.filename)) {
    const { failures } = escapeFailures(REPO, SCHEMA_DIR);
    if (failures.length) {
        process.stderr.write(`${failures.join('\n')}\n\nemit-ddl: ${failures.length} failure(s), nothing written\n`);
        process.exit(1);
    }
    for (const [file, text] of emitted()) {
        writeFileSync(join(REPO, file), text, 'utf8');
        process.stdout.write(`emit-ddl: wrote ${file} (${Buffer.byteLength(text, 'utf8')} bytes)\n`);
    }
}
