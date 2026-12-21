// TEST MATERIAL ONLY. A computation's result as text, for a lesson to read what openComputationResult opened: a number with its unit, a yes
// or a no, the rows a result selects by their labels in its order -- a choice's by the labels of the branch it names --, each with how many
// of its operands or rows were unread of all; a choice of every kind after the branch it names.

import type { ComputationResult, ComputedBranch } from '../../codec/result.ts';

/** A listing's labels, by place; or, for a choice between two listings, each branch's. */
export type Labels = readonly string[] | Readonly<Record<ComputedBranch, readonly string[]>>;

export function renderResult(result: ComputationResult, labels: Labels = []): string {
    const counts = `unread ${result.unread} of ${result.all}`;
    const branch = result.branch === undefined ? '' : `${result.branch}: `;
    switch (result.kind) {
        case 'number': return `${branch}${result.defined ? `${result.value}${result.unit === '' ? '' : ` ${result.unit}`}` : 'undefined'} (${counts})`;
        case 'boolean': return `${branch}${result.state} (${counts})`;
        case 'rows': {
            const listing = Array.isArray(labels) ? labels : result.branch === undefined ? [] : (labels as Readonly<Record<ComputedBranch, readonly string[]>>)[result.branch];
            const chosen = result.rows.map((row, at) => ({ row, at })).filter(({ row }) => row.selected).sort((a, b) => a.row.rank - b.row.rank);
            return `${branch}[${chosen.map(({ at }) => listing[at] ?? `#${at}`).join(', ')}] (${counts})`;
        }
    }
}
