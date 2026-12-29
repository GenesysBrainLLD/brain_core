// One thing, one version, wherever the tree writes it: the workflows, the images, the locks' projects, the scripts and the guides' commands
// hold each thing of things.ts to one version, one digest and one sha256, and the line it stays on is the one the table says.
//
// @lesson -- one version stands in many places, Node's in some twenty lines of a dozen files, and a raise that forgets one leaves an image,
// a guide or the CI on what was left behind, with nothing red.
//
// The first case reads the tree. The others change it in memory: each place by hand, each digest and each sha256; a new file that pins
// another version, in every form this reads; a raise made everywhere; a sentence on what was measured, and each exception taken out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { repoFiles } from '../files.ts';
import { exceptionOf, findings, nameOf, pinned, pinsOf, treeOf, type At, type Tree } from './places.ts';
import { EXCEPTIONS, THINGS, type Thing } from './things.ts';

const REPO = join(import.meta.dirname, '../..');
const TREE = treeOf(REPO);
const PINS = pinsOf(TREE);
const PLACES = PINS.places.filter((place) => exceptionOf(TREE, place) === undefined);
/** What Docker Hub's own images are written after in this tree, address and all; `node` alone is the same image. */
const HUB = /^FROM (\S+\/library\/)node:/m.exec(TREE.get('deploy/images/core/Dockerfile')!)![1]!;
/** The files that hold a pin or a sentence excused, and the table: what the cases change, read in a hundredth of the time. */
const HELD: Tree = new Map([...TREE].filter(([path]) => [...PINS.places, ...PINS.images, ...PINS.sums, ...EXCEPTIONS, { path: 'tools/pins/things.ts' }].some((place) => place.path === path)));

/** What is said, after what to write, of a version that a sentence may hold. */
const OR_EXCUSED = ', or name the sentence in EXCEPTIONS (tools/pins/things.ts) if it pins nothing, as one that tells what was measured on that version';

/** The tree with one line of one file written otherwise. */
function changed(place: At, write: (line: string) => string): Tree {
    const lines = HELD.get(place.path)!.split('\n');
    const line = write(lines[place.line - 1]!);
    assert.notEqual(line, lines[place.line - 1], `the control: ${place.path}:${place.line} is written otherwise`);
    return new Map(HELD).set(place.path, lines.with(place.line - 1, line).join('\n'));
}

/** A version's next one: its last number one more. */
const next = (version: string): string => version.replace(/\d+(?=Z?$)/, (n) => String(Number(n) + 1).padStart(n.length, '0'));
const written = (version: string): RegExp => new RegExp(String.raw`(?<![\d.])${version.replace(/[.+]/g, (c) => (c === '+' ? String.raw`(?:\+|%2B)` : String.raw`\.`))}(?!\.?\d)`, 'g');

/** The tree with the things raised to their next version wherever they are pinned, and nothing else moved. */
function raised(things: readonly Thing[]): Tree {
    const tree = new Map(HELD);
    for (const place of PLACES.filter((of) => of.whole && things.some((thing) => thing.key === of.thing))) {
        const lines = tree.get(place.path)!.split('\n');
        const line = lines[place.line - 1]!.replace(written(place.says), (was) => (was.includes('%2B') ? next(place.says).replace('+', '%2B') : next(place.says)));
        tree.set(place.path, lines.with(place.line - 1, line).join('\n'));
    }
    return tree;
}

test('every file is read but the lessons, the changelog, the index and npm\'s lock', () => {
    const left = (path: string): boolean => path.startsWith('index/') || ['CHANGELOG.md', 'package-lock.json'].includes(path) || ['.jsonl', '.test.ts', '_test.py'].some((end) => path.endsWith(end)) || path.split('/').slice(1, -1).includes('testing');
    const all = repoFiles(REPO);
    assert.deepEqual([...TREE.keys()], all.filter((path) => !left(path)));
    for (const kind of ['index/', 'CHANGELOG.md', 'package-lock.json', '.jsonl', '.test.ts', '_test.py', '/testing/']) assert.ok(all.some((path) => path.includes(kind) && left(path)), `the control: ${kind}`);
});

test('the tree writes each thing at one version, one digest and one sha256, on the line the table says', () => {
    assert.deepEqual(findings(TREE), []);
    assert.deepEqual(findings(HELD), [], 'and so do the files that hold them, alone');
    for (const thing of THINGS) assert.ok(PLACES.some((place) => place.thing === thing.key), `the control: ${thing.name} is written somewhere`);
    for (const { image } of THINGS) assert.ok(image === undefined || PINS.images.some((place) => place.name === image), `the control: the image ${image} is pinned somewhere`);
    for (const key of ['actions/checkout', 'actions/cache', 'ner:torch', 'ner:weights', 'judge:mlx', 'judge:weights']) assert.ok(PLACES.some((place) => place.thing === key), `the control: ${key}`);
    // A runtime's packages in its project, in its lock, in its manifest and in the masker's copy of it: what each installs, runs and says.
    for (const which of ['ner', 'judge']) for (const file of [`services/masker/${which}-runtime/pyproject.toml`, `services/masker/${which}-runtime/uv.lock`, `services/masker/${which}-runtime/model.json`]) {
        assert.ok(PLACES.some((place) => place.path === file && place.thing.startsWith(`${which}:`)), `the control: ${file}`);
    }
    // What a package of theirs brings with it stands in the lock alone, and is no pin.
    const byHand = new Set(PLACES.filter((place) => !place.path.endsWith('/uv.lock')).map((place) => place.thing));
    assert.deepEqual(PLACES.filter((place) => !byHand.has(place.thing)), []);
    assert.deepEqual(findings(new Map([['docs/another.md', 'It pins nothing: its uv is null.\n']]), []), [], 'a tree that pins nothing');
});

test('any one place changed by hand is red on its own line, which says what stands there and what the others say', () => {
    let tried = 0;
    for (const place of PLACES) {
        const others = PLACES.filter((other) => other.thing === place.thing && other.whole === place.whole && other !== place);
        // A thing written whole in one place alone, as an action used once, has no other place to differ from.
        if (place.whole && others.length === 0) continue;
        const { alias = '' } = THINGS.find((thing) => thing.key === place.thing) ?? {};
        const byAlias = alias !== '' && HELD.get(place.path)!.split('\n')[place.line - 1]!.includes(alias);
        const other = byAlias ? 'trixie' : /^[0-9a-f]{40}$/.test(place.says) ? 'f'.repeat(40) : next(place.says);
        // The first of the line alone: a line that names it twice differs from itself.
        const found = findings(changed(place, (line) => line.replace(byAlias ? alias : new RegExp(written(place.says).source), other)));
        const here = found.find((finding) => finding.path === place.path && finding.line === place.line && finding.what.startsWith(`${nameOf(place.thing)} ${other}, where `));
        assert.ok(here, `${place.path}:${place.line} said ${other}, not ${place.says}: ${JSON.stringify(found)}`);
        assert.match(here.what, place.whole ? written(place.says) : /where tools\/pins\/things\.ts keeps it on /, 'what the others say');
        // What a sentence may hold is told where one that pins nothing goes; an action and a runtime's package stand in none.
        assert.equal(here.what.endsWith(`: write the same${OR_EXCUSED}`), THINGS.some((thing) => thing.key === place.thing), here.what);
        tried += 1;
    }
    assert.ok(tried > 100, `${tried} places changed`);
});

test('a digest moved in one place is red there, and so is a file\'s sha256, or a digest under another tag of the same version', () => {
    const invented = 'ab'.repeat(32);
    // Each file held to its sha256, in either order the two are written in.
    assert.ok(PINS.sums.length >= 13, `the control: ${PINS.sums.length} files`);
    for (const { file, sha256, path, line } of PINS.sums) for (const pair of [`${invented}  ${file}`, `${invented} *a/${file}`, ...(file.includes('.') ? [`https://thing.example/a/${file} ${invented}`] : [])]) {
        // Beside one place each of the two is told what the other says; beside more, the new one alone, what they all say.
        const held = PINS.sums.filter((sum) => sum.file === file);
        assert.deepEqual(findings(new Map(HELD).set('tools/another.txt', `one line\n${pair}\n`)).map((finding) => `${finding.path}:${finding.line}: ${finding.what}`).sort(), held.length === 1
            ? [`${path}:${line}: the file ${file} by its sha256 ${sha256}, where tools/another.txt:2 says ${invented}`, `tools/another.txt:2: the file ${file} by its sha256 ${invented}, where ${path}:${line} says ${sha256}`].sort()
            : [`tools/another.txt:2: the file ${file} by its sha256 ${invented}, where ${held.length} other places, ${held[0]!.path}:${held[0]!.line} the first, say ${sha256}`], pair);
    }
    const moved = PINS.images.filter((image) => PINS.images.some((other) => other !== image && other.name === image.name && other.tag === image.tag));
    assert.ok(new Set(moved.map((image) => image.name)).size >= 5, 'the control: the images pinned in two places or more');
    for (const image of moved) {
        const found = findings(changed(image, (line) => line.replace(image.digest, invented)));
        assert.ok(found.some((finding) => finding.path === image.path && finding.line === image.line && finding.what.startsWith(`the image ${image.name}:${image.tag} by its digest sha256:${invented}, where `)), JSON.stringify(found));
    }
    // As a kustomization writes one, among its other entries: by a name of its own and another tag or none, the digest on its own line.
    const node = PINS.images.find((image) => image.name === 'node')!;
    const [one, two] = ['one', 'two'].map((name) => `  - name: ${name}\n    newName: ${HUB}redis\n    newTag: "8"\n`);
    const others = PINS.images.filter((image) => image.name === 'node' && image.tag === node.tag).length;
    for (const [entry, line] of [
        [`  - name: genesysbrain/another\n    newName: ${HUB}node\n    newTag: "${node.tag}"\n    digest: sha256:${invented}\n`, 8],
        [`  - name: genesysbrain/another\n    digest: 'sha256:${invented}'\n    newTag: ${node.tag}\n    newName: node\n`, 6],
        [`  - name: ${HUB}node\n    newTag: '${node.tag}'\n    digest: "sha256:${invented}"\n`, 7],
    ] as const) {
        assert.deepEqual(findings(new Map(HELD).set('deploy/another.yaml', `images:\n${one}${entry}${two}`)).filter((finding) => finding.what.startsWith('the image ')).map((finding) => [finding.path, finding.line, finding.what]),
            [['deploy/another.yaml', line, `the image node:${node.tag} by its digest sha256:${invented}, where ${others} other places, ${node.path}:${node.line} the first, say sha256:${node.digest}`]], entry);
    }
    const front = PINS.images.find((image) => image.name === 'haproxy' && image.tag === null)!;
    assert.deepEqual(findings(new Map(HELD).set('deploy/another.yaml', `image: haproxy:3.4.1@sha256:${invented}\n`)).filter((finding) => finding.path === 'deploy/another.yaml').map((finding) => finding.what),
        [`the image haproxy by its digest sha256:${invented}, where ${front.path}:${front.line} says sha256:${front.digest}`], 'an image pinned by its digest alone, beside one under a tag');
    const sum = PINS.sums.find((held) => held.file.startsWith('postgresql-17.'))!;
    const again = new Map(HELD).set('docs/guide/another.md', `echo "${invented}  ${sum.file}" | shasum -a 256 -c -\n`);
    assert.deepEqual(findings(again).map((finding) => `${finding.path}:${finding.line}: ${finding.what}`).sort(), [
        `${sum.path}:${sum.line}: the file ${sum.file} by its sha256 ${sum.sha256}, where docs/guide/another.md:1 says ${invented}`,
        `docs/guide/another.md:1: the file ${sum.file} by its sha256 ${invented}, where ${sum.path}:${sum.line} says ${sum.sha256}`,
    ].sort(), 'two places alone, each told what the other says');
});

const DIGEST = `sha256:${'cd'.repeat(32)}`;
/** A new file, by its path and its text, and what is said of the version it names. */
const NEW: ReadonlyArray<readonly [path: string, text: string, what: RegExp, line?: number]> = [
    ['.github/workflows/nightly.yml', 'jobs:\n  a:\n    steps:\n\n      - uses: actions/setup-node@v5\n        with:\n          node-version: \'24.1.0\'\n', /^Node\.js 24\.1\.0, where \d+ other places, .+ the first, say 24\.\d+\.\d+: write/, 7],
    ['deploy/images/another/Dockerfile', `FROM ${HUB}node:24.1.0-bookworm-slim@${DIGEST}\n`, /^Node\.js 24\.1\.0, where /],
    ['deploy/images/another/Dockerfile', '# Node\n# 24.1.0, the runtime.\n', /^Node\.js 24\.1\.0, where /, 2],
    ['deploy/images/another/Dockerfile', 'FROM node:22-bookworm-slim\n', /^Node\.js 22, where tools\/pins\/things\.ts keeps it on 24: write the same, /],
    ['tools/another.sh', 'NODE_VERSION=24.1.0\n', /^Node\.js 24\.1\.0, where /],
    ['tools/another.sh', 'curl -sSfLO https://nodejs.org/dist/v24.1.0/SHASUMS256.txt\n', /^Node\.js 24\.1\.0, where /],
    ['tools/another/run.ts', 'export const IMAGE = \'node:24.1.0\';\n', /^Node\.js 24\.1\.0, where /],
    ['.nvmrc', 'v24.1.0\n', /^Node\.js 24\.1\.0, where /],
    ['apps/another/.node-version', '24.1.0\n', /^Node\.js 24\.1\.0, where /],
    ['deploy/images/another/Dockerfile', 'FROM node:trixie-slim\n', /^Node\.js trixie, where tools\/pins\/things\.ts keeps it on 24: write the same, /],
    ['docs/guide/another.md', 'It was tried at Node.js version 24.1.0 alone.\n', /^Node\.js 24\.1\.0, where /],
    ['docs/guide/another.md', 'With psql 17.1 on the `PATH`.\n', /^PostgreSQL 17\.1, where /],
    ['tools/another.sh', 'apt-get install postgresql-client-17=17.1-1.pgdg12+1\n', /^PostgreSQL 17\.1, where /],
    ['tools/another.sh', 'apt-get install postgresql-server-dev-17=17.1-1.pgdg12+1\n', /^PostgreSQL 17\.1, where /],
    ['tools/another.sh', 'curl -sSfLO https://github.com/timescale/pg_textsearch/archive/refs/tags/v1.0.0.tar.gz\n', /^pg_textsearch 1\.0\.0, where /],
    ['tools/another.sh', 'curl -sSfLO https://www.python.org/ftp/python/3.11.1/Python.tgz\n', /^Python 3\.11\.1, where /],
    ['apps/another/package.json', '{ "engines": { "node": ">=22" } }\n', /^Node\.js 22, where tools\/pins\/things\.ts keeps it on 24: write the same, /],
    ['docs/guide/another.md', 'With Node.js 24.1.0 on the `PATH`.\n', /^Node\.js 24\.1\.0, where /],
    ['docs/guide/another.md', 'The `node` on the `PATH`,\nwhich is 24.1.0 here.\n', /^Node\.js 24\.1\.0, in words this reads no pin in: write the name right before the version, or name the sentence in EXCEPTIONS/, 2],
    ['tools/another.sh', 'curl -sSfLO https://ftp.postgresql.org/pub/source/v17.1/postgresql.tar.bz2\n', /^PostgreSQL 17\.1, where /],
    ['tools/another.yml', 'image: postgres:16.3\n', /^PostgreSQL 16\.3, where /],
    ['tools/another.yml', `image: pgvector/pgvector:0.1.0-pg17@${DIGEST}\n`, /^pgvector 0\.1\.0, where /],
    ['deploy/images/another/Dockerfile', 'ENV PG_VERSION=17.1\n', /^PostgreSQL 17\.1, where /],
    ['docs/guide/another.md', 'It wants pg_textsearch 1.0.0.\n', /^pg_textsearch 1\.0\.0, where /],
    ['tools/another.sh', 'curl -sSfLO https://www.pgbouncer.org/downloads/files/1.1.0/a.tar.gz\n', /^PgBouncer 1\.1\.0, where /],
    ['deploy/another.yaml', `image: ${HUB}haproxy:3.2.1\n`, /^HAProxy 3\.2\.1, where tools\/pins\/things\.ts keeps it on 3\.4: move the two together, /],
    ['deploy/images/another/Dockerfile', `FROM ${HUB}debian:trixie-slim\n`, /^Debian trixie, where tools\/pins\/things\.ts keeps it on 12: write the same, /],
    ['tools/another.sources', 'URIs: http://snapshot.debian.org/archive/debian/20260101T000000Z\n', /^Debian's archive 20260101T000000Z, where /],
    ['services/another/pyproject.toml', 'requires-python = "==3.12.*"\n', /^Python 3\.12, where tools\/pins\/things\.ts keeps it on 3\.11: write the same, /],
    ['services/another/.python-version', '3.11.1\n', /^Python 3\.11\.1, where /],
    ['tools/another.sh', 'pip install uv==0.1.0\n', /^uv 0\.1\.0, where /],
    ['docs/guide/another.md', 'curl -o k3s https://github.com/k3s-io/k3s/releases/download/v1.37.1%2Bk3s1/k3s\n', /^k3s 1\.37\.1\+k3s1, where /],
    ['docs/guide/another.md', 'apt-get install nvidia-container-toolkit-base=1.1.0-1\n', /^NVIDIA's container toolkit 1\.1\.0, where /],
    ['deploy/another.yaml', `image: nvcr.io/nvidia/k8s-device-plugin:v0.1.0@${DIGEST}\n`, /^NVIDIA's device plugin 0\.1\.0, where /],
    ['tools/release/another.yaml', `image: quay.io/keycloak/keycloak:26.1.0@${DIGEST}\n`, /^Keycloak 26\.1\.0, where /],
    ['.github/workflows/nightly.yml', 'jobs:\n  a:\n    runs-on: ubuntu-22.04\n', /^Ubuntu 22\.04, where tools\/pins\/things\.ts keeps it on 24\.04: write the same, /, 3],
    ['.github/workflows/nightly.yml', '\n      - uses: actions/cache/restore@v3\n', /^actions\/cache v3, where /, 2],
    ['.github/workflows/nightly.yml', '      - name: a step\n        uses: "actions/checkout@v3" # by hand\n', /^actions\/checkout v3, where /, 2],
    ['services/masker/ner-runtime/another/pyproject.toml', 'dependencies = [\n    "gliner2[local]==1.0.0",\n]\n', /^the NER's gliner2 1\.0\.0, where /, 2],
    ['services/masker/src/judge/another.ts', `const MODEL = { revision: '${'e'.repeat(40)}' };\n`, /^the judge's weights e{40}, where /],
    ['deploy/another.yaml', `image: ${HUB}redis:8.0.1@${DIGEST}\n`, /^the image redis, which tools\/pins\/things\.ts does not name: add it there$/],
    ['deploy/another.yaml', `image: ${HUB}redis@${DIGEST}\n`, /^the image redis, which tools\/pins\/things\.ts does not name: add it there$/],
    ['tools/another.sh', 'curl -sSfLO https://github.com/invented/thing/archive/refs/tags/v1.tar.gz\n', /^a release of github\.com\/invented\/thing, which /],
    ['tools/another.sh', 'curl -sSfLO https://github.com/invented/uvx/releases/download/v1/a.tgz\n', /^a release of github\.com\/invented\/uvx, which /],
    ['tools/another.sh', 'curl -sSfLO https://github.com/invented/xuv/releases/download/v1/a.tgz\n', /^a release of github\.com\/invented\/xuv, which /],
    ['tools/another.sh', 'REDIS_VERSION=8.0.1\n', /^a version set as REDIS_VERSION, of a thing which tools\/pins\/things\.ts does not name: add it there$/],
    ['tools/another.sh', 'VERSION=8.0.1\n', /^a version set as VERSION, of a thing which /],
    ['tools/another.sh', 'REDIS_VERSION="8.0.1"\n', /^a version set as REDIS_VERSION, of a thing which /],
    ['tools/another.sh', 'REDIS_VERSION=\'v8.0.1\'\n', /^a version set as REDIS_VERSION, of a thing which /],
    ['tools/another.sh', 'REDIS_VERSION=v8.0.1\n', /^a version set as REDIS_VERSION, of a thing which /],
    ['tools/another.sh', 'curl -sSfLO https://github.com/invented/thing/releases/download/v1/a.tgz\n', /^a release of github\.com\/invented\/thing, which /],
];

test('a new file that pins another version is red the day it is written, whatever form it writes it in', () => {
    for (const [path, text, what, line = 1] of NEW) {
        const found = findings(new Map(HELD).set(path, text)).filter((finding) => finding.path === path);
        assert.ok(found.some((finding) => finding.line === line && what.test(finding.what)), `${path}: ${JSON.stringify(text)}: ${JSON.stringify(found)}`);
    }
    // A trial of the version pinned is another version; and one that nothing but its own name follows is read by it, on whatever line.
    for (const trial of ['alpha', 'beta', 'rc', 'pre', 'dev']) {
        const says = `${pinned(PLACES, 'uv')}-${trial}.1`;
        assert.match(findings(new Map(HELD).set('tools/another.sh', `UV_VERSION=${says}\n`)).find((finding) => finding.path === 'tools/another.sh')?.what ?? '', new RegExp(`^uv ${says.replaceAll('.', '\\.')}, where `));
    }
    // A point release of a line that is kept by its number alone is on it.
    assert.deepEqual(findings(new Map(HELD).set('docs/guide/another.md', 'On Debian 12.9, or Ubuntu 24.04.3.\n')), []);
    const uv = pinned(PLACES, 'uv')!;
    assert.deepEqual(findings(new Map(HELD).set('docs/guide/another.md', `The \`uv\` on the \`PATH\`,\nwhich is ${uv} here.\n`)).map((finding) => finding.what),
        [`uv ${uv}, in words this reads no pin in: write the name right before the version${OR_EXCUSED}`]);
    // Two new files that differ from the tree and from each other: each is told what every other place says.
    const [one] = findings(new Map(HELD).set('a.sh', 'NODE_VERSION=24.1.0\n').set('b.sh', 'NODE_VERSION=24.2.0\n'));
    assert.match(one!.what, /^Node\.js 24\.1\.0, where \d+ other places, [^;]+ the first, say 24\.\d+\.\d+; b\.sh:1 says 24\.2\.0: write the same, /);
});

test('a line left for another is red once, though every place says the same: the table is what says which line it is', () => {
    // At a version that another thing is at too: what is told is the place of the one whose line it is not. And at one that holds its line's number further on, or only begins by it.
    for (const other of [pinned(PLACES, 'node')!, '24.26.1', '260.1.1']) {
        const tree = new Map(HELD);
        for (const place of PLACES.filter((of) => of.whole && of.thing === 'keycloak')) {
            const lines = tree.get(place.path)!.split('\n');
            tree.set(place.path, lines.with(place.line - 1, lines[place.line - 1]!.replace(written(place.says), other)).join('\n'));
        }
        assert.equal(pinned(pinsOf(tree).places, 'keycloak'), other, 'the control: every place of Keycloak');
        const { path, line } = PLACES.find((place) => place.thing === 'keycloak' && place.whole)!;
        assert.deepEqual(findings(tree).filter((finding) => finding.what.startsWith('Keycloak ')), [{ path, line, what: `Keycloak ${other}, where tools/pins/things.ts keeps it on 26: move the two together${OR_EXCUSED}` }]);
    }
});

test('what was measured on a version is no pin: a sentence of a program\'s source, and those EXCEPTIONS names, each of them needed', () => {
    const measured = '// Measured: Node 24.1.0 leaves an error there, PostgreSQL 16.3 none.\n';
    assert.deepEqual(findings(new Map(HELD).set('services/core/src/another.ts', `${measured}const node = 0;\nimport 'node:v8';\n`)), []);
    assert.equal(findings(new Map(HELD).set('docs/guide/another.md', measured)).length, 2, 'the control: the same sentence in a guide pins both');
    // Numbers beside a name that are no version of it; a name within another word; a digest and a sha256 of nothing named, and a longer one.
    const numbers = `A node at 10.24.1.7, and a node at 24.1.7.3 or\nof 24.1.7x.\n\nOf 24.1.7 the nodes say nothing, nor does an anode.\n\nPython reads it in 3411.2.1 parts.\n\nBy its digest, @${DIGEST}.\n\n${'cd'.repeat(32)}\n\n${
        PINS.sums.map(({ file }) => `a/${file} ${'cd'.repeat(64)}\n`).join('')}`;
    assert.deepEqual(findings(new Map(HELD).set('docs/guide/another.md', numbers)), []);
    // The packages of a Python project that is none of the masker's runtimes are its lock's to hold.
    const project = (version: string) => `dependencies = [\n    "invented==${version}",\n]\n`;
    assert.deepEqual(findings(new Map(HELD).set('packages/one/pyproject.toml', project('1.0.0')).set('packages/two/pyproject.toml', project('2.0.0'))), []);
    const all = raised(THINGS);
    assert.deepEqual(findings(all), [], 'the control: every thing raised, and the sentences left as they were');
    for (const taken of EXCEPTIONS) {
        const found = findings(all, EXCEPTIONS.filter((e) => e !== taken));
        assert.ok(found.length > 0 && found.every((finding) => finding.path === taken.path), `without the exception for ${taken.path}, "${taken.words}": ${JSON.stringify(found)}`);
    }
});

test('whoever tells of another version, in whatever way, is told that a sentence which pins nothing is named in EXCEPTIONS; and once it is, nothing is red', () => {
    for (const [path, words] of [
        ['docs/guide/another.md', 'On Node.js 24.1.0 it took longer.'], ['docs/guide/another.md', 'On Node.js 22 it took longer.'], ['docs/guide/another.md', 'HAProxy 3.2.1 took longer.'],
        ['docs/guide/another.md', 'The `node` on the `PATH`, which was 24.1.0, took longer.'], ['services/core/src/another.ts', '// Measured with node:24.1.0, it took longer.'],
    ] as const) {
        const tree = new Map(HELD).set(path, `${words}\n`);
        const found = findings(tree);
        assert.deepEqual(found.map((finding) => [finding.path, finding.line, finding.what.endsWith(OR_EXCUSED)]), [[path, 1, true]], `${words}: ${JSON.stringify(found)}`);
        assert.deepEqual(findings(tree, [...EXCEPTIONS, { path, words, why: 'what was measured' }]), [], words);
    }
});

test('an exception that no sentence needs any more is red, where it is written', () => {
    const idle = { path: 'docs/guide/README.md', words: 'an invented sentence', why: 'invented' };
    assert.deepEqual(findings(HELD, [...EXCEPTIONS, idle]).map((finding) => finding.what), ['the exception for docs/guide/README.md, "an invented sentence", which nothing needs any more: take it out']);
    for (const gone of EXCEPTIONS) {
        const [found, ...more] = findings(new Map(HELD).set(gone.path, HELD.get(gone.path)!.replaceAll(gone.words, ''))).filter((finding) => finding.path === 'tools/pins/things.ts');
        assert.deepEqual([found?.what, more.length], [`the exception for ${gone.path}, "${gone.words}", which nothing needs any more: take it out`, 0]);
        const row = HELD.get('tools/pins/things.ts')!.split('\n')[found!.line - 1]!;
        assert.ok(row.includes(gone.words) && row.includes(gone.path), `${gone.words}, of ${gone.path}: its own line`);
    }
});

test('a thing raised in every place is green', () => {
    for (const thing of THINGS) {
        const version = pinned(PLACES, thing.key);
        if (version === null) continue;
        assert.equal(pinned(pinsOf(raised([thing])).places, thing.key), next(version), `the control: ${thing.name} is raised`);
        assert.deepEqual(findings(raised([thing])), [], thing.name);
    }
});
