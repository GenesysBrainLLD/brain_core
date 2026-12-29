// GitHub's API of issues, as far as the weekly workflow asks it, on 127.0.0.1: the issues of one repository, each with who wrote it, and what
// was written, in order. A lesson has it refuse, or answer nothing, from one writing on.

import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Held {
    readonly number: number;
    readonly user: { readonly login: string; readonly type: 'Bot' | 'User' };
    title: string;
    body: string;
    state: 'open' | 'closed';
    state_reason: string | null;
    readonly comments: string[];
    readonly pull_request?: object;
}

export interface GitHub {
    readonly url: string;
    readonly issues: Held[];
    /** What was written since it was last looked at: `POST issues`, `PATCH issues/3 body state`, `POST issues/3/comments`. */
    readonly written: () => string[];
    /** An issue that `login` writes by hand. */
    readonly put: (login: string, issue: { readonly title: string; readonly body: string; readonly pull?: true }) => Held;
    /** From now on, what `which` names is refused with `status`, or has its connection closed; null to answer all again. */
    readonly refuse: (which: RegExp | null, status?: number) => void;
    readonly close: () => Promise<void>;
}

export const REPOSITORY = 'an-owner/a-repository';
export const TOKEN = 'a-token-of-a-test';

const bodyOf = async (request: IncomingMessage): Promise<string> => {
    let text = '';
    for await (const chunk of request.setEncoding('utf8')) text += chunk as string;
    return text;
};

export async function gitHub(): Promise<GitHub> {
    const issues: Held[] = [];
    let written: string[] = [];
    let refused: { which: RegExp; status: number | undefined } | null = null;
    const put = (login: string, { title, body, pull }: { readonly title: string; readonly body: string; readonly pull?: true }): Held => {
        const issue: Held = { number: issues.length + 1, user: { login, type: login.endsWith('[bot]') ? 'Bot' : 'User' }, title, body, state: 'open', state_reason: null, comments: [], ...(pull ? { pull_request: {} } : {}) };
        issues.push(issue);
        return issue;
    };
    const server = createServer(async (request, response) => {
        const text = await bodyOf(request);
        const { pathname, searchParams } = new URL(request.url!, 'http://127.0.0.1');
        const answer = (status: number, value: unknown): void => { response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value)); };
        const [, repository, number, comments] = /^\/repos\/([^/]+\/[^/]+)\/issues(?:\/(\d+)(\/comments)?)?$/.exec(pathname) ?? [];
        const what = `${request.method} issues${number === undefined ? '' : `/${number}`}${comments ?? ''}`;
        if (refused !== null && refused.which.test(what)) {
            if (refused.status === undefined) return void request.socket.destroy();
            return answer(refused.status, { message: 'refused' });
        }
        if (repository !== REPOSITORY) return answer(404, { message: 'Not Found' });
        if (request.headers.authorization !== `Bearer ${TOKEN}`) return answer(401, { message: 'Bad credentials' });
        if (request.headers['user-agent'] !== 'version-check') return answer(403, { message: 'Request forbidden by administrative rules: a name of who asks is wanted, and one that says nothing of them' });
        if (request.method === 'GET' && number === undefined) {
            const [size, page] = [Number(searchParams.get('per_page') ?? 30), Number(searchParams.get('page') ?? 1)];
            const sorted = [...issues].sort((a, b) => (searchParams.get('direction') === 'asc' ? a.number - b.number : b.number - a.number));
            return answer(200, sorted.filter((issue) => searchParams.get('state') === 'all' || issue.state === 'open').slice((page - 1) * size, page * size));
        }
        const change = JSON.parse(text) as Partial<Pick<Held, 'title' | 'body' | 'state' | 'state_reason'>>;
        written.push(request.method === 'PATCH' ? `${what} ${Object.keys(change).join(' ')}` : what);
        if (request.method === 'POST' && number === undefined) return answer(201, put('github-actions[bot]', { title: change.title!, body: change.body! }));
        const issue = issues.find((of) => of.number === Number(number));
        if (issue === undefined) return answer(404, { message: 'Not Found' });
        if (comments !== undefined) issue.comments.push(change.body!);
        else Object.assign(issue, change);
        return answer(comments === undefined ? 200 : 201, issue);
    });
    await new Promise<void>((ready) => { server.listen(0, '127.0.0.1', ready); });
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, issues, put,
        written: () => { const was = written; written = []; return was; },
        refuse: (which, status) => { refused = which === null ? null : { which, status }; },
        close: () => new Promise((closed) => { server.close(() => closed()); server.closeAllConnections(); }),
    };
}
