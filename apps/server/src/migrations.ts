import type { DbAdapter } from './db.js';

export async function runMigrations(db: DbAdapter): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS farmers (
      id TEXT PRIMARY KEY,
      name_hi TEXT,
      name_en TEXT,
      aliases TEXT NOT NULL DEFAULT '[]',
      village TEXT,
      phone TEXT,
      upi_vpa TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rate_cards (
      id TEXT PRIMARY KEY,
      effective_from TEXT NOT NULL,
      json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS slip_counters (
      mandi_date TEXT PRIMARY KEY,
      last INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settlements (
      id TEXT PRIMARY KEY,
      slip_no TEXT UNIQUE NOT NULL,
      mandi_date TEXT NOT NULL,
      farmer_id TEXT NOT NULL REFERENCES farmers(id),
      commodity TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('confirmed','void')),
      grams INTEGER NOT NULL,
      bhav INTEGER NOT NULL,
      gross INTEGER NOT NULL,
      payable INTEGER NOT NULL,
      json TEXT NOT NULL,
      verify_code TEXT NOT NULL,
      supersedes TEXT,
      superseded_by TEXT,
      void_reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payout_chunks (
      id TEXT PRIMARY KEY,
      settlement_id TEXT NOT NULL REFERENCES settlements(id),
      seq INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      channel TEXT NOT NULL CHECK (channel IN ('upi','bank','cash')),
      status TEXT NOT NULL CHECK (status IN ('pending','paid')),
      paid_at TEXT,
      utr TEXT,
      upi_link TEXT
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      mandi_date TEXT NOT NULL,
      settlement_id TEXT,
      book TEXT NOT NULL CHECK (book IN ('farmer','day')),
      account TEXT NOT NULL,
      dr INTEGER NOT NULL DEFAULT 0,
      cr INTEGER NOT NULL DEFAULT 0,
      memo TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS utterances (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      mandi_date TEXT NOT NULL,
      text TEXT NOT NULL,
      settlement_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_settlements_date ON settlements(mandi_date, status);
    CREATE INDEX IF NOT EXISTS idx_settlements_farmer ON settlements(farmer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_ledger_account ON ledger_entries(book, account, at);
    CREATE INDEX IF NOT EXISTS idx_chunks_settlement ON payout_chunks(settlement_id);
  `);
}
