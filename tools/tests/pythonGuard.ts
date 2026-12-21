// The tests' guard in Python (tools/tests/confinement.py), by its path: every Python process the runner or the CI starts runs its
// script through it. A module of no import, so that a suite of any service may name it, the masker's among them, whose closure
// loads no module by name (.dependency-cruiser.cjs, masker-loads-no-module-by-name).

/** The Python twin of the Node confinement (tools/tests/confinement.ts), repo-relative. */
export const PYTHON_GUARD = 'tools/tests/confinement.py';

/**
 * The suites the gates' command runs (tools/python-suites), in its order, and the line that runs each: what the workflow's lessons hold
 * it to. Read off the command's text, its `for suite in` list to its `; do`.
 */
export function suitesOf(command: string): { readonly suites: readonly string[]; readonly run: string } {
    const list = /\nfor suite in ([^;]*); do\n/.exec(command)?.[1] ?? '';
    const run = /\n {2}if (.*); then\n/.exec(command)?.[1] ?? '';
    return { suites: list.replace(/\\\n/g, ' ').split(/\s+/).filter(Boolean), run };
}
