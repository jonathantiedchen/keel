// Banks may only send people back to an https:// address, so Keel answers http and https on the same port.
import { exec } from 'node:child_process';
import { createServer as createHttp, type RequestListener } from 'node:http';
import { createServer as createHttps, type Server as HttpsServer } from 'node:https';
import { createServer as createNet, type Server } from 'node:net';
import { promisify } from 'node:util';

/** A certificate for this computer only. Kept in memory: nothing on disk could be used to pose as Keel later. */
async function certificate(): Promise<{ key: string; cert: string }> {
  // Through a pipe: Linux cannot open /dev/stdout on the socket Node gives a child process.
  const { stdout } = await promisify(exec)(`openssl req -x509 -newkey rsa:2048 -nodes -days 397 -subj '/CN=Keel on this computer' \
    -addext 'subjectAltName=IP:127.0.0.1,DNS:localhost' -addext 'extendedKeyUsage=serverAuth' -keyout /dev/stdout -out /dev/stdout | cat`, { timeout: 15_000 });
  const part = (name: string) => new RegExp(`-----BEGIN ${name}-----[^]+?-----END ${name}-----`).exec(stdout)?.[0];
  const key = part('PRIVATE KEY'), cert = part('CERTIFICATE');
  if (!key || !cert) throw new Error('openssl gave no certificate');
  return { key, cert };
}

/** One server for http and https: the first byte of a connection tells them apart. */
export function createBoth(handler: RequestListener, makeCertificate = certificate): Server {
  const http = createHttp(handler);
  let https: Promise<HttpsServer> | undefined; // made on the first https connection
  return createNet((socket) => {
    socket.on('error', () => socket.destroy());
    socket.once('readable', async () => {
      const first = socket.read() as Buffer | null;
      if (!first) return; // closed without a word
      try {
        const tls = first[0] === 0x16; // a TLS handshake
        const server = tls ? await (https ??= makeCertificate().then((c) => createHttps(c, handler))) : http;
        socket.unshift(first);
        server.emit('connection', socket);
      } catch (e) {
        https = undefined; // try again next time
        console.error('Keel could not answer over https:', (e as Error).message);
        socket.destroy();
      }
    });
  });
}
