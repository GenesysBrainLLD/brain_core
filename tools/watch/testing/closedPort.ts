// A port of the loopback that nothing answers, for the watch's lessons of a part that does not: held while the lesson runs by the
// connection its listener accepted, the listener then closed, so that a part asked at it is refused. Linux gives a port so held to no
// socket that asks for any port, and to no connection, so that no other process takes it by chance; only a bind of that very number with
// SO_REUSEADDR could. macOS lets a bind with SO_REUSEADDR, Node's own, take it.

import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import type { TestContext } from 'node:test';

/** The port, the connection that holds it ended after the lesson. */
export async function closedPort(t: TestContext): Promise<number> {
    const server = createServer();
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as AddressInfo;
    const client = connect(port, '127.0.0.1');
    // Its listener closed once it has taken the connection: a connection still waiting for it would be reset, and the port let go.
    const end = await new Promise<Socket>((resolve, reject) => { server.once('connection', resolve); client.once('error', reject); });
    server.close();
    for (const socket of [client, end]) socket.on('error', () => {});
    t.after(() => { client.destroy(); end.destroy(); });
    return port;
}
