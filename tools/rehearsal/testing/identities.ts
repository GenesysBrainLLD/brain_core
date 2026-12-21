// The identities the texts of the installation in memory name, each known by its tag: the classes an administrator makes of them, by links
// and vetoes, each operation publishing a generation of them and the installation's own step another a little after; and their list, masked
// or in clear. What a person asks about them is requests.ts's, an erasure erasures.ts's.

import { listOf } from '../contracts.ts';
import { presentedTo, served } from './clear.ts';
import { Refused, paged, texts, type Answers, type Asked } from './core.ts';
import { familyOf, tagsOf } from './masking.ts';
import type { Document, Link, Project, Row, State } from './state.ts';

/** A tag that names an identity, its id in it: an amount's, which is of one write alone, names none. */
const IDENTITY = /^\[[A-Z]+_([0-9a-f]{16})\]$/;

/** How long after what asks for it the installation's own step publishes the classes again. */
const STEP_MS = 150;

/** The identities a document names, the project's from then on. */
export function registered(project: Project, document: Document): void {
    for (const tag of document.passages.flatMap((p) => tagsOf(p.text))) {
        const id = IDENTITY.exec(tag)?.[1];
        if (id !== undefined) project.identities[id] = tag;
    }
}

/** The installation's own step asked: it finds no link of its own, and publishes a generation all the same. */
export const stepAsked = (state: State, { projectId }: Project): void => { state.due.push({ at: state.now + STEP_MS, work: 'identity step', project: projectId, id: '' }); };
export function stepped(_state: State, project: Project): void { project.generation += 1; }

const isOne = (pair: Link, other: Link): boolean => pair.every((id) => other.includes(id));

/** The classes the links make, each identity in one, its ids in order: a link that would join two a veto keeps apart makes none. */
function classesOf({ identities, links, vetoes }: Pick<Project, 'identities' | 'links' | 'vetoes'>): ReadonlyArray<readonly string[]> {
    return links.reduce<ReadonlyArray<readonly string[]>>((classes, pair) => {
        const joined = classes.filter((held) => pair.some((id) => held.includes(id)));
        const one = joined.flat().sort();
        return vetoes.some((veto) => veto.pair.every((id) => one.includes(id))) ? classes : [...classes.filter((held) => !joined.includes(held)), one];
    }, Object.keys(identities).map((id) => [id]));
}

/** The class of an identity the project knows. */
export function classOf(project: Project, identity: unknown): readonly string[] {
    const held = classesOf(project).find((ids) => ids.includes(String(identity)));
    if (held === undefined) throw new Refused('identity_not_found');
    return held;
}

/** What an operation on the classes answers: the generation it published, and the classes some identities stand in now. */
function published({ state, project }: Asked, of: readonly string[]): Row {
    stepped(state, project);
    stepAsked(state, project);
    const classes = classesOf(project).filter((held) => of.some((id) => held.includes(id))).map((members) => ({ root: members[0], type: familyOf(project.identities[String(members[0])] ?? ''), members }));
    return { generation: project.generation, classes: classes.sort((a, b) => (String(a.root) < String(b.root) ? -1 : 1)), refused: [] };
}

/** The two identities an operation names, each one the project knows. */
export function pairOf({ project, input }: Asked): Link {
    const pair: Link = [String(input.identity), String(input.other)];
    for (const id of pair) classOf(project, id);
    return pair;
}

function heldAtCurrent({ project, input }: Asked): void {
    if (input.generation !== project.generation) throw new Refused('generation_moved');
}

export const IDENTITIES: Answers = {
    /** Every identity, by its id, with its class and how much names it; in clear, beside its tag, what its writings wrote in its place. */
    listIdentities(asked) {
        const { project, input } = asked;
        const { presentation, families } = presentedTo(asked);
        const { data, nextCursor } = paged(Object.keys(project.identities).sort().map((identity) => ({ identity })), 'identity', input);
        const rows = listOf(data).map(({ identity }) => {
            const tag = String(project.identities[String(identity)]);
            const passages = project.documents.map((d) => d.passages.filter((p) => p.text.includes(tag))).filter((held) => held.length > 0);
            const writings = passages.reduce((sum, held) => sum + new Set(held.map((p) => p.page)).size, 0);
            const members = classOf(project, identity);
            const given = families?.[familyOf(tag)]?.exit === 'on_request' ? { tag, value: project.values[tag] } : { tag, reason: 'not_output' };
            return {
                identity, type: familyOf(tag), tag, root: members[0], members, documents: passages.length, passages: passages.flat().length, writings, forms: families === null ? 0 : writings,
                ...(families === null ? {} : { values: Array.from({ length: writings }, (_, i) => (i === 0 ? given : { tag, reason: 'not_held' })) }),
            };
        });
        if (families !== null) served(asked, 'identities', 'identities', rows.length, rows.reduce((sum, row) => sum + row.writings, 0));
        return { generation: project.generation, data: rows, nextCursor, pairs: 0, presentation };
    },
    /** Two linked: a veto of that very pair goes; one of another pair the class would hold refuses it. */
    linkIdentities(asked) {
        const { project } = asked;
        const pair = pairOf(asked);
        const made = { identities: project.identities, links: [...project.links, pair], vetoes: project.vetoes.filter((veto) => !isOne(veto.pair, pair)) };
        if (!classesOf(made).some((held) => pair.every((id) => held.includes(id)))) throw new Refused('link_across_veto');
        Object.assign(project, made);
        return published(asked, pair);
    },
    vetoIdentities(asked) {
        const pair = pairOf(asked);
        asked.project.vetoes = [...asked.project.vetoes, { pair, unmerge: null }];
        return published(asked, pair);
    },
    /** Some members parted from the rest of their class: no link between the two, and a veto of each pair, told by the generation it is published at. */
    unmergeIdentities(asked) {
        const { project, input } = asked;
        heldAtCurrent(asked);
        const parted = texts(input.members);
        const held = classOf(project, parted[0]);
        const rest = held.filter((id) => !parted.includes(id));
        if (rest.length === 0 || !parted.every((id) => held.includes(id))) throw new Refused('not_one_class');
        project.links = project.links.filter((link) => !(link.some((id) => parted.includes(id)) && link.some((id) => rest.includes(id))));
        project.vetoes = [...project.vetoes, ...parted.flatMap((id) => rest.map((other) => ({ pair: [id, other] as const, unmerge: project.generation + 1 })))];
        return published(asked, held);
    },
    /** An unmerge's vetoes lifted; the links it took out stay out. */
    removeUnmerge(asked) {
        const { project, input } = asked;
        heldAtCurrent(asked);
        const lifted = project.vetoes.filter((veto) => veto.unmerge === input.unmerge);
        if (lifted.length === 0) throw new Refused('unmerge_not_found');
        project.vetoes = project.vetoes.filter((veto) => !lifted.includes(veto));
        return published(asked, lifted.flatMap((veto) => veto.pair));
    },
};
