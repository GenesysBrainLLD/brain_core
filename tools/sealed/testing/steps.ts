// What the suites of the identity step and the bench read in a world (tools/sealed/testing/world.ts): a judge held in flight at its next
// pass; the project's classes at its newest generation; every row of the step's archives and the newest generation's state, opened with
// the world's root as the masker opens them; and what of some identities they still name. It writes nothing: the bench loads it
// (tools/identity-bench/drive.ts), and a person's erasure confirmed is the suites' alone (erasures.ts).

import { openArchive } from '../../../services/masker/src/identity/archives.ts';
import { STATE_KEY, type IndexRow, type JudgmentRow, type ProposalRow, type StepState } from '../../../services/masker/src/identity/step.ts';
import type { JudgePort } from '../../../services/masker/src/judge/port.ts';
import { forgetTagKeys } from '../../../services/masker/src/tags/keys.ts';
import { PROJECT, type SealedWorld } from './world.ts';

/**
 * A judge whose answers wait, from `hold()`, until `release()` or their call's abort, as the real adapter's request ends at it: a slice held
 * in flight; `asked` resolves at the first call it holds.
 */
export function heldJudge(inner: JudgePort) {
    let gate: Promise<void> | null = null;
    let open = () => {};
    let asked = () => {};
    const first = new Promise<void>((resolve) => { asked = resolve; });
    const wait = async (signal: AbortSignal) => {
        if (gate === null) return;
        asked();
        signal.throwIfAborted();
        await Promise.race([gate, new Promise<never>((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); })]);
    };
    const port: JudgePort = {
        identity: (signal) => inner.identity(signal),
        score: async (text, signal) => { await wait(signal); return inner.score(text, signal); },
        propose: async (text, signal) => { await wait(signal); return inner.propose(text, signal); },
    };
    return { port, asked: first, hold: () => { gate = new Promise<void>((resolve) => { open = resolve; }); }, release: () => { gate = null; open(); } };
}

/** The project's classes at its newest generation, each identity under its root: this world's project unless another is named. */
export async function classesOf(w: Pick<SealedWorld, 'h'>, projectId = PROJECT): Promise<Array<[string, string]>> {
    return (await w.h.scratch.sql<Array<{ e: string; r: string }>>`SELECT entity_id AS e, root_id AS r FROM core.identity_roots WHERE project_id = ${projectId}
        AND generation = (SELECT max(generation) FROM core.identity_generations WHERE project_id = ${projectId}) ORDER BY entity_id`).map((x) => [x.e, x.r]);
}

/** Every row of the three archives, opened, and the state of every generation kept, with the world's root. */
export async function archivesOf(w: SealedWorld) {
    const keys = w.rootKeys();
    try {
        const rows = async <T>(table: string, kind: 'judgment' | 'proposal' | 'node') => (await w.h.scratch.sql.unsafe(`SELECT key, encode(sealed, 'base64') AS b FROM core.${table}
            WHERE project_id = $1 ORDER BY key`, [PROJECT])).map((r) => openArchive(keys, PROJECT, kind, String(r.key), Buffer.from(String(r.b), 'base64').toString('base64url')) as T);
        const states = await w.h.scratch.sql<Array<{ b: string }>>`SELECT encode(state, 'base64') AS b FROM core.identity_generations WHERE project_id = ${PROJECT}
            AND state IS NOT NULL ORDER BY generation`;
        return {
            judgments: await rows<JudgmentRow>('identity_judgments', 'judgment'), proposals: await rows<ProposalRow>('identity_proposals', 'proposal'),
            nodes: await rows<IndexRow>('identity_keys', 'node'),
            states: states.map((s) => openArchive(keys, PROJECT, 'state', STATE_KEY(keys), Buffer.from(s.b, 'base64').toString('base64url')) as StepState),
        };
    } finally {
        forgetTagKeys(keys);
    }
}

/** What of `ids` the archives and the states still name: each row's pair, each node's id, each kept state's type, score and pair of names apart. */
export async function naming(w: SealedWorld, ids: readonly string[]): Promise<string[]> {
    const hers = new Set(ids);
    const a = await archivesOf(w);
    return [
        ...a.judgments.filter((j) => hers.has(j.a) || hers.has(j.b)).map(() => 'a judgment'),
        ...a.proposals.filter((p) => p.pairs.some(([x, y]) => hers.has(x) || hers.has(y))).map(() => 'a proposal'),
        ...a.nodes.filter((n) => hers.has(n.id)).map(() => 'a node of the index'),
        ...a.states.flatMap((s) => s.types).filter(([id]) => hers.has(id)).map(() => 'a type of a state'),
        ...a.states.flatMap((s) => s.scores).filter(([x, y]) => hers.has(x) || hers.has(y)).map(() => 'a score of a state'),
        ...a.states.flatMap((s) => s.apart).filter(([x, y]) => hers.has(x) || hers.has(y)).map(() => 'a pair of names apart of a state'),
    ];
}
