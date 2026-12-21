// The identity the product's read gives a mention: its Tier 1 or 2 tag's class at the project's published generation, by its root, as
// the store's reads expand a tag to its class's (core.identity_roots), each identity its own root before any publication; filed under
// the type its tag carries, as the store writes it. A question's reaches its class where the search's words do: its own word, when its
// tag carries the type the registry saved, or another member's, written with that member's; and the class each of its name's keys
// reaches, as the search expands them (core.identity_names). What the product decides of who is who reaches the bench through the
// generation it publishes, which this file reads. A Tier 3 value, a card or a redaction is no identity.

import { sql } from 'drizzle-orm';
import { parseTags } from '../../packages/gbtag/src/index.ts';
import type { Executor } from '../../packages/db/src/index.ts';
import { textList } from '../../services/core/src/repositories/registryWrite.ts';
import type { NameType } from '../../services/masker/src/entities.ts';

/** Where the tags were read: the product's store and the project, whose classes they are. */
export type IdentityRead = { readonly db: Executor; readonly projectId: string };

/**
 * One tag as the read gave it: its page (a question's page is "0"), its place among the page's tags, the coreference's mark, the type its
 * reading detected there (read.ts, Placed), whether a question's.
 */
export type Occurrence = {
    readonly project: string; readonly doc: string; readonly page: string;
    readonly index: number; readonly tag: string; readonly linked: boolean | null; readonly detected: NameType | null; readonly question: boolean;
    /** A question's name's keys (services/masker/src/identity/names.ts): the classes the newest generation publishes them for, reached too. */
    readonly keys?: readonly string[];
};

/** An occurrence's identity, the type of entity it is filed under, and for a question's, the documents' identities it reaches. */
export type Identity = { readonly id: string; readonly type: string; readonly reaches?: readonly string[] };

/** An identity's class at the published generation: its root, the type the registry saved (null for none), whether another identity is in it. */
type ClassOf = { readonly root: string; readonly saved: string | null; readonly shared: boolean };

/** The class of each identity named, read in one statement at the project's newest generation, 0 before any. */
async function classesOf(read: IdentityRead, ids: readonly string[]): Promise<Map<string, ClassOf>> {
    if (ids.length === 0) return new Map();
    const rows = await read.db.execute<{ id: string; root: string; saved: string | null; shared: boolean }>(sql`
        SELECT a.id, COALESCE(r.root_id, a.id) AS root, e.entity_type AS saved, r.root_id IS NOT NULL OR EXISTS (SELECT 1 FROM core.identity_roots m
            WHERE m.project_id = ${read.projectId} AND m.generation = g.generation AND m.root_id = a.id) AS shared
        FROM pg_catalog.unnest(${textList(ids)}) AS a(id)
        CROSS JOIN (SELECT COALESCE(pg_catalog.max(o.generation), 0) AS generation FROM core.identity_generations o WHERE o.project_id = ${read.projectId}) AS g
        LEFT JOIN core.identity_roots r ON r.project_id = ${read.projectId} AND r.generation = g.generation AND r.entity_id = a.id
        LEFT JOIN core.entity_identity e ON e.project_id = ${read.projectId} AND e.entity_id = a.id`);
    return new Map(rows.map((r) => [r.id, { root: r.root, saved: r.saved, shared: r.shared }]));
}

/** The class's root the newest generation publishes each key for, its identity read by its root, in one statement, as the search's expansion reads them. */
async function namesOf(read: IdentityRead, keys: readonly string[]): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map();
    const rows = await read.db.execute<{ key: string; root: string }>(sql`
        SELECT n.key, COALESCE(r.root_id, n.entity_id) AS root FROM core.identity_names n
        LEFT JOIN core.identity_roots r ON r.project_id = n.project_id AND r.generation = n.generation AND r.entity_id = n.entity_id
        WHERE n.project_id = ${read.projectId} AND n.key = ANY(${textList(keys)})
            AND n.generation = (SELECT COALESCE(pg_catalog.max(o.generation), 0) FROM core.identity_generations o WHERE o.project_id = ${read.projectId})`);
    return new Map(rows.map((r) => [r.key, r.root]));
}

/** The identity of each occurrence, in order, every page and question of a project at once: null for a tag that carries none. */
export async function identitiesOf(read: IdentityRead, occurrences: readonly Occurrence[]): Promise<Array<Identity | null>> {
    const tags = occurrences.map((o) => {
        const parsed = parseTags(o.tag);
        const t = parsed.length === 1 ? parsed[0]! : null;
        return t !== null && t.kind === 'tier12' ? t : null;
    });
    const classes = await classesOf(read, [...new Set(tags.flatMap((t) => (t === null ? [] : [t.id])))].sort());
    const names = await namesOf(read, [...new Set(occurrences.flatMap((o) => o.keys ?? []))].sort());
    return occurrences.map((o, i) => {
        const t = tags[i]!;
        if (t === null) return null;
        const c = classes.get(t.id)!;
        if (!o.question) return { id: c.root, type: t.type };
        const own = c.saved === t.type || c.shared ? [c.root] : [];
        const keyed = (o.keys ?? []).flatMap((k) => (names.has(k) ? [names.get(k)!] : []));
        return { id: c.root, type: t.type, reaches: [...new Set([...own, ...keyed])].sort() };
    });
}
