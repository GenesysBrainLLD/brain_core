// The banner GENESYSBRAIN, which heads the CLI's help and its shell's start for a person: in full blocks on one line, 97 columns; in two,
// GENESYS above BRAIN, 60 columns, for a narrower terminal; the word alone below that, or where the terminal shows no Unicode. Fixed texts
// and no library: main.ts prints one on the stderr where text is asked, the stderr is a terminal and the line is not the local MCP's,
// never in an output a program reads.

/** The banner on one line of the terminal: six lines of 97 columns. */
const ONE_LINE = [
    ' ██████╗ ███████╗███╗   ██╗███████╗███████╗██╗   ██╗███████╗██████╗ ██████╗  █████╗ ██╗███╗   ██╗',
    '██╔════╝ ██╔════╝████╗  ██║██╔════╝██╔════╝╚██╗ ██╔╝██╔════╝██╔══██╗██╔══██╗██╔══██╗██║████╗  ██║',
    '██║  ███╗█████╗  ██╔██╗ ██║█████╗  ███████╗ ╚████╔╝ ███████╗██████╔╝██████╔╝███████║██║██╔██╗ ██║',
    '██║   ██║██╔══╝  ██║╚██╗██║██╔══╝  ╚════██║  ╚██╔╝  ╚════██║██╔══██╗██╔══██╗██╔══██║██║██║╚██╗██║',
    '╚██████╔╝███████╗██║ ╚████║███████╗███████║   ██║   ███████║██████╔╝██║  ██║██║  ██║██║██║ ╚████║',
    ' ╚═════╝ ╚══════╝╚═╝  ╚═══╝╚══════╝╚══════╝   ╚═╝   ╚══════╝╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝╚═╝  ╚═══╝',
].join('\n');

/** The banner on two: GENESYS, six lines of 60 columns, above BRAIN, six of 37. */
const TWO_LINES = [
    ' ██████╗ ███████╗███╗   ██╗███████╗███████╗██╗   ██╗███████╗',
    '██╔════╝ ██╔════╝████╗  ██║██╔════╝██╔════╝╚██╗ ██╔╝██╔════╝',
    '██║  ███╗█████╗  ██╔██╗ ██║█████╗  ███████╗ ╚████╔╝ ███████╗',
    '██║   ██║██╔══╝  ██║╚██╗██║██╔══╝  ╚════██║  ╚██╔╝  ╚════██║',
    '╚██████╔╝███████╗██║ ╚████║███████╗███████║   ██║   ███████║',
    ' ╚═════╝ ╚══════╝╚═╝  ╚═══╝╚══════╝╚══════╝   ╚═╝   ╚══════╝',
    '██████╗ ██████╗  █████╗ ██╗███╗   ██╗',
    '██╔══██╗██╔══██╗██╔══██╗██║████╗  ██║',
    '██████╔╝██████╔╝███████║██║██╔██╗ ██║',
    '██╔══██╗██╔══██╗██╔══██║██║██║╚██╗██║',
    '██████╔╝██║  ██║██║  ██║██║██║ ╚████║',
    '╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝╚═╝  ╚═══╝',
].join('\n');

/** The word alone, for a terminal narrower than either form or one that shows no Unicode. */
const PLAIN = 'GENESYSBRAIN';

/** A form's columns: its longest line's characters, a box drawing and the full block each one column, as a terminal draws them narrow. */
const columnsOf = (form: string): number => Math.max(...form.split('\n').map((line) => Array.from(line).length));

/** The banner a terminal of `columns` shows: the widest form within them where the terminal shows Unicode, else the word alone. */
export function bannerOf(columns: number, unicode: boolean): string {
    if (!unicode) return PLAIN;
    return [ONE_LINE, TWO_LINES].find((form) => columnsOf(form) <= columns) ?? PLAIN;
}

/**
 * Whether the locale shows Unicode: by POSIX's order the first of LC_ALL, LC_CTYPE and LANG that holds a value, its codeset -- after the
 * dot and before a modifier, or the value whole, a bare `UTF-8` -- UTF-8 in any case, with or without its hyphen. None set is the C locale.
 */
export function unicodeOf(env: Readonly<Record<string, string | undefined>>): boolean {
    const locale = [env.LC_ALL, env.LC_CTYPE, env.LANG].find((value) => value !== undefined && value !== '');
    return locale !== undefined && /^utf-?8$/iu.test(locale.slice(locale.indexOf('.') + 1).split('@')[0]!);
}
