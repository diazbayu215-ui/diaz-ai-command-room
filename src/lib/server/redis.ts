import 'server-only';

/** Minimal client for the Upstash-compatible Redis REST API. */
export class RedisRest {
  constructor(private readonly connection: { url: string; token: string }) {}

  private async send(path: string, body: unknown): Promise<unknown> {
    const response = await fetch(`${this.connection.url}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.connection.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`Redis REST API answered ${response.status}`);
    return response.json();
  }

  async command<T>(...command: string[]): Promise<T> {
    const { result } = (await this.send('', command)) as { result: T };
    return result;
  }

  async pipeline(commands: string[][]): Promise<void> {
    const results = (await this.send('/pipeline', commands)) as { error?: string }[];
    if (results.some((result) => result.error)) throw new Error('Redis rejected a command');
  }
}
