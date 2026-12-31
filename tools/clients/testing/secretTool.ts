// A Secret Service for the clients' suites: libsecret's `secret-tool`, as the CLI runs it on Linux, by a shell script of the suite's first on
// the PATH, its items in a folder of the suite's -- `store --label=<label> <attribute> <value> ...`, the secret on its stdin, `lookup` and
// `clear` by some of an item's attributes or all of them. As the tool does: a lookup prints the first item that matches, and ends with 1 and
// nothing said where none does; a clear removes every item that matches and ends with 0, whether or not one did; a tool that cannot reach the
// service ends with 1 and says why on its stderr. The CLI is told it runs on Linux, by a preload, so that a suite proves that way on macOS too.
// TEST MATERIAL ONLY: what it keeps is a suite's, in a file of the suite's folder at 0600.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

/** An item the stand-in keeps: its attributes as the CLI gave them, and its secret, decoded where it is an item of the CLI's form. */
export type SecretItem = { readonly service: string; readonly account: string; readonly secret: string; readonly held: Readonly<Record<string, unknown>> | null };

export type SecretTool = {
    /** The environment a run of the CLI has it in. */
    readonly env: Readonly<Record<string, string>>;
    readonly items: () => SecretItem[];
    /** Every run of the tool since it was made, or since `forget`: its verb and its attributes, never a secret, which the CLI gives none of its arguments. */
    readonly calls: () => string[];
    readonly forget: () => void;
    readonly put: (service: string, account: string, secret: string) => void;
    /** Every item taken away. */
    readonly empty: () => void;
    /**
     * How the tool answers from here on: as it does, as one the service's bus does not reach, never, once the same was asked twice, as done with
     * nothing done, or as it does but with a failure's status; of `service` alone, where one is given. A run that never answers ends with nothing
     * done once the suite has the tool answer otherwise, or is over: its CLI may have been killed.
     */
    readonly answers: (how: 'as it does' | 'no bus' | 'never' | 'in pairs' | 'done, for nothing' | 'failed, though done', verbs?: readonly ('store' | 'lookup' | 'clear')[], service?: string) => void;
};

const SCRIPT = (dir: string) => `#!/bin/sh
dir='${dir}'
verb=$1; shift
case "$1" in --label=*) shift;; esac
printf '%s %s\\n' "$verb" "$*" >> "$dir/calls"
if [ -f "$dir/how-$verb" ] && { [ ! -f "$dir/of" ] || [ "$2" = "$(cat "$dir/of")" ]; }; then
  case "$(cat "$dir/how-$verb")" in
    never) while [ -f "$dir/how-$verb" ]; do sleep 0.05; done; exit 1;;
    'in pairs') until [ "$(grep -cxF -- "$verb $*" "$dir/calls")" -ge 2 ]; do sleep 0.05; done;;
    'done, for nothing') cat > /dev/null; exit 0;;
    'failed, though done') trap 'exit 1' EXIT;;
    *) cat > /dev/null; echo 'secret-tool: Cannot autolaunch D-Bus without X11 $DISPLAY' >&2; exit 1;;
  esac
fi
name=$(printf '%s ' "$@" | tr -c 'A-Za-z0-9' '_')
matches() {
  item=$1; shift
  [ -f "$item/attributes" ] || return 1
  while [ $# -gt 0 ]; do grep -qxF -- "$1 $2" "$item/attributes" || return 1; shift 2; done
}
case "$verb" in
  store)
    umask 077; mkdir -p "$dir/items/$name"; cat > "$dir/items/$name/secret"
    while [ $# -gt 0 ]; do printf '%s %s\\n' "$1" "$2"; shift 2; done > "$dir/items/$name/written"
    mv "$dir/items/$name/written" "$dir/items/$name/attributes";;
  lookup)
    for item in "$dir"/items/*; do if matches "$item" "$@"; then cat "$item/secret"; exit 0; fi; done
    exit 1;;
  clear)
    for item in "$dir"/items/*; do if matches "$item" "$@"; then rm -f "$item/attributes" "$item/secret"; rmdir "$item"; fi; done;;
esac
`;

/** The preload that has the CLI, a process of its own, read its platform as Linux's. */
const ON_LINUX = `--import=data:text/javascript,${encodeURIComponent("Object.defineProperty(process, 'platform', { value: 'linux' });")}`;

const decoded = (secret: string): Readonly<Record<string, unknown>> | null => {
    try {
        return JSON.parse(Buffer.from(secret, 'base64url').toString('utf8')) as Readonly<Record<string, unknown>>;
    } catch {
        return null;
    }
};

export function secretTool(t: Pick<TestContext, 'after'>): SecretTool {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-secret-tool-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const [bin, items, calls] = [join(dir, 'bin'), join(dir, 'items'), join(dir, 'calls')];
    mkdirSync(bin);
    mkdirSync(items);
    writeFileSync(join(bin, 'secret-tool'), SCRIPT(dir), { mode: 0o755 });
    const attribute = (text: string, name: string) => text.split('\n').find((line) => line.startsWith(`${name} `))?.slice(name.length + 1) ?? '';
    return {
        env: { PATH: `${bin}:${process.env.PATH ?? '/usr/bin:/bin'}`, NODE_OPTIONS: [process.env.NODE_OPTIONS, ON_LINUX].filter(Boolean).join(' ') },
        items: () => readdirSync(items).filter((name) => existsSync(join(items, name, 'attributes'))).map((name) => {
            const [attributes, secret] = [readFileSync(join(items, name, 'attributes'), 'utf8'), readFileSync(join(items, name, 'secret'), 'utf8')];
            return { service: attribute(attributes, 'service'), account: attribute(attributes, 'account'), secret, held: decoded(secret) };
        }),
        calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter((line) => line !== '') : []),
        forget: () => rmSync(calls, { force: true }),
        put: (service, account, secret) => {
            const item = join(items, `put_${Buffer.from(`${service} ${account}`).toString('hex')}`);
            mkdirSync(item, { recursive: true });
            writeFileSync(join(item, 'secret'), secret, { mode: 0o600 });
            writeFileSync(join(item, 'attributes'), `service ${service}\naccount ${account}\n`);
        },
        empty: () => { for (const name of readdirSync(items)) rmSync(join(items, name), { recursive: true, force: true }); },
        answers: (how, verbs = ['store', 'lookup', 'clear'], service) => {
            for (const file of ['how-store', 'how-lookup', 'how-clear', 'of']) rmSync(join(dir, file), { force: true });
            if (service !== undefined) writeFileSync(join(dir, 'of'), service);
            if (how !== 'as it does') for (const verb of verbs) writeFileSync(join(dir, `how-${verb}`), how);
        },
    };
}
