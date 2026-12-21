// The judge of the invented sequences in the repository's CI, where no real judge runs: each answer the real runtime gave a prompt of
// theirs, kept in sequences.judge.json under the SHA-256 of its kind, its instruction and its text, and answered again from there, under
// the judge's double's identity. A prompt the file does not hold is refused by name: a sequence or the evidence changed, and the file is
// recorded again on the real runtime (sequences.test.ts, GB_JUDGE_SOCKET). No text of the corpus is in it.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JudgePort, JudgeProposal, JudgeScore } from '../../services/masker/src/judge/port.ts';
import { JUDGE_DOUBLE_IDENTITY } from '../../services/masker/src/judge/testing/judgeDouble.ts';

/** The file of the sequences' answers, beside this module. */
export const SEQUENCES_JUDGE = join(import.meta.dirname, 'sequences.judge.json');

/** What the file holds: the runtime that answered, and each answer by its prompt's hash. */
export type CachedAnswers = {
    readonly recorded: { readonly model: string; readonly revision: string; readonly runtime: string; readonly accelerator: string };
    readonly scores: Readonly<Record<string, { readonly score: number; readonly pa: number; readonly pb: number; readonly tokens: number }>>;
    readonly replies: Readonly<Record<string, { readonly reply: string; readonly tokens: number }>>;
};

/** A prompt's key: its kind, its instruction and its text, whole, hashed. */
export const promptKey = (kind: 'judge' | 'propose', instruction: string, text: string): string =>
    createHash('sha256').update(`${kind}\u001e${instruction}\u001e${text}`, 'utf8').digest('hex');

/** A prompt the file holds no answer for. */
export class PromptNotCached extends Error {
    constructor(kind: string) {
        super(`a ${kind} prompt the sequences' answers do not hold: record them again on the real runtime (docs/architecture/building-and-checking.md)`);
        this.name = 'PromptNotCached';
    }
}

/** The judge that answers from `file`, under the double's identity and the instructions it was recorded with. */
export function cachedJudge(file = SEQUENCES_JUDGE): JudgePort {
    const cached = JSON.parse(readFileSync(file, 'utf8')) as CachedAnswers;
    const { instructions } = JUDGE_DOUBLE_IDENTITY;
    return Object.freeze({
        identity: async () => JUDGE_DOUBLE_IDENTITY,
        score: async (text: string): Promise<JudgeScore & { readonly fingerprint: string }> => {
            const answer = cached.scores[promptKey('judge', instructions.judge, text)];
            if (answer === undefined) throw new PromptNotCached('judge');
            return { ...answer, fingerprint: JUDGE_DOUBLE_IDENTITY.fingerprint };
        },
        propose: async (text: string): Promise<JudgeProposal & { readonly fingerprint: string }> => {
            const answer = cached.replies[promptKey('propose', instructions.propose, text)];
            if (answer === undefined) throw new PromptNotCached('propose');
            return { ...answer, fingerprint: JUDGE_DOUBLE_IDENTITY.fingerprint };
        },
    });
}

/**
 * The real runtime's port, each answer it gives kept for `file`, which `write` writes once the sequences ran: the port the sequences are
 * recorded on, the answers under the instructions the double names, which are the runtime's own (its manifest).
 */
export function recordingJudge(real: JudgePort, file = SEQUENCES_JUDGE): JudgePort & { write(): Promise<void> } {
    const scores: Record<string, CachedAnswers['scores'][string]> = {};
    const replies: Record<string, CachedAnswers['replies'][string]> = {};
    const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as CachedAnswers : null;
    Object.assign(scores, kept?.scores);
    Object.assign(replies, kept?.replies);
    const { instructions } = JUDGE_DOUBLE_IDENTITY;
    return Object.freeze({
        identity: async () => JUDGE_DOUBLE_IDENTITY,
        score: async (text: string, signal: AbortSignal) => {
            const { fingerprint: _f, ...answer } = await real.score(text, signal);
            scores[promptKey('judge', instructions.judge, text)] = answer;
            return { ...answer, fingerprint: JUDGE_DOUBLE_IDENTITY.fingerprint };
        },
        propose: async (text: string, signal: AbortSignal) => {
            const { fingerprint: _f, ...answer } = await real.propose(text, signal);
            replies[promptKey('propose', instructions.propose, text)] = answer;
            return { ...answer, fingerprint: JUDGE_DOUBLE_IDENTITY.fingerprint };
        },
        async write() {
            const id = await real.identity(new AbortController().signal);
            const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]!]));
            const recorded = { model: id.model, revision: id.revision, runtime: id.runtime, accelerator: id.machine.accelerator };
            writeFileSync(file, `${JSON.stringify({ recorded, scores: sorted(scores), replies: sorted(replies) }, null, 1)}\n`);
        },
    });
}
