// The texts a text's form (`pattern`) writes, read as the surface writes one: choices, classes, repetitions. The answers are made of them
// (answers.ts), one for each way the form can be written; and a later form is held to them where it must be said whether it takes what
// the earlier one did (schemas.ts), then with every character of each class and one more at either end.

/** What a schema may say of an answer and nobody writes a value of: a part of the tree's document that no SDK has then read. */
export class Unwritten extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'Unwritten';
    }
}

/** The characters a class is tried with. */
const WRITTEN = Array.from({ length: 95 }, (_, at) => String.fromCodePoint(32 + at));

/**
 * The texts a form allows, one for each of its choices: classes by their first character, repetitions by their fewest. With `each`,
 * classes by each character they hold, and repetitions by their most as well, or by one more where there is no most.
 */
export function textsOf(pattern: string, each = false): readonly string[] {
    let at = 0;
    const joined = (parts: ReadonlyArray<readonly string[]>): readonly string[] => {
        const least = parts.map(([first]) => first as string);
        return [least.join(''), ...parts.flatMap((texts, place) => texts.slice(1).map((text) => [...least.slice(0, place), text, ...least.slice(place + 1)].join('')))];
    };
    const escaped = (): string => {
        const character = pattern[at++] as string;
        if (character !== 'x' && character !== 'u') return { d: '0', w: 'a', s: ' ' }[character] ?? character;
        const digits = character === 'x' ? 2 : 4;
        at += digits;
        return String.fromCodePoint(Number.parseInt(pattern.slice(at - digits, at), 16));
    };
    // The class's first character, or, of a class of what it leaves out, one it does not name.
    const held = (source: string, first: string): readonly string[] => {
        const within = new RegExp(`^${source}$`, 'u');
        const found = [first, ...(each ? WRITTEN : 'aA0-_. ')].filter((one) => within.test(one));
        return each && found.length > 0 ? [...new Set(found)] : [found[0] ?? first];
    };
    const one = (): readonly string[] => {
        const from = at;
        const character = pattern[at++] as string;
        if (character === '^' || character === '$') return [''];
        if (character === '\\') {
            const first = escaped();
            return 'dws'.includes(pattern[from + 1] as string) ? held(pattern.slice(from, at), first) : [first];
        }
        if (character === '.') return held('.', 'a');
        if (character === '(') {
            if (pattern.startsWith('?:', at)) at += 2;
            const texts = choices();
            at++;
            return texts;
        }
        if (character !== '[') return [character];
        const first = pattern[at++] === '\\' ? escaped() : (pattern[at - 1] as string);
        while (pattern[at] !== ']') {
            if (at >= pattern.length) throw new Unwritten(`a text of the form ${pattern}, one of whose classes holds nothing`);
            at += pattern[at] === '\\' ? 2 : 1;
        }
        return held(pattern.slice(from, ++at), first);
    };
    const repeated = (texts: readonly string[]): readonly string[] => {
        const [quantifier, fewest, more, most] = /^(?:\{(\d+)(,)?(\d*)\}|[*+?])/.exec(pattern.slice(at)) ?? [];
        if (quantifier === undefined) return texts;
        at += quantifier.length;
        const times = fewest === undefined ? (quantifier === '+' ? 1 : 0) : Number(fewest);
        if (each) {
            const last = quantifier === '?' || (fewest !== undefined && more === undefined) ? Math.max(times, Number(quantifier === '?')) : most ? Number(most) : times + 1;
            return [...new Set([times, last].flatMap((count) => texts.map((text) => text.repeat(count))))];
        }
        // What may be left out is a choice of the form's as well: written once beside not at all.
        return times === 0 ? ['', ...texts] : [(texts[0] as string).repeat(times), ...(times === 1 ? texts.slice(1) : [])];
    };
    const choices = (): readonly string[] => {
        const found: string[] = [];
        let parts: Array<readonly string[]> = [];
        while (at < pattern.length && pattern[at] !== ')') {
            if (pattern[at] === '|') {
                at++;
                found.push(...joined(parts));
                parts = [];
            } else parts.push(repeated(one()));
        }
        return [...found, ...joined(parts)];
    };
    const texts = [...new Set(choices())];
    const wrong = texts.find((text) => !new RegExp(pattern, 'u').test(text));
    if (wrong !== undefined) throw new Unwritten(`a text of the form ${pattern}, for which textsOf writes ${JSON.stringify(wrong)}`);
    return texts;
}

/** Whether a later form takes what the earlier one did, as far as the earlier one's texts tell, each alone and with a character more at either end. */
export function takesTexts(was: string, is: string): boolean {
    const [earlier, later] = [new RegExp(was, 'u'), new RegExp(is, 'u')];
    try {
        return textsOf(was, true).every((text) => [text, ...WRITTEN.flatMap((one) => [`${text}${one}`, `${one}${text}`])].every((one) => !earlier.test(one) || later.test(one)));
    } catch (error) {
        if (error instanceof Unwritten) return false;
        throw error;
    }
}
