// The texts of an answer whose form is a list, each with the form it is read by: an identity's tag, whose grammar lists the types of
// today, and a row's writer, whose grammar lists the classes of today. A later release may write a type or a class more, as it may a
// value of a list, so that a schema opened (opened.ts) holds such a text to its grammar with any type or any class in it. The OpenAPI
// documents publish the closed form, exactly what their release answers.

import { ANY_WRITER, WRITER_CLASS } from './schemas/content.ts';
import { ANY_TAG, TIER12_TAG } from './schemas/identities.ts';

/** The form each such text is read by, by the pattern its schema publishes. */
export const WIDER_FORMS: ReadonlyMap<string, string> = new Map([[TIER12_TAG.source, ANY_TAG.source], [WRITER_CLASS.source, ANY_WRITER.source]]);
