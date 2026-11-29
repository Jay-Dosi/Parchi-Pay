import { createClient, type Client, type InValue } from '@libsql/client/web';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

interface LocalSqliteStatement {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

interface LocalSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): LocalSqliteStatement;
  close(): void;
}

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

  constructor(private readonly raw: LocalSqliteDatabase) {}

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
    return { changes: Number(info.changes) };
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

  const pragmas = isMemory
    ? 'PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;'
    : 'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;';

  let raw: LocalSqliteDatabase;
  try {
    const { default: BetterSqlite3 } = await import('better-sqlite3');
    raw = new BetterSqlite3(dbPath) as unknown as LocalSqliteDatabase;
  } catch {
    // Fallback to Node's built-in node:sqlite when better-sqlite3 native bindings
    // are not compiled for the active Node ABI (e.g. serverless Node 26).
    const sqliteModule = 'node:sqlite';
    const { DatabaseSync } = (await import(sqliteModule)) as {
      DatabaseSync: new (location: string) => LocalSqliteDatabase;
    };
    raw = new DatabaseSync(dbPath);
  }

  raw.exec(pragmas);
  return new SqliteLocalAdapter(raw);
}
