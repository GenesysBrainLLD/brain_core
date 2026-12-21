// The text BM25 reads, and where it lives. A masked text is read with each Tier 1 or 2 tag as one word -- its type in lower case and
// its id, `person3f1a9c2e7b4d6a05`, which the english configuration keeps whole and never stems --, each Tier 3 tag as its type alone,
// and every other tag and [REDACTED] as a space. The writers store it in a column (core.passage_lexicon), never an index on an
// expression, whose function could change under an index that would go on answering with the words of before; a question is read the
// same way, so that its tag is the passage's word. Each Space keeps its own index, a partition named by the Space's key (spaceKeyOf),
// beside its passages' vectors there; its records' vectors are in a partition of core.record_vectors named by the same key.

import { createHash } from 'node:crypto';
import { REDACTED, parseTags, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';

/** A clear stretch as the lexicon reads it: [REDACTED] a space, its literals unescaped. */
function clearWords(stretch: string): string {
    return unescapeLiterals(stretch.split(REDACTED).join(' '));
}

/** A masked text as BM25 reads it: each tag one word or none, the clear stretches as written. */
export function lexicalText(masked: string): string {
    let out = '';
    let at = 0;
    for (const tag of parseTags(masked)) {
        out += clearWords(masked.slice(at, tag.start));
        out += tag.kind === 'tier12' ? ` ${tag.type.toLowerCase()}${tag.id} ` : tag.kind === 'tier3' ? ` ${tag.type.toLowerCase()} ` : ' ';
        at = tag.end;
    }
    return out + clearWords(masked.slice(at));
}

/** The identities a masked text names, each its Tier 1 or 2 tag's id once, in the order first written: what an expansion reads the classes of. */
export function identitiesOf(masked: string): string[] {
    return [...new Set(parseTags(masked).flatMap((tag) => (tag.kind === 'tier12' ? [tag.id] : [])))];
}

/** A Space's key: the MD5, in hex, of its project's id, a slash and its id; a Space's id holds no slash (clusters_cluster_id_format). */
export function spaceKeyOf(projectId: string, clusterId: string): string {
    return createHash('md5').update(`${projectId}/${clusterId}`, 'utf8').digest('hex');
}

const SPACE_KEY = /^[0-9a-f]{32}$/;

/** The Space's partition of core.passage_lexicon and its BM25 index, as core.space_lexicon_made names them. */
export function lexiconOfSpace(spaceKey: string): { readonly partition: string; readonly index: string } {
    if (!SPACE_KEY.test(spaceKey)) throw new RangeError('a Space key is 32 lowercase hex');
    return { partition: `passage_lexicon_${spaceKey}`, index: `passage_lexicon_${spaceKey}_bm25` };
}

/** The Space's partition of core.record_vectors, as core.space_lexicon_made names it. */
export function recordVectorsOfSpace(spaceKey: string): { readonly partition: string } {
    if (!SPACE_KEY.test(spaceKey)) throw new RangeError('a Space key is 32 lowercase hex');
    return { partition: `record_vectors_${spaceKey}` };
}
