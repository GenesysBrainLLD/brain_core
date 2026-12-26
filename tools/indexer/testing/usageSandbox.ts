// The sandbox the suite of `masked-enqueue-called-through-the-door-only` (tools/indexer/usage.ts) builds its conditions in: a copy of
// the scan roots, indexed, and a check's verdict on it, the CLI's own (../verdict.ts). The copy's modules are parsed once, when it is
// made, into a project kept for it; before each verdict the copy is listed again, a module gone leaves the project, and one new or
// whose text changed is parsed again, with its rows of `module` and `symbol`; `edge` is derived again from every module. The index
// holds those three tables, the ones the checks read, written as generate() writes them. A module's rows read its text alone while
// nothing augments a module or the global scope; when an augmentation is in either program, the project's program renamed a parse
// (an import that spells a module in another case), or a program loaded a file beside the modules, the copy is indexed whole by
// generate() instead, whose order the checker's answer turns on. tools/indexer/testing/usageSandbox.test.ts and
// usageSandboxAugmentationWritten.test.ts hold the index to generate()'s.

import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ts, type Project, type SourceFile } from 'ts-morph';

import { buildDb } from '../db.ts';
import { writeTable, type Row } from '../emit.ts';
import { generate, listFiles, moduleProject, refuseStalePrefixes } from '../generate.ts';
import { edgeRows, moduleRow, readAliases, symbolRows } from '../modules.ts';
import { CHECKS } from '../usage.ts';
import { verdictOf } from '../verdict.ts';
import { copyWhatTheIndexerReads } from './treeCopy.ts';

const REPO = join(import.meta.dirname, '../../..');
const ID = 'masked-enqueue-called-through-the-door-only';

/** The tables a sandbox's index holds: the ones the two checks read. */
export const SANDBOX_TABLES = ['module', 'symbol', 'edge'];

/** A module's rows of `module` and `symbol`. */
type Rows = { readonly module: Row; readonly symbols: readonly Row[] };

/** A module as its sandbox read it last: the text it was parsed from, the parse, and its rows. */
type Read = { readonly text: string; readonly sf: SourceFile; readonly rows: Rows };

/** A sandbox's project and its modules as last read. */
type Sandbox = { readonly project: Project; readonly modules: Map<string, Read> };

/** Each sandbox of this process, by its directory. */
const SANDBOXES = new Map<string, Sandbox>();

/**
 * A module's rows by its path and its text, taken at a reading where neither program held an augmentation, where those are
 * all they read: a sandbox copied again in this process takes them from here and only parses its modules.
 */
const ROWS = new Map<string, Rows>();

/** A module's parse for the program made anew, by its path and its text: its own, never ts-morph's, whose names that program would change. */
const ANEW = new Map<string, ts.SourceFile>();

/** Whether a parse declares a module by its name or the global scope, once asked. */
const AUGMENTING = new WeakMap<ts.SourceFile, boolean>();

/** The name ts-morph gave each module's parse it made, which is the one it keeps the parse by: a program may change it. */
const NAMED = new WeakMap<SourceFile, string>();

/**
 * The sandbox of `dir` let go, its project and its reading with it, and the parses kept for a program made anew: for a lesson that has asked
 * its last verdict and makes generate()'s index beside the sandbox's, the two programs and their checkers never held at once under the
 * heap a test file's process is given; and for each whose directory is gone, once another is copied. A verdict asked of it after is
 * refused, as of a sandbox never made.
 */
export function released(dir: string): void {
    SANDBOXES.delete(dir);
    ANEW.clear();
}

/** The sandbox of `dir` from nothing: its next reading parses every module. */
function startFromNothing(dir: string): void {
    SANDBOXES.set(dir, { project: moduleProject(), modules: new Map() });
}

/** What the indexer reads of the tree, copied (treeCopy.ts), and its modules parsed, once every sandbox whose directory is gone is let go. */
export function sandboxCopy(): string {
    for (const gone of [...SANDBOXES.keys()].filter((dir) => !existsSync(dir))) released(gone);
    const dir = mkdtempSync(join(tmpdir(), 'codemap-usage-'));
    copyWhatTheIndexerReads(REPO, dir);
    startFromNothing(dir);
    readAgain(dir);
    return dir;
}

/**
 * The module at `path` parsed from the file as it is, held to the text read, its byte-order mark aside, which ts-morph
 * strips: ts-morph hands back a parse it holds at the path without reading the file again, and the one way it could hold
 * one, a file the program loaded beside the modules, ends the project at the reading after (readAgain).
 */
function parsedFrom(project: Project, path: string, text: string): SourceFile {
    const sf = project.addSourceFileAtPath(path);
    NAMED.set(sf, sf.compilerNode.fileName);
    if (sf.getFullText() !== (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)) {
        throw new Error(`${path}: parsed from another text than the one read`);
    }
    return sf;
}

/** Whether `file` declares a module by its name or the global scope: an augmentation, or an ambient module. */
function augments(file: ts.SourceFile): boolean {
    const visit = (node: ts.Node): boolean => (ts.isModuleDeclaration(node)
        && (ts.isStringLiteral(node.name) || (node.flags & ts.NodeFlags.GlobalAugmentation) !== 0))
        || ts.forEachChild(node, visit) === true;
    const found = AUGMENTING.get(file) ?? visit(file);
    AUGMENTING.set(file, found);
    return found;
}

/**
 * The files a program made anew over the copy's modules, their texts as just read, loads: every import resolved again, as
 * generate()'s program resolves them, where the project's program keeps what it resolved before.
 */
function loadedAnew(dir: string, texts: ReadonlyMap<string, string>, options: ts.CompilerOptions): readonly ts.SourceFile[] {
    const modules = new Map([...texts].map(([rel, text]) => [join(dir, rel), { rel, text }]));
    const host = ts.createCompilerHost(options);
    const fromDisk = host.getSourceFile.bind(host);
    host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
        const module = modules.get(fileName);
        if (module === undefined) return fromDisk(fileName, languageVersion, onError, shouldCreate);
        const key = `${module.rel}\u0000${module.text}`;
        const parse = ANEW.get(key) ?? ts.createSourceFile(fileName, module.text, languageVersion);
        ANEW.set(key, parse);
        return parse;
    };
    return ts.createProgram({ rootNames: [...modules.keys()], options, host }).getSourceFiles();
}

/**
 * The sandbox read again in generate()'s order, a dead rule prefix refused: a module gone leaves the project, one new or changed is parsed again, and the rows
 * are taken once all are in, for one checker. An augmentation in either program or a renamed parse takes none (null: index the copy whole), and it or a file
 * loaded beside the modules starts the next reading from nothing; a failed reading may leave project and modules apart: each verdict after it is refused.
 */
function readAgain(dir: string): { modules: Map<string, Read>; aliases: Map<string, string[]> } | null {
    const sandbox = SANDBOXES.get(dir);
    if (sandbox === undefined) throw new Error(`${dir}: no sandbox of this process, or one whose reading failed`);
    const { project, modules } = sandbox;
    try {
        const files = listFiles(dir);
        const aliases = readAliases(dir);
        refuseStalePrefixes(dir, files);
        const listed = new Set(files);
        for (const [rel, read] of modules) {
            if (listed.has(rel)) continue;
            project.removeSourceFile(read.sf);
            modules.delete(rel);
        }
        const texts = new Map<string, string>();
        const parses = new Map<string, SourceFile>();
        const parsed: Array<readonly [string, string, SourceFile]> = [];
        for (const rel of files) {
            const text = readFileSync(join(dir, rel), 'utf8');
            texts.set(rel, text);
            const was = modules.get(rel);
            if (was?.text === text) {
                parses.set(rel, was.sf);
                continue;
            }
            if (was !== undefined) project.removeSourceFile(was.sf);
            const sf = parsedFrom(project, join(dir, rel), text);
            parses.set(rel, sf);
            parsed.push([rel, text, sf]);
        }
        const program = project.getProgram().compilerObject.getSourceFiles();
        if ([...parses.values()].some((sf) => sf.compilerNode.fileName !== NAMED.get(sf))
            || program.some(augments) || loadedAnew(dir, texts, project.getCompilerOptions()).some(augments)) {
            startFromNothing(dir);
            return null;
        }
        const nodes = new Set([...parses.values()].map((sf) => sf.compilerNode));
        if (program.some((file) => !nodes.has(file))) startFromNothing(dir);
        for (const [rel, text, sf] of parsed) {
            const key = `${rel}\u0000${text}`;
            const rows = ROWS.get(key) ?? { module: moduleRow(rel, sf), symbols: symbolRows(rel, sf) };
            ROWS.set(key, rows);
            modules.set(rel, { text, sf, rows });
        }
        return { modules, aliases };
    } catch (error) {
        SANDBOXES.delete(dir);
        throw error;
    }
}

/** How many modules the check `id` counted against its invariant, as its verdict says, or null when it passed: the masked enqueue's, unless another is named. */
export function gotOf(out: string, id: string = ID): number | null {
    const row = new RegExp(`${id}\\s+FAIL\\s+(\\d+)`).exec(out);
    return row === null ? null : Number(row[1]);
}

/**
 * The verdict of the check `id`, the masked enqueue's unless another is named, its index written again first from the copy as it is:
 * `status` the CLI's exit on the three tables the sandbox holds, 0 pass and 1 FAIL, `out` its row as the CLI prints it; a tree
 * generate() refuses while deriving another table is judged on the three when the reading takes rows, and refused when it takes none.
 */
export function checked(dir: string, id: string = ID): { status: number | null; out: string } {
    const check = CHECKS.find((c) => c.id === id);
    if (check === undefined) throw new Error(`unknown check "${id}"`);
    const read = readAgain(dir);
    const index = join(dir, 'index');
    if (read === null) {
        // generate() parses every module again, under the same heap.
        ANEW.clear();
        generate(dir, index);
    } else {
        const known = new Set(read.modules.keys());
        mkdirSync(index, { recursive: true });
        const modules = [...read.modules];
        writeTable(index, 'module', modules.map(([, m]) => m.rows.module));
        writeTable(index, 'symbol', modules.flatMap(([, m]) => m.rows.symbols));
        writeTable(index, 'edge', modules.flatMap(([rel, m]) => edgeRows(dir, rel, m.sf, read.aliases, known)));
    }
    const verdict = verdictOf(buildDb(index, SANDBOX_TABLES), check);
    return { status: verdict.status === 'pass' ? 0 : 1, out: `${verdict.id}  ${verdict.status}  ${String(verdict.got)}` };
}
