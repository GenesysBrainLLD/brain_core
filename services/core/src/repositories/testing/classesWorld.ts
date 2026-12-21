// A world for the lessons of a project's identity classes, written with SQL into a scratch database: a project with its owner, an
// administrator by a grant, a member of its Space, and identities of the types asked, each as the registry holds one; and a session of a
// subject for a use, as the session layer writes one, with its key's proof. Here, beside the scratch database, because a module that
// writes SQL belongs to the data layer.

import { randomBytes } from 'node:crypto';
import { bearerSecretHash, mintBearerSecret } from '../../bearer/bearerSecret.ts';
import type { SessionProof, SessionUse } from '../../session/ports.ts';
import { SESSION_KEY } from '../../session/testing/boundClient.ts';
import { PostgresSessionStore } from '../authenticationSessions.ts';
import type { ClassesRequest } from '../identityClasses.ts';
import { apiKeyWorld } from './apiKeyWorld.ts';
import type { ScratchDatabase } from './scratchDatabase.ts';
import { searchWorld } from './searchWorld.ts';

/** The names of a world of the classes. */
export type ClassesWorld = { readonly projectId: string; readonly owner: string; readonly admin: string; readonly member: string };

let worlds = 0;

/** A project of its own, `prefix` and a number naming it, and an identity of each [id, type] of `identities`, a name's class. */
export async function classesWorld(s: ScratchDatabase, prefix: string, identities: ReadonlyArray<readonly [string, string]>): Promise<ClassesWorld> {
    const n = ++worlds;
    const w = { projectId: `prj-${prefix}-${n}`, owner: `owner-${prefix}-${n}`, admin: `admin-${prefix}-${n}`, member: `member-${prefix}-${n}` };
    const world = searchWorld(s);
    await world.project(w.projectId, w.owner);
    await world.space(w.projectId, 's1');
    await apiKeyWorld(s).admin(w.projectId, w.admin, w.owner);
    await world.member(w.projectId, 's1', w.member);
    for (const [id, type] of identities) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', ${type}, ${id.repeat(4)})`;
    }
    return w;
}

/** An operation's request asked once: a key of its own, a fingerprint no other request has, and the generation read, none unless given. */
export const askedOnce = (generation: number | null = null): ClassesRequest => ({ keyDigest: randomBytes(32).toString('hex'), fingerprint: randomBytes(32).toString('hex'), generation });

/** A session of `subject` and `use` from `at` for ten minutes, and its key's proof a second after `at`. */
export async function sessionProof(s: ScratchDatabase, subject: string, use: SessionUse, at: number): Promise<SessionProof> {
    const tokenHash = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    await new PostgresSessionStore(s.db).forSubject(subject, 'mint', (tx) => tx.insert({ use, key: SESSION_KEY, tokenHash, createdAt: new Date(at), expiresAt: new Date(at + 600_000) }));
    return { tokenHash, at: at + 1_000, thumbprint: SESSION_KEY.thumbprint };
}
