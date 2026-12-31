// An identity's tags, as the rows may write it. A name has one id whatever its type (docs/architecture/formats/tags.md), and its type is the
// one that the first reading in a context gives it (registryWrite.ts, promotion): a row written before that one, off a card's words alone,
// keeps the type those words gave. So what finds a name's rows by its tag looks for the three under its id, and what holds two rows' texts for
// one compares them with each name's tag in one writing; any other identity has one tag.

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { ONE_NAME, parseTags, tier12Tag, type Tier12Type } from '../../../../packages/gbtag/src/index.ts';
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

/** The id of the first name whose tag a filter's text holds, which each of its writings holds: none where it holds no name's. */
export const nameIn = (text: string): string | undefined => namesIn(text)[0];

/** The tags of an identity's row, its type and its id two columns of a statement: a list of text. */
export const tagsOfRow = (type: SQL, id: SQL): SQL => sql`CASE WHEN ${type} IN (${sql.join(NAME_TYPES.map((name) => sql`${name}`), sql`, `)})
    THEN ARRAY[${sql.join(NAME_TYPES.map((name) => sql`'[' || ${name}::pg_catalog.text || '_' || ${id} || ']'`), sql`, `)}]
    ELSE ARRAY['[' || ${type} || '_' || ${id} || ']'] END`;

/** The tags of the identity that a tag names, a column of a statement (tagsOfTag): a list of text; itself alone of what is no identity's tag. */
export const tagsOfColumn = (tag: SQLWrapper): SQL => sql`CASE WHEN ${tag} OPERATOR(pg_catalog.~) ${IDENTITY_TAG.pattern}::pg_catalog.text
    THEN ${tagsOfRow(sql`pg_catalog.substr(${tag}, 2, pg_catalog.length(${tag}) - 19)`, sql`pg_catalog.substr(pg_catalog.right(${tag}, 17), 1, 16)`)} ELSE ARRAY[${tag}] END`;

/** Whether a column holds a tag of the identity that another names, by whichever of them (tagsOfColumn). */
export const namesSame = (column: SQLWrapper, tag: SQLWrapper): SQL => sql`${column} = ANY(${tagsOfColumn(tag)})`;

/** A question as its words are looked for: itself, then the tags that its names' rows may write in place of its own. */
export const askedUnderTypes = (question: string): string => [question, ...new Set(parseTags(question).flatMap((tag) => (tag.kind === 'tier12' ? tagsOfIdentity(tag.type, tag.id).slice(1) : [])))].join(' ');
