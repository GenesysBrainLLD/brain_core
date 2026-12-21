// The rehearsal's journey, its steps in their order, each doing what a customer does through the doors and checking what the customer
// got: people signed in through the issuer; a project, its Spaces, apps and keys; the masking profile read, changed and refused; documents
// in three languages through their three stages, read back; searches and turns resting on their sources; the clear where it is asked and
// allowed, with its audit lines; the agents' types, a typed write, a handoff and a copy between Spaces; the feed from a cursor; identities
// and a person's requests; a refusal of each kind, its next step followed; the deletions; a person's and an account's erasure. Each step
// holds what must be in a reply; what must not, every reply of the step is held to at its end, or where it stopped (steps/replies.ts).

import type { Step } from './rehearsal.ts';
import { AGENTS } from './steps/agents.ts';
import { ANSWERS } from './steps/answers.ts';
import { CLEAR } from './steps/clear.ts';
import { DELETIONS, PROJECT_DELETION } from './steps/deletions.ts';
import { DOCUMENTS } from './steps/documents.ts';
import { ENTRANCE } from './steps/entrance.ts';
import { ACCOUNT_ERASURE, PERSON_ERASURE } from './steps/erasures.ts';
import { IDENTITIES } from './steps/identities.ts';
import { PROJECT } from './steps/project.ts';
import { REFUSALS } from './steps/refusals.ts';
import { repliesHold } from './steps/replies.ts';
import { SESSIONS } from './steps/sessions.ts';

const STEPS: readonly Step[] = [...ENTRANCE, ...PROJECT, DOCUMENTS, ANSWERS, CLEAR, ...AGENTS, IDENTITIES, REFUSALS, DELETIONS, PERSON_ERASURE, ACCOUNT_ERASURE, SESSIONS, PROJECT_DELETION];

export const JOURNEY: readonly Step[] = STEPS.map(({ name, run }) => ({
    name,
    async run(r, checks) {
        try { await run(r, checks); } finally { checks.push(repliesHold(r)); }
    },
}));
