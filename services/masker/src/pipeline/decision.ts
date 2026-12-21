// The decision per identity: every reading of one identity in one write has one decision. An identity is masked when the project's
// registry knows it -- a name masked before, where a name reading of the write reads it or the scan of a released reading finds it, up
// to sixteen words (pipeline/spans.ts) -- or when any of its readings in this write is of a category the profile masks; the readings a
// switched-off container decides for (categories.ts, NESTED_BY_NATURE) have no vote, and take the decision. So a category switched off
// releases only an identity read as it alone; a clear twin of a masked identity stands beside its tag, or after it in a later write, only
// as a name a later write reads as a value, a person the second reading alone reads, or a name past the words the scan reads. THE IDENTITY
// of a reading is its keys, every reading a chain of shared keys joins one identity: a name's canonical under each name type, so that a
// piece read as a person and as an organization is one; a value's under its tag type; a key of its text, so that one text is one identity
// whatever category reads it. The registry is asked only for an identity no reading masks: under the default, never. Each of decide's
// rounds only takes votes away, so the rounds end. No module logs: the decision returns nothing of an identity in clear but its place.

import { type DecidingContainer, masks, NESTED_BY_NATURE, type Profile, type Reading } from '../categories.ts';

/** A reading as the decision reads it. */
export type Voter = {
    readonly start: number;
    readonly end: number;
    readonly category: Reading;
    /** Its identity's keys; a card's its text's alone; none for the model's reading of an address whole, which its parts decide (address.ts). */
    readonly keys: readonly string[];
    /** The canonicals the registry is asked for: a name reading's, under the three name types; none for a value. */
    readonly names: readonly string[];
    /** Masked whatever the profile says: a piece of a masked reading, a name held inside a switched-off container as a masked identity. */
    readonly masked?: boolean;
    /** The container it is, if its rule decides: the model's organization, a rule's e-mail, a rule's host. */
    readonly container?: DecidingContainer;
};

export type Decision = {
    /** Each voter's decision, its identity's. */
    readonly on: readonly boolean[];
    /** Whether a switched-off container decided for it: no vote, and its identity's decision. */
    readonly decidedFor: readonly boolean[];
    /** Each voter's identity, an index: voters that share one share the index. */
    readonly identity: readonly number[];
    /** Whether a voter's own vote masks it: masked, or of a category the profile masks, and not decided for. */
    readonly votes: readonly boolean[];
};

/** The identities of a list of key sets: a union of every two that share a key. */
function identitiesOf(voters: readonly Voter[]): number[] {
    const parent = voters.map((_, i) => i);
    const find = (i: number): number => {
        while (parent[i] !== i) {
            parent[i] = parent[parent[i]!]!;
            i = parent[i]!;
        }
        return i;
    };
    const holder = new Map<string, number>();
    voters.forEach((v, i) => {
        for (const key of v.keys) {
            const seen = holder.get(key);
            if (seen === undefined) holder.set(key, i);
            else {
                const a = find(seen);
                const b = find(i);
                if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
            }
        }
    });
    return voters.map((_, i) => find(i));
}

/**
 * Of every switched-off container, the voters it holds by nature: strictly inside it, shorter than it, of a category its rule decides
 * for. The voters are read by start, so a container reads only those that start inside it: a scan of every voter for every container would
 * be the product of a text's names and its organizations.
 */
function heldBy(voters: readonly Voter[], byStart: readonly number[], containers: readonly number[]): number[] {
    const held: number[] = [];
    for (const c of containers) {
        const outer = voters[c]!;
        const nests = NESTED_BY_NATURE[outer.container!];
        let lo = 0;
        let hi = byStart.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (voters[byStart[mid]!]!.start < outer.start) lo = mid + 1;
            else hi = mid;
        }
        for (let k = lo; k < byStart.length && voters[byStart[k]!]!.start < outer.end; k++) {
            const i = byStart[k]!;
            const v = voters[i]!;
            if (i === c || v.end > outer.end || v.end - v.start >= outer.end - outer.start) continue;
            // A voter masked whatever the profile says -- a piece a loser keeps of a masked identity, a name or value held inside a container
            // as one masked elsewhere -- is no reading the container decides for: decided for, its identity would lose the vote that masks
            // it, and stand in clear where it stands again.
            if (v.masked === true) continue;
            if (v.category !== 'address' && nests.has(v.category)) held.push(i);
        }
    }
    return held;
}

/** Whether a reading of this category is masked by its own vote: never an address read whole, whose parts decide. */
const votesFor = (profile: Profile, v: Voter): boolean => v.masked === true || (v.category !== 'address' && masks(profile, v.category));

export function decide(voters: readonly Voter[], profile: Profile, knownName: (canonical: string) => unknown): Decision {
    const identity = identitiesOf(voters);
    const decidedFor = new Array<boolean>(voters.length).fill(false);
    const known = new Map<number, boolean>();
    const isKnown = (id: number, members: readonly number[]): boolean => {
        let answer = known.get(id);
        if (answer === undefined) {
            answer = members.some((i) => voters[i]!.names.some((canonical) => knownName(canonical) !== undefined));
            known.set(id, answer);
        }
        return answer;
    };
    const members = new Map<number, number[]>();
    identity.forEach((id, i) => {
        const list = members.get(id);
        if (list === undefined) members.set(id, [i]);
        else list.push(i);
    });
    const byStart = voters.map((_, i) => i).sort((a, b) => voters[a]!.start - voters[b]!.start || voters[a]!.end - voters[b]!.end);
    let on: boolean[] = [];
    let votes: boolean[] = [];
    for (;;) {
        votes = voters.map((v, i) => !decidedFor[i] && votesFor(profile, v));
        const masked = new Map<number, boolean>();
        for (const [id, list] of members) masked.set(id, list.some((i) => votes[i]) || isKnown(id, list));
        on = identity.map((id) => masked.get(id)!);
        // A container switched off by this round decides for what it holds by nature; that may switch another off: until none is new.
        const off = voters.flatMap((v, i) => (v.container !== undefined && !on[i] ? [i] : []));
        const fresh = heldBy(voters, byStart, off).filter((i) => !decidedFor[i]);
        if (fresh.length === 0) break;
        for (const i of fresh) decidedFor[i] = true;
    }
    return { on, decidedFor, identity, votes };
}
