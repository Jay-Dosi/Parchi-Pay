import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function openDatabase(dataDirOrFile: string): Database.Database {
  const isMemory = dataDirOrFile === ':memory:';
  const dbPath = isMemory ? ':memory:' : dataDirOrFile.endsWith('.db') ? dataDirOrFile : join(dataDirOrFile, 'parchi.db');

  if (!isMemory) {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  if (!isMemory) {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  return db;
}
