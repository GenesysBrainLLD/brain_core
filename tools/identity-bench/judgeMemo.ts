// The judge as the bench hands it to each world: the real runtime's port, with a memory of its answers kept in a file outside the
// repository, so that a prompt one world asked another does not ask the model again. The judge is deterministic under one fingerprint,
// so a remembered answer is the answer: each is kept under the SHA-256 of the fingerprint, the instruction and the text whole, and none
// outlives its fingerprint. The product's own cache is each world's, under its own root; this one only spares the model's time, which it
// counts apart: the passes asked of the port, and those the model answered, with their time; it keeps each score it answered for G3's
// scan (g3.ts), and each answer under its prompt's hash without the fingerprint too, so that two machines' answers to one prompt compare.
// A threshold given is the one the step reads in place of the runtime's, its fingerprint unchanged, so that a run under another
// threshold reads the same answers again.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import type { JudgeIdentity, JudgePort } from '../../services/masker/src/judge/port.ts';

/** What the memory spared and what the model did: every pass asked, those the model answered, the model's milliseconds, each score answered. */
export type JudgeSpent = { asked: number; answered: number; ms: number; readonly scores: Set<string> };

type Kept = { readonly key: string; readonly prompt: string; readonly answer: Readonly<Record<string, unknown>> };

/** A JudgePort over `judge` with the memory of `file`, its spending added to `spent`, its threshold `threshold` where one is given. */
export function memoJudge(judge: JudgePort, file: string, spent: JudgeSpent, threshold: number | null = null): JudgePort {
    const kept = new Map<string, Readonly<Record<string, unknown>>>();
    if (existsSync(file)) {
        for (const line of readFileSync(file, 'utf8').split('\n')) {
            if (line === '') continue;
            const row = JSON.parse(line) as Kept;
            kept.set(row.key, row.answer);
            if (typeof row.answer.score === 'number') spent.scores.add(String(row.answer.score));
        }
    }
    let identity: JudgeIdentity | null = null;
    const identified = async (signal: AbortSignal) => (identity ??= { ...await judge.identity(signal), ...(threshold === null ? {} : { threshold }) });
    const keyOf = (id: JudgeIdentity, kind: 'judge' | 'propose', text: string) =>
        createHash('sha256').update(`${id.fingerprint}\u001e${id.instructions[kind]}\u001e${text}`, 'utf8').digest('hex');
    const remembered = async <T extends { readonly fingerprint: string }>(kind: 'judge' | 'propose', text: string, signal: AbortSignal, ask: () => Promise<T>): Promise<T> => {
        const id = await identified(signal);
        spent.asked += 1;
        const key = keyOf(id, kind, text);
        const known = kept.get(key);
        if (known !== undefined) return { ...known, fingerprint: id.fingerprint } as unknown as T;
        const t0 = performance.now();
        const answer = await ask();
        spent.ms += performance.now() - t0;
        spent.answered += 1;
        if (answer.fingerprint !== id.fingerprint) return answer;
        const { fingerprint: _f, ...rest } = answer;
        kept.set(key, rest);
        const { score } = rest as { readonly score?: unknown };
        if (typeof score === 'number') spent.scores.add(String(score));
        const prompt = createHash('sha256').update(`${kind}\u001e${id.instructions[kind]}\u001e${text}`, 'utf8').digest('hex');
        appendFileSync(file, `${JSON.stringify({ key, prompt, answer: rest })}\n`);
        return answer;
    };
    return Object.freeze({
        identity: identified,
        score: (text: string, signal: AbortSignal) => remembered('judge', text, signal, () => judge.score(text, signal)),
        propose: (text: string, signal: AbortSignal) => remembered('propose', text, signal, () => judge.propose(text, signal)),
    });
}
