// The double of the identity judge the masker's suites run on. It stubs what the model answers -- a score of the text a test gives, a
// reply to a page -- and answers it as the port does, never what the runtime refuses or how the adapter fails, which it does as they do:
// a text past the runtime's limit or holding a lone surrogate is refused (services/masker/judge-runtime/server.py), and a score the
// adapter would not read is no answer (services/masker/src/judge/adapter.ts). Its identity is fixed, with the runtime's own threshold
// and instructions, read from the runtime's manifest, the one place that names the model. Deterministic: no clock, no randomness.

import { readFileSync } from 'node:fs';
import { sha256Hex } from '../../canonicalJson.ts';
import { sealedDeep } from '../../sealed.ts';
import { JudgeRefused, JudgeTimedOut, JudgeUnavailable, type JudgeIdentity, type JudgePort } from '../port.ts';

type Manifest = {
    readonly model: string;
    readonly revision: string;
    readonly threshold: number;
    readonly judge: { readonly instruction: string };
    readonly proposer: { readonly instruction: string };
    readonly limits: { readonly maxChars: number };
};

const MANIFEST = JSON.parse(readFileSync(new URL('../../../judge-runtime/model.json', import.meta.url), 'utf8')) as Manifest;

/** What the double says of itself: the manifest's model, threshold and instructions, and a fingerprint no runtime computes. */
export const JUDGE_DOUBLE_IDENTITY: JudgeIdentity = sealedDeep({
    model: MANIFEST.model,
    revision: MANIFEST.revision,
    configuration: sha256Hex('TEST the judge double\'s configuration'),
    runtime: 'double',
    machine: { machine: 'double', system: 'double', processor: 'double', accelerator: 'double', driver: 'double' },
    fingerprint: sha256Hex('TEST the judge double\'s fingerprint'),
    threshold: MANIFEST.threshold,
    instructions: { judge: MANIFEST.judge.instruction, propose: MANIFEST.proposer.instruction },
});

export type JudgeDoubleOptions = {
    /** The score of a text: the probability of the first answer, its complement the second's. 0 by default, two names apart. */
    readonly score?: (text: string) => number;
    /** The proposer's reply to a page: no group by default. */
    readonly reply?: (text: string) => string;
    /** `unavailable`: every call rejects with JudgeUnavailable. `hang`: no call answers until its signal aborts. */
    readonly fail?: 'unavailable' | 'hang';
};

export type JudgeDoubleCall = { readonly kind: 'identity' } | { readonly kind: 'score' | 'propose'; readonly text: string };

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function untilAborted(signal: AbortSignal): Promise<never> {
    return new Promise((_, reject) => {
        if (signal.aborted) reject(new JudgeTimedOut());
        signal.addEventListener('abort', () => reject(new JudgeTimedOut()), { once: true });
    });
}

export function judgeDouble(options: JudgeDoubleOptions = {}): JudgePort & { readonly calls: JudgeDoubleCall[] } {
    const calls: JudgeDoubleCall[] = [];
    const scoreOf = options.score ?? (() => 0);
    const replyOf = options.reply ?? (() => '{"groups": []}');
    const { fingerprint } = JUDGE_DOUBLE_IDENTITY;

    /** What the runtime and the adapter do before a model answers: the signal, the double's failure, the runtime's refusal. */
    async function taken(call: JudgeDoubleCall, signal: AbortSignal): Promise<void> {
        calls.push(call);
        if (signal.aborted) throw new JudgeTimedOut();
        if (options.fail === 'unavailable') throw new JudgeUnavailable();
        if ('text' in call && (call.text.length > MANIFEST.limits.maxChars || LONE_SURROGATE.test(call.text))) throw new JudgeRefused();
        if (options.fail === 'hang') await untilAborted(signal);
    }

    return {
        calls,
        async identity(signal) {
            await taken({ kind: 'identity' }, signal);
            return JUDGE_DOUBLE_IDENTITY;
        },
        async score(text, signal) {
            await taken({ kind: 'score', text }, signal);
            const score = scoreOf(text);
            if (!(score >= 0 && score <= 1)) throw new JudgeUnavailable();
            return { fingerprint, score, pa: score, pb: 1 - score, tokens: text.length };
        },
        async propose(text, signal) {
            await taken({ kind: 'propose', text }, signal);
            return { fingerprint, reply: replyOf(text), tokens: text.length };
        },
    };
}
