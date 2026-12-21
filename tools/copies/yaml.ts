// YAML as the installation's files and deploy/'s manifests are written, read with no package: no package of the repository's reads YAML. It
// takes the forms the repository's own YAML and the guide's example of an installation's folder use, each of one reading, libyaml's, which
// kustomize's YAML ports, and refuses every other with its line (YamlRefused), so that no line is read otherwise than kustomize reads it:
// maps and lists indented by spaces, each key text to every reader; a scalar or a flow map or list on its one line, a plain one of one type
// to YAML 1.1's readers and 1.2's; block scalars `|`, `|-`, `>`, `>-`; an anchor and its alias; comments; documents parted by `---`; lines
// ended by LF, a byte order mark first alone. The folder's copy reads the installation's kustomizations by it (configuration.ts), deploy/'s
// lessons their manifests (tools/deploy/testing/manifests.ts).

/** A map as JSON holds it. */
export type YamlMap = Record<string, unknown>;

/** A form the reader does not take, at its line of the text, counted from 1: its message names the form alone, never the text's words. */
export class YamlRefused extends Error {
    readonly line: number;

    constructor(line: number, form: string) {
        super(`line ${line}: ${form}`);
        this.line = line;
    }
}

/**
 * A character refused wherever it stands: one libyaml refuses -- a C0 control but a tab and LF, DEL, a C1 control but NEL, a surrogate
 * alone, U+FFFE, U+FFFF --, and a tab, a CR, a NEL, an LS, a PS and a byte order mark past the text's first character, which no form read
 * here holds.
 */
const REFUSED = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff\ufeff\ufffe\uffff]/u;
/** A key: a plain scalar of letters, digits, `.`, `_`, `$`, `/` and, past its first character, `-`, as the repository's keys are written. */
const KEY = /^[A-Za-z0-9_.$/][A-Za-z0-9_.$/-]*/;
/** The most characters libyaml reads from a key's start to its colon: a longer one it refuses. */
export const KEY_MOST = 1024;
/** The most collections one holds within another, the document's first among them: a bound of our own, below what the reader's stack reaches. */
export const NESTING_MOST = 512;
/** A list's item: its dash, a space or the line's end past it. */
const ITEM = /^-(?: |$)/;
/** A plain scalar's start libyaml reads as an indicator, or as one in some of its versions: a mark, a quote, a `-` a space follows, a `?`, a `:`. */
const INDICATOR = /^(?:[,[\]{}#&*!|>'"%@`?:]|-(?: |$))/;
/**
 * A plain scalar a reader of YAML 1.1 or 1.2 -- kustomize's, Ruby's, Python's -- types where typed() reads text, a number aside: `null`,
 * `true`, `false` in any other case, `y`, `n`, `yes`, `no`, `on`, `off` in any, `=`, `<<`, `.inf` and `.nan` signed or not; a date; a
 * time, its year signed or not, its fraction past a dot or a comma.
 */
const TYPED_ELSEWHERE = /^(?:null|y|n|yes|no|on|off|true|false|=|<<|[-+]?\.(?:inf|nan)|[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}|-?[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:t| +)[0-9]{1,2}:[0-9]{1,2}:[0-9]{1,2}(?:[.,][0-9]*)?(?: *(?:z|[-+][0-9]{1,2}(?::?[0-9]{2})?))?)$/i;
/**
 * A number to a reader of YAML, or near one, once each `_` and `,` past its first character is taken out, as Ruby's reader takes them out:
 * a sign, a base's prefix in any case and digits of any base, signed or not; or digits, parts of base 60, a dot and an exponent, or a dot
 * and digits or an exponent. Wide on purpose: `0b`, `0b9` and `0x-1` are refused too.
 */
const NUMBER = /^[-+]?(?:0[box][-+]?[0-9a-f]*|[0-9]+(?::[0-5]?[0-9])*(?:\.[0-9]*)?(?:e[-+]?[0-9]+)?|\.(?:[0-9]+(?:e[-+]?[0-9]+)?|e[-+]?[0-9]+))$/i;

/** A line's indent: the spaces it starts with. */
const indentOf = (line: string): number => line.length - line.replace(/^ +/, '').length;

/** A plain scalar's value: a boolean, null, a number as YAML 1.1 reads it of 15 digits at most and no zero signed, or its text. */
function typed(text: string): unknown {
    if (text === 'true' || text === 'false') return text === 'true';
    if (text === 'null' || text === '~') return null;
    const number = /^0[0-7]+$/.test(text) ? Number.parseInt(text, 8) : /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(text) ? Number(text) : undefined;
    return number === undefined || Object.is(number, -0) || text.replace(/[^0-9]/g, '').length > 15 ? text : number;
}

/** Whether a reader of YAML types a plain scalar typed() reads as text: one TYPED_ELSEWHERE takes, or a NUMBER. */
const typedElsewhere = (plain: string): boolean => TYPED_ELSEWHERE.test(plain) || NUMBER.test(plain.replace(/(?!^)[_,]/g, ''));

/** Whether a key is other than text to a reader of YAML: Ruby's and kustomize's of a kustomization type it where Perl's keeps it. */
const typedKey = (key: string): boolean => typeof typed(key) !== 'string' || typedElsewhere(key);

/** An entry of a map's, its key new to it: an own key whatever its name, `__proto__` among them. */
function put(map: YamlMap, key: string, value: unknown, line: number): void {
    if (Object.hasOwn(map, key)) throw new YamlRefused(line, 'a key given twice');
    Object.defineProperty(map, key, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * A value written on its line, from the first character of `text`: a flow map or list closed on the line, a quoted scalar closed on it, or
 * a plain one -- in a flow collection to its next mark, none of `:`, `?`, `#` or a quote within; on a block's line to its end or a comment
 * past a space --, spaces alone around marks; and where on `text` it ends. A double-quoted scalar's escapes are JSON's but `\/`.
 */
function inline(text: string, line: number, depth: number): { readonly value: unknown; readonly end: number } {
    let at = 0;
    const refuse = (form: string): never => {
        throw new YamlRefused(line, form);
    };
    const spaces = (): void => {
        while (text[at] === ' ') at += 1;
    };
    const node = (flow: boolean, deep: number): unknown => {
        if (text[at] === '{' || text[at] === '[') {
            if (deep === NESTING_MOST) refuse('a collection nested past 512 levels');
            const map = text[at] === '{';
            const [held, close]: [YamlMap | unknown[], string] = map ? [{}, '}'] : [[], ']'];
            at += 1;
            spaces();
            if (text[at] === close) {
                at += 1;
                return held;
            }
            for (;;) {
                if (at >= text.length) refuse(`a flow ${map ? 'map' : 'list'} not closed on its line`);
                if (map) {
                    const key = KEY.exec(text.slice(at))?.[0];
                    if (key === undefined || text.slice(at + key.length, at + key.length + 2) !== ': ') refuse('a flow map\'s key of a form not read');
                    if ((key as string).length > KEY_MOST) refuse('a key longer than 1024 characters');
                    if (typedKey(key as string)) refuse('a key a reader of YAML types');
                    at += (key as string).length + 2;
                    spaces();
                    put(held as YamlMap, key as string, node(true, deep + 1), line);
                } else (held as unknown[]).push(node(true, deep + 1));
                spaces();
                if (text[at] === close) {
                    at += 1;
                    return held;
                }
                if (text[at] !== ',') refuse(`a flow ${map ? 'map' : 'list'} not closed on its line`);
                at += 1;
                spaces();
            }
        }
        if (text[at] === '"') {
            // A character at a time: a regular expression's backtracking would end the stack on a scalar of millions of them.
            let close = at + 1;
            let surrogate = false;
            while (text[close] !== '"') {
                const escape = text[close] === '\\' ? /^(?:["\\bfnrt]|u[0-9a-fA-F]{4})/.exec(text.slice(close + 1, close + 6))?.[0] : '';
                if (close >= text.length || escape === undefined) refuse('a double-quoted scalar not closed on its line, or an escape not read');
                surrogate ||= /^u[dD][89a-fA-F]/.test(escape as string);
                close += 1 + (escape as string).length;
            }
            if (surrogate) refuse('an escape of a surrogate');
            const quoted = text.slice(at, close + 1);
            at = close + 1;
            return JSON.parse(quoted);
        }
        if (text[at] === "'") {
            // A character at a time, as the double-quoted one, a quote doubled one of its characters.
            let close = at + 1;
            while (text[close] !== "'" || text[close + 1] === "'") {
                if (close >= text.length) refuse('a single-quoted scalar not closed on its line');
                close += text[close] === "'" ? 2 : 1;
            }
            const quoted = text.slice(at + 1, close);
            at = close + 1;
            return quoted.replaceAll("''", "'");
        }
        if (flow && text[at] === '#') refuse('a comment inside a flow map or list');
        const from = at;
        while (at < text.length && (flow ? !',[]{}'.includes(text[at] as string) : !(text[at] === '#' && text[at - 1] === ' '))) at += 1;
        while (at > from && text[at - 1] === ' ') at -= 1;
        const plain = text.slice(from, at);
        if (plain === '' || INDICATOR.test(plain) || (flow ? /[:?#'"]/.test(plain) : /: |:$/.test(plain))) refuse('a plain scalar of a form not read');
        const value = typed(plain);
        if (typeof value === 'string' && typedElsewhere(plain)) refuse('a plain scalar another reader of YAML types otherwise');
        return value;
    };
    const value = node(false, depth);
    return { value, end: at };
}

/** One document's lines, read from the first to the last. */
class Document {
    readonly #lines: string[];
    /** The text's number of the document's first line. */
    readonly #first: number;
    /** Whether the document's last line is the text's, with no LF past it. */
    readonly #open: boolean;
    readonly #anchors = new Map<string, unknown>();
    /** The anchors whose nodes are being read: libyaml takes an anchor where its node starts, so an alias inside it would be the node itself. */
    readonly #within = new Set<string>();
    #at = 0;
    /** How many collections hold the line being read. */
    #depth = 0;

    constructor(lines: string[], first: number, open: boolean) {
        this.#lines = lines;
        this.#first = first;
        this.#open = open;
    }

    #refuse(form: string, at = this.#at): never {
        throw new YamlRefused(this.#first + at, form);
    }

    read(): unknown {
        const held = this.#block(-1);
        if (this.#next() !== null) this.#refuse('a line past what its indent belongs to');
        return held;
    }

    /** The next line that holds more than a comment, its indent and what follows it: null past the last. */
    #next(): { readonly indent: number; readonly text: string } | null {
        for (; this.#at < this.#lines.length; this.#at += 1) {
            const line = this.#lines[this.#at] as string;
            const indent = indentOf(line);
            if (indent < line.length && line[indent] !== '#') return { indent, text: line.slice(indent) };
        }
        return null;
    }

    /** The list or the map of the lines below one at `indent`, more indented than it: null where none. */
    #block(indent: number): unknown {
        const next = this.#next();
        if (next === null || next.indent <= indent) return null;
        return ITEM.test(next.text) ? this.#list(next.indent) : this.#map(next.indent);
    }

    /** A collection read by `read`, one level within the one holding it: refused past NESTING_MOST levels. */
    #nested<T>(read: () => T): T {
        if (this.#depth === NESTING_MOST) this.#refuse('a collection nested past 512 levels');
        this.#depth += 1;
        const held = read();
        this.#depth -= 1;
        return held;
    }

    /** A list's items at `indent`: an item that is a key and its value, its map at the key's column, the line's next at it. */
    #list(indent: number): unknown[] {
        return this.#nested(() => this.#items(indent));
    }

    #items(indent: number): unknown[] {
        const list: unknown[] = [];
        for (let next = this.#next(); next?.indent === indent && ITEM.test(next.text); next = this.#next()) {
            const held = next.text.slice(1).replace(/^ +/, '');
            const key = KEY.exec(held)?.[0];
            if (key !== undefined && /^:(?: |$)/.test(held.slice(key.length))) {
                const column = indent + next.text.length - held.length;
                this.#lines[this.#at] = `${' '.repeat(column)}${held}`;
                list.push(this.#map(column));
            } else {
                const at = this.#at;
                this.#at += 1;
                list.push(this.#value(held, indent, at, true));
            }
        }
        return list;
    }

    #map(indent: number): YamlMap {
        return this.#nested(() => this.#entries(indent));
    }

    #entries(indent: number): YamlMap {
        const map: YamlMap = {};
        for (let next = this.#next(); next?.indent === indent; next = this.#next()) {
            const key = KEY.exec(next.text)?.[0];
            const colon = key === undefined ? undefined : /^:(?: +|$)/.exec(next.text.slice(key.length))?.[0];
            if (key === undefined || colon === undefined) return this.#refuse('a line that is no key of the forms read');
            if (key.length > KEY_MOST) this.#refuse('a key longer than 1024 characters');
            if (typedKey(key)) this.#refuse('a key a reader of YAML types');
            const at = this.#at;
            this.#at += 1;
            put(map, key, this.#value(next.text.slice(key.length + colon.length), indent, at), this.#first + at);
        }
        return map;
    }

    /**
     * What stands after a key's colon or a list's dash, an `item`'s, on line `at`, at `indent`: on the line, an anchor before it, or on the
     * lines below. None refused, a list at its key's own indent among them; a comment past the colon, the dash, an anchor, an alias or a
     * header too.
     */
    #value(text: string, indent: number, at: number, item = false): unknown {
        if (text.startsWith('#')) this.#refuse('a comment past a key\'s colon, a list\'s dash or an anchor', at);
        if (text === '') {
            const next = this.#next();
            if (!item && next?.indent === indent && ITEM.test(next.text)) this.#refuse('a list at its key\'s own indent', at);
            return this.#block(indent) ?? this.#refuse('a key or an item with no value', at);
        }
        const [, anchor, after] = /^&([0-9A-Za-z_-]+)(?: +|$)(.*)$/.exec(text) ?? [];
        if (anchor !== undefined && after !== undefined) {
            if (/^[&*]/.test(after)) this.#refuse('an anchor on an anchor or an alias', at);
            if (this.#anchors.has(anchor) || this.#within.has(anchor)) this.#refuse('an anchor given twice', at);
            this.#within.add(anchor);
            const held = this.#value(after, indent, at, item);
            this.#within.delete(anchor);
            this.#anchors.set(anchor, held);
            return held;
        }
        if (text.startsWith('*')) {
            const alias = /^\*([0-9A-Za-z_-]+)$/.exec(text)?.[1] ?? this.#refuse('an alias of a form not read', at);
            if (this.#within.has(alias)) this.#refuse('an alias inside its own anchor\'s node', at);
            return this.#anchors.has(alias) ? this.#anchors.get(alias) : this.#refuse('an alias of no anchor before it', at);
        }
        if (/^[|>]/.test(text)) return this.#scalar(/^[|>]-?$/.test(text) ? text : this.#refuse('a block scalar\'s header of a form not read', at), indent, at);
        const { value, end } = inline(text, this.#first + at, this.#depth);
        if (!/^(?: +#.*)?$/.test(text.slice(end))) this.#refuse('more on its line past its value', at);
        return value;
    }

    /**
     * A block scalar, its header on line `at`: its lines below, each empty or indented past `indent`, its indent its first line's, none less
     * indented; `|` its lines as they stand; `>` an LF between two lines of text folded to a space, or to nothing where empty lines part them,
     * each of those its LF, no line more indented than its first; with a `-`, no LF at its end, else one.
     */
    #scalar(style: string, indent: number, at: number): string {
        const from = this.#at;
        while (this.#at < this.#lines.length && (this.#lines[this.#at] === '' || indentOf(this.#lines[this.#at] as string) > indent)) this.#at += 1;
        const lines = this.#lines.slice(from, this.#at);
        const first = lines.findIndex((line) => line !== '');
        if (first === -1) return this.#refuse('a block scalar of no line', at);
        const column = indentOf(lines[first] as string);
        let [text, gap, last] = ['', '', -1];
        for (const [i, line] of lines.entries()) {
            if (line === '') {
                gap += '\n';
                continue;
            }
            if (indentOf(line) < column) this.#refuse('a block scalar\'s line less indented than its first', from + i);
            if (style.startsWith('>') && indentOf(line) > column) this.#refuse('a folded scalar\'s line more indented than its first', from + i);
            text += `${last === -1 ? '' : style.startsWith('>') && gap === '' ? ' ' : style.startsWith('>') ? '' : '\n'}${gap}${line.slice(column)}`;
            [gap, last] = ['', i];
        }
        const ended = !(this.#open && from + last === this.#lines.length - 1);
        return style.endsWith('-') || !ended ? text : `${text}\n`;
    }
}

/** A refused character's form, by the character. */
const formOf = (char: string): string => (char === '\t' ? 'a tab' : char === '\r' ? 'a CR' : char === '\u0085' || char === '\u2028' || char === '\u2029' ? 'a line end but LF'
    : char === '\ufeff' ? 'a byte order mark past the text\'s first character' : 'a character YAML refuses');

/** The documents of `text`, each as JSON holds it: none where it holds nothing but comments; refused, with its line, for a form not read. */
export function documentsOf(text: string): unknown[] {
    const body = text.startsWith('\ufeff') ? text.slice(1) : text;
    const refused = REFUSED.exec(body);
    if (refused !== null) throw new YamlRefused(body.slice(0, refused.index).split('\n').length, formOf(refused[0]));
    const lines = body.split('\n');
    const open = !body.endsWith('\n');
    if (!open) lines.pop();
    /** Whether a document's lines hold nothing but comments. */
    const empty = (held: readonly string[]): boolean => held.every((line) => /^ *(?:#.*)?$/.test(line));
    const documents: Array<{ readonly first: number; readonly lines: string[] }> = [{ first: 1, lines: [] }];
    lines.forEach((line, i) => {
        if (line.endsWith(' ')) throw new YamlRefused(i + 1, 'a line ending in a space');
        if (line === '---' && empty((documents.at(-1) as { lines: string[] }).lines)) throw new YamlRefused(i + 1, 'a separator with no document before it');
        if (line === '---') documents.push({ first: i + 2, lines: [] });
        else if (/^(?:---|\.\.\.)/.test(line)) throw new YamlRefused(i + 1, 'a document\'s mark of a form not read');
        else documents.at(-1)?.lines.push(line);
    });
    return documents.flatMap(({ first, lines: held }, d) => {
        if (d > 0 && empty(held)) throw new YamlRefused(first - 1, 'a separator with no document past it');
        return empty(held) ? [] : [new Document(held, first, open && d === documents.length - 1).read()];
    });
}
