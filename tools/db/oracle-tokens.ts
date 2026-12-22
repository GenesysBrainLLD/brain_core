// Where a token of SQL text ends as Postgres reads it whole: a string, a quoted identifier, a dollar-quoted string, a comment or a
// word. Gate 13's oracle reads an expression's parentheses on it (oracle-declared.ts, parenthesesFault), the census of the writers
// a text's writes (tools/census/sqlWrites.ts), and the core's census of the tables its modules name with the census's reader. It
// imports nothing, so that a suite of a service reads with it and reaches no library the boundaries keep to the data layer.

/** A character Postgres reads as part of a word: a letter, a digit, _, $, or any character past ASCII. */
function wordChar(ch: string | undefined): boolean {
    return ch !== undefined && (/[A-Za-z0-9_$]/.test(ch) || ch.charCodeAt(0) >= 0x80);
}

/**
 * The end of a quoted run that opens at `start` with `quote`, past its closing quote, or -1 when the
 * text ends first: a doubled quote is text of the run, and where `escapes` holds a backslash takes the
 * character after it too.
 */
export function quotedEnd(text: string, start: number, quote: string, escapes: boolean): number {
    let i = start + 1;
    while (i < text.length) {
        if (escapes && text[i] === '\\') {
            i += 2;
        } else if (text[i] !== quote) {
            i++;
        } else if (text[i + 1] === quote) {
            i += 2;
        } else {
            return i + 1;
        }
    }
    return -1;
}

/** What tokenEnd answers for an E'...' string that goes on, on another line. */
export const GOES_ON_AS_E = -2;

/**
 * A line break in whitespace, -- comments among it, then a quote, at the start of `rest`: Postgres reads the string before it on into the
 * one after, in the first one's form. One comment at most stands before that break, since it runs to its line's end, so that a run of dashes
 * is read one way alone, in a time linear in it.
 */
const continuation = (rest: string): boolean => /^[ \t\f]*(?:--[^\n\r]*)?[\n\r](?:[ \t\n\r\f\v]|--[^\n\r]*[\n\r])*'/.test(rest);

/**
 * Where the token at `i` ends when Postgres reads it whole: a string, a quoted identifier, a dollar-quoted string, a comment, or a word, E'...',
 * U&'...' and U&"..." read through. -1 when it does not end in the text (a -- comment to its end: a statement goes on after it); GOES_ON_AS_E
 * for an E'...' string Postgres reads on into another line, which this reader does not follow; `i` when none starts there, a $1 among them.
 */
export function tokenEnd(text: string, i: number): number {
    const ch = text[i];
    if (ch === "'" || ch === '"') return quotedEnd(text, i, ch, false);
    if (text.startsWith('--', i)) {
        for (let j = i + 2; j < text.length; j++) if (text[j] === '\n' || text[j] === '\r') return j + 1;
        return -1;
    }
    if (text.startsWith('/*', i)) {
        let depth = 0;
        for (let j = i; j < text.length; j++) {
            if (text.startsWith('/*', j)) {
                depth++;
                j++;
            } else if (text.startsWith('*/', j)) {
                depth--;
                j++;
                if (depth === 0) return j + 1;
            }
        }
        return -1;
    }
    if (ch === '$') {
        let j = i + 1;
        while (wordChar(text[j]) && text[j] !== '$' && !(j === i + 1 && /[0-9]/.test(text[j]))) j++;
        if (text[j] !== '$') return i;
        const tag = text.slice(i, j + 1);
        const close = text.indexOf(tag, j + 1);
        return close < 0 ? -1 : close + tag.length;
    }
    if (wordChar(ch) && !/[0-9$]/.test(ch)) {
        let j = i + 1;
        while (wordChar(text[j])) j++;
        const word = text.slice(i, j);
        if (text[j] === "'") {
            const escapes = word === 'E' || word === 'e';
            const end = quotedEnd(text, j, "'", escapes);
            return escapes && end >= 0 && continuation(text.slice(end)) ? GOES_ON_AS_E : end;
        }
        if ((word === 'U' || word === 'u') && text[j] === '&' && (text[j + 1] === "'" || text[j + 1] === '"')) return quotedEnd(text, j + 1, text[j + 1], false);
        return j;
    }
    return i;
}
