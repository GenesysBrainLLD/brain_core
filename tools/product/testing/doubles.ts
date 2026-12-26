// TEST MATERIAL ONLY. The suites' doubles of what is not ours, as ./tools/up runs them beside the product where the environment names none
// of it: THE IDENTITY PROVIDER (services/core/src/session/testing/identityProvider.ts) behind TLS on localhost, where the core's port asks
// it, with its front for a person's browser and for `gb` on the loopback (tools/clients/testing/provider.ts); and THE MODELS' ADDRESS,
// OpenAI's double (packages/model-client/src/testing/openaiDouble.ts), whose answers are the suites' (modelAnswers.ts): each text's own
// vector, a stage's brief, types and record, and, asked to answer a question, the row nearest to it, after words that say no model wrote
// it; each purpose a model of its own, a call answered on its purpose's alone; at the same address and on the same key, THE RELEASE'S
// DESTINATION, which answers its model alone. A process of its own, run by path, that the product reaches at its addresses alone:
// `doubles.ts <order>`, a JSON of the ones to run, their ports and the folder of their material. Its first line says what the core's
// environment is to hold, and the release's, the masker's; it ends at SIGTERM, or at its stdin's end, its sign of life, which the core and
// the masker hold: its last line says so.

import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import { join } from 'node:path';
import { CHAT_PURPOSES, MODEL_SETTINGS, RELEASE_SETTINGS } from '../../../packages/model-client/src/index.ts';
import { TEST_EMBEDDING_MODEL } from '../../../packages/model-client/src/testing/models.ts';
import { openaiDouble } from '../../../packages/model-client/src/testing/openaiDouble.ts';
import { CORE_SETTINGS, IDENTITY_SETTINGS } from '../../../services/core/src/process/names.ts';
import {
    AUDIENCE, AUTHORIZATION_URI, END_SESSIONS_URI_TEMPLATE, INTROSPECTION_URI, ISSUER, JWKS_URI, TOKEN_URI, USER_STATE_URI_TEMPLATE, identityProvider,
} from '../../../services/core/src/session/testing/identityProvider.ts';
import { CLI_CLIENT_ID, providerFront } from '../../clients/testing/provider.ts';
import type { DoublesUp, Order } from '../up.ts';
import { MODELS, RELEASE, answersOf } from './modelAnswers.ts';

/** The identity provider on TLS, each address of the double's at localhost, the person's browser sent on to the front. */
async function identity(order: NonNullable<Order['identity']>, material: string): Promise<Pick<DoublesUp, 'environment' | 'profile'>> {
    const person = JSON.parse(readFileSync(join(material, 'provider', 'person.json'), 'utf8')) as { readonly subject: string; readonly password: string };
    const provider = await identityProvider();
    const front = await providerFront(provider, person, { port: order.frontPort });
    const place = (name: string) => readFileSync(join(material, 'localhost', name));
    const server: Server = createServer({ key: place('provider.key'), cert: place('provider.pem') }, (request, response) => {
        const { pathname, search } = new URL(request.url ?? '/', ISSUER);
        if (`${ISSUER}${pathname}` === AUTHORIZATION_URI) {
            response.writeHead(302, { location: `${front.url}/authorize${search}` });
            response.end();
            return;
        }
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            const init = { method: request.method ?? 'GET', headers: request.headers as Record<string, string>, ...(chunks.length === 0 ? {} : { body: Buffer.concat(chunks).toString('utf8') }) };
            provider.answered(`${ISSUER}${pathname}${search}`, init).then(async (answer) => {
                response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/json' });
                response.end(Buffer.from(await answer.arrayBuffer()));
            }, () => {
                response.writeHead(404);
                response.end();
            });
        });
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(order.port, '127.0.0.1', resolve);
    });
    const at = (uri: string) => uri.replace(ISSUER, `https://localhost:${order.port}`);
    return {
        environment: {
            [IDENTITY_SETTINGS.issuer]: ISSUER, [IDENTITY_SETTINGS.audience]: AUDIENCE, [IDENTITY_SETTINGS.clientId]: AUDIENCE, [IDENTITY_SETTINGS.algorithms]: 'ES256',
            [IDENTITY_SETTINGS.jwksUri]: at(JWKS_URI), [IDENTITY_SETTINGS.introspectionUri]: at(INTROSPECTION_URI), [IDENTITY_SETTINGS.tokenUri]: at(TOKEN_URI),
            [IDENTITY_SETTINGS.endSessionsUriTemplate]: at(END_SESSIONS_URI_TEMPLATE), [CORE_SETTINGS.identityAuthorizationUri]: at(AUTHORIZATION_URI),
            [CORE_SETTINGS.identityUserStateUriTemplate]: at(USER_STATE_URI_TEMPLATE), [CORE_SETTINGS.identityClientSecretFile]: join(material, 'core', 'identity-client-secret'),
            NODE_EXTRA_CA_CERTS: join(material, 'localhost', 'ca.pem'),
        },
        profile: { issuer: front.url, clientId: CLI_CLIENT_ID },
    };
}

/** OpenAI's double, for the core's models, the completion's and the release's destination, one account: one address, one key, the folder's file. */
async function models(material: string): Promise<Pick<DoublesUp, 'environment' | 'release'>> {
    const keyFile = join(material, 'core', 'models-key');
    const authorization = `Bearer ${readFileSync(keyFile, 'utf8').trim()}`;
    const double = await openaiDouble(answersOf(authorization));
    const named = Object.fromEntries(CHAT_PURPOSES.map((purpose) => [MODEL_SETTINGS[purpose], MODELS[purpose]]));
    return {
        environment: { ...named, [MODEL_SETTINGS.embeddingModel]: TEST_EMBEDDING_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [CORE_SETTINGS.modelKeyFile]: keyFile },
        release: {
            settings: {
                [RELEASE_SETTINGS.destination]: RELEASE.destination, [RELEASE_SETTINGS.baseUrl]: double.url, [RELEASE_SETTINGS.model]: RELEASE.model,
                [RELEASE_SETTINGS.cache]: 'none_declared', [RELEASE_SETTINGS.retentionDays]: '0',
            },
            keyFile,
        },
    };
}

const order = JSON.parse(process.argv[2] ?? '{}') as Order;
const identityUp = order.identity === null ? null : await identity(order.identity, order.material);
const modelsUp = order.models ? await models(order.material) : null;
const up: DoublesUp = { environment: { ...identityUp?.environment, ...modelsUp?.environment }, release: modelsUp?.release ?? null, profile: identityUp?.profile ?? null };
// Nothing is left to answer at its end: what asked it ended before.
const stopped = () => { process.stdout.write('{"message":"doubles_stopped"}\n', () => process.exit(0)); };
process.on('SIGTERM', stopped);
process.stdin.on('end', stopped).resume();
process.stdout.write(`${JSON.stringify(up)}\n`);
