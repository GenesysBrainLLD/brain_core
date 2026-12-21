// A catalog's row the clients' suites need and no client writes: a version of a type no administrator declared, as a write's extraction
// makes one (origin auto), which a typed write may not name.

import type { ClientsWorld } from './world.ts';

/** A version a write's extraction made of a type of `fields`, keyed by its first field: open, its creator a person's write. */
export async function extractedVersion(world: ClientsWorld, projectId: string, fields: readonly { readonly name: string }[]): Promise<{ readonly id: string; readonly version: number }> {
    const sql = world.h.scratch.sql;
    const key = fields[0]!.name;
    const [row] = await sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession,
        subject, state, personal_values, created_by_kind, created_by, created_by_document, created_by_class)
        VALUES (${projectId}, 'extracted_item', 1, 'auto', 'An item a write stated.', ${sql.json(fields as never)}, ${sql.json([key])}, 'state',
            ${sql.json([[key]])}, 'open', ${sql.json([])}, 'subject', 'someone', ${`doc_${'a'.repeat(32)}`}, 'person') RETURNING type_id AS id`;
    return { id: row!.id, version: 1 };
}
