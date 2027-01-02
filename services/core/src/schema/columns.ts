// The column vocabulary every table in this schema is built from. Drizzle is the one source of a table's shape: nothing writes a second
// definition beside it, since a second one, kept in step by hand, can look authoritative while tables live outside it.

import { sql, type SQL } from 'drizzle-orm';
import { customType } from 'drizzle-orm/pg-core';
import { WORD_KEY_FORM, WORD_KEYS_MOST } from '../../../../packages/masker-wire/src/wordKeys.ts';

/** The classes in an identity's HMAC message: every name is one class, so that a type does not split an identity. */
export const ENTITY_CLASSES = ['name', 'email', 'phone', 'identifier', 'domain'] as const;

/**
 * The prefixes of a Tier 1 or 2 tag: gbtag/1's set (packages/gbtag/src/grammar.ts), in a list of the schema's own since gate 15
 * refuses the schema any import out of its directory; services/core/src/ingest/tags.test.ts holds the two equal.
 */
export const ENTITY_TYPES = ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN'] as const;

/**
 * Why a third stage's schema step refuses a proposed type (services/core/src/ingest/document/schemaStep.ts, TypeRefusal): a closed
 * list, so that a refusal says nothing of what the model wrote; a version's records' residue counts its refusals by these names alone.
 */
export const TYPE_REFUSALS = [
    'malformed', 'name_format', 'name_reserved', 'standard', 'description', 'field_reserved', 'fields', 'unit_key', 'personal_values', 'period',
    'succession', 'subject', 'reference', 'holds_tag', 'holds_key', 'identifier_masked', 'identifier_clear', 'description_clear', 'too_long',
    'incompatible_contract', 'bound', 'closed',
] as const;

// The embedding columns keep FULL precision and the half precision lives in the INDEX: the HNSW index is built on the expression
// `(embedding::halfvec(<width>))` with `halfvec_cosine_ops`, so that the lossy choice is the index's, a DROP and a CREATE, and the
// column, the irreversible artifact, keeps everything: fp32 to fp16 is a cast, fp16 to fp32 is a lie.

/**
 * The schema pgvector lives in, pg_textsearch beside it, which grants.sql gives every service's role USAGE on: the DDL makes its tables
 * under the catalog's path alone, so every name of pgvector's a declaration writes -- a type, an operator class -- names this schema.
 */
export const PGVECTOR_SCHEMA = 'extensions';

export const halfvec = customType<{
    data: number[];
    driverData: string;
    config: { dimensions: number };
}>({
    dataType(config) {
        if (!config?.dimensions) throw new Error('halfvec: dimensions is required');
        return `${PGVECTOR_SCHEMA}.halfvec(${config.dimensions})`;
    },
    toDriver(value) { return `[${value.join(',')}]`; },
    fromDriver(value) { return JSON.parse(value) as number[]; },
});

/**
 * The stored embedding type. Full precision, EMBEDDING_DIMENSIONS wide, never indexed directly — the
 * HNSW index is on the halfvec cast of it. Nullable everywhere: a NULL embedding is a row whose vector
 * is still to compute.
 */
export const vector = customType<{
    data: number[];
    driverData: string;
    config: { dimensions: number };
}>({
    dataType(config) {
        if (!config?.dimensions) throw new Error('vector: dimensions is required');
        return `${PGVECTOR_SCHEMA}.vector(${config.dimensions})`;
    },
    toDriver(value) { return `[${value.join(',')}]`; },
    fromDriver(value) { return JSON.parse(value) as number[]; },
});

/**
 * Postgres `bytea`. Drizzle has no builder for it, and a ciphertext kept as base64 `text` pays a 33% size tax in a type that lets a
 * non-ciphertext be written. These are opaque bytes the server never decrypts, so they are bytes.
 */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
    dataType() { return 'bytea'; },
});

/**
 * Postgres `daterange`, which Drizzle has no builder for: a period of days, kept canonical as `[first,day after the last)`; an open end is an
 * unbounded upper bound, never a bound at infinity, which the stores' CHECKs refuse, and a period nobody stated is NULL, never an unbounded
 * range: "unknown" and "open" are different answers.
 */
export const daterange = customType<{ data: string; driverData: string }>({
    dataType() { return 'daterange'; },
});

/** Postgres `int4range`, which Drizzle has no builder for: a span of characters of a text, `[start,end)`. */
export const int4range = customType<{ data: string; driverData: string }>({
    dataType() { return 'int4range'; },
});

/**
 * The embedding width, 1,536 dimensions of `text-embedding-3-large`, which `vector` indexes; a third of the space every row is stamped with
 * (services/core/src/embedding/space.ts), so another width is another space, every stored vector stale. Written here alone, the settings' held to it.
 */
export const EMBEDDING_DIMENSIONS = 1536;

/**
 * The HNSW operator class: cosine compares directions and needs no vector of unit norm, which no module here makes, where under `<#>` a
 * vector not of unit norm would rank by its magnitude.
 */
export const EMBEDDING_OPS = 'halfvec_cosine_ops' as const;

/**
 * What `String.prototype.trim` removes, as escapes the regex engine reads: listed, not named, since a named class such as `[[:space:]]`
 * is the collation's, and no collation gives this one. Read by notBlank, whether anything is left, which
 * stringRules.test.ts holds to trim() on every code point in a session's subject and in a barrier's, by NOT_IN_A_WORD and by keysSelf.
 */
export const TRIMMED = '\\u0009-\\u000d\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff';

/** `!!value.trim()`: the value holds a character trim() keeps, so it is not blank. */
export const notBlank = (column: string): SQL => sql.raw(`${column} ~ '[^${TRIMMED}]'`);

/**
 * The surface's `z.string().min(n)`, counted as it counts, in UTF-16 units, where char_length counts code points: a value's units are its code points and,
 * once more, its characters outside the basic plane; between parentheses, so that a constraint ANDing it reads it as one term.
 * services/core/src/repositories/stringRules.test.ts holds every constraint written with it to its rule, on every code point.
 */
export const atLeastUnits = (column: string, n: number): SQL => sql.raw(`(char_length(${column}) >= ${n} OR `
    + `char_length(${column}) + char_length(regexp_replace(${column}, '[^\\U00010000-\\U0010ffff]', '', 'g')) >= ${n})`);

/**
 * A grammar of a list's elements: the pattern each element matches, anchored, and the lengths it may have, in characters, as an int4range:
 * a pattern's {m,n} counts to 255 and costs far more than the range, and a range with no upper bound says there is none.
 */
export type ElementGrammar = { readonly pattern: string; readonly lengths: string };

/**
 * Every element of the list `column` holds to `grammar` (core.all_match, services/core/db/all_match.sql), each element read: a pattern on the
 * elements joined would pass one element holding two sources for two. The pattern and the range are literals of each call: the function is
 * STRICT, and a NULL argument would make it, and the CHECK, pass.
 */
export const elementsMatch = (column: string, grammar: ElementGrammar): SQL =>
    sql.raw(`core.all_match(${column}, '${grammar.pattern}', '${grammar.lengths}'::int4range)`);

/** The value of `column`, one, holds to `grammar`, as core.all_match holds an element: its pattern, and its length in characters in the range. */
export const matchesGrammar = (column: string, grammar: ElementGrammar): SQL =>
    sql.raw(`(${column} ~ '${grammar.pattern}' AND pg_catalog.char_length(${column}) <@ '${grammar.lengths}'::int4range)`);

/**
 * A Space's id in a list of them, as clusters_cluster_id_format holds one, in its two terms: ASCII letters, digits, `_` and `-`, in the
 * pattern, and 1 to 128 of them, in the range. Postgres matches a counted repetition some forty times slower than `+`, which a write
 * pays at each element.
 */
export const SPACE_ID: ElementGrammar = { pattern: '^[A-Za-z0-9_-]+$', lengths: '[1,128]' };

/** The tag of one of `types`, as gbtag/1 writes a Tier 1 or 2 tag: its type, '_' and 16 lowercase hex, in brackets; its lengths, the types'. */
function tagOf(types: readonly string[]): ElementGrammar {
    const lengths = types.map((type) => type.length + 19);
    return { pattern: `^\\[(${types.join('|')})_[0-9a-f]{16}\\]$`, lengths: `[${Math.min(...lengths)},${Math.max(...lengths)}]` };
}

/**
 * A tag of an identity, Tier 1 or 2 of gbtag/1's strict grammar (packages/gbtag/src/grammar.ts, TIER12), its hex counted in the pattern, the
 * types' lengths differing: what a store's list of the tags a row names holds, which an erasure finds the row by. Built of ENTITY_TYPES, the
 * schema's one list of them (services/core/src/ingest/tags.test.ts); storeHandleColumns.test.ts holds it to the package's grammar.
 */
export const IDENTITY_TAG: ElementGrammar = tagOf(ENTITY_TYPES);

/**
 * IDENTITY_TAG's pattern without its anchors: such a tag wherever it stands in a text, which core.tags_hold finds in a row's texts
 * (services/core/db/tags_hold.sql) to ask it among the row's tags. Written from IDENTITY_TAG,
 * never a second copy of the types (services/core/src/ingest/tags.test.ts); storeHandleColumns.test.ts holds it to gbtag/1's parse.
 */
export const IDENTITY_TAG_ANYWHERE: string = IDENTITY_TAG.pattern.replace(/^\^/, '').replace(/\$$/, '');

/**
 * A Tier 3 namespace, 64 bits in lowercase hex (services/masker/src/tags/namespace.ts), as tier3_namespaces_ns_format_chk holds the key:
 * an element of a derived write's sources (core.tier3_namespaces.sources), in its two terms, the class and the count, as core.all_match
 * takes them.
 */
export const NAMESPACE: ElementGrammar = { pattern: '^[0-9a-f]+$', lengths: '[16,16]' };

/**
 * A Tier 3 tag of gbtag/1's strict grammar (packages/gbtag/src/grammar.ts, TIER3): a value's type, its write's namespace and its counter,
 * 24 to 33 characters. What a passage lists of the values the masker marked a person's (core.passages.personal_tags); written here, since the
 * schema imports nothing out of its directory, and held to the package's grammar by storeHandleColumns.test.ts.
 */
export const TIER3_TAG: ElementGrammar = { pattern: '^\\[(AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\\]$', lengths: '[24,33]' };

/** An identity's id, 8 bytes in lowercase hex, as entity_identity_id_format_chk holds the registry's key: an element of a document's session's names. */
export const IDENTITY_ID: ElementGrammar = { pattern: '^[0-9a-f]+$', lengths: '[16,16]' };

/** A version's id, 16 bytes in lowercase hex, as documents_admission_chk holds the version open on a document: an element of a fence's open versions. */
export const VERSION_ID: ElementGrammar = { pattern: '^[a-f0-9]+$', lengths: '[32,32]' };

/** A document's version as an answer's sources name it: the store's id of the document, a colon, its version from 1. */
export const DOCUMENT_VERSION: ElementGrammar = { pattern: '^doc_[a-f0-9]{32}:[1-9][0-9]*$', lengths: '[38,47]' };

/** A version of the catalog as an answer's sources name it: its type's id, a colon, its version from 1. */
export const TYPE_VERSION: ElementGrammar = { pattern: '^typ_[a-f0-9]{24}:[1-9][0-9]*$', lengths: '[30,39]' };

/** A fact's id, of the core's reserved form, as core.memory_ids_fact_chk holds it: 16 bytes in lowercase hex, the first digit 8 to f. */
export const FACT_ID: ElementGrammar = { pattern: '^[89a-f][0-9a-f]+$', lengths: '[32,32]' };

/** The types of what has a name -- a person, an organisation, a place --, of ENTITY_TYPES: a name's tag's, and a release's (release-audits.ts). */
export const NAME_TYPES: readonly string[] = ENTITY_TYPES.filter((type) => type === 'PERSON' || type === 'ORGANIZATION' || type === 'LOCATION');

/** A tag of what has a name, the long form of a pair a document writes as one (core.written_as_one). */
export const NAME_TAG: ElementGrammar = tagOf(NAME_TYPES);

/**
 * What a word left in clear holds none of, as escapes for a bracket expression: a bracket, which opens a tag; a space, a control, a format
 * character or a default-ignorable code point, which a reader is not shown and which make two words look like one. Listed, not named:
 * `[[:space:]]` and `[[:cntrl:]]` follow the database's character type, and under LC_CTYPE C admit a no-break space and a line separator.
 */
export const NOT_IN_A_WORD = `\\[\\]${TRIMMED}\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u034f\\u0600-\\u0605\\u061c\\u06dd\\u070f`
    + '\\u0890\\u0891\\u08e2\\u115f-\\u1160\\u17b4-\\u17b5\\u180b-\\u180f\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u206f'
    + '\\u3164\\ufe00-\\ufe0f\\uffa0\\ufff0-\\ufffb\\U000110bd\\U000110cd\\U00013430-\\U0001343f'
    + '\\U0001bca0-\\U0001bca3\\U0001d173-\\U0001d17a\\U000e0000-\\U000e0fff';

/**
 * The erasure key of a name a profile left in clear: the masker's, opaque to the core, which holds its shape alone -- `ek1_` and 64 lowercase
 * hex, a prefix of its own, so that it never meets a lookup key (`ml1_`) nor a piece's key (`ec1_`).
 */
export const ERASURE_KEY: ElementGrammar = { pattern: '^ek1_[a-f0-9]+$', lengths: '[68,68]' };

/**
 * The key of a piece of a name left in clear -- one of its words, by which a surname alone written in clear elsewhere is found as a
 * candidate for an erasure --: the masker's, opaque, `ec1_` and 64 lowercase hex.
 * A candidate is never erased by this key alone: the masker confirms it, or the erasure's requester does.
 */
export const PIECE_KEY: ElementGrammar = { pattern: '^ec1_[a-f0-9]+$', lengths: '[68,68]' };

/** The key of a word of a person's name (the masker's docs/architecture/formats/tags.md, "mw1_"), from the wire's form (packages/masker-wire, WORD_KEY_FORM). */
export const WORD_KEY: ElementGrammar = {
    pattern: `^${WORD_KEY_FORM.prefix}[a-f0-9]+$`, lengths: `[${WORD_KEY_FORM.prefix.length + WORD_KEY_FORM.hexDigits},${WORD_KEY_FORM.prefix.length + WORD_KEY_FORM.hexDigits}]`,
};

/** The most word keys a name carries: the wire's own (packages/masker-wire, WORD_KEYS_MOST). */
export { WORD_KEYS_MOST };

/**
 * What an erasure writes in a person's place: gbtag/1's placeholder (packages/gbtag/src/grammar.ts, REDACTED), in the schema's own copy,
 * since the schema imports nothing out of its directory; storeHandleColumns.test.ts holds the two equal.
 */
export const REDACTED_PLACEHOLDER = '[REDACTED]';

/**
 * The length of a text an erasure may rewrite, each REDACTED_PLACEHOLDER counted as one: the placeholder takes the place of a tag, or of a name
 * in clear of one character or more, so a text the schema admitted is admitted rewritten, nothing cut to make room; it has no part that is
 * also its beginning, so two never overlap. A text so bounded is at most ten times its bound long.
 */
export const erasableLength = (column: string): string => `pg_catalog.char_length(pg_catalog.replace(${column}, '${REDACTED_PLACEHOLDER}', '_'))`;

/** The same measure of a JSON document's text, in bytes: an erasure rewrites its strings and the keys of its objects. */
export const erasableOctets = (expression: string): string => `pg_catalog.octet_length(pg_catalog.replace(${expression}, '${REDACTED_PLACEHOLDER}', '_'))`;

/**
 * A text an erasure may rewrite, each REDACTED_PLACEHOLDER a space, for a pattern to read: the placeholder's brackets are no tag's, and one must
 * not close what the text left open -- a `[X_ ` before a name in clear, which its `]` would make a tag's shape, refusing the erasure of a row
 * the schema admitted. A space matches no part of a tag or a key.
 */
export const withoutPlaceholder = (expression: string): string => `pg_catalog.replace(${expression}, '${REDACTED_PLACEHOLDER}', ' ')`;

/**
 * The kinds of an actor, a closed set: a subject, through its session; an API key, in nobody's name but its own; the deploy's operator. A
 * column named, in snake case, _kind or _kinds, and declared no other kind, is closed by a CHECK this list writes (actorKindIn):
 * actorKinds.test.ts holds the schema to it, tools/db/actors.sql the catalog.
 */
export const ACTOR_KINDS = ['subject', 'api_key', 'system'] as const;
export type ActorKind = typeof ACTOR_KINDS[number];

/** What a CHECK the list wrote closes: its column and the kinds it holds the column to. */
export type ActorKindsWritten = { readonly column: string; readonly kinds: readonly ActorKind[] };

/** Each CHECK the list wrote, by the object it returned: its provenance, never read off its text. */
const WRITTEN_FROM_THE_LIST = new WeakMap<SQL, ActorKindsWritten>();

/** The column a CHECK closes and its kinds, when the list wrote it; undefined for any other CHECK. */
export function writtenFromActorKinds(check: SQL): ActorKindsWritten | undefined {
    return WRITTEN_FROM_THE_LIST.get(check);
}

/**
 * `column` among `kinds`, each of ACTOR_KINDS and each once, as a CHECK writes it in the list's order: one compared alone, more as a list.
 * Recorded as written from the list and frozen whole -- the object, its chunks and their values --, so that what the record names cannot
 * change under it: Drizzle's `append` pushes into the object it is called on, and a property of it may be given another value.
 */
export function actorKindIn(column: string, kinds: readonly ActorKind[]): SQL {
    if (kinds.length === 0 || kinds.some((kind) => !(ACTOR_KINDS as readonly string[]).includes(kind)) || new Set(kinds).size !== kinds.length) {
        throw new TypeError(`an actor's kinds are among ${ACTOR_KINDS.join(', ')}, each once: ${kinds.join(', ')}`);
    }
    const ordered = ACTOR_KINDS.filter((kind) => kinds.includes(kind));
    const written = sql.raw(ordered.length === 1 ? `${column} = '${ordered[0]}'` : `${column} IN (${ordered.map((kind) => `'${kind}'`).join(',')})`);
    for (const chunk of written.queryChunks) {
        Object.freeze((chunk as { value?: unknown }).value);
        Object.freeze(chunk);
    }
    Object.freeze(written.queryChunks);
    Object.freeze(written);
    WRITTEN_FROM_THE_LIST.set(written, Object.freeze({ column, kinds: Object.freeze(ordered) }));
    return written;
}

/**
 * What a column of text, JSON, bytes, a list, a range or a vector holds, by who makes its values: each such column declares it (holds),
 * columnKinds.test.ts holding the schema to it. Of the product's own ANALYZE may sample: an id it mints or a client draws by the API's
 * grammar, one of a set it writes, a digest of a secret, a key or a request, a key it makes of ids, a count or a position it writes.
 */
export const SAMPLED_KINDS = ['id', 'closed', 'digest', 'key', 'count'] as const;

/**
 * What no ANALYZE samples: what a person, a client or a model wrote; a handle that stands for a person a text names; the account of whoever did a
 * thing, a subject or a key's lineage; an app's end user's own id; the owner of a row, the namespace it was written in, a subject, an app, or an app's
 * end user by her id beside it, and what names one; a secret, sealed bytes, a vector. The DDL sets its statistics target to 0 on its table, on a
 * partitioned parent and on each leaf (emit.ts; services/core/db/space_lexicon.sql), and so on an index's key that reads it, so that no statistic ever
 * keeps one of its values: a table left with no row is sampled by no later ANALYZE, and keeps its last sample.
 */
export const UNSAMPLED_KINDS = ['written', 'person', 'account', 'end_user', 'owner', 'secret', 'sealed', 'vector'] as const;
export type ColumnKind = typeof SAMPLED_KINDS[number] | typeof UNSAMPLED_KINDS[number];

/**
 * The kinds that may hold whoever writes, an account's subject and an app's end user's id apart. An index whose key reads one keeps copies of it past its
 * rows, which no VACUUM takes: the deletion that took them for good has it rebuilt (repositories/writerIndexes.ts).
 */
export const WRITER_KINDS = { account: ['account', 'owner'], endUser: ['owner', 'end_user'] } as const satisfies Readonly<Record<string, readonly ColumnKind[]>>;

/** The column `builder` makes, declared to hold `kind`: kept on its configuration, which Drizzle's column keeps from its builder. */
export function holds<B>(kind: ColumnKind, builder: B): B {
    (builder as unknown as { config: { holds?: ColumnKind } }).config.holds = kind;
    return builder;
}

/** What `column` is declared to hold, where it declares it. */
export function kindOf(column: object): ColumnKind | undefined {
    return (column as { config?: { holds?: ColumnKind } }).config?.holds;
}

/** Whether ANALYZE may sample `column`: it holds none of UNSAMPLED_KINDS. */
export function sampledColumn(column: object): boolean {
    const kind = kindOf(column);
    return kind === undefined || !(UNSAMPLED_KINDS as readonly string[]).includes(kind);
}

/** A conversation's id as the core mints it: 'conv_' and 24 lowercase hex (packages/seal, MINTED_CONVERSATION_ID), held equal by conversationColumns.test.ts. */
export const CONVERSATION_ID_FORMAT = '^conv_[a-f0-9]{24}$';

/** A key's id, unanchored: 'key_' and 24 lowercase hex, the actor's format the CHECKs of the admission's tables and of a turn's actor hold. */
export const KEY_ID = 'key_[a-f0-9]{24}';

/** Who creates a conversation, speaks a turn or publishes a fact a turn's gesture names: a member's session, or an app's key. */
export const CONVERSATION_ACTOR_KINDS = ['subject', 'api_key'] as const;
