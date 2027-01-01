// An identity's tags, as the rows may write it. A name has one id whatever its type (docs/architecture/formats/tags.md), and its type is the
// one that the first reading in a context gives it (registryWrite.ts, promotion): a row written before that one, off a card's words alone,
// keeps the type those words gave. So what finds a name's rows by its tag looks for the three under its id, and what holds two rows' texts for
// one compares them with each name's tag in one writing, and is given in the writing that whoever could read any of them reads; any other identity has one tag.

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { ONE_NAME, oneWriting, parseTags, tier12Tag, type Tier12Type } from '../../../../packages/gbtag/src/index.ts';
import { retyped } from '../ingest/contract.ts';
import { IDENTITY_TAG, NAME_TYPES } from '../schema/columns.ts';

const isName = (type: string): boolean => NAME_TYPES.includes(type);

/** The class an identity's type is of, as the registry's rows name it: a name's three are one. */
export const classOfType = (type: string): string => (isName(type) ? 'name' : type.toLowerCase());

/** The tags of the identity `id`, the one of `type` first. */
export function tagsOfIdentity(type: string, id: string): readonly string[] {
    return (isName(type) ? [type, ...NAME_TYPES.filter((other) => other !== type)] : [type]).map((one) => tier12Tag(one as Tier12Type, id));
}

/** The tags of the identity a tag names, itself first; itself alone where it is a name's of no type more, or no such tag. */
export function tagsOfTag(tag: string): readonly string[] {
    const [one] = parseTags(tag);
    return one?.kind !== 'tier12' || one.start !== 0 || one.end !== tag.length ? [tag] : tagsOfIdentity(one.type, one.id);
}

/**
 * A text of a statement with each name's tag in one writing (packages/gbtag, oneWriting), by how each of them begins: the escape leaves no other text that
 * begins so (docs/architecture/formats/tags.md).
 */
export const inOneWriting = (text: SQLWrapper): SQL<string> => NAME_TYPES.reduce<SQL<string>>((written, type) =>
    sql<string>`pg_catalog.replace(${written}, ${sql.raw(`'[${type}_', '${ONE_NAME}'`)})`, sql<string>`${text}`);

/** The types a name's tag writes, as a pattern of a statement reads them, and the ids that stand in one writing. */
const NAME_ANYWHERE = sql.raw(`'\\[(${NAME_TYPES.join('|')})_([0-9a-f]{16})\\]'`), ONE_ANYWHERE = sql.raw(`'\\${ONE_NAME}([0-9a-f]{16})\\]'`);

/**
 * Of texts that write one thing, their names' tags under one type or another -- `texts`, a list, the first the one to keep to --, the one that a read gives: each name under
 * the type that the registry holds it under, where one of them writes it so. A name is let out where its tag's type and the registry's both are (services/masker/src/edge/render.ts,
 * leaving), so that a reader who is shown it by any of them is by that one. Where none writes it so, under a type of `leaves`, the families that the request may show its
 * reader; else as the first writes it. The registry is read for texts that differ alone.
 */
export const asShown = (projectId: string, texts: SQL, leaves: readonly string[] = []): SQL<string> => sql<string>`(SELECT CASE WHEN (t.texts[1] = ALL(t.texts)) IS NOT FALSE THEN t.texts[1] ELSE (
        SELECT pg_catalog.string_agg(p.words || COALESCE('[' || w.type || '_' || n.id || ']', ${sql.raw(`'${ONE_NAME}'`)} || n.id || ']', ''), '' ORDER BY p.at)
        FROM pg_catalog.regexp_split_to_table(${inOneWriting(sql`t.texts[1]`)}, ${ONE_ANYWHERE}) WITH ORDINALITY AS p(words, at)
            LEFT JOIN (SELECT m.id[1] AS id, m.at FROM pg_catalog.regexp_matches(${inOneWriting(sql`t.texts[1]`)}, ${ONE_ANYWHERE}, 'g') WITH ORDINALITY AS m(id, at)) AS n ON n.at = p.at
            LEFT JOIN LATERAL (SELECT k.type FROM (SELECT m.tag[1] AS type, pg_catalog.min(x.at) AS at FROM pg_catalog.unnest(t.texts) WITH ORDINALITY AS x(text, at)
                    CROSS JOIN LATERAL pg_catalog.regexp_matches(x.text, ${NAME_ANYWHERE}, 'g') AS m(tag) WHERE m.tag[2] = n.id GROUP BY 1) AS k
                ORDER BY EXISTS (SELECT 1 FROM core.entity_identity AS e WHERE e.project_id = ${projectId} AND e.entity_id = n.id AND NOT e.parts_only AND e.entity_type = k.type) DESC,
                    k.type = ANY(${sql.param([...leaves])}::pg_catalog.text[]) DESC, k.at LIMIT 1) AS w ON true) END
    FROM (SELECT ${texts} AS texts) AS t)`;

/** Whether a text writes each of its names as the registry holds it: then it gives whatever any other writing of the same text does (asShown). A name of no type yet is held under each. */
export const asRegistered = (projectId: string, text: SQLWrapper): SQL => sql`NOT EXISTS (SELECT 1 FROM pg_catalog.regexp_matches(${text}, ${NAME_ANYWHERE}, 'g') AS m(tag)
    JOIN core.entity_identity AS e ON e.project_id = ${projectId} AND e.entity_id = m.tag[2] WHERE NOT e.parts_only AND e.entity_type <> m.tag[1])`;

/** The ids of the names whose tags a text holds, each once. */
const namesIn = (text: string): readonly string[] => [...new Set(parseTags(text).flatMap((tag) => (tag.kind === 'tier12' && isName(tag.type) ? [tag.id] : [])))];

/** The names a filter's text may hold and still be asked under every type of each: past them it is asked as it is. */
const NAMES_ASKED_MOST = 3;

/** A filter's text as the rows may write it, itself first: each name's tag in it under every type. */
export function asRowsWrite(text: string): readonly string[] {
    const names = namesIn(text);
    if (names.length > NAMES_ASKED_MOST) return [text];
    return [...new Set(names.reduce<string[]>((texts, id) => texts.flatMap((one) => [one, ...NAME_TYPES.map((type) => retyped(one, new Map([[id, type]])))]), [text]))];
}

/**
 * What the texts that a filter asks alike have in common: the text in one writing where each of its names is asked under every type, itself where it is asked as it is, or where it writes
 * one name by two tags, which a text that writes it by one does not ask.
 */
export function askedAlike(text: string): string {
    const written = new Set(parseTags(text).flatMap((tag) => (tag.kind === 'tier12' && isName(tag.type) ? [`${tag.type}_${tag.id}`] : [])));
    return asRowsWrite(text).length > 1 && written.size === namesIn(text).length ? oneWriting(text) : text;
}

/** The id of the first name whose tag a filter's text holds, which each of its writings holds: none where it holds no name's. */
export const nameIn = (text: string): string | undefined => namesIn(text)[0];

/** The tags of an identity's row, its type and its id two columns of a statement: a list of text. */
export const tagsOfRow = (type: SQL, id: SQL): SQL => sql`CASE WHEN ${type} IN (${sql.join(NAME_TYPES.map((name) => sql`${name}`), sql`, `)})
    THEN ARRAY[${sql.join(NAME_TYPES.map((name) => sql`'[' || ${name}::pg_catalog.text || '_' || ${id} || ']'`), sql`, `)}]
    ELSE ARRAY['[' || ${type} || '_' || ${id} || ']'] END`;

/** The tags of the identity that a tag names, a column of a statement (tagsOfTag): a list of text; itself alone of what is no identity's tag. */
export const tagsOfColumn = (tag: SQLWrapper): SQL => sql`CASE WHEN ${tag} OPERATOR(pg_catalog.~) ${IDENTITY_TAG.pattern}::pg_catalog.text
    THEN ${tagsOfRow(sql`pg_catalog.substr(${tag}, 2, pg_catalog.length(${tag}) - 19)`, sql`pg_catalog.substr(pg_catalog.right(${tag}, 17), 1, 16)`)} ELSE ARRAY[${tag}] END`;

/** A question as its words are looked for: itself, then the tags that its names' rows may write in place of its own. */
export const askedUnderTypes = (question: string): string => [question, ...new Set(parseTags(question).flatMap((tag) => (tag.kind === 'tier12' ? tagsOfIdentity(tag.type, tag.id).slice(1) : [])))].join(' ');
