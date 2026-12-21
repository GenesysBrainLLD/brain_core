// GATE 10 -- every pointer of the repository's Markdown that it reads resolves. A reader, an agent above all, follows a link with full
// confidence, and a dead one sends it where nothing is. In each Markdown file: every inline link and image of Markdown's syntax whose text
// holds no unescaped closing bracket, and every reference definition, read across the lines of its paragraph and said on the line it begins
// on, to a file or a folder inside the repository; every anchor of one, to a heading there as GitHub names one or to an anchor the page
// declares; every path its text names starting at one of the repository's roots, a token holding a placeholder skipped whole; and each root
// file of ROOT_FILES its text names. Markdown alone: a source file's rule may name a path that must not exist, and a test's strings are
// inputs, not pointers. A link in a fence or a code span is no link, and HTML's href or src is not read as one.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { repoFiles } from '../files.ts';
import { invokedAsScript } from '../script.ts';
import { scrub } from '../text.ts';

/** Path-like tokens worth resolving in a page's text: the roots this repository has. The lookbehind keeps another tree's path from matching on its tail. */
const PATH_RE = /(?<![\w/-])((?:docs|tools|services|packages|apps|index|deploy)\/[A-Za-z0-9_./-]+)/g;

/** Root files cited by bare name. */
const ROOT_FILES = ['AGENTS.md', 'README.md', 'CONTRIBUTING.md', 'CONTRIBUTOR-AGREEMENT.md', 'LICENSE.md', 'package.json', 'tsconfig.json',
    '.gitignore', '.dependency-cruiser.cjs'];

/** An inline link or image: its target the first token of its parentheses, bare or between angle brackets, a title after it. */
const LINK_RE = /!?\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>\n]*>|[^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;

/** A link reference's definition, at a line's start: `[label]: target`, the target on the next line if not on the label's. */
const DEFINITION_RE = /^ {0,3}\[[^\]]+\]:[ \t]*(?:\n[ \t]*)?(<[^>\n]*>|\S+)/gm;

/** A placeholder's start, right after a path's last character: `<name>`, `{a,b}`, `$NAME` or `*`. */
const PLACEHOLDER_RE = /^(?:<[A-Za-z]|[{$*])/;

/** A line that is a block alone, a heading or a table's row, and the start of a list item, which begins a block. */
const ALONE_RE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|\|)/;
const ITEM_RE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;

/** A target with a scheme, `https:` or `mailto:`, is no file of this repository. */
const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** A line anchor GitHub gives a file that is not Markdown: `#L12`, `#L12-L20`. */
const LINE_ANCHOR_RE = /^L\d+(?:-L\d+)?$/;

export type Finding = { file: string; line: number; pointer: string; why: string };

/** Tracked and untracked alike: see tools/files.ts for why both. */
export function scannedFiles(repo: string): string[] {
    return repoFiles(repo).filter((f) => f.endsWith('.md'));
}

function trim(token: string): string {
    return token.replace(/[.,;:)\]}'"]+$/, '');
}

/** Each line of a page, and whether it stands in a fence: a fence opens with three backticks or tildes and closes with the same mark. */
function linesOf(markdown: string): Array<{ text: string; fenced: boolean }> {
    let fence: string | null = null;
    return markdown.split('\n').map((text) => {
        const mark = /^ {0,3}(`{3,}|~{3,})/.exec(text)?.[1];
        if (mark !== undefined && (fence === null || mark.startsWith(fence))) {
            fence = fence === null ? mark : null;
            return { text, fenced: true };
        }
        return { text, fenced: fence !== null };
    });
}

/** A page's paragraphs outside its fences, each with the line it begins on: a blank line or a fence ends one, a list item begins one. */
function paragraphsOf(lines: Array<{ text: string; fenced: boolean }>): Array<{ line: number; text: string }> {
    const out: Array<{ line: number; text: string }> = [];
    let open: { line: number; text: string } | null = null;
    for (const [i, { text, fenced }] of lines.entries()) {
        if (fenced || text.trim() === '') {
            open = null;
            continue;
        }
        const alone = ALONE_RE.test(text);
        if (open === null || alone || ITEM_RE.test(text)) {
            open = { line: i + 1, text };
            out.push(open);
        } else {
            open.text += `\n${text}`;
        }
        if (alone) open = null;
    }
    return out;
}

/** A heading's anchor as GitHub makes it: its text without its marks, lower case, all but letters, digits, spaces, hyphens and underscores dropped, each space a hyphen. */
export function slugOf(heading: string): string {
    const text = heading.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/[`*]/g, '');
    return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replace(/ /g, '-');
}

/** Every anchor a page holds: each heading's, a repeated one numbered from 1 as GitHub numbers it, and each `<a id>` or `<a name>` it declares. */
export function anchorsOf(markdown: string): Set<string> {
    const anchors = new Set<string>();
    const seen = new Map<string, number>();
    for (const { text, fenced } of linesOf(markdown)) {
        if (fenced) continue;
        for (const m of text.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) anchors.add(m[1]!);
        const heading = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(text)?.[1];
        if (heading === undefined) continue;
        const slug = slugOf(heading);
        const times = seen.get(slug) ?? 0;
        seen.set(slug, times + 1);
        anchors.add(times === 0 ? slug : `${slug}-${times}`);
    }
    return anchors;
}

/** A paragraph with its code spans blanked, so that a link written as code is read as none; its line breaks stay where they were. */
function withoutCode(text: string): string {
    return text.replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, (span) => span.replace(/[^\n]/g, ' '));
}

/** Where a link's target leads: why it is dead, or null where the file, the folder or the anchor is there. */
function resolve(repo: string, file: string, target: string, pages: Map<string, Set<string>>): string | null {
    const bare = target.startsWith('<') ? target.slice(1, -1) : target;
    if (SCHEME_RE.test(bare)) return null;
    const hash = bare.indexOf('#');
    let path: string;
    let anchor: string | null;
    try {
        path = decodeURIComponent(hash === -1 ? bare : bare.slice(0, hash));
        anchor = hash === -1 ? null : decodeURIComponent(bare.slice(hash + 1));
    } catch {
        return 'not a path';
    }
    const to = path === '' ? file : normalize(path.startsWith('/') ? path.slice(1) : join(dirname(file), path)).replace(/\/$/, '');
    if (to === '..' || to.startsWith('../') || to.startsWith('/')) return 'outside the repository';
    const absolute = join(repo, to);
    if (!existsSync(absolute)) return 'no such file or directory';
    if (anchor === null || anchor === '') return null;
    if (!to.endsWith('.md') || statSync(absolute).isDirectory()) return LINE_ANCHOR_RE.test(anchor) ? null : 'an anchor in a file that is not Markdown';
    let anchors = pages.get(to);
    if (anchors === undefined) {
        anchors = anchorsOf(scrub(readFileSync(absolute, 'utf8')));
        pages.set(to, anchors);
    }
    return anchors.has(anchor) ? null : 'no such anchor';
}

export function scan(repo: string, file: string, text: string, pages: Map<string, Set<string>> = new Map()): Finding[] {
    const out: Finding[] = [];
    // A pointer is said once on its line, though a path a link names is read both as a path and as the link.
    const said = new Set<string>();
    const dead = (line: number, pointer: string, why: string) => {
        if (!said.has(`${line} ${pointer}`)) out.push({ file, line, pointer, why });
        said.add(`${line} ${pointer}`);
    };
    const lines = linesOf(text);
    lines.forEach(({ text: raw }, i) => {
        const line = i + 1;
        for (const m of raw.matchAll(PATH_RE)) {
            if (PLACEHOLDER_RE.test(raw.slice(m.index + m[0].length))) continue;
            const token = trim(m[1]!);
            if (!existsSync(join(repo, token))) dead(line, token, token.endsWith('/') ? 'no such directory' : 'no such file or directory');
        }
        for (const name of ROOT_FILES) {
            if (raw.includes(name) && !existsSync(join(repo, name))) dead(line, name, 'no such file');
        }
    });
    for (const { line, text: paragraph } of paragraphsOf(lines)) {
        const prose = withoutCode(paragraph);
        for (const m of [...prose.matchAll(LINK_RE), ...prose.matchAll(DEFINITION_RE)]) {
            const why = resolve(repo, file, m[1]!, pages);
            if (why !== null) dead(line + prose.slice(0, m.index).split('\n').length - 1, m[1]!, why);
        }
    }
    return out.sort((a, b) => a.line - b.line);
}

export function check(repo: string, files: string[]): Finding[] {
    const out: Finding[] = [];
    const pages = new Map<string, Set<string>>();
    for (const f of files) {
        let text: string;
        try { text = readFileSync(join(repo, f), 'utf8'); } catch { continue; }
        out.push(...scan(repo, f, scrub(text), pages));
    }
    return out;
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.POINTERS_REPO ?? process.cwd();
    const files = scannedFiles(repo);
    const findings = check(repo, files);
    if (findings.length) {
        for (const f of findings) {
            process.stderr.write(`${f.file}:${f.line}: "${f.pointer}" — ${f.why}\n`);
        }
        process.stderr.write(`\ncheck-pointers: ${findings.length} dead pointer(s)\n`);
        process.exit(1);
    }
    process.stdout.write(`check-pointers: clean. ${files.length} Markdown files, every link, anchor and path it reads resolves.\n`);
}
