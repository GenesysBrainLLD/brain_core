// The text BM25 reads (lexical.ts): each tag one word or none, the clear text as written, and a Space's key and the names of its partitions
// of core.passage_lexicon and core.record_vectors, which no module but the search's and its tool's reads by: the index of the code sees no
// read of a table named at run time. Invented text throughout. The key's agreement with the one the database computes is spaceLexicons.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TIER12_TYPES } from '../../../../packages/gbtag/src/index.ts';
import { lexicalText, lexiconOfSpace, recordVectorsOfSpace, spaceKeyOf } from './lexical.ts';

const ID = '3f1a9c2e7b4d6a05';
const NS = 'a1b2c3d4e5f60718';

test('@lesson a Tier 1 or 2 tag is one word of its type and id, which the english parser keeps whole; a Tier 3 tag its type alone', () => {
    assert.equal(lexicalText(`[PERSON_${ID}] signed for [ORGANIZATION_${'0'.repeat(16)}].`),
        ` person${ID}  signed for  organization${'0'.repeat(16)} .`);
    assert.equal(lexicalText(`paid [AMOUNT_${NS}_12] on [DOB_${NS}_1] at [ADDRESS_${NS}_3]`), 'paid  amount  on  dob  at  address ');
    // Every type a tag of either tier has, each one word: the parser would split a word at an underscore.
    for (const type of TIER12_TYPES) {
        assert.match(lexicalText(`[${type}_${ID}]`), new RegExp(`^ ${type.toLowerCase()}${ID} $`));
    }
});

test('@lesson a card, a pending person and [REDACTED] are no word; a stretch in clear is read as written, its literals unescaped', () => {
    assert.equal(lexicalText('a card [CARD_*1234], someone [PERSON_PENDING_7] and [REDACTED] here'), 'a card  , someone   and   here');
    assert.equal(lexicalText('The Quokka Survey of 2019, page 4'), 'The Quokka Survey of 2019, page 4');
    assert.equal(lexicalText(''), '');
});

test('@lesson a Space\'s key is the MD5 of its project, a slash and its id, and names its partition and index; another key is refused', () => {
    const key = spaceKeyOf('prj-quokka', 'space-1');
    assert.equal(key, createHash('md5').update('prj-quokka/space-1').digest('hex'));
    assert.notEqual(spaceKeyOf('prj-quokka', 'space-1'), spaceKeyOf('prj-quokka', 'space-2'));
    assert.notEqual(spaceKeyOf('prj-a', 'default'), spaceKeyOf('prj-b', 'default'), 'one Space id in two projects: two keys');
    assert.deepEqual(lexiconOfSpace(key), { partition: `passage_lexicon_${key}`, index: `passage_lexicon_${key}_bm25` });
    assert.deepEqual(recordVectorsOfSpace(key), { partition: `record_vectors_${key}` });
    for (const bad of ['', key.toUpperCase(), `${key}0`, 'x'.repeat(32), `${key.slice(0, 31)}"`]) {
        assert.throws(() => lexiconOfSpace(bad), RangeError);
        assert.throws(() => recordVectorsOfSpace(bad), RangeError);
    }
});

const REPO = join(import.meta.dirname, '..', '..', '..', '..');

/** Every module that ships under the three roots: a TypeScript file, no suite, no node_modules. */
function shipped(dir: string): string[] {
    return readdirSync(join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : shipped(path);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
}

test('@lesson a Space\'s partition is named by lexical.ts alone, and read by the search alone: no other module that ships calls lexiconOfSpace or builds a partition\'s name from a key', () => {
    const modules = ['services', 'packages', 'apps'].flatMap(shipped);
    const naming = modules.filter((m) => readFileSync(join(REPO, m), 'utf8').includes('lexiconOfSpace'));
    // The search reads the partitions; the erasure's rebuild and cleaning name an index to rebuild and a partition to vacuum, and read no row.
    assert.deepEqual(naming.sort(), ['services/core/src/repositories/passageSearch.ts', 'services/core/src/repositories/spaceLexicons.ts', 'services/core/src/search/lexical.ts']);
    // A partition's name built from a key: the prefix before a template's hole, or as a string of its own to join.
    const building = /passage_lexicon_\$\{|['"`]passage_lexicon_['"`]/;
    assert.deepEqual(modules.filter((m) => building.test(readFileSync(join(REPO, m), 'utf8'))), ['services/core/src/search/lexical.ts']);
});

test('@lesson a Space\'s partition of the records\' vectors is named by lexical.ts alone, and read by the nearest records\' search alone', () => {
    const modules = ['services', 'packages', 'apps'].flatMap(shipped);
    const naming = modules.filter((m) => readFileSync(join(REPO, m), 'utf8').includes('recordVectorsOfSpace'));
    // The tool's search reads the partitions; the erasure's cleaning names one to vacuum, and reads no row.
    assert.deepEqual(naming.sort(), ['services/core/src/repositories/spaceLexicons.ts', 'services/core/src/repositories/storeReads.ts', 'services/core/src/search/lexical.ts']);
    const building = /record_vectors_\$\{|['"`]record_vectors_['"`]/;
    assert.deepEqual(modules.filter((m) => building.test(readFileSync(join(REPO, m), 'utf8'))), ['services/core/src/search/lexical.ts']);
});
