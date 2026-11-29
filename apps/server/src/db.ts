import type Database from 'better-sqlite3';
import { createClient, type Client, type InValue } from '@libsql/client/web';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface DbExecutor {
  exec(sql: string): Promise<void>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
}

export interface DbAdapter extends DbExecutor {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

class SqliteLocalAdapter implements DbAdapter {
  private txChain: Promise<unknown> = Promise.resolve();

  constructor(private readonly raw: Database.Database) {}

  async exec(sql: string): Promise<void> {
    this.raw.exec(sql);
  }

  async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    return this.raw.prepare(sql).get(...params) as T | undefined;
  }

  async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.raw.prepare(sql).all(...params) as T[];
  }

  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const info = this.raw.prepare(sql).run(...params);
    return { changes: info.changes };
  }

  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const run = this.txChain.then(async () => {
      this.raw.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(this);
        this.raw.exec('COMMIT');
        return res;
      } catch (err) {
        try {
          this.raw.exec('ROLLBACK');
        } catch {
          // ignore rollback errors
        }
        throw err;
      }
    });
    this.txChain = run.catch(() => undefined);
    return run;
  }

  async close(): Promise<void> {
    this.raw.close();
  }
}

class LibsqlRemoteAdapter implements DbAdapter {
  constructor(private readonly client: Client) {}

  async exec(sql: string): Promise<void> {
    await this.client.executeMultiple(sql);
  }

  async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    const rs = await this.client.execute({ sql, args: params as InValue[] });
    return rs.rows[0] as unknown as T | undefined;
  }

  async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const rs = await this.client.execute({ sql, args: params as InValue[] });
    return rs.rows as unknown as T[];
  }

  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const rs = await this.client.execute({ sql, args: params as InValue[] });
    return { changes: rs.rowsAffected };
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const tx = await this.client.transaction('write');
    const execProxy: DbExecutor = {
      exec: async (sql) => {
        for (const stmt of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
          await tx.execute(stmt);
        }
      },
      get: async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
        const rs = await tx.execute({ sql, args: params as InValue[] });
        return rs.rows[0] as unknown as R | undefined;
      },
      all: async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
        const rs = await tx.execute({ sql, args: params as InValue[] });
        return rs.rows as unknown as R[];
      },
      run: async (sql, params = []) => {
        const rs = await tx.execute({ sql, args: params as InValue[] });
        return { changes: rs.rowsAffected };
      },
    };
    try {
      const res = await fn(execProxy);
      await tx.commit();
      return res;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  async close(): Promise<void> {
    this.client.close();
  }
}

export async function openDatabase(
  dataDirOrFile: string,
  remote?: { url?: string; authToken?: string },
): Promise<DbAdapter> {
  if (remote?.url && dataDirOrFile !== ':memory:') {
    const client = createClient({
      url: remote.url,
      ...(remote.authToken ? { authToken: remote.authToken } : {}),
    });
    const adapter = new LibsqlRemoteAdapter(client);
    await adapter.exec('PRAGMA foreign_keys = ON;');
    return adapter;
  }

  const isMemory = dataDirOrFile === ':memory:';
  const dbPath = isMemory
    ? ':memory:'
    : dataDirOrFile.endsWith('.db')
      ? dataDirOrFile
      : join(dataDirOrFile, 'parchi.db');

  if (!isMemory) {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const { default: BetterSqlite3 } = await import('better-sqlite3');
  const raw = new BetterSqlite3(dbPath);
  if (!isMemory) {
    raw.pragma('journal_mode = WAL');
  }
  raw.pragma('synchronous = NORMAL');
  raw.pragma('foreign_keys = ON');
  return new SqliteLocalAdapter(raw);
}
