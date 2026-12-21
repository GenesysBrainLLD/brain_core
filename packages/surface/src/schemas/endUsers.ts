// An app's end user on the surface: the id the server mints for the app whose API key asks, which GB-End-User names from then on, and
// nothing of the person -- the app keeps which of its users each id is.

import { END_USER_FORMAT } from '../../../kernel-authorization/src/index.ts';
import { annotate, component, z } from '../zod.ts';

export const EndUser = component('EndUser', annotate(z.looseObject({
    endUserId: annotate(z.string().regex(END_USER_FORMAT), { description: "The server's id, eu_ and 24 lowercase hex: what GB-End-User names." }),
    createdAt: annotate(z.string(), { description: 'When it was minted.' }),
}), { description: "An end user of the key's app." }));
