// The installation's folder as kustomize reads it, from the folder's tar: its root kustomization, each one it
// reaches in the folder through `resources`, `bases` and `components`, every file their generators, resources and patches read, and the
// database image's tag, the folder's copy's version. What the configuration makes a key no copy holds of -- the model provider's key, the
// masker's secrets document -- is left out by the copy (copies.ts), as is a generator's file outside the folder, its holder's to place
// again. A resource or a component outside it -- the source's base and components -- or a remote one kustomize fetches is passed over,
// listed apart, as is a resource's manifest the settings leave out, unread. A form not read, a plugin's, a patch's file outside the folder,
// which the copy cannot read, or a path the archive lacks by that very name, which a folder that ignores case gives kustomize, refuses the
// copy (FolderRefused), by a closed reason, a path of the archive's and a position, never a value of a file's.

import { isUtf8 } from 'node:buffer';
import type { TarEntry } from './tar.ts';
import { KEY_MOST, NESTING_MOST, YamlRefused, documentsOf, type YamlMap } from './yaml.ts';

/** Why the folder's copy refuses a folder, before anything is put: its message the reason, never a file's content. */
export class FolderRefused extends Error {}

/** A control character -- C0, DEL, C1 --, or a line end of Unicode's, LS and PS: a record's or a log's line would carry it. */
export const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** The names kustomize finds a folder's kustomization by, its konfig's three. */
const KUSTOMIZATION_NAMES = ['kustomization.yaml', 'kustomization.yml', 'Kustomization'];
/** A kustomization's keys, as kustomize's Kustomization type holds them: those read here; those passed over, which make no object of a file and write no Secret's key; a plugin's, whose output no reading can know. */
const READ = new Set(['resources', 'bases', 'components', 'secretGenerator', 'configMapGenerator', 'patches', 'patchesStrategicMerge', 'patchesJson6902', 'replacements', 'images', 'imageTags']);
const PASSED = new Set(['apiVersion', 'kind', 'metadata', 'namespace', 'namePrefix', 'nameSuffix', 'commonLabels', 'labels', 'commonAnnotations', 'replicas', 'vars', 'sortOptions',
    'generatorOptions', 'configurations', 'crds', 'openapi', 'buildMetadata']);
const PLUGINS = new Set(['generators', 'transformers', 'validators', 'helmCharts', 'helmGlobals', 'helmChartInflationGenerator']);
/** The keys of a generator's, a patch's, a replacement's and an image's entry, as kustomize's types hold them. */
const GENERATOR = new Set(['name', 'namespace', 'behavior', 'options', 'type', 'files', 'envs', 'env', 'literals']);
const PATCH = new Set(['path', 'patch', 'target', 'options']);
const REPLACEMENT = new Set(['path', 'source', 'targets']);
const IMAGE = new Set(['name', 'newName', 'newTag', 'digest', 'tagSuffix']);
/** The database's image as the base's manifests name it (deploy/kubernetes): its tag in a kustomization's `images` is the copy's version. */
const DATABASE_IMAGE = 'genesysbrain/database';
/** Why the copy holds no file a generator reads from outside the folder, its holder's to place again: a reason of the folder's record (gbcopies/1). */
const OUTSIDE = 'outside the folder';
/**
 * A remote target kustomize fetches rather than a path in the folder, as its loader and its repospec.go parse one: a URL of `http`,
 * `https`, `ssh` or `file`, an SCP-like `<user>@<host>:<path>` or `<user>@<host>/<path>`, or GitHub's without its scheme, each after an
 * optional `git::`.
 */
const REMOTE = /^(?:git::)?(?:(?:https?|ssh|file):\/\/|[a-z][a-z0-9-]*@[^/:]+[:/]|github\.com[/:])/i;

/**
 * What a key no copy holds is, by its name as the base's manifests read it: the provider's key (`model-key`, the release's `release-key`),
 * or, in what may be the masker's Secret, its secrets document (`secrets`).
 */
function keptOut(key: string, maskers: boolean): string | null {
    if (key === 'model-key' || key === 'release-key') return 'the model provider\'s key';
    return maskers && key === 'secrets' ? 'the masker\'s secrets document' : null;
}

/** Whether an object of a kind and a name may be the masker's Secret: its own, or any Secret where the folder renames what it names. */
const maskersOwn = (kind: unknown, name: unknown, renamed: boolean): boolean => kind === 'Secret' && (renamed || name === 'masker');

/**
 * Whether a patch's target may select the masker's Secret, as kustomize selects (its SelectorRegex): its kind and its name each an anchored
 * regular expression, an empty or absent one matching all, its labels and annotations any; its name any where the folder renames. Its
 * namespace narrows nothing. A target or a pattern of another form, or one JavaScript's strict grammar does not compile, refused.
 */
function targetsMasker(target: unknown, renamed: boolean, where: string): boolean {
    if (!isMap(target)) throw new FolderRefused(`${where}'s target of another form`);
    const [kind, name] = (['kind', 'name'] as const).map((field) => {
        const pattern = target[field] ?? '';
        if (typeof pattern !== 'string') throw new FolderRefused(`${where}'s target's ${field} of another form`);
        if (pattern === '') return true;
        try {
            return new RegExp(`^(?:${pattern})$`, 'u').test(field === 'kind' ? 'Secret' : 'masker');
        } catch {
            throw new FolderRefused(`${where}'s target's ${field} is a pattern not read`);
        }
    });
    return kind === true && (renamed || name === true);
}

/**
 * A path of the folder as its symbolic links resolve it, each link on its way followed from the folder it sits in, at most 40 of them, as
 * Linux follows them; null where it leaves the folder, a link names an absolute path, or there are more.
 */
export function resolvedIn(links: ReadonlyMap<string, string>, path: string): string | null {
    let parts = path.split('/');
    for (let at = 0, hops = 0; at < parts.length; at += 1) {
        const target = links.get(parts.slice(0, at + 1).join('/'));
        if (target === undefined) continue;
        if (target.startsWith('/') || ++hops > 40) return null;
        const through: string[] = [];
        for (const part of [...parts.slice(0, at), ...target.split('/')]) {
            if (part === '..' && through.pop() === undefined) return null;
            if (part !== '..' && part !== '.' && part !== '') through.push(part);
        }
        parts = [...through, ...parts.slice(at + 1)];
        at = -1;
    }
    return parts.join('/');
}

/**
 * A path written in a kustomization, from the folder's top, as kustomize joins it to its kustomization's folder: `.`, `..` and repeated
 * slashes taken out; one that goes up past the top starts with `..`, an absolute one stays absolute.
 */
function fromFolder(folder: string, written: string): string {
    const absolute = written.startsWith('/');
    const parts = absolute || folder === '' ? [] : folder.split('/');
    for (const part of written.split('/')) {
        if (part === '..' && parts.length > 0 && parts.at(-1) !== '..') parts.pop();
        else if (part === '..' && !absolute) parts.push('..');
        else if (part !== '..' && part !== '.' && part !== '') parts.push(part);
    }
    return `${absolute ? '/' : ''}${parts.join('/')}`;
}

/** A path written in a kustomization, from the folder's top, where it stays in the folder; null where it leaves it. */
function joined(folder: string, written: string): string | null {
    const path = fromFolder(folder, written);
    return path.startsWith('/') || path === '..' || path.startsWith('../') ? null : path;
}

/** The key and the path of a generator's file entry: `<key>=<path>`, or `<path>` whose key is its last name, as kustomize parses one; null for another form. */
function fileSource(entry: string): { readonly key: string; readonly path: string } | null {
    const parts = entry.split('=');
    if (parts.length === 1) return entry === '' ? null : { key: entry.replace(/\/+$/, '').split('/').at(-1) as string, path: entry };
    const [key, path] = parts as [string, string];
    return parts.length === 2 && key !== '' && path !== '' ? { key, path } : null;
}

/** An env file's keys, a line each as kustomize reads one: what stands before its first `=`, or the line whole, blanks and a mark of order taken off. */
const envKeys = (text: string): string[] => text.split('\n').map((line) => (line.split('=')[0] as string).trim());

/** A JSON text's lines as libyaml counts them, each ended by a CR, a CRLF or an LF: a NEL, an LS or a PS refuses it before a line past it. */
const LINE_END = /\r\n?|\n/;
/** A text of bytes' lines as libyaml counts them, a character each as Latin-1 gives them: ended by a CR, a CRLF, an LF, a NEL, an LS or a PS. */
const BYTES_LINE_END = /\r\n?|\n|\xc2\x85|\xe2\x80[\xa8\xa9]/;

/** A file's text, each byte of it UTF-8's; refused by its name and line where one is not, as libyaml refuses the file. */
function textOf(name: string, bytes: Buffer): string {
    if (isUtf8(bytes)) return bytes.toString('utf8');
    const line = bytes.toString('latin1').split(BYTES_LINE_END).findIndex((piece) => !isUtf8(Buffer.from(piece, 'latin1'))) + 1;
    throw new FolderRefused(`${name}: line ${line}: a byte that is no UTF-8`);
}

/** Whether a JSON text gives an object a key twice, which JSON.parse reads as its last and kustomize refuses: by its strings, each read whole. */
function keyTwice(text: string): boolean {
    const objects: Array<Set<string> | null> = [];
    for (let at = 0; at < text.length; at += 1) {
        const char = text[at];
        if (char === '{' || char === '[') objects.push(char === '{' ? new Set() : null);
        else if (char === '}' || char === ']') objects.pop();
        else if (char === '"') {
            let end = at + 1;
            while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
            let next = end + 1;
            while (/\s/.test(text[next] ?? '')) next += 1;
            const keys = objects.at(-1);
            // A key: a string in an object with a colon after it, read as JSON reads it.
            if (keys instanceof Set && text[next] === ':') {
                const key = JSON.parse(text.slice(at, end + 1)) as string;
                if (keys.has(key)) return true;
                keys.add(key);
            }
            at = end;
        }
    }
    return false;
}

/**
 * Where a JSON text JSON.parse reads holds a form libyaml reads otherwise or refuses, its line and its form: a DEL, a C1, an LS, a PS, U+FFFE,
 * U+FFFF; a tab outside its outer brackets; a surrogate's escape; a key whose colon stands past a line end or 1024 characters past its quote,
 * or `<<`, Ruby's merge; a number of an exponent, -0 or past 15 digits; past a bound of ours, 512 levels of collections. Null for none.
 */
function jsonRefusal(text: string): string | null {
    const lineOf = (index: number): number => text.slice(0, index).split(LINE_END).length;
    const char = /[\x7f-\x9f\u2028\u2029\ufffe\uffff]/.exec(text);
    if (char !== null) return `line ${lineOf(char.index)}: ${/[\x85\u2028\u2029]/.test(char[0]) ? 'a line end but LF' : 'a character YAML refuses'}`;
    const [start, end] = [text.length - text.trimStart().length, text.trimEnd().length];
    const tab = text.slice(0, start).includes('\t') ? text.indexOf('\t') : text.indexOf('\t', end);
    if (tab !== -1) return `line ${lineOf(tab)}: a tab outside the outer brackets`;
    // Each string by a scan of its characters, which JSON.parse has read: a regular expression's would end the stack past millions of them.
    for (let at = text.indexOf('"'), close = at; at !== -1; at = text.indexOf('"', close + 1)) {
        for (close = at + 1; text[close] !== '"'; close += text[close] === '\\' ? 2 : 1) {
            if (text[close] === '\\' && /^u[dD][89a-fA-F]/.test(text.slice(close + 1, close + 4))) return `line ${lineOf(at)}: an escape of a surrogate`;
        }
        let colon = close + 1;
        while (/[ \t\r\n]/.test(text[colon] ?? '')) colon += 1;
        if (text[colon] !== ':') continue;
        if (/[\r\n]/.test(text.slice(close + 1, colon))) return `line ${lineOf(at)}: a key whose colon stands past a line end`;
        if (colon - at > 2 * KEY_MOST || [...text.slice(at, colon)].length > KEY_MOST) return `line ${lineOf(at)}: a key longer than 1024 characters`;
        if (JSON.parse(text.slice(at, close + 1)) === '<<') return `line ${lineOf(at)}: a merge key`;
    }
    for (let at = 0, depth = 0; at < text.length; at += 1) {
        const char = text[at];
        if (char === '"') {
            at += 1;
            while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
        } else if (char === '-' || (char !== undefined && char >= '0' && char <= '9')) {
            // A number, which JSON.parse has read: Ruby's reader reads one of an exponent as text, and a JavaScript number holds no -0 of an
            // integer's, nor past 15 digits each integer exactly as the others hold it.
            let end = at + 1;
            while (/[0-9.eE+-]/.test(text[end] ?? '')) end += 1;
            const number = text.slice(at, end);
            if (/[eE]/.test(number) || Object.is(Number(number), -0) || number.replace(/[^0-9]/g, '').length > 15) return `line ${lineOf(at)}: a number another reader of YAML reads otherwise`;
            at = end - 1;
        }
        depth += char === '[' || char === '{' ? 1 : char === ']' || char === '}' ? -1 : 0;
        if (depth > NESTING_MOST) return `line ${lineOf(at)}: a collection nested past 512 levels`;
    }
    return null;
}

const isMap = (value: unknown): value is YamlMap => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The maps an object holds its keys in, as Kubernetes's types name them: a Secret's `data` and `stringData`, a ConfigMap's `binaryData`. */
const MAPS = ['data', 'stringData', 'binaryData'];

/** The key no copy holds documents write, and the reason they are refused where they write in a form not read. */
type Written = { readonly what: string | null; readonly refused: string | null };

/**
 * The key no copy holds objects or JSON patch operations (RFC 6902) write, a list's items too: a Secret's or a ConfigMap's maps by its
 * kind and name, a patch's body by its target's (`targeted`, null where none); at a JSON pointer, an add or a replace of a key, a map or
 * the object whole, each key it holds, another form refused; a copy or a move into them refused, unread.
 */
function written(documents: readonly unknown[], targeted: boolean | null, renamed: boolean): Written {
    let what: string | null = null;
    let refused: string | null = null;
    const keys = (map: unknown, maskers: boolean): void => {
        if (isMap(map)) for (const key of Object.keys(map)) what ??= keptOut(key, maskers);
    };
    const own = (object: YamlMap): boolean => maskersOwn(object['kind'], isMap(object['metadata']) ? object['metadata']['name'] : undefined, renamed);
    const operation = (op: string, path: string, value: unknown, maskers: boolean): void => {
        if (path !== '' && !path.startsWith('/')) {
            refused ??= 'a patch\'s operation names no JSON pointer';
            return;
        }
        // The pointer's tokens, `~1` and `~0` read back (RFC 6901): the object whole, one of its maps or a key in one is where a key is written.
        const [field, key] = path === '' ? [] : path.slice(1).split('/').map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~'));
        if ((field !== undefined && !MAPS.includes(field)) || (key !== undefined && keptOut(key, maskers) === null) || op === 'remove' || op === 'test') return;
        if (op !== 'add' && op !== 'replace') refused ??= 'a patch moves into a key no copy holds, or a map of them, what the copy does not follow';
        else if (key !== undefined) what ??= keptOut(key, maskers);
        else if (!isMap(value) || (field === undefined && MAPS.some((map) => value[map] !== undefined && !isMap(value[map])))) refused ??= 'a patch writes a map of another form';
        else if (field !== undefined) keys(value, maskers);
        // The object whole, under its target and under the kind and the name it gives itself, which a JSON patch keeps; a list's items too.
        else {
            MAPS.forEach((map) => keys(value[map], maskers || own(value)));
            visit(value);
        }
    };
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(visit);
        if (!isMap(value)) return;
        if (typeof value['op'] === 'string' && typeof value['path'] === 'string') operation(value['op'], value['path'], value['value'], targeted ?? true);
        else if (targeted !== null) MAPS.forEach((map) => keys(value[map], targeted));
        else if (value['kind'] === 'Secret' || value['kind'] === 'ConfigMap') MAPS.forEach((map) => keys(value[map], own(value)));
        if (Array.isArray(value['items'])) value['items'].forEach(visit);
    };
    documents.forEach(visit);
    return { what, refused };
}

/**
 * A replacement's field path in parts, at each `.`, a part's brackets taken off where it names no list item by `=`, as kustomize's
 * SmarterPathSplitter takes them; a `.` it keeps inside brackets or after a `\` leaves no part a map's name or a key's, as splitting
 * there does.
 */
const fieldParts = (path: string): string[] => path.split('.').map((part) => (/^\[[^=]*\]$/.test(part) ? part.slice(1, -1) : part)).filter((part) => part !== '');

/**
 * Why a replacement is refused, what it brings coming from where the copy does not follow: a target's field path writing a key no copy
 * holds, a map whole, a map's keys by `*` or the object whole; a source's reading a map whole. Null where neither.
 */
function replacementRefused(replacement: unknown): string | null {
    if (!isMap(replacement)) return null;
    const targets: unknown[] = Array.isArray(replacement['targets']) ? replacement['targets'] : [];
    const writes = (path: unknown): boolean => {
        if (typeof path !== 'string') return false;
        const [map, key] = fieldParts(path);
        return map === undefined || map === '*' || (MAPS.includes(map) && (key === undefined || key === '*' || keptOut(key, true) !== null));
    };
    if (targets.some((target) => isMap(target) && Array.isArray(target['fieldPaths']) && target['fieldPaths'].some(writes))) return 'writes a key no copy holds, from where the copy does not follow';
    const { source } = replacement;
    const from = isMap(source) && typeof source['fieldPath'] === 'string' ? fieldParts(source['fieldPath']) : [];
    return from.length === 1 && MAPS.includes(from[0] as string) ? 'reads a map whole, from where the copy does not follow' : null;
}

type Kustomization = { readonly path: string; readonly folder: string; readonly map: YamlMap };

/** The folder's archive as its kustomizations read it: the files they name, and what of them no copy holds. */
class Reading {
    readonly #entries: ReadonlyMap<string, TarEntry>;
    readonly #links: ReadonlyMap<string, string>;
    /** Whether the settings leave out a path of the archive's, by its name or a folder's it lies in. */
    readonly #bySettings: (real: string) => boolean;
    /** Each path of the archive's the configuration leaves out, and all under it, with why: a key no copy holds, a generator's file outside the folder. */
    readonly leftOut = new Map<string, string>();
    /** Each file a generator reads from outside the folder, from its top, where the archive holds no link to it. */
    readonly filesOutside = new Set<string>();
    /** Each resource or component outside the folder, from its top, or remote, as written, passed over. */
    readonly outside = new Set<string>();
    /** Whether a kustomization read renames what it reaches (its namePrefix, its nameSuffix): then any Secret may be the masker's. */
    renamed = false;

    constructor(entries: readonly TarEntry[], bySettings: (real: string) => boolean) {
        this.#entries = new Map(entries.map((e) => [e.path, e] as const));
        this.#links = new Map(entries.filter((e) => e.type === '2').map((e) => [e.path, e.link] as const));
        this.#bySettings = bySettings;
    }

    /** The bytes of the archive's file at a path its links resolve, a hard link's its file's; null where it holds no file there. */
    #bytes(real: string): Buffer | null {
        const entry = this.#entries.get(real);
        const file = entry?.type === '1' ? this.#entries.get(entry.link) : entry;
        return file === undefined || (file.type !== '0' && file.type !== '7') ? null : file.data;
    }

    /** A file's documents, YAML or JSON; refused by its name and the line where a line is of a form not read, where a JSON text holds a form libyaml reads otherwise (jsonRefusal), or where an object gives a key twice. */
    #documents(name: string, text: string): unknown[] {
        const unmarked = text.replace(/^\uFEFF/, '');
        if (/^\s*[[{]/.test(unmarked)) {
            let parsed: unknown;
            try {
                parsed = JSON.parse(unmarked);
            } catch {
                // Not JSON: a YAML flow collection, read below.
            }
            if (parsed !== undefined && keyTwice(unmarked)) throw new FolderRefused(`${name}: a key given twice, a form not read`);
            const refusal = parsed === undefined ? null : jsonRefusal(unmarked);
            if (refusal !== null) throw new FolderRefused(`${name}: ${refusal}`);
            if (parsed !== undefined) return [parsed];
        }
        try {
            return documentsOf(text);
        } catch (error) {
            if (error instanceof YamlRefused) throw new FolderRefused(`${name}: ${error.message}`);
            throw error;
        }
    }

    /** The kustomization of a folder of the archive's; refused where it holds none, more than one, or one not a single map of kustomize's kinds. */
    kustomization(folder: string): Kustomization {
        const paths = KUSTOMIZATION_NAMES.map((name) => (folder === '' ? name : `${folder}/${name}`)).filter((path) => this.#entries.has(path));
        if (paths.length !== 1) throw new FolderRefused(`${folder === '' ? 'the folder' : folder}: ${paths.length === 0 ? 'no' : 'more than one'} kustomization`);
        const path = paths[0] as string;
        const real = resolvedIn(this.#links, path);
        const bytes = real === null ? null : this.#bytes(real);
        if (bytes === null) throw new FolderRefused(`${path}: no file of the folder`);
        const documents = this.#documents(path, textOf(path, bytes));
        const map = documents[0];
        if (documents.length !== 1 || !isMap(map)) throw new FolderRefused(`${path}: not one map`);
        if (map['kind'] !== undefined && map['kind'] !== 'Kustomization' && map['kind'] !== 'Component') throw new FolderRefused(`${path}: of a kind not kustomize's`);
        return { path, folder, map };
    }

    /** A kustomization's list of strings under `key`, none where it is absent; refused where it is another form. */
    #strings(at: Kustomization, key: string): string[] {
        const value = at.map[key] ?? [];
        if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) throw new FolderRefused(`${at.path}: ${key} not a list of strings`);
        return value;
    }

    /** A kustomization's list of maps under `key`, each of the keys kustomize's type holds; refused where it is another form. */
    #maps(at: Kustomization, key: string, keys: ReadonlySet<string>): YamlMap[] {
        const value = at.map[key] ?? [];
        if (!Array.isArray(value)) throw new FolderRefused(`${at.path}: ${key} not a list`);
        value.forEach((entry, i) => {
            if (!isMap(entry) || !Object.keys(entry).every((k) => keys.has(k))) throw new FolderRefused(`${at.path}: ${key}'s entry ${i + 1} of another form`);
        });
        return value as YamlMap[];
    }

    /**
     * A patch's or a replacement's file, joined to its kustomization's folder, and the path its links reach; refused where either leaves the
     * folder, which the copy cannot read, and where the archive holds no file there by that very name -- one in another case, which a folder
     * that ignores case gives kustomize, a URL it fetches --, as a generator's file is.
     */
    #file(at: Kustomization, where: string, path: string): { readonly named: string; readonly real: string } {
        const named = joined(at.folder, path);
        const real = named === null ? null : resolvedIn(this.#links, named);
        if (named === null || real === null) throw new FolderRefused(`${at.path}: ${where} names a file outside the folder`);
        if (this.#bytes(real) === null) throw new FolderRefused(`${at.path}: ${where} names a file the archive does not hold by that name`);
        return { named, real };
    }

    /** The documents of a file the archive holds at a path its links reach. */
    #read(real: string): unknown[] {
        return this.#documents(real, textOf(real, this.#bytes(real) as Buffer));
    }

    /** A path a kustomization writes that the folder's record may list; refused where it holds a control character, which the record and the log would carry. */
    #written(at: Kustomization, where: string, path: string): string {
        if (CONTROL.test(path)) throw new FolderRefused(`${at.path}: ${where} names a path holding a control character`);
        return path;
    }

    #leave(why: string, ...paths: string[]): void {
        for (const path of paths) if (!this.leftOut.has(path)) this.leftOut.set(path, why);
    }

    /**
     * A generator's file, joined to its kustomization's folder, and the path its links reach; null where either leaves the folder, the
     * file then left out as outside it. Refused where the archive holds no file there by that very name: one named in another case, which
     * a folder that ignores case gives kustomize, is not read for it.
     */
    #generated(at: Kustomization, where: string, path: string): { readonly named: string; readonly real: string } | null {
        const named = joined(at.folder, this.#written(at, where, path));
        const real = named === null ? null : resolvedIn(this.#links, named);
        if (named !== null && real !== null && this.#bytes(real) === null) throw new FolderRefused(`${at.path}: ${where} names a file the archive does not hold by that name`);
        if (named !== null && real !== null) return { named, real };
        if (named !== null && this.#entries.has(named)) this.#leave(OUTSIDE, named);
        else this.filesOutside.add(named ?? fromFolder(at.folder, path));
        return null;
    }

    /** A manifest a kustomization names -- a resource, a patch --, left out where it writes a key no copy holds; refused where it writes in a form not read. */
    #manifest(named: string, real: string, targeted: boolean | null): void {
        const { what, refused } = written(this.#read(real), targeted, this.renamed);
        if (refused !== null) throw new FolderRefused(`${real}: ${refused}`);
        if (what !== null) this.#leave(`a manifest giving ${what}`, named, real);
    }

    /** A patch written in the kustomization itself: refused where it writes a key no copy holds, which would be in the kustomization, or writes in a form not read. */
    #inline(at: Kustomization, where: string, text: string, targeted: boolean | null): void {
        const { what, refused } = written(this.#documents(`${at.path}: ${where}`, text), targeted, this.renamed);
        if (refused !== null) throw new FolderRefused(`${at.path}: ${where}: ${refused}`);
        if (what !== null) throw new FolderRefused(`${at.path}: ${where} writes a key no copy holds in the kustomization itself`);
    }

    /** A patch's entry: its file, or its text in the kustomization, one of the two; judged under its target where it names one, as kustomize applies it to each object the target selects. */
    #patch(at: Kustomization, where: string, entry: YamlMap): void {
        const { path, patch, target } = entry;
        if ((path === undefined) === (patch === undefined) || (path !== undefined && typeof path !== 'string') || (patch !== undefined && typeof patch !== 'string')) {
            throw new FolderRefused(`${at.path}: ${where} of another form`);
        }
        const targeted = target === undefined || target === null ? null : targetsMasker(target, this.renamed, `${at.path}: ${where}`);
        if (typeof path === 'string') {
            const { named, real } = this.#file(at, where, path);
            this.#manifest(named, real, targeted);
        } else this.#inline(at, where, patch as string, targeted);
    }

    /** A generator's entry: each file and env file it reads, left out where it gives a key no copy holds; a literal of one refused. */
    #generator(at: Kustomization, where: string, secret: boolean, entry: YamlMap): void {
        const list = (key: string): string[] => {
            const value = entry[key] ?? [];
            const all = typeof value === 'string' && key === 'env' ? [value] : value;
            if (!Array.isArray(all) || !all.every((v) => typeof v === 'string')) throw new FolderRefused(`${at.path}: ${where}'s ${key} of another form`);
            return all;
        };
        const maskers = secret && (this.renamed || entry['name'] === 'masker');
        for (const file of list('files')) {
            const source = fileSource(file);
            if (source === null) throw new FolderRefused(`${at.path}: ${where}'s files hold an entry of another form`);
            const reached = this.#generated(at, where, source.path);
            const what = keptOut(source.key, maskers);
            if (reached !== null && what !== null) this.#leave(`${what}, as the kustomization gives it`, reached.named, reached.real);
        }
        for (const env of [...list('envs'), ...list('env')]) {
            const reached = this.#generated(at, where, env);
            if (reached === null) continue;
            const { named, real } = reached;
            const what = envKeys(textOf(real, this.#bytes(real) as Buffer)).map((key) => keptOut(key, maskers)).find((w) => w !== null) ?? null;
            if (what !== null) this.#leave(`an env file giving ${what}`, named, real);
        }
        for (const literal of list('literals')) {
            const cut = literal.indexOf('=');
            if (cut < 1) throw new FolderRefused(`${at.path}: ${where}'s literals hold an entry of another form`);
            if (keptOut(literal.slice(0, cut).trim(), maskers) !== null) throw new FolderRefused(`${at.path}: ${where} gives a key no copy holds as a literal, in the kustomization itself`);
        }
    }

    /** Whether the archive holds a folder at a path its links reach: the top, a folder's own entry, or one under it. */
    #holdsFolder(real: string): boolean {
        return real === '' || this.#entries.get(real)?.type === '5' || [...this.#entries.keys()].some((p) => p.startsWith(`${real}/`));
    }

    /** The folder of the archive's a resource's or a component's path names, through its links; null where it names a file, a path outside the folder or nothing. */
    #folderOf(at: Kustomization, path: string): string | null {
        const named = joined(at.folder, path);
        const real = named === null ? null : resolvedIn(this.#links, named);
        return real !== null && this.#bytes(real) === null && this.#holdsFolder(real) ? real : null;
    }

    /** The folders of the archive's a kustomization's resources and components name, for their kustomizations to be read. */
    reached(at: Kustomization): string[] {
        return ['resources', 'bases', 'components'].flatMap((key) => this.#strings(at, key)).map((path) => this.#folderOf(at, path)).filter((folder) => folder !== null);
    }

    /**
     * A resource's or a component's path: a file, read as a manifest unless the settings leave it out, then in no copy and writing into no
     * other; a folder's, read as its kustomization (reached); one outside the folder or remote, listed apart. Refused where the archive
     * holds no file or folder by that very name, even one in another case, which a folder that ignores case gives kustomize.
     */
    #resource(at: Kustomization, where: string, path: string): void {
        const named = joined(at.folder, this.#written(at, where, path));
        const real = named === null ? null : resolvedIn(this.#links, named);
        if (named === null || real === null) this.outside.add(named ?? fromFolder(at.folder, path));
        else if (this.#bytes(real) !== null && !this.#bySettings(real)) this.#manifest(named, real, null);
        else if (this.#bytes(real) === null && !this.#holdsFolder(real)) {
            if (!REMOTE.test(path)) throw new FolderRefused(`${at.path}: ${where} names neither a file nor a folder the archive holds by that name`);
            this.outside.add(path);
        }
    }

    /** One kustomization read, each of its keys as kustomize reads it. */
    keys(at: Kustomization): void {
        Object.keys(at.map).forEach((key, i) => {
            if (PLUGINS.has(key)) throw new FolderRefused(`${at.path}: ${key}, a plugin's, makes what is not read`);
            if (!READ.has(key) && !PASSED.has(key)) throw new FolderRefused(`${at.path}: its key ${i + 1} is none of kustomize's`);
        });
        for (const key of ['images', 'imageTags']) this.#maps(at, key, IMAGE);
        for (const key of ['secretGenerator', 'configMapGenerator']) {
            this.#maps(at, key, GENERATOR).forEach((entry, i) => this.#generator(at, `${key}'s entry ${i + 1}`, key === 'secretGenerator', entry));
        }
        for (const key of ['patches', 'patchesJson6902']) this.#maps(at, key, PATCH).forEach((entry, i) => this.#patch(at, `${key}'s entry ${i + 1}`, entry));
        // A strategic merge's entry is its text where that reads as objects -- lines, or JSON --, else a file's path, as kustomize tries the
        // two; text of another form kustomize may read as objects -- after `---` or a tag, its lines broken by CR alone -- is then a path the
        // archive lacks, refused.
        this.#strings(at, 'patchesStrategicMerge').forEach((patch, i) => {
            const where = `patchesStrategicMerge's entry ${i + 1}`;
            if (patch.includes('\n') || /^\s*[[{]/.test(patch)) this.#inline(at, where, patch, null);
            else {
                const { named, real } = this.#file(at, where, patch);
                if (!this.#bySettings(real)) this.#manifest(named, real, null);
            }
        });
        this.#maps(at, 'replacements', REPLACEMENT).forEach((entry, i) => {
            const where = `replacements's entry ${i + 1}`;
            const { path } = entry;
            if (path !== undefined && (typeof path !== 'string' || Object.keys(entry).length !== 1)) throw new FolderRefused(`${at.path}: ${where} of another form`);
            const replacements = typeof path === 'string' ? this.#read(this.#file(at, where, path).real).flat() : [entry];
            const refused = replacements.map(replacementRefused).find((why) => why !== null);
            if (typeof refused === 'string') throw new FolderRefused(`${at.path}: ${where} ${refused}`);
        });
        for (const key of ['resources', 'bases', 'components']) this.#strings(at, key).forEach((path, i) => this.#resource(at, `${key}'s entry ${i + 1}`, path));
    }
}

/**
 * The database image's tag a kustomization gives, its `newTag`, beside a `digest` or not; undefined where it names none. Refused where a
 * digest names the image alone: its tag is git's name for what it was built from, a release's tag or a commit, the version its copies'
 * sidecar runs (GENESYSBRAIN_VERSION).
 */
function databaseTag(at: Kustomization): string | undefined {
    for (const image of [at.map['images'], at.map['imageTags']].flatMap((list) => (Array.isArray(list) ? list as YamlMap[] : []))) {
        if (image['name'] !== DATABASE_IMAGE) continue;
        const { newTag, digest } = image;
        if ((newTag !== undefined && typeof newTag !== 'string') || (digest !== undefined && typeof digest !== 'string')) {
            throw new FolderRefused(`${at.path}: the tag of the image ${DATABASE_IMAGE} not a string, as kustomize reads none`);
        }
        if (newTag === undefined && digest !== undefined) {
            throw new FolderRefused(`${at.path}: the image ${DATABASE_IMAGE} named by its digest alone, where its newTag must be the tag it was built under, `
                + 'the version its copies\' sidecar runs, which the watch holds the folder\'s copy to and a restore checks out');
        }
        if (newTag !== undefined) return newTag;
    }
    return undefined;
}

export type Configuration = {
    /** The root kustomization's path in the folder. */
    readonly kustomization: string;
    /** The database image's tag, from the first kustomization read that gives one, the root first. */
    readonly version: string;
    /** Each path of the archive's the configuration leaves out, and all under it, with why. */
    readonly leftOut: ReadonlyMap<string, string>;
    /** Each file a generator reads from outside the folder and no archive holds, from the folder's top, as the record lists it with why. */
    readonly filesOutside: ReadonlyArray<{ readonly path: string; readonly why: string }>;
    /** Each resource or component outside the folder, from its top -- the source's, which a restore takes at the version --, or remote, as written, passed over. */
    readonly outside: readonly string[];
};

/**
 * The folder's configuration, read from its archive's entries: the root kustomization and each folder it reaches, in the order reached;
 * then, knowing whether one renames what it reaches, each one's keys. `bySettings` says whether the settings leave out a path of the archive's.
 */
export function configurationOf(entries: readonly TarEntry[], bySettings: (real: string) => boolean): Configuration {
    const reading = new Reading(entries, bySettings);
    const root = reading.kustomization('');
    const read: Kustomization[] = [];
    const seen = new Set(['']);
    for (const queue = [root]; queue.length > 0;) {
        const at = queue.shift() as Kustomization;
        read.push(at);
        for (const folder of reading.reached(at)) {
            if (seen.has(folder)) continue;
            seen.add(folder);
            queue.push(reading.kustomization(folder));
        }
    }
    reading.renamed = read.some((at) => [at.map['namePrefix'], at.map['nameSuffix']].some((name) => name !== undefined && name !== null && name !== ''));
    read.forEach((at) => reading.keys(at));
    const version = read.map(databaseTag).find((tag) => tag !== undefined);
    if (version === undefined) throw new FolderRefused(`${root.path}: no tag of the image ${DATABASE_IMAGE} in its kustomizations`);
    const filesOutside = [...reading.filesOutside].map((path) => ({ path, why: OUTSIDE }));
    return { kustomization: root.path, version, leftOut: reading.leftOut, filesOutside, outside: [...reading.outside] };
}
