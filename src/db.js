import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const LEGACY_DB_PATH = path.join(DATA_DIR, 'seetu.db');
const DB_PATH = path.join(DATA_DIR, 'savings.db');

const IS_CLOUD_DB = Boolean(process.env.TURSO_DATABASE_URL);

let backend = null;
let initPromise = null;

async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      const transient =
        err?.code === 'ECONNRESET' ||
        err?.code === 'ETIMEDOUT' ||
        err?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
        /fetch failed|timeout|socket|network|502|503|504|HRANA/i.test(msg);
      if (!transient || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 350 * (i + 1)));
    }
  }
  throw lastErr;
}

async function createBackend() {
  if (IS_CLOUD_DB) {
    const { createClient } = await import('@libsql/client');
    const rawUrl = process.env.TURSO_DATABASE_URL || '';
    const tursoUrl = rawUrl.startsWith('libsql://')
      ? rawUrl.replace(/^libsql:\/\//i, 'https://')
      : rawUrl;
    const client = createClient({
      url: tursoUrl,
      authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    });
    return {
      mode: 'turso',
      async get(sql, ...args) {
        const res = await withRetry(() => client.execute({ sql, args }));
        return res.rows[0] ? { ...res.rows[0] } : undefined;
      },
      async all(sql, ...args) {
        const res = await withRetry(() => client.execute({ sql, args }));
        return res.rows.map((r) => ({ ...r }));
      },
      async run(sql, ...args) {
        const res = await withRetry(() => client.execute({ sql, args }));
        return {
          lastInsertRowid: Number(res.lastInsertRowid || 0),
          changes: Number(res.rowsAffected || 0),
        };
      },
      async exec(sql) {
        await withRetry(() => client.executeMultiple(sql));
      },
      async batch(statements) {
        await withRetry(() =>
          client.batch(
            statements.map((s) => ({ sql: s.sql, args: s.args || [] })),
            'write'
          )
        );
      },
    };
  }

  // Local SQLite fallback via Node built-in node:sqlite
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(LEGACY_DB_PATH) && !fs.existsSync(DB_PATH)) {
    fs.renameSync(LEGACY_DB_PATH, DB_PATH);
  }
  const { DatabaseSync } = await import('node:sqlite');
  const localDb = new DatabaseSync(DB_PATH);
  localDb.exec('PRAGMA journal_mode = WAL;');
  localDb.exec('PRAGMA busy_timeout = 5000;');
  localDb.exec('PRAGMA foreign_keys = ON;');

  return {
    mode: 'local',
    async get(sql, ...args) {
      const row = localDb.prepare(sql).get(...args);
      return row ? { ...row } : undefined;
    },
    async all(sql, ...args) {
      return localDb.prepare(sql).all(...args).map((r) => ({ ...r }));
    },
    async run(sql, ...args) {
      const info = localDb.prepare(sql).run(...args);
      return {
        lastInsertRowid: Number(info.lastInsertRowid || 0),
        changes: Number(info.changes || 0),
      };
    },
    async exec(sql) {
      localDb.exec(sql);
    },
    async batch(statements) {
      localDb.exec('BEGIN TRANSACTION');
      try {
        for (const s of statements) {
          localDb.prepare(s.sql).run(...(s.args || []));
        }
        localDb.exec('COMMIT');
      } catch (err) {
        localDb.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export const db = {
  async get(sql, ...args) {
    await ensureDbReady();
    return backend.get(sql, ...args);
  },
  async all(sql, ...args) {
    await ensureDbReady();
    return backend.all(sql, ...args);
  },
  async run(sql, ...args) {
    await ensureDbReady();
    return backend.run(sql, ...args);
  },
  async exec(sql) {
    await ensureDbReady();
    return backend.exec(sql);
  },
  async batch(statements) {
    await ensureDbReady();
    return backend.batch(statements);
  },
};

const INITIAL_MEMBERS = [
  { serial_no: 1, name: 'Merlin Libin', shares: 2 },
  { serial_no: 2, name: 'Shyjan', shares: 7 },
  { serial_no: 3, name: 'Ajay', shares: 3 },
  { serial_no: 4, name: 'Abishek', shares: 2 },
  { serial_no: 5, name: 'Ashika', shares: 2 },
  { serial_no: 6, name: 'Shameetta', shares: 2 },
  { serial_no: 7, name: 'Johncy', shares: 5 },
  { serial_no: 8, name: 'Shamin', shares: 10 },
  { serial_no: 9, name: 'Rijith', shares: 2 },
  { serial_no: 10, name: 'Aswin', shares: 1 },
  { serial_no: 11, name: 'Stephin Franko', shares: 1 },
  { serial_no: 12, name: 'Rohith', shares: 1 },
  { serial_no: 13, name: 'Jobitha', shares: 1 },
  { serial_no: 14, name: 'Mergin Joe', shares: 2 },
  { serial_no: 15, name: 'Nitheesh', shares: 2 },
  { serial_no: 16, name: 'Jogal', shares: 2 },
  { serial_no: 17, name: 'Asha', shares: 2 },
  { serial_no: 18, name: 'Geolin', shares: 2 },
  { serial_no: 19, name: 'Nithin', shares: 2 },
  { serial_no: 21, name: 'Vimal', shares: 2 },
  { serial_no: 22, name: 'Anlin', shares: 1 },
  { serial_no: 23, name: 'Benisha', shares: 2 },
  { serial_no: 24, name: 'Merlin Jiju', shares: 2 },
  { serial_no: 25, name: 'Rathi', shares: 2 },
];

function normalizeDrawWeek(val) {
  const s = String(val || '1').trim().toLowerCase();
  return ['1', '2', '3', '4', 'last'].includes(s) ? s : '1';
}

function sundayForDrawWeek(year, month1Based, drawWeek = '1') {
  const week = normalizeDrawWeek(drawWeek);
  if (week === 'last') {
    const lastDay = new Date(Date.UTC(year, month1Based, 0));
    lastDay.setUTCDate(lastDay.getUTCDate() - lastDay.getUTCDay());
    return lastDay.toISOString().slice(0, 10);
  }
  const first = new Date(Date.UTC(year, month1Based - 1, 1));
  const offset = first.getUTCDay() === 0 ? 0 : 7 - first.getUTCDay();
  first.setUTCDate(1 + offset + (Number(week) - 1) * 7);
  return first.toISOString().slice(0, 10);
}

function addMonthsYM(startYM, offset) {
  const [y, m] = startYM.split('-').map(Number);
  const total = y * 12 + (m - 1) + offset;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export async function ensureDbReady() {
  if (backend && initPromise) return initPromise;
  if (!initPromise) {
    initPromise = (async () => {
      backend = await createBackend();

      // Fast path on warm/existing databases: skip DDL & seeding if schema_ready_v6 is set
      try {
        const readyRow = await backend.get("SELECT value FROM settings WHERE key = 'schema_ready_v6'");
        if (readyRow?.value === '1') {
          return;
        }
      } catch {
        // Table does not exist yet — run full initialization below
      }

      await backend.exec(`
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          serial_no INTEGER NOT NULL,
          name TEXT NOT NULL,
          shares INTEGER NOT NULL DEFAULT 1,
          phone TEXT DEFAULT '',
          notes TEXT DEFAULT '',
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS months (
          month_number INTEGER PRIMARY KEY,
          label TEXT NOT NULL,
          month_ym TEXT NOT NULL,
          kulukal_date TEXT DEFAULT '',
          notes TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          member_id INTEGER NOT NULL,
          month_number INTEGER NOT NULL,
          amount INTEGER NOT NULL,
          collected_by TEXT NOT NULL,
          payment_mode TEXT NOT NULL,
          paid_date TEXT NOT NULL,
          receipt_ref TEXT DEFAULT '',
          notes TEXT DEFAULT '',
          entered_by TEXT DEFAULT '',
          verification_status TEXT NOT NULL DEFAULT 'Approved',
          verified_by TEXT DEFAULT '',
          verified_at TEXT DEFAULT '',
          rejection_reason TEXT DEFAULT '',
          submitter_phone TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
          FOREIGN KEY (month_number) REFERENCES months(month_number) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS kulukal_winners (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          month_number INTEGER NOT NULL,
          draw_number INTEGER NOT NULL,
          member_id INTEGER NOT NULL,
          payout_amount INTEGER NOT NULL DEFAULT 950,
          payout_status TEXT NOT NULL DEFAULT 'Pending',
          payout_date TEXT DEFAULT '',
          paid_by TEXT DEFAULT '',
          payout_mode TEXT DEFAULT 'Cash',
          notes TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(month_number, draw_number),
          FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
          FOREIGN KEY (month_number) REFERENCES months(month_number) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          role TEXT NOT NULL DEFAULT 'collector',
          pin_hash TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS sessions (
          token TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          actor_name TEXT NOT NULL,
          actor_role TEXT NOT NULL,
          action TEXT NOT NULL,
          target_type TEXT DEFAULT '',
          target_id TEXT DEFAULT '',
          details TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS login_attempts (
          key TEXT PRIMARY KEY,
          attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT DEFAULT ''
        );
      `);

      // Safe column migrations for older local DBs
      const cols = await backend.all('PRAGMA table_info(payments)');
      const colNames = cols.map((c) => c.name);
      const migrations = [
        ['entered_by', "TEXT DEFAULT ''"],
        ['verification_status', "TEXT NOT NULL DEFAULT 'Approved'"],
        ['verified_by', "TEXT DEFAULT ''"],
        ['verified_at', "TEXT DEFAULT ''"],
        ['rejection_reason', "TEXT DEFAULT ''"],
        ['submitter_phone', "TEXT DEFAULT ''"],
      ];
      for (const [col, def] of migrations) {
        if (!colNames.includes(col)) {
          await backend.exec(`ALTER TABLE payments ADD COLUMN ${col} ${def};`);
        }
      }

      await seedIfNeeded(backend);
      await backend.run(
        "UPDATE settings SET value = 'Monthly Draw Savings' WHERE key = 'fund_name' AND (value LIKE '%Kulukal%' OR value = 'Monthly  Savings')"
      );
      await backend.run(
        "UPDATE settings SET value = 'இளைஞர் இயக்கம்' WHERE key = 'organization_name' AND (LOWER(value) LIKE '%ilinar%' OR LOWER(value) LIKE '%iliynar%')"
      );
      await backend.run(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('schema_ready_v6', '1')"
      );
    })().catch((err) => {
      initPromise = null;
      backend = null;
      throw err;
    });
  }
  return initPromise;
}

async function seedIfNeeded(b) {
  const defaultSettings = {
    church_name: 'Sacred Heart of Jesus Church',
    organization_name: 'இளைஞர் இயக்கம்',
    fund_name: 'Monthly Draw Savings',
    share_amount: '100',
    payout_amount: '950',
    total_months: '10',
    draws_per_month: '6',
    start_month: '2026-12',
    draw_week: '1',
    date_format: 'DD/MM/YYYY',
    allow_readonly_submit: '1',
    collectors: JSON.stringify(['Treasurer', 'Shamin', 'Shyjan', 'Merlin Libin']),
    payment_modes: JSON.stringify(['Cash', 'GPay / UPI', 'PhonePe', 'Bank Transfer']),
  };

  for (const [k, v] of Object.entries(defaultSettings)) {
    await b.run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', k, v);
  }
  await b.run("DELETE FROM settings WHERE key = 'seetu_name'");

  // Clean up any duplicate member rows created by concurrent serverless cold-start seeding
  await b.run(`
    DELETE FROM members
    WHERE id NOT IN (
      SELECT MIN(id) FROM members GROUP BY serial_no, name
    )
    AND (SELECT COUNT(*) FROM payments WHERE member_id = members.id) = 0
    AND (SELECT COUNT(*) FROM kulukal_winners WHERE member_id = members.id) = 0
  `);

  const seededFlag = await b.get("SELECT value FROM settings WHERE key = 'members_seeded_v1'");
  const memberCount = (await b.get('SELECT COUNT(*) as cnt FROM members')).cnt;
  if (memberCount === 0 && !seededFlag) {
    await b.batch(
      INITIAL_MEMBERS.map((m, idx) => ({
        sql: 'INSERT OR IGNORE INTO members (id, serial_no, name, shares, notes) VALUES (?, ?, ?, ?, ?)',
        args: [idx + 1, m.serial_no, m.name, m.shares, ''],
      }))
    );
  }
  await b.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('members_seeded_v1', '1')");

  const monthCount = (await b.get('SELECT COUNT(*) as cnt FROM months')).cnt;
  if (monthCount === 0) {
    const startRow = await b.get("SELECT value FROM settings WHERE key = 'start_month'");
    const totalRow = await b.get("SELECT value FROM settings WHERE key = 'total_months'");
    const weekRow = await b.get("SELECT value FROM settings WHERE key = 'draw_week'");
    const startYM = startRow?.value || '2026-12';
    const totalMonths = Number(totalRow?.value || 10);
    const drawWeek = normalizeDrawWeek(weekRow?.value);
    const stmts = [];
    for (let i = 1; i <= totalMonths; i++) {
      const ym = addMonthsYM(startYM, i - 1);
      const [y, mo] = ym.split('-').map(Number);
      stmts.push({
        sql: 'INSERT OR IGNORE INTO months (month_number, label, month_ym, kulukal_date) VALUES (?, ?, ?, ?)',
        args: [i, `Month ${i} (${formatMonthLabel(ym)})`, ym, sundayForDrawWeek(y, mo, drawWeek)],
      });
    }
    await b.batch(stmts);
  }

  const userCount = (await b.get('SELECT COUNT(*) as cnt FROM users')).cnt;
  if (userCount === 0) {
    await b.batch([
      {
        sql: 'INSERT OR IGNORE INTO users (name, role, pin_hash, active) VALUES (?, ?, ?, 1)',
        args: ['Treasurer', 'admin', hashPin('1234')],
      },
      {
        sql: 'INSERT OR IGNORE INTO users (name, role, pin_hash, active) VALUES (?, ?, ?, 1)',
        args: ['Shamin', 'collector', hashPin('1111')],
      },
      {
        sql: 'INSERT OR IGNORE INTO users (name, role, pin_hash, active) VALUES (?, ?, ?, 1)',
        args: ['Shyjan', 'collector', hashPin('1111')],
      },
      {
        sql: 'INSERT OR IGNORE INTO users (name, role, pin_hash, active) VALUES (?, ?, ?, 1)',
        args: ['Merlin Libin', 'collector', hashPin('1111')],
      },
    ]);
  }
}

export async function getSetting(key, fallback = '') {
  const row = await db.get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export async function getAllSettings() {
  const rows = await db.all('SELECT key, value FROM settings');
  const obj = {};
  for (const r of rows) {
    obj[r.key] = r.value;
  }
  return {
    church_name: obj.church_name || 'Sacred Heart of Jesus Church',
    organization_name: obj.organization_name || 'இளைஞர் இயக்கம்',
    fund_name: obj.fund_name || 'Monthly Draw Savings',
    share_amount: Number(obj.share_amount || 100),
    payout_amount: Number(obj.payout_amount || 950),
    total_months: Number(obj.total_months || 10),
    draws_per_month: Number(obj.draws_per_month || 6),
    start_month: obj.start_month || '2026-12',
    draw_week: normalizeDrawWeek(obj.draw_week),
    date_format: obj.date_format || 'DD/MM/YYYY',
    allow_readonly_submit: obj.allow_readonly_submit !== '0',
    collectors: safeJsonParse(obj.collectors, ['Treasurer']),
    payment_modes: safeJsonParse(obj.payment_modes, ['Cash', 'GPay / UPI', 'Bank Transfer']),
  };
}

export async function updateSettings(updates) {
  const oldStart = await getSetting('start_month', '2026-12');
  const oldDrawWeek = normalizeDrawWeek(await getSetting('draw_week', '1'));
  const normalizedUpdates = { ...updates };
  if (normalizedUpdates.draw_week !== undefined) {
    normalizedUpdates.draw_week = normalizeDrawWeek(normalizedUpdates.draw_week);
  }
  const stmts = [];
  for (const [k, v] of Object.entries(normalizedUpdates)) {
    if (Array.isArray(v)) {
      stmts.push({
        sql: 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        args: [k, JSON.stringify(v)],
      });
    } else if (v !== undefined && v !== null) {
      stmts.push({
        sql: 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        args: [k, String(v)],
      });
    }
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  const nextStart = normalizedUpdates.start_month || oldStart;
  const nextDrawWeek = normalizedUpdates.draw_week !== undefined ? normalizedUpdates.draw_week : oldDrawWeek;
  const startChanged = Boolean(normalizedUpdates.start_month && normalizedUpdates.start_month !== oldStart);
  const weekChanged = normalizedUpdates.draw_week !== undefined && nextDrawWeek !== oldDrawWeek;
  if (startChanged) {
    const totalMonths = Number(await getSetting('total_months', '10'));
    const monthStmts = [];
    for (let i = 1; i <= totalMonths; i++) {
      const ym = addMonthsYM(nextStart, i - 1);
      const [y, mo] = ym.split('-').map(Number);
      monthStmts.push({
        sql: 'UPDATE months SET label = ?, month_ym = ?, kulukal_date = ? WHERE month_number = ?',
        args: [`Month ${i} (${formatMonthLabel(ym)})`, ym, sundayForDrawWeek(y, mo, nextDrawWeek), i],
      });
    }
    await db.batch(monthStmts);
  } else if (weekChanged) {
    const existingMonths = await db.all('SELECT month_number, month_ym FROM months ORDER BY month_number ASC');
    const monthStmts = existingMonths
      .filter((m) => m.month_ym && m.month_ym.includes('-'))
      .map((m) => {
        const [y, mo] = m.month_ym.split('-').map(Number);
        return {
          sql: 'UPDATE months SET kulukal_date = ? WHERE month_number = ?',
          args: [sundayForDrawWeek(y, mo, nextDrawWeek), m.month_number],
        };
      });
    if (monthStmts.length > 0) {
      await db.batch(monthStmts);
    }
  }
}

export async function ensureCollectorAndMode(collectorName, modeName) {
  const settings = await getAllSettings();
  let changed = false;
  if (collectorName && !settings.collectors.includes(collectorName.trim())) {
    settings.collectors.push(collectorName.trim());
    changed = true;
  }
  if (modeName && !settings.payment_modes.includes(modeName.trim())) {
    settings.payment_modes.push(modeName.trim());
    changed = true;
  }
  if (changed) {
    await updateSettings({
      collectors: settings.collectors,
      payment_modes: settings.payment_modes,
    });
  }
}

export function hashPin(pin) {
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPin(pin, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}

export async function createSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  await db.run('INSERT INTO sessions (token, user_id) VALUES (?, ?)', token, userId);
  return token;
}

export async function getSessionUser(token) {
  if (!token) return null;
  const row = await db.get(
    `SELECT u.id, u.name, u.role, u.active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND u.active = 1`,
    token
  );
  return row || null;
}

export async function deleteSession(token) {
  if (token) {
    await db.run('DELETE FROM sessions WHERE token = ?', token);
  }
}

export async function logAudit({ actorName, actorRole, action, targetType = '', targetId = '', details = '' }) {
  await db.run(
    `INSERT INTO audit_logs (actor_name, actor_role, action, target_type, target_id, details)
     VALUES (?, ?, ?, ?, ?, ?)`,
    actorName,
    actorRole,
    action,
    targetType,
    String(targetId ?? ''),
    details
  );
}

export async function getPublicUsers() {
  return db.all(
    "SELECT id, name, role, active, created_at FROM users ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, name ASC"
  );
}

export function getLanUrls(port = 3456) {
  if (process.env.VERCEL || IS_CLOUD_DB) return [];
  const urls = [];
  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    for (const iface of ifaces || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

function safeJsonParse(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch {
    return fallback;
  }
}

export async function getFullState(port = 3456, user = null) {
  const [settings, rawMembers, months, rawPayments, winners, users] = await Promise.all([
    getAllSettings(),
    db.all('SELECT * FROM members ORDER BY serial_no ASC, id ASC'),
    db.all('SELECT * FROM months ORDER BY month_number ASC'),
    db.all('SELECT * FROM payments ORDER BY paid_date DESC, id DESC'),
    db.all('SELECT * FROM kulukal_winners ORDER BY month_number ASC, draw_number ASC'),
    getPublicUsers(),
  ]);

  const isSignedIn = Boolean(user);
  const members = isSignedIn ? rawMembers : rawMembers.map((m) => ({ ...m, phone: '' }));
  const payments = isSignedIn ? rawPayments : rawPayments.map((p) => ({ ...p, submitter_phone: '' }));
  const isAdmin = user?.role === 'admin';
  const audit_logs = isAdmin ? await db.all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 250') : [];
  const lan_urls = isAdmin ? getLanUrls(port) : [];

  return {
    settings,
    members,
    months,
    payments,
    winners,
    users,
    audit_logs,
    lan_urls,
    storage_mode: IS_CLOUD_DB ? 'turso' : 'local',
  };
}

export async function exportBackup() {
  return {
    exported_at: new Date().toISOString(),
    version: 1,
    ...(await getFullState(3456, { role: 'admin' })),
  };
}

export async function restoreBackup(payload) {
  if (!payload || !Array.isArray(payload.members) || !Array.isArray(payload.months)) {
    throw new Error('Invalid backup file format.');
  }
  const stmts = [
    { sql: 'DELETE FROM kulukal_winners', args: [] },
    { sql: 'DELETE FROM payments', args: [] },
    { sql: 'DELETE FROM months', args: [] },
    { sql: 'DELETE FROM members', args: [] },
  ];

  for (const m of payload.members) {
    stmts.push({
      sql: 'INSERT INTO members (id, serial_no, name, shares, phone, notes, active) VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: [m.id, m.serial_no, m.name, m.shares, m.phone || '', m.notes || '', m.active ?? 1],
    });
  }

  for (const mo of payload.months) {
    stmts.push({
      sql: 'INSERT INTO months (month_number, label, month_ym, kulukal_date, notes) VALUES (?, ?, ?, ?, ?)',
      args: [mo.month_number, mo.label, mo.month_ym, mo.kulukal_date || '', mo.notes || ''],
    });
  }

  for (const p of payload.payments || []) {
    stmts.push({
      sql: `INSERT INTO payments
              (id, member_id, month_number, amount, collected_by, payment_mode, paid_date, receipt_ref, notes, entered_by, verification_status, verified_by, verified_at, rejection_reason, submitter_phone)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        p.id,
        p.member_id,
        p.month_number,
        p.amount,
        p.collected_by,
        p.payment_mode,
        p.paid_date,
        p.receipt_ref || '',
        p.notes || '',
        p.entered_by || p.collected_by || '',
        p.verification_status || 'Approved',
        p.verified_by || '',
        p.verified_at || '',
        p.rejection_reason || '',
        p.submitter_phone || '',
      ],
    });
  }

  for (const w of payload.winners || []) {
    stmts.push({
      sql: 'INSERT INTO kulukal_winners (id, month_number, draw_number, member_id, payout_amount, payout_status, payout_date, paid_by, payout_mode, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [
        w.id,
        w.month_number,
        w.draw_number,
        w.member_id,
        w.payout_amount ?? 950,
        w.payout_status || 'Pending',
        w.payout_date || '',
        w.paid_by || '',
        w.payout_mode || 'Cash',
        w.notes || '',
      ],
    });
  }

  await db.batch(stmts);
  if (payload.settings) {
    await updateSettings(payload.settings);
  }
}

export { DB_PATH, DATA_DIR };
