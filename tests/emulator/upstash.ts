import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A tiny stand-in for the Upstash Redis REST API: real HTTP, real command format. */
export async function startUpstash(token: string): Promise<{ url: string; commands: string[][]; close: () => Promise<void>; fail: (on: boolean) => void }> {
  const lists = new Map<string, string[]>();
  const hashes = new Map<string, Map<string, string>>();
  const keys = new Map<string, string>();
  const commands: string[][] = [];
  let failing = false;

  const run = (command: string[]): unknown => {
    commands.push(command);
    const [name, key = '', ...args] = command;
    switch (name) {
      case 'RPUSH': {
        const list = lists.get(key) ?? [];
        list.push(...args);
        lists.set(key, list);
        return list.length;
      }
      case 'LRANGE': {
        const list = lists.get(key) ?? [];
        const from = Number(args[0]);
        return list.slice(from < 0 ? Math.max(0, list.length + from) : from, Number(args[1]) === -1 ? undefined : Number(args[1]) + 1);
      }
      case 'HINCRBYFLOAT': {
        const hash = hashes.get(key) ?? new Map<string, string>();
        hash.set(args[0]!, String(Number(hash.get(args[0]!) ?? 0) + Number(args[1])));
        hashes.set(key, hash);
        return hash.get(args[0]!);
      }
      case 'HGETALL':
        return [...(hashes.get(key) ?? new Map<string, string>())].flat();
      case 'EXPIRE':
        return 1;
      case 'SET':
        keys.set(key, args[0]!);
        return 'OK';
      case 'EXISTS':
        return keys.has(key) ? 1 : 0;
      default:
        throw new Error(`unsupported command ${name}`);
    }
  };

  const server: Server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const reply = (status: number, value: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(value));
      };
      if (failing) return reply(500, { error: 'ERR unavailable' });
      if (request.headers.authorization !== `Bearer ${token}`) return reply(401, { error: 'Unauthorized' });
      const parsed = JSON.parse(body) as unknown;
      if (request.url === '/pipeline') return reply(200, (parsed as string[][]).map((command) => ({ result: run(command) })));
      return reply(200, { result: run(parsed as string[]) });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    commands,
    fail: (on) => {
      failing = on;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
