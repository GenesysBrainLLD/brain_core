// Whether a process's model addresses pass through the rehearsal's counter, asked from inside its container:
// a TLS connection to each address it was given, under the trust it was given, and no request, so that nothing is called and nothing is
// counted. Each is the counter's where the certificate that answers is the first of NODE_EXTRA_CA_CERTS, the counter's own. A line an
// address, which ends in `the counter` for that answer alone; exit 1 where one is not the counter's, or the process was given none.

import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'node:tls';

const given = ['OPENAI_BASE_URL', 'GENESYSBRAIN_RELEASE_BASE_URL'].filter((name) => (process.env[name] ?? '') !== '');

/** The certificate that answers at an address, the trust this process was started with holding for it. */
const answering = (address) => new Promise((resolve, reject) => {
    const { hostname: host, port } = new URL(address);
    const socket = connect({ host, port: Number(port || 443), servername: host, timeout: 10_000 }, () => {
        resolve(socket.getPeerX509Certificate());
        socket.end();
    });
    socket.once('timeout', () => socket.destroy(new Error('no answer within 10 s')));
    socket.once('error', reject);
});

let all = given.includes('OPENAI_BASE_URL');
if (!all) console.log('OPENAI_BASE_URL: not set');
for (const name of given) {
    let answer;
    try {
        const counter = new X509Certificate(readFileSync(process.env.NODE_EXTRA_CA_CERTS ?? ''));
        answer = (await answering(process.env[name])).fingerprint256 === counter.fingerprint256 ? 'the counter' : 'NOT COUNTED, another answers';
    } catch (error) {
        answer = `NOT COUNTED, ${error.code ?? error.message}`;
    }
    all &&= answer === 'the counter';
    console.log(`${name} ${process.env[name]}: ${answer}`);
}
process.exitCode = all ? 0 : 1;
