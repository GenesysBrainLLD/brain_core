// zod's v4 form as the surface takes it: all of it, but that `string` and `array` count a text's length in UTF-16 units, where zod counts
// code points. A bound of the surface is of units, as the guide says of a name and as the database holds its least
// (services/core/src/schema/columns.ts, atLeastUnits). The check stays zod's by its definition, which toJSONSchema writes as `minLength`
// and `maxLength`, and by its issue. WHAT STILL COUNTS CODE POINTS: whatever else of zod's bounds a length (`check(maxLength(n))`,
// `stringFormat`, `coerce.string`), and its compiler (`compile`), which writes a check from the definition alone. The surface bounds no
// length by any of them, and its suite tries each bound it declares on both sides, in emoji.

import { ZodArray, ZodString, core } from 'zod/v4';

export * from 'zod/v4';

/**
 * `check`, a length's of zod's, refusing a text of fewer units than `least` or of more than `most`, with the issue zod gives it. What is no
 * text is left to zod's own count.
 */
function ofUnits<C extends core.$ZodCheckMinLength | core.$ZodCheckMaxLength | core.$ZodCheckLengthEquals>(check: C, least: number, most: number): C {
    const { def, check: ofZod } = check._zod;
    check._zod.check = (payload) => {
        const text: unknown = payload.value;
        if (typeof text !== 'string') return ofZod(payload);
        if (text.length < least || text.length > most) {
            payload.issues.push({
                origin: 'string', ...(text.length > most ? { code: 'too_big', maximum: most } : { code: 'too_small', minimum: least }), inclusive: true,
                ...(def.check === 'length_equals' ? { exact: true } : {}), input: text, inst: check, continue: def.abort !== true,
            });
        }
        return undefined;
    };
    return check;
}

const atLeast = (n: number, params?: string | core.$ZodCheckMinLengthParams) => ofUnits(core._minLength(n, params), n, Infinity);
const atMost = (n: number, params?: string | core.$ZodCheckMaxLengthParams) => ofUnits(core._maxLength(n, params), 0, n);
const exactly = (n: number, params?: string | core.$ZodCheckLengthEqualsParams) => ofUnits(core._length(n, params), n, n);

/** What a check is added to, a text's schema or a list's, itself with the check given back. */
type Bounded<T> = { check(...checks: Array<core.$ZodCheck<never>>): T };

/** The bounds of a length: a text's, and a list's, which asks its length of a text given in its place too. */
const bounds = {
    min<T>(this: Bounded<T>, n: number, params?: string | core.$ZodCheckMinLengthParams): T { return this.check(atLeast(n, params)); },
    max<T>(this: Bounded<T>, n: number, params?: string | core.$ZodCheckMaxLengthParams): T { return this.check(atMost(n, params)); },
    length<T>(this: Bounded<T>, n: number, params?: string | core.$ZodCheckLengthEqualsParams): T { return this.check(exactly(n, params)); },
};
const Text: core.$constructor<ZodString> = core.$constructor<ZodString>('Text', (inst, def) => { ZodString.init(inst, def); }, bounds);
const List: core.$constructor<ZodArray> = core.$constructor<ZodArray>('List', (inst, def) => { ZodArray.init(inst, def); }, bounds);

/** A text: zod's `string`, its bounds of units. */
export const string = (params?: string | core.$ZodStringParams): ZodString => core._string(Text, params);

/** A list: zod's `array`. */
export const array = <T extends core.$ZodType>(element: T, params?: string | core.$ZodArrayParams): ZodArray<T> => core._array(List, element, params) as ZodArray<T>;
