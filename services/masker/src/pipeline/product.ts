// mask() as the product runs it: the model's windows and no hook. MaskDeps keeps `findNames` and `windowPlan` apart and `detect` and
// `clock` beside them, for the measures, which leave a detector out to weigh it or read where the time goes; none of that is a choice a
// call makes. So the product's call is built here alone, the plan masked_by names being the plan the model's windows are cut with, every
// detector read: the stamp cannot lie.

import { profileOfWire } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { detectSpaced } from '../ner/spaced.ts';
import type { TagKeys } from '../tags/keys.ts';
import type { ConversationAnchor, MaskingProfile, Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import type { MaskDeps } from './mask.ts';
import type { SecondaryCache } from './secondaryCache.ts';

export type ProductMaskInput = {
    readonly keys: TagKeys;
    readonly ner: NerPort;
    readonly random: (bytes: number) => Uint8Array;
    readonly rootGeneration: number;
    readonly knownTypes: ReadonlyMap<string, NameType>;
    /** The project's vetoes the request read: a product's masking always holds them, so that no call forgets one. */
    readonly vetoes: Vetoes;
    /** The registry's generation the request read, as the core named it; none, the stamp says null. */
    readonly registryGeneration?: number;
    /** The cache of the document's session the write is a page of; none, the write is masked alone. */
    readonly secondary?: SecondaryCache;
    /** The project's masking profile the core handed the call (packages/masker-wire, MaskingProfile): what the masking runs under and stamps. */
    readonly profile: MaskingProfile;
    /** A chat turn's: the lookup pairs of the persons its conversation's last messages named (mask.ts, MaskDeps). */
    readonly anchors?: readonly ConversationAnchor[];
};

export function productMaskDeps(input: ProductMaskInput): MaskDeps {
    return Object.freeze({
        keys: input.keys,
        ner: input.ner,
        random: input.random,
        rootGeneration: input.rootGeneration,
        knownTypes: input.knownTypes,
        vetoes: input.vetoes,
        ...(input.registryGeneration === undefined ? {} : { registryGeneration: input.registryGeneration }),
        ...(input.secondary === undefined ? {} : { secondary: input.secondary }),
        profile: profileOfWire(input.profile),
        ...(input.anchors === undefined ? {} : { anchors: input.anchors }),
        windowPlan: WINDOW_PLAN,
        findNames: (port: NerPort, text: string, signal: AbortSignal) => detectSpaced(port, text, WINDOW_PLAN, signal),
    });
}
