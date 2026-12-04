import {
  db,
  ensureDbReady,
  getAllSettings,
  getFullState,
  updateSettings,
  ensureCollectorAndMode,
  exportBackup,
  restoreBackup,
  hashPin,
  verifyPin,
  createSession,
  getSessionUser,
  deleteSession,
  logAudit,
} from './db.js';

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
  });
  res.end(body);
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function getAuthToken(req) {
  const h = req.headers['x-auth-token'];
  return typeof h === 'string' ? h.trim() : '';
}

async function requireUser(req, res) {
  const user = await getSessionUser(getAuthToken(req));
  if (!user) {
    sendJson(res, 401, { error: 'Please sign in with your PIN first.' });
    return null;
  }
  return user;
}

async function requireAdmin(req, res) {
  const user = await requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Only Admin / Treasurer can perform this action.' });
    return null;
  }
  return user;
}

export async function handleApi(req, res, pathname, port = 3456) {
  await ensureDbReady();
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, mode: process.env.TURSO_DATABASE_URL ? 'turso' : 'local' });
  }

  if (method === 'GET' && pathname === '/api/state') {
    const user = await getSessionUser(getAuthToken(req));
    return sendJson(res, 200, { ...(await getFullState(port, user)), current_user: user });
  }

  if (method === 'GET' && pathname === '/api/me') {
    const user = await getSessionUser(getAuthToken(req));
    return sendJson(res, 200, { user });
  }

  if (method === 'POST' && pathname === '/api/login') {
    const body = await readJsonBody(req);
    const userId = Number(body.user_id);
    const pin = String(body.pin || '').trim();
    if (!userId || !pin) {
      return sendJson(res, 400, { error: 'Please select your name and enter your PIN.' });
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    const rateKey = `${userId}:${clientIp}`;
    const rateRow = await db.get('SELECT attempts, locked_until FROM login_attempts WHERE key = ?', rateKey);
    if (rateRow?.locked_until && new Date(rateRow.locked_until).getTime() > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((new Date(rateRow.locked_until).getTime() - Date.now()) / 60000));
      return sendJson(res, 429, {
        error: `Too many wrong PIN attempts. Please wait ${minsLeft} minute(s) before trying again.`,
      });
    }

    const row = await db.get('SELECT * FROM users WHERE id = ? AND active = 1', userId);
    if (!row || !verifyPin(pin, row.pin_hash)) {
      const nextAttempts = (rateRow?.attempts || 0) + 1;
      const lockedUntil =
        nextAttempts >= 5 ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : '';
      await db.run(
        `INSERT INTO login_attempts (key, attempts, locked_until) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET attempts = excluded.attempts, locked_until = excluded.locked_until`,
        rateKey,
        nextAttempts >= 5 ? 0 : nextAttempts,
        lockedUntil
      );
      return sendJson(res, 401, {
        error:
          nextAttempts >= 5
            ? 'Too many wrong PIN attempts. Account login locked for 10 minutes.'
            : `Incorrect PIN. (${5 - nextAttempts} attempt(s) left)`,
      });
    }

    await db.run('DELETE FROM login_attempts WHERE key = ?', rateKey);
    const token = await createSession(row.id);
    const user = { id: row.id, name: row.name, role: row.role, active: row.active };
    return sendJson(res, 200, {
      token,
      user,
      state: { ...(await getFullState(port, user)), current_user: user },
    });
  }

  if (method === 'POST' && pathname === '/api/logout') {
    await deleteSession(getAuthToken(req));
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/change-pin') {
    const user = await requireUser(req, res);
    if (!user) return;
    const body = await readJsonBody(req);
    const oldPin = String(body.old_pin || '').trim();
    const newPin = String(body.new_pin || '').trim();
    if (newPin.length < 4) {
      return sendJson(res, 400, { error: 'New PIN must be at least 4 characters/digits.' });
    }
    const row = await db.get('SELECT * FROM users WHERE id = ?', user.id);
    if (!row || !verifyPin(oldPin, row.pin_hash)) {
      return sendJson(res, 400, { error: 'Current PIN is incorrect.' });
    }
    await db.run('UPDATE users SET pin_hash = ? WHERE id = ?', hashPin(newPin), user.id);
    await logAudit({
      actorName: user.name,
      actorRole: user.role,
      action: 'PIN_CHANGED',
      targetType: 'user',
      targetId: user.id,
      details: `${user.name} changed their login PIN`,
    });
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/backup') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const backup = await exportBackup();
    const filename = `sacred-heart-savings-backup-${new Date().toISOString().slice(0, 10)}.json`;
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    res.end(JSON.stringify(backup, null, 2));
    return;
  }

  if (method === 'POST' && pathname === '/api/restore') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const body = await readJsonBody(req);
    await restoreBackup(body);
    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: 'BACKUP_RESTORED',
      targetType: 'system',
      details: 'Restored database from JSON backup',
    });
    return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
  }

  if (method === 'PUT' && pathname === '/api/settings') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const body = await readJsonBody(req);
    await updateSettings(body);
    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: 'SETTINGS_UPDATED',
      targetType: 'settings',
      details: `Updated configuration (${body.church_name || ''})`,
    });
    return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
  }

  // User Accounts (Admin only)
  if (method === 'POST' && pathname === '/api/users') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const role = body.role === 'admin' ? 'admin' : 'collector';
    const pin = String(body.pin || '').trim();

    if (!name || pin.length < 4) {
      return sendJson(res, 400, { error: 'Name and at least a 4-digit PIN are required.' });
    }

    const exists = await db.get('SELECT id FROM users WHERE LOWER(name) = LOWER(?)', name);
    if (exists) {
      return sendJson(res, 400, { error: `A user named "${name}" already exists.` });
    }

    const info = await db.run(
      'INSERT INTO users (name, role, pin_hash, active) VALUES (?, ?, ?, 1)',
      name,
      role,
      hashPin(pin)
    );
    await ensureCollectorAndMode(name, '');
    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: 'USER_CREATED',
      targetType: 'user',
      targetId: info.lastInsertRowid,
      details: `Created ${role} login for ${name}`,
    });
    return sendJson(res, 201, {
      id: Number(info.lastInsertRowid),
      state: { ...(await getFullState(port, admin)), current_user: admin },
    });
  }

  const userMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (userMatch) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const id = Number(userMatch[1]);
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const role = body.role === 'admin' ? 'admin' : 'collector';
      const active = body.active === 0 || body.active === false ? 0 : 1;
      const newPin = String(body.pin || '').trim();

      if (!name) {
        return sendJson(res, 400, { error: 'User name is required.' });
      }
      if (id === admin.id && (role !== 'admin' || active === 0)) {
        return sendJson(res, 400, {
          error: 'You cannot deactivate or demote your own currently signed-in Admin account.',
        });
      }
      if (newPin) {
        if (newPin.length < 4) {
          return sendJson(res, 400, { error: 'PIN must be at least 4 characters/digits.' });
        }
        await db.run(
          'UPDATE users SET name = ?, role = ?, active = ?, pin_hash = ? WHERE id = ?',
          name,
          role,
          active,
          hashPin(newPin),
          id
        );
      } else {
        await db.run('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?', name, role, active, id);
      }
      await ensureCollectorAndMode(name, '');
      await logAudit({
        actorName: admin.name,
        actorRole: admin.role,
        action: 'USER_UPDATED',
        targetType: 'user',
        targetId: id,
        details: `Updated ${name} (${role}, ${active ? 'Active' : 'Disabled'}${newPin ? ', PIN reset' : ''})`,
      });
      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
    }
    if (method === 'DELETE') {
      if (id === admin.id) {
        return sendJson(res, 400, { error: 'You cannot delete your own signed-in account.' });
      }
      const target = await db.get('SELECT name FROM users WHERE id = ?', id);
      await db.run('DELETE FROM users WHERE id = ?', id);
      await logAudit({
        actorName: admin.name,
        actorRole: admin.role,
        action: 'USER_DELETED',
        targetType: 'user',
        targetId: id,
        details: `Deleted login account ${target?.name || id}`,
      });
      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
    }
  }

  // Read-Only Public Payment Submission (Pending Treasurer Verification)
  if (method === 'POST' && pathname === '/api/public-payments') {
    const settings = await getAllSettings();
    if (!settings.allow_readonly_submit) {
      return sendJson(res, 403, { error: 'Read-Only payment submission is currently disabled. Please sign in.' });
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    const spamKey = `pub:${clientIp}`;
    const spamRow = await db.get('SELECT attempts, locked_until FROM login_attempts WHERE key = ?', spamKey);
    if (spamRow?.locked_until && new Date(spamRow.locked_until).getTime() > Date.now()) {
      return sendJson(res, 429, { error: 'Too many submissions from this device. Please try again later or sign in.' });
    }

    const body = await readJsonBody(req);
    const memberId = Number(body.member_id);
    const monthNumber = Number(body.month_number);
    const amount = Number(body.amount);
    const submittedBy = String(body.submitted_by || '').trim();
    const collectedBy = String(body.collected_by || '').trim();
    const submitterPhone = String(body.submitter_phone || '').trim();
    const paymentMode = String(body.payment_mode || '').trim();
    const paidDate = String(body.paid_date || new Date().toISOString().slice(0, 10)).trim();
    const receiptRef = String(body.receipt_ref || '').trim();
    const notes = String(body.notes || '').trim();

    if (!memberId || !monthNumber || !Number.isFinite(amount) || amount <= 0) {
      return sendJson(res, 400, { error: 'Valid member, month, and positive amount are required.' });
    }
    if (submittedBy.length < 2) {
      return sendJson(res, 400, { error: 'Please enter Your Name.' });
    }
    if (collectedBy.length < 2) {
      return sendJson(res, 400, { error: 'Please enter Collected By (who received the payment).' });
    }
    if (!paymentMode) {
      return sendJson(res, 400, { error: 'Please select a payment mode.' });
    }

    const member = await db.get('SELECT * FROM members WHERE id = ?', memberId);
    if (!member) {
      return sendJson(res, 404, { error: 'Member not found.' });
    }

    const monthlyDue = member.shares * settings.share_amount;
    const existingRow = await db.get(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM payments
       WHERE member_id = ? AND month_number = ? AND verification_status != 'Rejected'`,
      memberId,
      monthNumber
    );
    const existingTotal = Number(existingRow?.total || 0);
    const remaining = Math.max(0, monthlyDue - existingTotal);
    if (remaining <= 0) {
      return sendJson(res, 400, {
        error: `${member.name}'s Month ${monthNumber} due of ₹${monthlyDue} is already recorded (Approved or Pending).`,
      });
    }
    if (Math.round(amount) !== remaining) {
      return sendJson(res, 400, {
        error: `Amount is fixed to the remaining monthly due of ₹${remaining} in Read-Only Quick Cash mode.`,
      });
    }

    const nextAttempts = (spamRow?.attempts || 0) + 1;
    const lockedUntil = nextAttempts >= 30 ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : '';
    await db.run(
      `INSERT INTO login_attempts (key, attempts, locked_until) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET attempts = excluded.attempts, locked_until = excluded.locked_until`,
      spamKey,
      nextAttempts >= 30 ? 0 : nextAttempts,
      lockedUntil
    );

    const info = await db.run(
      `INSERT INTO payments
        (member_id, month_number, amount, collected_by, payment_mode, paid_date, receipt_ref, notes, entered_by, verification_status, verified_by, verified_at, submitter_phone)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', '', '', ?)`,
      memberId,
      monthNumber,
      Math.round(amount),
      collectedBy,
      paymentMode,
      paidDate,
      receiptRef,
      notes,
      `${submittedBy} (Read-Only)`,
      submitterPhone
    );

    await logAudit({
      actorName: `${submittedBy} (Read-Only)`,
      actorRole: 'public',
      action: 'PAYMENT_SUBMITTED_READONLY',
      targetType: 'payment',
      targetId: info.lastInsertRowid,
      details: `${member.name} (M${monthNumber}): ₹${Math.round(amount)} via ${paymentMode}, collected by ${collectedBy}, entered by ${submittedBy} [Pending]`,
    });

    const user = await getSessionUser(getAuthToken(req));
    return sendJson(res, 201, {
      id: Number(info.lastInsertRowid),
      state: { ...(await getFullState(port, user)), current_user: user },
    });
  }

  // Payments (Authenticated Collector / Admin)
  if (method === 'POST' && pathname === '/api/payments') {
    const user = await requireUser(req, res);
    if (!user) return;

    const body = await readJsonBody(req);
    const memberId = Number(body.member_id);
    const monthNumber = Number(body.month_number);
    const amount = Number(body.amount);
    const paymentMode = String(body.payment_mode || '').trim();
    const paidDate = String(body.paid_date || new Date().toISOString().slice(0, 10)).trim();
    const receiptRef = String(body.receipt_ref || '').trim();
    const notes = String(body.notes || '').trim();

    const collectedBy =
      user.role === 'admin' ? String(body.collected_by || user.name).trim() : user.name;

    if (!memberId || !monthNumber || !Number.isFinite(amount) || amount <= 0) {
      return sendJson(res, 400, { error: 'Valid member, month, and positive amount are required.' });
    }
    if (!collectedBy || !paymentMode) {
      return sendJson(res, 400, { error: 'Collector and mode of collection are required.' });
    }

    const member = await db.get('SELECT * FROM members WHERE id = ?', memberId);
    if (!member) {
      return sendJson(res, 404, { error: 'Member not found.' });
    }

    const settings = await getAllSettings();
    const monthlyDue = member.shares * settings.share_amount;
    const existingRow = await db.get(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM payments
       WHERE member_id = ? AND month_number = ? AND verification_status != 'Rejected'`,
      memberId,
      monthNumber
    );
    const existingTotal = Number(existingRow?.total || 0);

    if (user.role !== 'admin' && existingTotal + Math.round(amount) > monthlyDue) {
      const remaining = Math.max(0, monthlyDue - existingTotal);
      return sendJson(res, 400, {
        error: `Duplicate/over-collection blocked: ${member.name}'s Month ${monthNumber} due is ₹${monthlyDue}, and ₹${existingTotal} is already recorded (Approved or Pending). Remaining due: ₹${remaining}.`,
      });
    }

    await ensureCollectorAndMode(collectedBy, paymentMode);

    const verificationStatus = user.role === 'admin' ? 'Approved' : 'Pending';
    const verifiedBy = user.role === 'admin' ? user.name : '';
    const verifiedAt = user.role === 'admin' ? new Date().toISOString() : '';

    const info = await db.run(
      `INSERT INTO payments
        (member_id, month_number, amount, collected_by, payment_mode, paid_date, receipt_ref, notes, entered_by, verification_status, verified_by, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      memberId,
      monthNumber,
      Math.round(amount),
      collectedBy,
      paymentMode,
      paidDate,
      receiptRef,
      notes,
      user.name,
      verificationStatus,
      verifiedBy,
      verifiedAt
    );

    await logAudit({
      actorName: user.name,
      actorRole: user.role,
      action: 'PAYMENT_ADDED',
      targetType: 'payment',
      targetId: info.lastInsertRowid,
      details: `${member.name} (M${monthNumber}): ₹${Math.round(amount)} via ${paymentMode}, collected by ${collectedBy} [${verificationStatus}]`,
    });

    return sendJson(res, 201, {
      id: Number(info.lastInsertRowid),
      state: { ...(await getFullState(port, user)), current_user: user },
    });
  }

  if (method === 'POST' && pathname === '/api/payments/approve-all') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const body = await readJsonBody(req);
    const now = new Date().toISOString();
    let info;
    if (body.month_number) {
      info = await db.run(
        `UPDATE payments
         SET verification_status = 'Approved', verified_by = ?, verified_at = ?, rejection_reason = ''
         WHERE verification_status = 'Pending' AND month_number = ?`,
        admin.name,
        now,
        Number(body.month_number)
      );
    } else {
      info = await db.run(
        `UPDATE payments
         SET verification_status = 'Approved', verified_by = ?, verified_at = ?, rejection_reason = ''
         WHERE verification_status = 'Pending'`,
        admin.name,
        now
      );
    }

    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: 'PAYMENTS_BULK_APPROVED',
      targetType: 'payment',
      details: `Approved ${info.changes} pending payment(s)${body.month_number ? ` for Month ${body.month_number}` : ''}`,
    });
    return sendJson(res, 200, {
      ok: true,
      count: info.changes,
      state: { ...(await getFullState(port, admin)), current_user: admin },
    });
  }

  const verifyMatch = pathname.match(/^\/api\/payments\/(\d+)\/verify$/);
  if (verifyMatch && method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const id = Number(verifyMatch[1]);
    const body = await readJsonBody(req);
    const status = body.status === 'Rejected' ? 'Rejected' : 'Approved';
    const reason = String(body.reason || '').trim();
    const existing = await db.get(
      'SELECT p.*, m.name as member_name FROM payments p JOIN members m ON m.id = p.member_id WHERE p.id = ?',
      id
    );
    if (!existing) {
      return sendJson(res, 404, { error: 'Payment entry not found.' });
    }

    await db.run(
      `UPDATE payments
       SET verification_status = ?, verified_by = ?, verified_at = ?, rejection_reason = ?
       WHERE id = ?`,
      status,
      admin.name,
      new Date().toISOString(),
      status === 'Rejected' ? reason : '',
      id
    );

    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: status === 'Approved' ? 'PAYMENT_APPROVED' : 'PAYMENT_REJECTED',
      targetType: 'payment',
      targetId: id,
      details: `${status} ₹${existing.amount} for ${existing.member_name} (M${existing.month_number}, by ${existing.collected_by})${reason ? ` — Reason: ${reason}` : ''}`,
    });

    return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
  }

  const paymentMatch = pathname.match(/^\/api\/payments\/(\d+)$/);
  if (paymentMatch) {
    const id = Number(paymentMatch[1]);
    const user = await requireUser(req, res);
    if (!user) return;
    const existing = await db.get(
      'SELECT p.*, m.name as member_name, m.shares as member_shares FROM payments p JOIN members m ON m.id = p.member_id WHERE p.id = ?',
      id
    );
    if (!existing) {
      return sendJson(res, 404, { error: 'Payment entry not found.' });
    }

    if (method === 'PUT') {
      if (user.role !== 'admin') {
        if (existing.entered_by !== user.name || existing.verification_status !== 'Pending') {
          return sendJson(res, 403, {
            error: "Approved or other collectors' entries are locked. Ask the Admin/Treasurer to make corrections.",
          });
        }
      }

      const body = await readJsonBody(req);
      const amount = Number(body.amount);
      const collectedBy =
        user.role === 'admin' ? String(body.collected_by || existing.collected_by).trim() : user.name;
      const paymentMode = String(body.payment_mode || '').trim();
      const paidDate = String(body.paid_date || '').trim();
      const receiptRef = String(body.receipt_ref || '').trim();
      const notes = String(body.notes || '').trim();

      if (!Number.isFinite(amount) || amount <= 0 || !collectedBy || !paymentMode || !paidDate) {
        return sendJson(res, 400, { error: 'Amount, collector, mode, and date are required.' });
      }

      if (user.role !== 'admin') {
        const settings = await getAllSettings();
        const monthlyDue = existing.member_shares * settings.share_amount;
        const otherRow = await db.get(
          `SELECT COALESCE(SUM(amount), 0) as total
           FROM payments
           WHERE member_id = ? AND month_number = ? AND id != ? AND verification_status != 'Rejected'`,
          existing.member_id,
          existing.month_number,
          id
        );
        if (Number(otherRow?.total || 0) + Math.round(amount) > monthlyDue) {
          return sendJson(res, 400, {
            error: `Updated amount exceeds ${existing.member_name}'s monthly due of ₹${monthlyDue}.`,
          });
        }
      }

      await ensureCollectorAndMode(collectedBy, paymentMode);

      await db.run(
        `UPDATE payments
         SET amount = ?, collected_by = ?, payment_mode = ?, paid_date = ?, receipt_ref = ?, notes = ?
         WHERE id = ?`,
        Math.round(amount),
        collectedBy,
        paymentMode,
        paidDate,
        receiptRef,
        notes,
        id
      );

      await logAudit({
        actorName: user.name,
        actorRole: user.role,
        action: 'PAYMENT_EDITED',
        targetType: 'payment',
        targetId: id,
        details: `${existing.member_name} (M${existing.month_number}): ₹${existing.amount} (${existing.payment_mode}) -> ₹${Math.round(amount)} (${paymentMode}, by ${collectedBy})`,
      });

      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, user)), current_user: user } });
    }

    if (method === 'DELETE') {
      if (user.role !== 'admin') {
        if (existing.entered_by !== user.name || existing.verification_status !== 'Pending') {
          return sendJson(res, 403, {
            error: "Approved or other collectors' entries are locked. Only Admin/Treasurer can delete them.",
          });
        }
      }

      await db.run('DELETE FROM payments WHERE id = ?', id);
      await logAudit({
        actorName: user.name,
        actorRole: user.role,
        action: 'PAYMENT_DELETED',
        targetType: 'payment',
        targetId: id,
        details: `Deleted ₹${existing.amount} for ${existing.member_name} (M${existing.month_number}, was ${existing.payment_mode} by ${existing.collected_by})`,
      });
      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, user)), current_user: user } });
    }
  }

  // Kulukal Winners (Admin only)
  if (method === 'POST' && pathname === '/api/winners') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const body = await readJsonBody(req);
    const monthNumber = Number(body.month_number);
    const drawNumber = Number(body.draw_number);
    const memberId = Number(body.member_id);
    const payoutAmount = Number(body.payout_amount || 950);
    const payoutStatus = body.payout_status === 'Paid' ? 'Paid' : 'Pending';
    const payoutDate = String(body.payout_date || '').trim();
    const paidBy = String(body.paid_by || '').trim();
    const payoutMode = String(body.payout_mode || 'Cash').trim();
    const notes = String(body.notes || '').trim();

    if (!monthNumber || !drawNumber || !memberId) {
      return sendJson(res, 400, { error: 'Month, draw slot, and member are required.' });
    }

    const member = await db.get('SELECT * FROM members WHERE id = ?', memberId);
    if (!member) {
      return sendJson(res, 404, { error: 'Member not found.' });
    }

    const existingSlot = await db.get(
      'SELECT id FROM kulukal_winners WHERE month_number = ? AND draw_number = ?',
      monthNumber,
      drawNumber
    );

    const existingWinsRow = existingSlot
      ? await db.get(
          'SELECT COUNT(*) as cnt FROM kulukal_winners WHERE member_id = ? AND id != ?',
          memberId,
          existingSlot.id
        )
      : await db.get('SELECT COUNT(*) as cnt FROM kulukal_winners WHERE member_id = ?', memberId);

    if (Number(existingWinsRow?.cnt || 0) >= member.shares) {
      return sendJson(res, 400, {
        error: `${member.name} has ${member.shares} share(s) and has already won ${existingWinsRow.cnt} time(s).`,
      });
    }

    if (paidBy) {
      await ensureCollectorAndMode(paidBy, payoutMode);
    }

    await db.run(
      `INSERT INTO kulukal_winners
        (month_number, draw_number, member_id, payout_amount, payout_status, payout_date, paid_by, payout_mode, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(month_number, draw_number) DO UPDATE SET
        member_id = excluded.member_id,
        payout_amount = excluded.payout_amount,
        payout_status = excluded.payout_status,
        payout_date = excluded.payout_date,
        paid_by = excluded.paid_by,
        payout_mode = excluded.payout_mode,
        notes = excluded.notes`,
      monthNumber,
      drawNumber,
      memberId,
      Math.round(payoutAmount),
      payoutStatus,
      payoutDate,
      paidBy,
      payoutMode,
      notes
    );

    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: 'WINNER_SAVED',
      targetType: 'winner',
      targetId: `${monthNumber}-${drawNumber}`,
      details: `M${monthNumber} Draw #${drawNumber}: ${member.name} (₹${Math.round(payoutAmount)}, ${payoutStatus}${paidBy ? ` by ${paidBy}` : ''})`,
    });

    return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
  }

  const winnerMatch = pathname.match(/^\/api\/winners\/(\d+)$/);
  if (winnerMatch) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const id = Number(winnerMatch[1]);
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const payoutStatus = body.payout_status === 'Paid' ? 'Paid' : 'Pending';
      const payoutDate = String(body.payout_date || '').trim();
      const paidBy = String(body.paid_by || '').trim();
      const payoutMode = String(body.payout_mode || 'Cash').trim();
      const payoutAmount = Number(body.payout_amount || 950);
      const notes = String(body.notes || '').trim();

      if (paidBy) {
        await ensureCollectorAndMode(paidBy, payoutMode);
      }

      await db.run(
        `UPDATE kulukal_winners
         SET payout_amount = ?, payout_status = ?, payout_date = ?, paid_by = ?, payout_mode = ?, notes = ?
         WHERE id = ?`,
        Math.round(payoutAmount),
        payoutStatus,
        payoutDate,
        paidBy,
        payoutMode,
        notes,
        id
      );

      await logAudit({
        actorName: admin.name,
        actorRole: admin.role,
        action: 'WINNER_UPDATED',
        targetType: 'winner',
        targetId: id,
        details: `Updated winner #${id}: ₹${Math.round(payoutAmount)} ${payoutStatus}`,
      });
      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
    }
    if (method === 'DELETE') {
      const w = await db.get(
        'SELECT kw.*, m.name as member_name FROM kulukal_winners kw JOIN members m ON m.id = kw.member_id WHERE kw.id = ?',
        id
      );
      await db.run('DELETE FROM kulukal_winners WHERE id = ?', id);
      await logAudit({
        actorName: admin.name,
        actorRole: admin.role,
        action: 'WINNER_CLEARED',
        targetType: 'winner',
        targetId: id,
        details: `Cleared M${w?.month_number} Draw #${w?.draw_number} (${w?.member_name || id})`,
      });
      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
    }
  }

  // Members (Admin only)
  if (method === 'POST' && pathname === '/api/members') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const shares = Number(body.shares || 1);
    const serialNo = Number(body.serial_no || 0);
    const phone = String(body.phone || '').trim();
    const notes = String(body.notes || '').trim();

    if (!name || !Number.isFinite(shares) || shares < 1) {
      return sendJson(res, 400, { error: 'Member name and at least 1 share are required.' });
    }

    const maxRow = await db.get('SELECT COALESCE(MAX(serial_no), 0) as m FROM members');
    const nextSerial = serialNo > 0 ? serialNo : Number(maxRow?.m || 0) + 1;

    const info = await db.run(
      'INSERT INTO members (serial_no, name, shares, phone, notes) VALUES (?, ?, ?, ?, ?)',
      nextSerial,
      name,
      Math.round(shares),
      phone,
      notes
    );

    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: 'MEMBER_ADDED',
      targetType: 'member',
      targetId: info.lastInsertRowid,
      details: `Added #${nextSerial} ${name} (${Math.round(shares)} shares)`,
    });
    return sendJson(res, 201, {
      id: Number(info.lastInsertRowid),
      state: { ...(await getFullState(port, admin)), current_user: admin },
    });
  }

  const memberMatch = pathname.match(/^\/api\/members\/(\d+)$/);
  if (memberMatch) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const id = Number(memberMatch[1]);
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const shares = Number(body.shares || 1);
      const serialNo = Number(body.serial_no || 1);
      const phone = String(body.phone || '').trim();
      const notes = String(body.notes || '').trim();

      if (!name || !Number.isFinite(shares) || shares < 1) {
        return sendJson(res, 400, { error: 'Member name and at least 1 share are required.' });
      }

      await db.run(
        'UPDATE members SET serial_no = ?, name = ?, shares = ?, phone = ?, notes = ? WHERE id = ?',
        serialNo,
        name,
        Math.round(shares),
        phone,
        notes,
        id
      );

      await logAudit({
        actorName: admin.name,
        actorRole: admin.role,
        action: 'MEMBER_UPDATED',
        targetType: 'member',
        targetId: id,
        details: `Updated #${serialNo} ${name} (${Math.round(shares)} shares)`,
      });
      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
    }
    if (method === 'DELETE') {
      const m = await db.get('SELECT name FROM members WHERE id = ?', id);
      await db.run('DELETE FROM members WHERE id = ?', id);
      await logAudit({
        actorName: admin.name,
        actorRole: admin.role,
        action: 'MEMBER_DELETED',
        targetType: 'member',
        targetId: id,
        details: `Removed member ${m?.name || id}`,
      });
      return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
    }
  }

  // Months metadata (Admin only)
  const monthMatch = pathname.match(/^\/api\/months\/(\d+)$/);
  if (monthMatch && method === 'PUT') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const monthNumber = Number(monthMatch[1]);
    const body = await readJsonBody(req);
    const label = String(body.label || '').trim();
    const kulukalDate = String(body.kulukal_date || '').trim();
    const notes = String(body.notes || '').trim();
    await db.run(
      'UPDATE months SET label = ?, kulukal_date = ?, notes = ? WHERE month_number = ?',
      label,
      kulukalDate,
      notes,
      monthNumber
    );
    await logAudit({
      actorName: admin.name,
      actorRole: admin.role,
      action: 'MONTH_UPDATED',
      targetType: 'month',
      targetId: monthNumber,
      details: `Updated Month ${monthNumber}: ${label} (${kulukalDate})`,
    });
    return sendJson(res, 200, { ok: true, state: { ...(await getFullState(port, admin)), current_user: admin } });
  }

  return sendJson(res, 404, { error: 'API route not found' });
}
