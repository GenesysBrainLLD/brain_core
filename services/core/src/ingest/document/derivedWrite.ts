// The masking of what a stage's model generates, bound to the masker: the port the generation's modules call (types.ts, MaskDerived),
// each call one derived write -- a brief, a schema step's types, a section's records -- sent to derived.mask with the source its
// generating call read, on one snapshot (documentStages.ts, readStageLaterSource): the derived texts, the masked texts read and every
// write they come from with its whole dictionary, the context the caller chooses, the workspace's roots and the Space's epochs' keys.
// Kept of the answer: its texts, each with its keys, and the write to save, with the provenance the core names, never the answer's echo.
// THE REGISTRY'S TYPES: the registry's type of each identity the answer proposes is read as soon as derived.mask answers, in one
// statement or none, and the texts retyped by it, since a claim keeps the type the registry holds, but of a name it holds of parts alone,
// which takes the type of the first that proposes it whole (registryWrite.ts, promotion); what the generation computes after is
// computed of the texts as stored, and a correction committed between that read and the claim makes the stage read again
// (TypesCorrected), as a GB002 does; never such a name's, whose rows may write any of its types (heldAsRead).

import { createHash } from 'node:crypto';
import { parseTags } from '../../../../../packages/gbtag/src/index.ts';
import {
    MASKER_CALL_MAX_BYTES, MAX_SOURCE_UNITS, MAX_SOURCE_WRITES, derivedSourceCount, entriesKey, inReservedForm, type DerivedText, type MaskerRefusal, type SourceMacs,
} from '../../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, type MaskerChannel } from '../../masker/channel.ts';
import type { DerivedMaterial, DerivedWriteToSave, StageJob } from '../../repositories/documentStages.ts';
import type { Claimed } from '../../repositories/registryWrite.ts';
import { retyped, sealedFamilyOf } from '../contract.ts';
import { DerivedPastBounds, type DerivedResult, type DerivedSource } from './types.ts';

/** The masker's refusals of a derived write that a smaller write of the same texts may pass: its content's, identities', dictionary's, answer's. */
const PAST_BOUNDS: ReadonlySet<MaskerRefusal> = new Set(['content_too_long', 'content_too_complex', 'too_many_identities', 'dictionary_too_large', 'answer_too_large']);

/** The masker's refusals of a derived write that it had no time for: a smaller write of the same texts takes less, where one of them is not all of it. */
const PAST_TIME: ReadonlySet<MaskerRefusal> = new Set(['deadline_passed', 'ner_timeout', 'content_too_slow']);
export const pastItsTime = (error: unknown): boolean => error instanceof MaskerRefused && PAST_TIME.has(error.refusal);

/**
 * A derived write as the port hands it back: what the stage saves, its namespace first, its identities' types as the port read them, and
 * the Tier 3 tags of its own the masker marked a person's, which its stage's attribution never makes nobody's (subjects.ts).
 */
export type MaskedDerivedWrite = DerivedWriteToSave & { readonly types: ReadonlyMap<string, string>; readonly personal: readonly string[] };

/** The registry's types of the identities given, by id, left out one it does not hold, or whose type its claim changes, proposed `whole` (repositories/ingestJobs.ts, readTypeMap). */
export type TypesHeld = (ids: readonly string[], whole: readonly string[]) => Promise<Readonly<Record<string, string>>>;

/** The family of a version's derived write: of the core's reserved form, its own for each write of the version (`what`). */
export function derivedFamily(documentId: string, version: number, what: string): string {
    return inReservedForm(createHash('sha256').update(`derived:${documentId}:${version}:${what}`, 'utf8').digest('hex').slice(0, 32));
}

/**
 * What a stage's derived.mask call holds beside its source at the most, kept off the body's bound: its derived texts and its context within
 * MAX_CONTENT_UNITS each, KNOWN_IDENTITIES_BOUND known names, VETOES_CARRIED_MOST vetoes, its wraps and its ids (derivedWrite.test.ts).
 */
export const STAGE_CALL_OTHERS_BYTES = 2 * 1024 * 1024;

/**
 * A source's writes, each once, then every write their derived writes name that the stage read, each once: a derived write holds its own
 * writings alone and its sources' forms stay in their writes, so that a call carries them with it or carries none of them.
 */
function sourceWrites(material: DerivedMaterial, writes: readonly string[]): string[] {
    const sources = [...new Set(writes)];
    for (const ns of [...sources]) {
        for (const named of material.writes.get(ns)?.sources ?? []) if (!sources.includes(named) && material.writes.has(named)) sources.push(named);
    }
    return sources;
}

/**
 * Whether a derived write's source is within the masker's bounds in public counts alone (packages/masker-wire, derivedSourceCount), weighed
 * before the call the masker would refuse: each write as stored with the writes its derived writes name (sourceWrites), one write fewer than
 * a call takes, since the write saved names them all and a later call that reads it carries them beside that write.
 */
export function withinSourceBudget(material: DerivedMaterial, source: Pick<DerivedSource, 'texts' | 'writes' | 'macs'>): boolean {
    const writes = sourceWrites(material, source.writes).map((ns) => {
        const write = material.writes.get(ns);
        return { memoryId: write?.memoryId ?? '', namespace: ns, space: write?.space ?? '', dictionary: write?.pieces ?? [] };
    });
    const count = derivedSourceCount({ texts: source.texts, macs: source.macs, writes });
    return count.units <= MAX_SOURCE_UNITS && count.writes <= MAX_SOURCE_WRITES - 1 && count.bodyBytes <= MASKER_CALL_MAX_BYTES - STAGE_CALL_OTHERS_BYTES;
}

/** A source write the version's rows name and the material holds no dictionary of: the stage read its source and its material on one snapshot, so a defect. */
export class SourceWriteUnread extends Error {
    constructor() {
        super('a derived text\'s source names a write whose dictionary the stage did not read');
        this.name = 'SourceWriteUnread';
    }
}

/** A derived write's claim came to another verdict than the types the port read when derived.mask answered: the stage reads again. */
export class TypesCorrected extends Error {
    constructor() {
        super('an identity\'s type was corrected since the stage read the registry\'s');
        this.name = 'TypesCorrected';
    }
}

/**
 * A stage's masking port, on the masker's channel: `family` and `call` name the write, `material` the stage's read, `typesHeld` the
 * registry's types the answer is retyped by (above). Each call one write: the texts masked in order, and the write to save.
 */
export function derivedMasker(channel: Pick<MaskerChannel, 'derivedMask'>, job: Pick<StageJob, 'projectId' | 'clusterId'>, material: DerivedMaterial, signal: AbortSignal,
    typesHeld: TypesHeld) {
    return async (family: string, call: string, derived: readonly DerivedText[], source: DerivedSource): Promise<{ readonly results: readonly DerivedResult[]; readonly write: MaskedDerivedWrite }> => {
        // The source's writes and every write they name, as the stage weighed them (withinSourceBudget): a masking of a derived write reads
        // its sources' forms in this one call, and the write saved names them all.
        const sources = sourceWrites(material, source.writes);
        const writes = sources.map((ns) => {
            const write = material.writes.get(ns);
            if (write === undefined) throw new SourceWriteUnread();
            return { memoryId: write.memoryId, namespace: write.ns, space: write.space, dictionary: write.pieces };
        });
        const answer = await channel.derivedMask({
            workspace: job.projectId, space: job.clusterId, currentEpoch: material.currentEpoch, family,
            roots: material.roots.map(wire), epochKeys: material.epochKeys.map(wire), sourceKeys: material.sourceKeys.map(wire),
            knownIdentities: material.known, vetoes: material.vetoes, registryGeneration: material.registryGeneration, profile: material.profile, call,
            source: { texts: [...source.texts], writes, ...(source.context === undefined ? {} : { context: source.context }), ...macsOf(source.macs) },
            derived: [...derived],
        }, signal).catch((error: unknown) => {
            throw error instanceof MaskerRefused && PAST_BOUNDS.has(error.refusal) ? new DerivedPastBounds(error.refusal, { cause: error }) : error;
        });
        if (answer.derived.length !== derived.length) throw new TypeError('derived.mask answered another number of texts than it was sent');
        // The registry's type of each identity proposed, the proposed one where it holds none: the answer's texts and identities retyped.
        const held = answer.identities.length === 0 ? {} : await typesHeld([...new Set(answer.identities.map((identity) => identity.id))],
            answer.identities.filter((identity) => !identity.partsOnly).map((identity) => identity.id));
        const types = new Map(answer.identities.map((identity) => [identity.id, held[identity.id] ?? identity.type]));
        // The ciphertexts as the stage saves them, their epoch read off their headers (contract.ts, sealedFamilyOf).
        const sealed = sealedFamilyOf({ epoch: answer.epoch, dictionary: answer.dictionary, values: answer.values, redactedLarge: answer.redactedLarge }, answer.namespace, {});
        return {
            results: answer.derived.map((text) => ({
                ...('masked' in text ? { masked: retyped(text.masked, types) } : { identifiers: text.identifiers.map((one) => ({ holdsMasked: one.holdsMasked, holdsClear: one.holdsClear })) }),
                erasureKeys: [...text.erasureKeys], pieceKeys: [...text.pieceKeys], vocabulary: [...text.vocabulary.entries], kept: [...text.keptEntries],
            })),
            write: {
                namespace: answer.namespace, memoryId: family, call, sources, maskedBy: answer.maskedBy,
                identities: answer.identities.map((identity) => ({
                    id: identity.id, class: identity.class, type: types.get(identity.id)!, commitment: identity.commitment, partsOnly: identity.partsOnly,
                })), types, personal: answer.tier3Tags.filter((mark) => mark.personal).map((mark) => mark.tag),
                epoch: sealed.epoch, dictionary: sealed.dictionary, values: sealed.values, redactedLarge: sealed.redactedLarge,
            },
        };
    };
}

/**
 * A derived write as its stage saves it, its claim and its canonicals the identities `tags` name -- the strict tags of the rows the stage
 * stores of it -- and no other: an identity minted for a text the stage then dropped is never learned by the registry, which no row would
 * name. Its dictionary is whole: its pieces are sealed, the masker's to cut.
 */
export function namedOnly(write: MaskedDerivedWrite, tags: readonly string[]): MaskedDerivedWrite {
    const ids = new Set(tags.flatMap((tag) => parseTags(tag).flatMap((one) => (one.kind === 'tier12' ? [one.id] : []))));
    return { ...write, identities: write.identities.filter((identity) => ids.has(identity.id)), values: write.values.filter((value) => ids.has(value.id)) };
}

/**
 * Whether a claim's verdict is the types the port read of the registry (above): every identity claimed of the type its texts were retyped by, but a name
 * whose rows may write another. Two writes of one commit may read it apart, one in a context and one in a card's words: each stands as composed.
 */
export function heldAsRead(write: MaskedDerivedWrite, { types, rewritten }: Claimed): boolean {
    return [...types].every(([id, type]) => rewritten.has(id) || write.types.get(id) === type);
}

/** Each text's MAC as the wire carries it (packages/masker-wire, SourceMacs): each unit's list once, by its entries, and each text's index. */
export function macsOf(macs: ReadonlyArray<readonly string[]>): SourceMacs {
    const lists = new Map<string, number>();
    const macOf = macs.map((entries) => {
        const key = entriesKey(entries);
        if (!lists.has(key)) lists.set(key, lists.size);
        return lists.get(key) as number;
    });
    return { macs: [...lists.keys()].map((key) => (key === '' ? [] : key.split(' '))), macOf };
}

/** A wrap as the channel carries it. */
function wire(wrap: DerivedMaterial['roots'][number]) {
    return { purpose: wrap.purpose as 1 | 2 | 4, space: wrap.space, counter: wrap.counter, kid: wrap.kid, blob: wrap.blob };
}
