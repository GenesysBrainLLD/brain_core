// The seam between the masker and the identity judge: a model that reads two names of a project with the passages they stand in and
// says how likely they are one entity, and that proposes, from one page, the names the page itself shows to be one. Behind the seam is
// the judge's runtime (services/masker/judge-runtime/server.py), wherever it runs, or the double the suites run on (testing/). It reads
// names in clear, inside the masker and nowhere else.
//
// A failure is a rejection, never an answer: a score the runtime did not give would link two people or part one.

/** Where the scores are computed, as the runtime reads its machine: another of any is another fingerprint. */
export type JudgeMachine = {
    readonly machine: string;
    readonly system: string;
    readonly processor: string;
    /** The backend mlx computes on and its device, e.g. "metal Apple M6". */
    readonly accelerator: string;
    readonly driver: string;
};

/** What the runtime says of itself: the same text under the same fingerprint scores the same, bit for bit. */
export type JudgeIdentity = {
    /** The model's name where its weights were taken, and the exact revision: a commit, never a branch. */
    readonly model: string;
    readonly revision: string;
    /** The sha256 of what of the runtime's manifest can move an answer: the weights, the template, the instructions, the threshold. */
    readonly configuration: string;
    /** The packages the pass runs on, each at its version, and Python's. */
    readonly runtime: string;
    readonly machine: JudgeMachine;
    /** The sha256 of the configuration, the runtime and the machine. */
    readonly fingerprint: string;
    /** The score past which two names are one entity. */
    readonly threshold: number;
    /** What the model is told before each text: as a judge of two names, and as a proposer of one page's. */
    readonly instructions: { readonly judge: string; readonly propose: string };
};

/** One pass's answer: the probabilities of the two answers' first tokens and their ratio, and the tokens the pass read. */
export type JudgeScore = { readonly score: number; readonly pa: number; readonly pb: number; readonly tokens: number };

/** The proposer's reply as the model wrote it, and the tokens of the prompt it was given. */
export type JudgeProposal = { readonly reply: string; readonly tokens: number };

/** The judge did not answer: its runtime is not loaded, is another, or what carries the call to it failed. */
export class JudgeUnavailable extends Error {
    constructor() {
        super('judge_unavailable');
        this.name = 'JudgeUnavailable';
    }
}
Object.freeze(JudgeUnavailable.prototype);
Object.freeze(JudgeUnavailable);

/** The call's signal was aborted, or its request's own bound passed, before the judge answered. */
export class JudgeTimedOut extends Error {
    constructor() {
        super('judge_timeout');
        this.name = 'JudgeTimedOut';
    }
}
Object.freeze(JudgeTimedOut.prototype);
Object.freeze(JudgeTimedOut);

/** The judge will not read this text as given: longer than it takes, or of a form it refuses. A second call meets the same. */
export class JudgeRefused extends Error {
    constructor() {
        super('judge_refused');
        this.name = 'JudgeRefused';
    }
}
Object.freeze(JudgeRefused.prototype);
Object.freeze(JudgeRefused);

export interface JudgePort {
    /** The runtime's identity, as its health answers it. */
    identity(signal: AbortSignal): Promise<JudgeIdentity>;
    /** One pass over a text in the judge's form, and the fingerprint it was computed under. */
    score(text: string, signal: AbortSignal): Promise<JudgeScore & { readonly fingerprint: string }>;
    /** The proposer's reply to one page, and the fingerprint it was written under. */
    propose(text: string, signal: AbortSignal): Promise<JudgeProposal & { readonly fingerprint: string }>;
}
