// When the real model's job must run the gold set: on a change that touches what the masker is made of, read off the push's payload
// (GITHUB_EVENT_PATH), the workflow running on a push alone. A push to a branch but main reads its whole change into main, from its merge
// base with refs/remotes/origin/main -- main named whole, for "origin/main" alone may name a branch or a tag --, each merge base of a
// criss-cross history read; a push to main, from the commit main held before. Anything this cannot read -- another event, a payload it
// cannot parse, a commit the checkout does not hold, git failing -- runs the gold set: minutes, never a change let past unread. The change
// must touch a file of the masker's reachable closure, the one gate 2's law reads (tools/boundaries.test.ts), handed in by the caller;
// any file under services/masker/, its runtime, its lock, model.json and the gold set among them; any under packages/gbtag/, whose Unicode
// table the masker reads and does not import; or the files that run this job. One rule, for the job and for the summary that checks its
// account (tools/gold/account.ts).

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Beside the closure's modules, the paths a change to which requires the gold set: a directory ends with '/'. */
export const ALWAYS: readonly string[] = [
    'services/masker/',
    'packages/gbtag/',
    '.github/workflows/ci.yml',
    'tools/gold/',
    'tools/node',
    // The tests' guard in Python, which the job's Python steps run their suites through.
    'tools/tests/confinement.py',
];

/** The change a run reads, by its event: the commits it goes from and to, and the files between them, or none it can name. */
export type Change = {
    readonly event: string;
    readonly how: string;
    readonly base: string | null;
    readonly head: string | null;
    readonly files: readonly string[] | null;
};

/** Whether the gold set must run on a change, and why: the files of it that the rule above names. */
export type Scope = Change & { readonly required: boolean; readonly reason: string; readonly touched: readonly string[] };

const SHA = /^[0-9a-f]{40}$/;
const MAIN = 'refs/heads/main';
/** Main as the checkout fetched it, named whole. */
const MAIN_FETCHED = 'refs/remotes/origin/main';

function git(repo: string, args: readonly string[]): { ok: boolean; out: string } {
    const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return { ok: r.status === 0, out: r.stdout ?? '' };
}

const holds = (repo: string, sha: string): boolean => SHA.test(sha) && git(repo, ['cat-file', '-e', `${sha}^{commit}`]).ok;

/** Every merge base of two commits, or null when git cannot say. */
function mergeBases(repo: string, a: string, b: string): string[] | null {
    const r = git(repo, ['merge-base', '--all', a, b]);
    const shas = r.out.split('\n').map((s) => s.trim()).filter((s) => s !== '');
    return r.ok && shas.length > 0 && shas.every((s) => SHA.test(s)) ? shas : null;
}

/** The files a change touched, both paths of a rename among them, or null when git cannot say. */
function filesBetween(repo: string, base: string, head: string): string[] | null {
    const r = git(repo, ['diff', '--name-only', '--no-renames', '-z', base, head]);
    return r.ok ? r.out.split('\0').filter((f) => f !== '').sort() : null;
}

const none = (event: string, how: string): Change => ({ event, how, base: null, head: null, files: null });

/** The change the run in `repo` reads, from the workflow's event in `env`. */
export function changeOf(repo: string, env: NodeJS.ProcessEnv): Change {
    const event = env.GITHUB_EVENT_NAME ?? '';
    let payload: Record<string, unknown>;
    try {
        payload = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH ?? '', 'utf8')) as Record<string, unknown>;
    } catch {
        return none(event, 'the event\'s payload could not be read');
    }
    /** The files from each base to the head, the first base the one the change names. */
    const between = (how: string, bases: readonly string[] | null, head: string): Change => {
        if (bases === null) return none(event, `${how}: no merge base in the checkout`);
        const files = new Set<string>();
        for (const base of bases) {
            const some = filesBetween(repo, base, head);
            if (some === null) return { event, how, base: bases[0]!, head, files: null };
            for (const file of some) files.add(file);
        }
        return { event, how, base: bases[0]!, head, files: [...files].sort() };
    };
    if (event === 'push') {
        const before = String(payload.before ?? ''), head = String(payload.after ?? ''), ref = String(payload.ref ?? '');
        if (!holds(repo, head)) return none(event, 'the commit pushed is not in the checkout');
        if (ref === MAIN) {
            if (!holds(repo, before) || !git(repo, ['merge-base', '--is-ancestor', before, head]).ok) {
                return none(event, 'a push to main whose commit before is not its ancestor here');
            }
            return between('a push to main, from the commit main held before', [before], head);
        }
        return between('a push to a branch, from its merge base with main', mergeBases(repo, MAIN_FETCHED, head), head);
    }
    return none(event, `the event ${JSON.stringify(event)}, which names no change this reads`);
}

/** The files of `changed` that require the gold set: in the masker's reachable closure, or under a path of ALWAYS. */
export function touchedBy(changed: readonly string[], closure: ReadonlySet<string>): string[] {
    return changed.filter((f) => closure.has(f) || ALWAYS.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)));
}

/** Whether the gold set must run on the change `env` names in `repo`, given the masker's reachable closure. */
export function scopeOf(repo: string, env: NodeJS.ProcessEnv, closure: ReadonlySet<string>): Scope {
    const change = changeOf(repo, env);
    if (change.files === null) {
        return { ...change, required: true, reason: `no change could be read (${change.how}): the gold set runs`, touched: [] };
    }
    const touched = touchedBy(change.files, closure);
    const reason = touched.length > 0
        ? `${touched.length} of the ${change.files.length} files changed touch the masker (${change.how}): the gold set runs`
        : `none of the ${change.files.length} files changed touches the masker (${change.how}): the gold set does not run`;
    return { ...change, required: touched.length > 0, reason, touched };
}
