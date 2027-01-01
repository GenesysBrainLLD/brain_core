// Where a value is off its form: what a reader of a payload answers in place of a bare no, so that a refusal can say which member it was.
// The names and the places lead to the value as the client wrote them, a name of its own among them: nothing says one before
// payloadPlace (packages/surface/src/payloadForms.ts) has kept of it what the operation declares. And the place as the channel carries it from
// the masker to the core, in no words: the core says it in the table's. Pure functions: no runtime's API.

/**
 * A value off its form: the members' names and the lists' places from the payload to it, none for the value handed; `stranger`, where the
 * last name is what is wrong, one its object does not take, and not the value under it.
 */
export type FormFault = { readonly at: readonly (string | number)[]; readonly stranger?: true };

/** The value handed is off its form. */
const HERE: FormFault = Object.freeze({ at: Object.freeze([]) });

/** The fault of a value that holds or does not, by itself. */
export const unless = (holds: boolean): FormFault | null => (holds ? null : HERE);

/** A member's or an item's fault as its object's or its list's: `segment` before what leads to it. */
export const inside = (segment: string | number, fault: FormFault | null): FormFault | null => (fault === null ? null : { ...fault, at: [segment, ...fault.at] });

/** The first member an object holds and does not take, by its name as written, which is what is wrong. */
export const strangerIn = (value: Readonly<Record<string, unknown>>, takes: (name: string) => boolean): FormFault | null => {
    const name = Object.keys(value).find((one) => !takes(one));
    return name === undefined ? null : { at: [name], stranger: true };
};

/** The first of a list's items off its form, by its place. */
export function firstItem<T>(items: readonly T[], off: (item: T, place: number) => FormFault | null): FormFault | null {
    for (const [place, item] of items.entries()) {
        const fault = off(item, place);
        if (fault !== null) return inside(place, fault);
    }
    return null;
}

/** The first of an object's members off its form, by its name as written. */
export function firstMember(value: Readonly<Record<string, unknown>>, off: (held: unknown, name: string) => FormFault | null): FormFault | null {
    for (const [name, held] of Object.entries(value)) {
        const fault = off(held, name);
        if (fault !== null) return inside(name, fault);
    }
    return null;
}

/** A list of 1 to `most` texts of `form`, each once: off as a list, or at its first item off the form. */
export const textsFault = (list: unknown, most: number, form: RegExp): FormFault | null => (!Array.isArray(list) || list.length < 1 || list.length > most ? HERE
    : firstItem(list, (item) => unless(typeof item === 'string' && form.test(item))) ?? unless(new Set(list).size === list.length));

/**
 * What is wrong at a place of a payload: a member off its form, a name its object does not take, a search's fields off their closed list, a
 * consent the operation does not take, the first Space of a sealed read not its envelope's, a text that is no well-formed Unicode.
 */
export const PAYLOAD_ISSUES = Object.freeze(['payload_invalid', 'unrecognized_keys', 'fields_invalid', 'consent_invalid', 'space_mismatch', 'mask_input_refused'] as const);
export type PayloadIssueCode = (typeof PAYLOAD_ISSUES)[number];

/** A refused place of a payload: a JSON Pointer of names its operation declares and lists' places, and a member by its place among its object's. */
export type PayloadRefusal = { readonly path: string; readonly code: PayloadIssueCode; readonly position?: number };

/** The form of a refused place's path, a name one a payload's declaration could write, eight deep at the most; whether it is one, the table says. */
export const PAYLOAD_PATH = /^(?:\/(?:[A-Za-z][A-Za-z_]{0,31}|0|[1-9][0-9]{0,4})){0,8}$/;

/** Whether a value is a refused place of a payload, exactly its members. */
export function isPayloadRefusal(value: unknown): value is PayloadRefusal {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const { path, code, position, ...more } = value as Readonly<Record<string, unknown>>;
    return Object.keys(more).length === 0 && typeof path === 'string' && PAYLOAD_PATH.test(path) && (PAYLOAD_ISSUES as readonly unknown[]).includes(code)
        && (position === undefined || (Number.isSafeInteger(position) && (position as number) >= 0));
}
