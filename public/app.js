const AUTH_TOKEN_KEY = 'sacred_heart_auth_token';

const state = {
  data: null,
  token: localStorage.getItem(AUTH_TOKEN_KEY) || '',
  dismissedLoginPrompt: false,
  activeTab: 'collections',
  selectedMonth: 1,
  searchQuery: '',
  statusFilter: 'all',
  collectorFilter: 'all',
  modeFilter: 'all',
  reconcileMonth: 'all',
  quickDefaults: {
    collected_by: '',
    payment_mode: 'Cash',
    paid_date: todayISO(),
  },
};

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtINR(amount) {
  const num = Number(amount || 0);
  return '₹' + num.toLocaleString('en-IN');
}

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtDate(val) {
  if (!val) return '';
  const datePart = String(val).slice(0, 10);
  const m = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(val);
  const [, yyyy, mm, dd] = m;
  const fmt = state.data?.settings?.date_format || 'DD/MM/YYYY';
  if (fmt === 'DD-MM-YYYY') return `${dd}-${mm}-${yyyy}`;
  if (fmt === 'DD MMM YYYY') return `${dd} ${MONTH_NAMES_SHORT[Number(mm) - 1] || mm} ${yyyy}`;
  if (fmt === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
  if (fmt === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  return `${dd}/${mm}/${yyyy}`;
}

function fmtDateTime(val) {
  if (!val) return '';
  const s = String(val);
  const dateStr = fmtDate(s);
  const timeMatch = s.match(/(\d{2}:\d{2})/);
  return timeMatch ? `${dateStr} ${timeMatch[1]}` : dateStr;
}

function currentUser() {
  return state.data?.current_user || null;
}

function isAdmin() {
  return currentUser()?.role === 'admin';
}

/* ==================== COMMON CENTERED DIALOG SYSTEM ==================== */
function showDialog({
  title = 'Notice',
  messageHtml = '',
  variant = 'info',
  confirmText = 'OK',
  cancelText = 'Cancel',
  showCancel = false,
  danger = false,
  inputPlaceholder = '',
  inputValue = '',
}) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('dialogBackdrop');
    const iconEl = document.getElementById('dialogIcon');
    const titleEl = document.getElementById('dialogTitle');
    const msgEl = document.getElementById('dialogMessage');
    const inputWrap = document.getElementById('dialogInputWrap');
    const inputEl = document.getElementById('dialogInput');
    const actionsEl = document.getElementById('dialogActions');

    iconEl.className = 'dialog-icon';
    if (variant === 'success') {
      iconEl.classList.add('success');
      iconEl.textContent = '✓';
    } else if (danger || variant === 'danger') {
      iconEl.classList.add('danger');
      iconEl.textContent = '!';
    } else if (variant === 'confirm' || variant === 'prompt') {
      iconEl.textContent = '?';
    } else {
      iconEl.textContent = 'i';
    }

    titleEl.textContent = title;
    msgEl.innerHTML = messageHtml;

    const isPrompt = variant === 'prompt';
    inputWrap.classList.toggle('hidden', !isPrompt);
    inputEl.placeholder = inputPlaceholder;
    inputEl.value = inputValue;

    actionsEl.innerHTML = '';

    const cleanup = (result) => {
      backdrop.classList.add('hidden');
      document.removeEventListener('keydown', onKeyDown);
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        cleanup(isPrompt ? null : false);
      } else if (e.key === 'Enter' && isPrompt) {
        e.preventDefault();
        cleanup(inputEl.value);
      }
    };
    document.addEventListener('keydown', onKeyDown);

    if (showCancel) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-secondary';
      cancelBtn.textContent = cancelText;
      cancelBtn.addEventListener('click', () => cleanup(isPrompt ? null : false));
      actionsEl.appendChild(cancelBtn);
    }

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    okBtn.textContent = confirmText;
    okBtn.addEventListener('click', () => cleanup(isPrompt ? inputEl.value : true));
    actionsEl.appendChild(okBtn);

    backdrop.onclick = (e) => {
      if (e.target === backdrop) {
        cleanup(isPrompt ? null : false);
      }
    };

    backdrop.classList.remove('hidden');
    if (isPrompt) {
      setTimeout(() => inputEl.focus(), 30);
    } else {
      setTimeout(() => okBtn.focus(), 30);
    }
  });
}

function showAlert(title, message, variant = 'success') {
  return showDialog({
    title,
    messageHtml: `<p style="margin:0">${esc(message)}</p>`,
    variant,
    confirmText: 'OK',
    showCancel: false,
    danger: variant === 'danger',
  });
}

function showConfirm({ title, messageHtml, confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
  return showDialog({
    title,
    messageHtml,
    variant: danger ? 'danger' : 'confirm',
    confirmText,
    cancelText,
    showCancel: true,
    danger,
  });
}

function showPrompt({ title, message, placeholder = '', defaultValue = '', confirmText = 'Confirm' }) {
  return showDialog({
    title,
    messageHtml: message ? `<p style="margin:0 0 4px">${esc(message)}</p>` : '',
    variant: 'prompt',
    confirmText,
    cancelText: 'Cancel',
    showCancel: true,
    inputPlaceholder: placeholder,
    inputValue: defaultValue,
  });
}

async function api(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (state.token) {
    headers['X-Auth-Token'] = state.token;
  }
  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 3 : 1;
  let lastErr;

  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch(url, { ...options, headers });
      const text = await res.text();
      let json = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { error: `Server error (${res.status})` };
      }
      if (!res.ok) {
        const err = new Error(json.error || `Request failed (${res.status})`);
        if (res.status >= 500 && i < maxAttempts - 1) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 600 * (i + 1)));
          continue;
        }
        throw err;
      }
      return json;
    } catch (err) {
      lastErr = err;
      if (i < maxAttempts - 1 && (err.name === 'TypeError' || /Server error|50\d/.test(err.message))) {
        await new Promise((r) => setTimeout(r, 600 * (i + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function loadInitialState() {
  const data = await api('/api/state');
  state.data = data;
  syncQuickCollectorDefault();
  renderAll();
}

function syncQuickCollectorDefault() {
  const u = currentUser();
  if (u && u.role === 'collector') {
    state.quickDefaults.collected_by = u.name;
  } else if (!state.quickDefaults.collected_by) {
    if (u) state.quickDefaults.collected_by = u.name;
    else if (state.data?.settings?.collectors?.length > 0) {
      state.quickDefaults.collected_by = state.data.settings.collectors[0];
    }
  }
  if (!state.quickDefaults.payment_mode && state.data?.settings?.payment_modes?.length > 0) {
    state.quickDefaults.payment_mode = state.data.settings.payment_modes[0];
  }
}

function getMemberDue(member) {
  return member.shares * state.data.settings.share_amount;
}

function getDrawWeekLabel(drawWeek) {
  const w = String(drawWeek || state.data?.settings?.draw_week || '1');
  if (w === '2') return '2nd Sunday Draw';
  if (w === '3') return '3rd Sunday Draw';
  if (w === '4') return '4th Sunday Draw';
  if (w === 'last') return 'Last Sunday Draw';
  return '1st Sunday Draw';
}

// Active payments (Approved + Pending count toward member due so duplicate entries are prevented; Rejected excluded)
function getMemberMonthPayments(memberId, monthNumber, includeRejected = true) {
  return state.data.payments.filter(
    (p) =>
      p.member_id === memberId &&
      p.month_number === monthNumber &&
      (includeRejected || p.verification_status !== 'Rejected')
  );
}

function getMemberMonthPaid(memberId, monthNumber) {
  return getMemberMonthPayments(memberId, monthNumber, false).reduce((s, p) => s + p.amount, 0);
}

function getMonthStats(monthNumber) {
  const { members, payments, winners, settings } = state.data;
  const totalShares = members.reduce((s, m) => s + m.shares, 0);
  const expected = totalShares * settings.share_amount;
  const monthPayments = payments.filter(
    (p) => p.month_number === monthNumber && p.verification_status !== 'Rejected'
  );
  const collected = monthPayments.reduce((s, p) => s + p.amount, 0);
  const approvedAmt = monthPayments
    .filter((p) => p.verification_status === 'Approved')
    .reduce((s, p) => s + p.amount, 0);
  const pendingVerifyCount = monthPayments.filter((p) => p.verification_status === 'Pending').length;

  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;

  for (const m of members) {
    const due = getMemberDue(m);
    const paid = getMemberMonthPaid(m.id, monthNumber);
    if (paid >= due) paidCount++;
    else if (paid > 0) partialCount++;
    else unpaidCount++;
  }

  const monthWinners = winners.filter((w) => w.month_number === monthNumber);
  const payoutsPaidCount = monthWinners.filter((w) => w.payout_status === 'Paid').length;
  const payoutsPaidAmount = monthWinners
    .filter((w) => w.payout_status === 'Paid')
    .reduce((s, w) => s + w.payout_amount, 0);

  const byMode = {};
  for (const p of monthPayments) {
    byMode[p.payment_mode] = (byMode[p.payment_mode] || 0) + p.amount;
  }

  return {
    totalShares,
    expected,
    collected,
    approvedAmt,
    pendingVerifyCount,
    pending: Math.max(0, expected - collected),
    pct: expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0,
    paidCount,
    partialCount,
    unpaidCount,
    winnersCount: monthWinners.length,
    payoutsPaidCount,
    payoutsPaidAmount,
    byMode,
  };
}

function getOverallStats() {
  const { members, payments, winners, settings } = state.data;
  const totalShares = members.reduce((s, m) => s + m.shares, 0);
  const totalExpected = totalShares * settings.share_amount * settings.total_months;
  const validPayments = payments.filter((p) => p.verification_status !== 'Rejected');
  const totalCollected = validPayments.reduce((s, p) => s + p.amount, 0);
  const totalPayoutsGiven = winners
    .filter((w) => w.payout_status === 'Paid')
    .reduce((s, w) => s + w.payout_amount, 0);
  const netBalance = totalCollected - totalPayoutsGiven;

  return {
    totalShares,
    totalExpected,
    totalCollected,
    totalPayoutsGiven,
    netBalance,
    totalWinners: winners.length,
    totalWinnerSlots: settings.total_months * settings.draws_per_month,
  };
}

function getMemberWinsMap() {
  const map = new Map();
  for (const m of state.data.members) {
    map.set(m.id, []);
  }
  for (const w of state.data.winners) {
    if (!map.has(w.member_id)) map.set(w.member_id, []);
    map.get(w.member_id).push(w);
  }
  return map;
}

function renderAll() {
  if (!state.data) return;
  if (!isAdmin() && (state.activeTab === 'reconciliation' || state.activeTab === 'members')) {
    state.activeTab = 'collections';
  }
  renderHeader();
  renderMonthStrip();
  renderActiveTab();
}

function renderHeader() {
  const { settings, members } = state.data;
  const totalShares = members.reduce((s, m) => s + m.shares, 0);
  const monthlyTarget = totalShares * settings.share_amount;

  document.getElementById('churchTitle').textContent = settings.church_name;
  document.getElementById('orgBadge').textContent = `Run by ${settings.organization_name}`;
  document.getElementById('fundSubtitle').textContent =
    `${settings.fund_name} · ${members.length} Members · ${totalShares} Shares · ${fmtINR(settings.share_amount)}/share · ${fmtINR(monthlyTarget)}/month`;
  document.title = `${settings.church_name} - ${settings.organization_name} Monthly Savings`;

  const u = currentUser();
  const admin = isAdmin();
  const labelEl = document.getElementById('authUserLabel');
  const authBtn = document.getElementById('btnAuthAction');
  const pinBtn = document.getElementById('btnChangePin');
  const backupBtn = document.getElementById('btnBackupJson');
  const reportsBtn = document.getElementById('btnAdminReports');
  if (u) {
    labelEl.textContent = `${u.name} (${admin ? 'Admin' : 'Collector'})`;
    authBtn.textContent = 'Switch / Out';
    pinBtn.classList.remove('hidden');
  } else {
    labelEl.textContent = 'Read-Only';
    authBtn.textContent = 'Sign In';
    pinBtn.classList.add('hidden');
  }
  backupBtn.classList.toggle('hidden', !admin);
  reportsBtn.classList.toggle('hidden', !admin);

  document.querySelectorAll('.tab').forEach((btn) => {
    const adminOnly = btn.dataset.tab === 'reconciliation' || btn.dataset.tab === 'members';
    btn.classList.toggle('hidden', adminOnly && !admin);
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });
}

function renderMonthStrip() {
  const stripSection = document.getElementById('monthStripSection');
  const showStrip = state.activeTab === 'collections' || state.activeTab === 'kulukal';
  stripSection.classList.toggle('hidden', !showStrip);
  if (!showStrip) return;

  const { months, settings } = state.data;
  const activeMonthObj = months.find((m) => m.month_number === state.selectedMonth) || months[0];
  const drawWeekLabel = getDrawWeekLabel(settings.draw_week);
  const stripLbl = document.getElementById('stripDrawLabel');
  if (stripLbl) stripLbl.textContent = `Select Savings Month (${drawWeekLabel}):`;
  document.getElementById('selectedMonthMeta').textContent = activeMonthObj
    ? `${activeMonthObj.label} · ${drawWeekLabel}: ${activeMonthObj.kulukal_date ? fmtDate(activeMonthObj.kulukal_date) : 'Not set'}`
    : '';

  const strip = document.getElementById('monthStrip');
  strip.innerHTML = months
    .map((m) => {
      const st = getMonthStats(m.month_number);
      const isActive = m.month_number === state.selectedMonth;
      return `
        <button class="month-pill ${isActive ? 'active' : ''}" data-month="${m.month_number}">
          <div class="mp-top">
            <span>M${m.month_number}</span>
            <span>${st.pct}%</span>
          </div>
          <div class="mp-sub">${esc(m.month_ym)} · ${st.winnersCount}/${settings.draws_per_month} draws</div>
        </button>
      `;
    })
    .join('');

  strip.querySelectorAll('.month-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedMonth = Number(btn.dataset.month);
      renderAll();
    });
  });
}

function renderActiveTab() {
  const container = document.getElementById('tabContent');
  if (state.activeTab === 'collections') {
    renderCollectionsTab(container);
  } else if (state.activeTab === 'kulukal') {
    renderKulukalTab(container);
  } else if (state.activeTab === 'matrix') {
    renderMatrixTab(container);
  } else if (state.activeTab === 'reconciliation' && isAdmin()) {
    renderReconciliationTab(container);
  } else if (state.activeTab === 'members' && isAdmin()) {
    renderMembersTab(container);
  } else {
    renderCollectionsTab(container);
  }
}

/* ==================== AUTH MODALS ==================== */
function openLoginModal(onSuccess = null) {
  const users = (state.data?.users || []).filter((u) => u.active === 1);
  openModal(
    'Sign In with Collector / Admin PIN',
    `
    <form id="loginForm" class="form-grid">
      <p style="margin:0;font-size:0.86rem;color:var(--text-muted)">
        Select your name and enter your 4-digit PIN. Every collection is tagged to your account and locked after Admin verification to prevent mistakes.
      </p>
      <div class="field">
        <label>Select Your Name</label>
        <select id="loginUserId" class="select" required>
          ${users
            .map(
              (u) =>
                `<option value="${u.id}">${esc(u.name)} (${u.role === 'admin' ? 'Admin / Treasurer' : 'Collector'})</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="field">
        <label>PIN</label>
        <input id="loginPin" type="password" inputmode="numeric" class="input" placeholder="Enter your PIN" required />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnViewReadOnly">Continue Read-Only</button>
        <button type="submit" class="btn btn-primary">Sign In</button>
      </div>
    </form>
    `
  );

  setTimeout(() => document.getElementById('loginPin')?.focus(), 50);

  document.getElementById('btnViewReadOnly').addEventListener('click', () => {
    state.dismissedLoginPrompt = true;
    closeModal();
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const user_id = Number(document.getElementById('loginUserId').value);
    const pin = document.getElementById('loginPin').value.trim();
    try {
      const res = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ user_id, pin }),
      });
      state.token = res.token;
      localStorage.setItem(AUTH_TOKEN_KEY, res.token);
      state.data = res.state;
      state.dismissedLoginPrompt = true;
      syncQuickCollectorDefault();
      closeModal();
      renderAll();
      if (onSuccess) onSuccess();
    } catch (err) {
      await showAlert('Sign In Failed', err.message, 'danger');
    }
  });
}

function openChangePinModal() {
  const u = currentUser();
  if (!u) return;
  openModal(
    `Change PIN — ${u.name}`,
    `
    <form id="changePinForm" class="form-grid">
      <div class="field">
        <label>Current PIN</label>
        <input id="oldPin" type="password" inputmode="numeric" class="input" required />
      </div>
      <div class="field">
        <label>New PIN (at least 4 digits/characters)</label>
        <input id="newPin" type="password" inputmode="numeric" minlength="4" class="input" required />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelPin">Cancel</button>
        <button type="submit" class="btn btn-primary">Update PIN</button>
      </div>
    </form>
    `
  );
  document.getElementById('btnCancelPin').addEventListener('click', closeModal);
  document.getElementById('changePinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/change-pin', {
        method: 'POST',
        body: JSON.stringify({
          old_pin: document.getElementById('oldPin').value.trim(),
          new_pin: document.getElementById('newPin').value.trim(),
        }),
      });
      closeModal();
      await showAlert('PIN Updated', 'Your login PIN has been updated.', 'success');
    } catch (err) {
      await showAlert('Error', err.message, 'danger');
    }
  });
}

function ensureSignedIn(callback) {
  if (currentUser()) {
    callback();
  } else {
    openLoginModal(callback);
  }
}

/* ==================== TAB 1: COLLECTIONS ==================== */
function renderCollectionsTab(container) {
  const { settings, members, months, payments } = state.data;
  const u = currentUser();
  const mNum = state.selectedMonth;
  const monthObj = months.find((m) => m.month_number === mNum);
  const mStats = getMonthStats(mNum);
  const overall = getOverallStats();

  const monthPayments = payments.filter(
    (p) => p.month_number === mNum && p.verification_status !== 'Rejected'
  );
  const pendingApprovals = payments.filter(
    (p) => p.month_number === mNum && p.verification_status === 'Pending'
  );
  const collectorsInMonth = [...new Set(monthPayments.map((p) => p.collected_by))];
  const modesInMonth = [...new Set(monthPayments.map((p) => p.payment_mode))];

  const modeSummaryText =
    Object.entries(mStats.byMode)
      .map(([mode, amt]) => `${mode}: ${fmtINR(amt)}`)
      .join(' · ') || 'No collections yet';

  const quickLabel = state.quickDefaults.payment_mode.toLowerCase().includes('cash')
    ? 'Quick Cash'
    : 'Quick Pay';

  const memberById = new Map(members.map((m) => [m.id, m]));

  const rows = members
    .map((m) => {
      const due = getMemberDue(m);
      const mPaysAll = getMemberMonthPayments(m.id, mNum, true);
      const paid = mPaysAll
        .filter((p) => p.verification_status !== 'Rejected')
        .reduce((s, p) => s + p.amount, 0);
      const balance = Math.max(0, due - paid);
      const status = paid >= due ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
      return { member: m, due, mPays: mPaysAll, paid, balance, status };
    })
    .filter((r) => {
      const q = state.searchQuery.trim().toLowerCase();
      if (q) {
        const matchName = r.member.name.toLowerCase().includes(q);
        const matchSerial = String(r.member.serial_no).includes(q);
        if (!matchName && !matchSerial) return false;
      }
      if (state.statusFilter !== 'all' && r.status !== state.statusFilter) return false;
      if (state.collectorFilter !== 'all') {
        if (!r.mPays.some((p) => p.collected_by === state.collectorFilter && p.verification_status !== 'Rejected')) return false;
      }
      if (state.modeFilter !== 'all') {
        if (!r.mPays.some((p) => p.payment_mode === state.modeFilter && p.verification_status !== 'Rejected')) return false;
      }
      return true;
    });

  const renderPaymentBadge = (p) => {
    if (p.verification_status === 'Approved') {
      return `<span class="badge badge-paid" title="Verified &amp; locked by ${esc(p.verified_by || 'Admin')}">✓ Verified</span>`;
    }
    if (p.verification_status === 'Pending') {
      return `<span class="badge badge-partial" title="Waiting for Admin verification">⏳ Pending Verify</span>`;
    }
    return `<span class="badge badge-unpaid" title="Rejected: ${esc(p.rejection_reason || '')}">✕ Rejected</span>`;
  };

  const canModifyPayment = (p) => {
    if (!u) return false;
    if (u.role === 'admin') return true;
    return p.entered_by === u.name && p.verification_status === 'Pending';
  };

  const renderPaymentLogs = (mPays) => {
    if (mPays.length === 0) {
      return `<span style="color:var(--text-muted);font-size:0.82rem">— Not collected yet —</span>`;
    }
    return `<div class="payment-chip-list">${mPays
      .map(
        (p) => `
      <div class="payment-mini">
        <div>
          <strong>${fmtINR(p.amount)}</strong>
          · <span>Collected by <strong>${esc(p.collected_by)}</strong></span>
          ${p.entered_by && p.entered_by.includes('(Read-Only)') ? `· <span style="color:var(--text-muted)">Submitted by <strong>${esc(p.entered_by.replace(' (Read-Only)', ''))}</strong></span>` : ''}
          · <span class="badge badge-info">${esc(p.payment_mode)}</span>
          · ${renderPaymentBadge(p)}
          · <span style="color:var(--text-muted)">${esc(fmtDate(p.paid_date))}</span>
          ${p.submitter_phone ? `· <span style="color:var(--text-muted)">Ph: ${esc(p.submitter_phone)}</span>` : ''}
          ${p.receipt_ref ? `· <span style="color:var(--text-muted)">Ref: ${esc(p.receipt_ref)}</span>` : ''}
          ${p.notes ? `<div style="color:var(--text-muted);font-size:0.76rem">Note: ${esc(p.notes)}</div>` : ''}
          ${p.verification_status === 'Rejected' && p.rejection_reason ? `<div style="color:var(--danger);font-size:0.75rem">Reason: ${esc(p.rejection_reason)}</div>` : ''}
        </div>
        <div class="no-print" style="display:flex;gap:4px;flex-wrap:wrap">
          ${
            isAdmin() && p.verification_status === 'Pending'
              ? `<button class="btn btn-success btn-sm" data-approve-payment="${p.id}">Approve</button>
                 <button class="btn btn-danger btn-sm" data-reject-payment="${p.id}">Reject</button>`
              : ''
          }
          ${
            canModifyPayment(p)
              ? `<button class="btn btn-ghost btn-sm" data-edit-payment="${p.id}" title="Edit payment">Edit</button>
                 <button class="btn btn-danger btn-sm" data-del-payment="${p.id}" title="Delete payment">&times;</button>`
              : ''
          }
        </div>
      </div>`
      )
      .join('')}</div>`;
  };

  const approvalBannerHtml =
    isAdmin() && pendingApprovals.length > 0
      ? `
    <div class="approval-banner no-print">
      <div class="toolbar">
        <div>
          <strong style="color:var(--gold)">⏳ ${pendingApprovals.length} Pending Collector Entry(ies) to Verify in Month ${mNum}</strong>
          <div style="font-size:0.8rem;color:var(--text-muted)">Collectors entered these collections. Verify the cash/UPI received and Approve to lock them.</div>
        </div>
        <button id="btnApproveAllMonth" class="btn btn-success btn-sm">Approve All (${pendingApprovals.length})</button>
      </div>
      <div class="approval-list">
        ${pendingApprovals
          .map((p) => {
            const mem = memberById.get(p.member_id);
            return `
            <div class="approval-item">
              <div style="font-size:0.85rem;display:flex;flex-wrap:wrap;align-items:center;gap:6px">
                <strong>#${mem?.serial_no} ${esc(mem?.name || 'Unknown')}</strong>
                <span>— <strong>${fmtINR(p.amount)}</strong> via</span>
                <span class="badge badge-info">${esc(p.payment_mode)}</span>
                <span>by <strong>${esc(p.collected_by)}</strong> (${esc(fmtDate(p.paid_date))})</span>
                ${p.entered_by && p.entered_by.includes('(Read-Only)') ? `<span style="color:var(--text-muted)">· Submitted by <strong>${esc(p.entered_by.replace(' (Read-Only)', ''))}</strong></span>` : ''}
                ${p.submitter_phone ? `<span style="color:var(--text-muted)">Ph: ${esc(p.submitter_phone)}</span>` : ''}
                ${p.receipt_ref ? `<span style="color:var(--text-muted)">Ref: ${esc(p.receipt_ref)}</span>` : ''}
                ${p.notes ? `<span style="color:var(--text-muted)">· Note: ${esc(p.notes)}</span>` : ''}
              </div>
              <div style="display:flex;gap:6px">
                <button class="btn btn-success btn-sm" data-approve-payment="${p.id}">Approve</button>
                <button class="btn btn-danger btn-sm" data-reject-payment="${p.id}">Reject</button>
              </div>
            </div>`;
          })
          .join('')}
      </div>
    </div>`
      : '';

  const collectorControlHtml =
    u && u.role === 'collector'
      ? `<span class="badge badge-info" style="font-size:0.84rem;padding:6px 12px">Locked to: <strong>${esc(u.name)}</strong> (Needs Admin Verify)</span>`
      : `<label style="font-size:0.8rem;font-weight:600">Collected By:
          <select id="qcCollector" class="select" style="margin-left:4px">
            ${settings.collectors
              .map(
                (c) =>
                  `<option value="${esc(c)}" ${c === state.quickDefaults.collected_by ? 'selected' : ''}>${esc(c)}</option>`
              )
              .join('')}
            <option value="__custom__">+ New Collector...</option>
          </select>
        </label>`;

  container.innerHTML = `
    <div class="print-only" style="margin-bottom: 12px;">
      <h2>${esc(settings.church_name)} (Run by ${esc(settings.organization_name)})</h2>
      <p style="margin:2px 0"><strong>${esc(settings.fund_name)} — ${esc(monthObj?.label || `Month ${mNum}`)} Collection Sheet</strong></p>
      <p>Collected: ${fmtINR(mStats.collected)} / ${fmtINR(mStats.expected)} (${mStats.pct}%) · Paid: ${mStats.paidCount} · Partial: ${mStats.partialCount} · Unpaid: ${mStats.unpaidCount}</p>
    </div>

    ${approvalBannerHtml}

    <div class="kpi-grid">
      <div class="card kpi-card">
        <div class="kpi-label">${esc(monthObj?.label || `Month ${mNum}`)} Collection</div>
        <div class="kpi-value">${fmtINR(mStats.collected)} <span style="font-size:0.85rem;color:var(--text-muted);font-weight:500">/ ${fmtINR(mStats.expected)}</span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${mStats.pct}%"></div></div>
        <div class="kpi-sub">${mStats.pct}% · Pending ${fmtINR(mStats.pending)}${mStats.pendingVerifyCount ? ` · ${mStats.pendingVerifyCount} awaiting verify` : ''}</div>
      </div>

      <div class="card kpi-card">
        <div class="kpi-label">Member Status (${members.length})</div>
        <div class="kpi-value">${mStats.paidCount} <span style="font-size:0.85rem;color:var(--text-muted);font-weight:500">Paid</span></div>
        <div class="kpi-sub">
          <span class="badge badge-paid">${mStats.paidCount} Paid</span>
          <span class="badge badge-partial">${mStats.partialCount} Partial</span>
          <span class="badge badge-unpaid">${mStats.unpaidCount} Unpaid</span>
        </div>
      </div>

      <div class="card kpi-card">
        <div class="kpi-label">Collection Modes (M${mNum})</div>
        <div class="kpi-value">${fmtINR(mStats.collected)}</div>
        <div class="kpi-sub">${esc(modeSummaryText)}</div>
      </div>

      <div class="card kpi-card">
        <div class="kpi-label">Overall Fund Balance</div>
        <div class="kpi-value">${fmtINR(overall.netBalance)}</div>
        <div class="kpi-sub">In: ${fmtINR(overall.totalCollected)} · Out: ${fmtINR(overall.totalPayoutsGiven)}</div>
      </div>
    </div>

    ${
      u
        ? `<div class="quick-bar no-print">
            <div>
              <div class="quick-bar-title">Quick Collect Defaults</div>
              <div style="font-size:0.78rem;color:var(--text-muted)">Set mode &amp; date, then tap "${quickLabel}" on any member (asks confirmation before saving).</div>
            </div>
            <div class="toolbar-group">
              ${collectorControlHtml}
              <label style="font-size:0.8rem;font-weight:600">Mode:
                <select id="qcMode" class="select" style="margin-left:4px">
                  ${settings.payment_modes
                    .map(
                      (pm) =>
                        `<option value="${esc(pm)}" ${pm === state.quickDefaults.payment_mode ? 'selected' : ''}>${esc(pm)}</option>`
                    )
                    .join('')}
                </select>
              </label>
              <label style="font-size:0.8rem;font-weight:600">Date:
                <input id="qcDate" type="date" class="input" value="${esc(state.quickDefaults.paid_date)}" style="margin-left:4px" />
              </label>
            </div>
          </div>`
        : ''
    }

    <div class="card no-print" style="padding:12px 14px">
      <div class="toolbar">
        <div class="toolbar-group">
          <input id="searchInput" type="search" class="input" placeholder="Search name or #..." value="${esc(state.searchQuery)}" style="min-width:180px;flex:1 1 180px" />
          <div class="filter-pills">
            <button class="pill-btn ${state.statusFilter === 'all' ? 'active' : ''}" data-status="all">All (${members.length})</button>
            <button class="pill-btn ${state.statusFilter === 'unpaid' ? 'active' : ''}" data-status="unpaid">Unpaid (${mStats.unpaidCount})</button>
            <button class="pill-btn ${state.statusFilter === 'partial' ? 'active' : ''}" data-status="partial">Partial (${mStats.partialCount})</button>
            <button class="pill-btn ${state.statusFilter === 'paid' ? 'active' : ''}" data-status="paid">Paid (${mStats.paidCount})</button>
          </div>
        </div>
        <div class="toolbar-group">
          <select id="filterCollector" class="select">
            <option value="all">All Collectors</option>
            ${collectorsInMonth
              .map(
                (c) =>
                  `<option value="${esc(c)}" ${c === state.collectorFilter ? 'selected' : ''}>By: ${esc(c)}</option>`
              )
              .join('')}
          </select>
          <select id="filterMode" class="select">
            <option value="all">All Modes</option>
            ${modesInMonth
              .map(
                (pm) =>
                  `<option value="${esc(pm)}" ${pm === state.modeFilter ? 'selected' : ''}>Mode: ${esc(pm)}</option>`
              )
              .join('')}
          </select>
          <button id="btnCopyWhatsApp" class="btn btn-secondary">WhatsApp Summary</button>
          <button id="btnExportMonthCsv" class="btn btn-secondary">Export CSV</button>
        </div>
      </div>
    </div>

    <!-- Desktop / Tablet Table -->
    <div class="table-wrap desktop-collection-table">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Member Name</th>
            <th class="num">Shares</th>
            <th class="num">Monthly Due</th>
            <th class="num">Paid</th>
            <th class="num">Balance</th>
            <th>Status</th>
            <th>Collection Log (Collected By · Mode · Status · Date)</th>
            <th class="no-print">Action</th>
          </tr>
        </thead>
        <tbody>
          ${
            rows.length === 0
              ? `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text-muted)">No members match the current filter.</td></tr>`
              : rows
                  .map(({ member, due, mPays, paid, balance, status }) => {
                    const badge =
                      status === 'paid'
                        ? `<span class="badge badge-paid">Paid</span>`
                        : status === 'partial'
                          ? `<span class="badge badge-partial">Partial</span>`
                          : `<span class="badge badge-unpaid">Unpaid</span>`;

                    const actionsHtml =
                      balance > 0
                        ? `<div style="display:flex;gap:6px;flex-wrap:wrap">
                             <button class="btn btn-primary btn-sm" data-quick-pay="${member.id}" data-amt="${balance}">${quickLabel} ${fmtINR(balance)}</button>
                             ${u || !settings.allow_readonly_submit ? `<button class="btn btn-secondary btn-sm" data-collect-modal="${member.id}">Details</button>` : ''}
                           </div>`
                        : isAdmin()
                          ? `<button class="btn btn-ghost btn-sm" data-collect-modal="${member.id}">+ Extra</button>`
                          : `<span class="badge badge-paid">Complete</span>`;

                    return `
                      <tr>
                        <td class="mono" style="color:var(--text-muted)">${member.serial_no}</td>
                        <td><strong>${esc(member.name)}</strong>${member.phone ? `<div style="font-size:0.76rem;color:var(--text-muted)">${esc(member.phone)}</div>` : ''}</td>
                        <td class="num mono">${member.shares}</td>
                        <td class="num mono">${fmtINR(due)}</td>
                        <td class="num mono" style="color:var(--success);font-weight:600">${fmtINR(paid)}</td>
                        <td class="num mono" style="color:${balance > 0 ? 'var(--danger)' : 'var(--text-muted)'};font-weight:${balance > 0 ? '700' : '400'}">${fmtINR(balance)}</td>
                        <td>${badge}</td>
                        <td>${renderPaymentLogs(mPays)}</td>
                        <td class="no-print">${actionsHtml}</td>
                      </tr>
                    `;
                  })
                  .join('')
          }
        </tbody>
      </table>
    </div>

    <!-- Mobile Card List (<= 768px) -->
    <div class="mobile-member-list">
      ${
        rows.length === 0
          ? `<div class="card" style="text-align:center;color:var(--text-muted)">No members match the current filter.</div>`
          : rows
              .map(({ member, due, mPays, paid, balance, status }) => {
                const badge =
                  status === 'paid'
                    ? `<span class="badge badge-paid">Paid</span>`
                    : status === 'partial'
                      ? `<span class="badge badge-partial">Partial</span>`
                      : `<span class="badge badge-unpaid">Unpaid</span>`;

                return `
                  <div class="mobile-member-card">
                    <div class="mmc-top">
                      <div>
                        <div style="font-size:1rem;font-weight:700">#${member.serial_no} ${esc(member.name)}</div>
                        <div style="font-size:0.78rem;color:var(--text-muted)">${member.shares} share(s)${member.phone ? ` · ${esc(member.phone)}` : ''}</div>
                      </div>
                      ${badge}
                    </div>
                    <div class="mmc-stats">
                      <div>
                        <div class="mmc-stat-label">Due</div>
                        <div class="mmc-stat-val">${fmtINR(due)}</div>
                      </div>
                      <div>
                        <div class="mmc-stat-label">Paid</div>
                        <div class="mmc-stat-val" style="color:var(--success)">${fmtINR(paid)}</div>
                      </div>
                      <div>
                        <div class="mmc-stat-label">Balance</div>
                        <div class="mmc-stat-val" style="color:${balance > 0 ? 'var(--danger)' : 'var(--text-muted)'}">${fmtINR(balance)}</div>
                      </div>
                    </div>
                    ${mPays.length > 0 ? renderPaymentLogs(mPays) : ''}
                    ${
                      balance > 0
                        ? `<div class="mmc-actions" style="${u || !settings.allow_readonly_submit ? '' : 'grid-template-columns:1fr'}">
                             <button class="btn btn-primary" data-quick-pay="${member.id}" data-amt="${balance}">${quickLabel} ${fmtINR(balance)}</button>
                             ${u || !settings.allow_readonly_submit ? `<button class="btn btn-secondary" data-collect-modal="${member.id}">Details</button>` : ''}
                           </div>`
                        : isAdmin()
                          ? `<button class="btn btn-ghost btn-sm" data-collect-modal="${member.id}">+ Add Extra Payment</button>`
                          : ''
                    }
                  </div>
                `;
              })
              .join('')
      }
    </div>
  `;

  // Wire Quick Collect defaults
  const qcCollector = document.getElementById('qcCollector');
  if (qcCollector) {
    qcCollector.addEventListener('change', async () => {
      if (qcCollector.value === '__custom__') {
        const name = await showPrompt({
          title: 'Add New Collector',
          message: 'Enter the name of the person collecting payments:',
          placeholder: 'e.g. Pastor, Antony, Shamin...',
          confirmText: 'Add Collector',
        });
        if (name && name.trim()) {
          const clean = name.trim();
          if (!state.data.settings.collectors.includes(clean)) {
            state.data.settings.collectors.push(clean);
          }
          state.quickDefaults.collected_by = clean;
        }
        renderCollectionsTab(container);
      } else {
        state.quickDefaults.collected_by = qcCollector.value;
      }
    });
  }

  document.getElementById('qcMode')?.addEventListener('change', (e) => {
    state.quickDefaults.payment_mode = e.target.value;
    renderCollectionsTab(container);
  });
  document.getElementById('qcDate')?.addEventListener('change', (e) => {
    state.quickDefaults.paid_date = e.target.value;
  });

  // Search & filters
  const searchInput = document.getElementById('searchInput');
  searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    const pos = e.target.selectionStart;
    renderCollectionsTab(container);
    const el = document.getElementById('searchInput');
    if (el) {
      el.focus();
      el.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.statusFilter = btn.dataset.status;
      renderCollectionsTab(container);
    });
  });

  document.getElementById('filterCollector').addEventListener('change', (e) => {
    state.collectorFilter = e.target.value;
    renderCollectionsTab(container);
  });
  document.getElementById('filterMode').addEventListener('change', (e) => {
    state.modeFilter = e.target.value;
    renderCollectionsTab(container);
  });

  // Quick Cash / Quick Pay with centered confirmation (or Read-Only extra details modal)
  container.querySelectorAll('[data-quick-pay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const memberId = Number(btn.dataset.quickPay);
      const amount = Number(btn.dataset.amt);
      if (!currentUser() && state.data.settings.allow_readonly_submit) {
        openReadOnlySubmitModal(memberId, mNum, amount);
        return;
      }
      ensureSignedIn(async () => {
        const user = currentUser();
        const member = state.data.members.find((x) => x.id === memberId);
        const effectiveCollector = user.role === 'admin' ? state.quickDefaults.collected_by : user.name;

        if (!effectiveCollector) {
          await showAlert('Collector Required', 'Please choose a collector first.', 'danger');
          return;
        }

        const confirmed = await showConfirm({
          title: `Confirm ${quickLabel}`,
          messageHtml: `
            <p style="margin:0">Are you sure you want to record this payment?</p>
            <div class="dialog-summary-box">
              <div><strong>Member:</strong> #${member?.serial_no} ${esc(member?.name || '')}</div>
              <div><strong>Month:</strong> ${esc(monthObj?.label || `Month ${mNum}`)}</div>
              <div><strong>Amount:</strong> <strong style="color:var(--primary)">${fmtINR(amount)}</strong></div>
              <div><strong>Collected By:</strong> ${esc(effectiveCollector)}</div>
              <div><strong>Mode:</strong> ${esc(state.quickDefaults.payment_mode)}</div>
              <div><strong>Date:</strong> ${esc(fmtDate(state.quickDefaults.paid_date))}</div>
              <div><strong>Status:</strong> ${user.role === 'admin' ? 'Verified Immediately (Admin)' : 'Pending Admin Verification'}</div>
            </div>
          `,
          confirmText: `Confirm ${fmtINR(amount)}`,
          cancelText: 'Cancel',
        });

        if (!confirmed) return;

        try {
          const res = await api('/api/payments', {
            method: 'POST',
            body: JSON.stringify({
              member_id: memberId,
              month_number: mNum,
              amount,
              collected_by: effectiveCollector,
              payment_mode: state.quickDefaults.payment_mode,
              paid_date: state.quickDefaults.paid_date,
            }),
          });
          state.data = res.state;
          renderAll();
          await showAlert(
            'Payment Recorded',
            `Saved ${fmtINR(amount)} for ${member?.name} (${state.quickDefaults.payment_mode} by ${effectiveCollector}).`,
            'success'
          );
        } catch (err) {
          await showAlert('Cannot Record Payment', err.message, 'danger');
        }
      });
    });
  });

  // Detailed collect modal (or Read-Only extra details modal)
  container.querySelectorAll('[data-collect-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const memberId = Number(btn.dataset.collectModal);
      if (!currentUser() && state.data.settings.allow_readonly_submit) {
        openReadOnlySubmitModal(memberId, mNum, null);
        return;
      }
      ensureSignedIn(() => openCollectModal(memberId, mNum));
    });
  });

  // Edit payment
  container.querySelectorAll('[data-edit-payment]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = Number(btn.dataset.editPayment);
      ensureSignedIn(() => openEditPaymentModal(pid));
    });
  });

  // Delete payment
  container.querySelectorAll('[data-del-payment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Delete Payment Entry',
        messageHtml: '<p style="margin:0">Are you sure you want to delete this payment entry? This action is recorded in the audit log.</p>',
        confirmText: 'Delete',
        cancelText: 'Cancel',
        danger: true,
      });
      if (!ok) return;
      try {
        const res = await api(`/api/payments/${btn.dataset.delPayment}`, { method: 'DELETE' });
        state.data = res.state;
        renderAll();
        await showAlert('Deleted', 'Payment entry has been removed.', 'success');
      } catch (err) {
        await showAlert('Error', err.message, 'danger');
      }
    });
  });

  // Admin: Approve / Reject / Approve All
  container.querySelectorAll('[data-approve-payment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api(`/api/payments/${btn.dataset.approvePayment}/verify`, {
          method: 'POST',
          body: JSON.stringify({ status: 'Approved' }),
        });
        state.data = res.state;
        renderAll();
      } catch (err) {
        await showAlert('Error', err.message, 'danger');
      }
    });
  });

  container.querySelectorAll('[data-reject-payment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const reason = await showPrompt({
        title: 'Reject Collector Entry',
        message: 'Enter the reason for rejecting this entry (e.g. Wrong amount, not received):',
        placeholder: 'Reason...',
        confirmText: 'Reject Entry',
      });
      if (reason === null) return;
      try {
        const res = await api(`/api/payments/${btn.dataset.rejectPayment}/verify`, {
          method: 'POST',
          body: JSON.stringify({ status: 'Rejected', reason: reason.trim() }),
        });
        state.data = res.state;
        renderAll();
        await showAlert('Rejected', 'The payment entry was marked Rejected and excluded from totals.', 'success');
      } catch (err) {
        await showAlert('Error', err.message, 'danger');
      }
    });
  });

  const btnApproveAll = document.getElementById('btnApproveAllMonth');
  if (btnApproveAll) {
    btnApproveAll.addEventListener('click', async () => {
      const ok = await showConfirm({
        title: `Approve All (${pendingApprovals.length})`,
        messageHtml: `<p style="margin:0">Approve and lock all <strong>${pendingApprovals.length}</strong> pending collector entries for Month ${mNum}?</p>`,
        confirmText: 'Approve All',
      });
      if (!ok) return;
      try {
        const res = await api('/api/payments/approve-all', {
          method: 'POST',
          body: JSON.stringify({ month_number: mNum }),
        });
        state.data = res.state;
        renderAll();
        await showAlert('Approved', `Approved and locked ${res.count} payment entry(ies).`, 'success');
      } catch (err) {
        await showAlert('Error', err.message, 'danger');
      }
    });
  }

  document.getElementById('btnCopyWhatsApp').addEventListener('click', () => {
    copyWhatsAppSummary(mNum);
  });

  document.getElementById('btnExportMonthCsv').addEventListener('click', () => {
    exportMonthCSV(mNum);
  });
}

function openReadOnlySubmitModal(memberId, monthNumber, fixedAmount = null) {
  const { members, months, settings } = state.data;
  const member = members.find((m) => m.id === memberId);
  const monthObj = months.find((m) => m.month_number === monthNumber);
  const due = getMemberDue(member);
  const alreadyPaid = getMemberMonthPaid(memberId, monthNumber);
  const remaining = Math.max(0, due - alreadyPaid);
  const defaultAmt = fixedAmount || remaining || due;
  const defaultMode = state.quickDefaults.payment_mode || settings.payment_modes[0] || 'Cash';
  const defaultDate = state.quickDefaults.paid_date;

  openModal(
    `Quick Submit (Read-Only) — ${member.name}`,
    `
    <form id="roPaymentForm" class="form-grid">
      <div style="background:#fffbeb;padding:10px 12px;border-radius:8px;border:1px solid #fcd34d;font-size:0.83rem;color:#92400e">
        <strong>Pending Treasurer Approval:</strong> Please fill in your name and payment details below. This entry will be marked <strong>Pending Verify</strong> until the Treasurer approves it.
      </div>

      <div style="background:var(--surface-alt);padding:10px 12px;border-radius:8px;border:1px solid var(--border);font-size:0.85rem">
        <strong>${esc(monthObj?.label || `Month ${monthNumber}`)}</strong> ·
        Shares: <strong>${member.shares}</strong> (${fmtINR(due)} due) ·
        Already Recorded: <strong>${fmtINR(alreadyPaid)}</strong>
      </div>

      <div class="form-row">
        <div class="field">
          <label>Amount (₹) — Fixed</label>
          <input id="roAmount" type="number" readonly required class="input" value="${defaultAmt}" />
        </div>
        <div class="field">
          <label>Payment Date</label>
          <input id="roDate" type="date" required class="input" value="${esc(defaultDate)}" />
        </div>
      </div>

      <div class="field">
        <label>Your Name *</label>
        <input id="roSubmittedBy" type="text" required minlength="2" class="input" placeholder="Who is entering / paying?" />
      </div>

      <div class="field">
        <label>Collected By *</label>
        <input id="roCollector" type="text" required minlength="2" class="input" placeholder="Who received the money?" />
        <div class="chip-row">
          ${settings.collectors
            .map((c) => `<button type="button" class="chip" data-ro-collector="${esc(c)}">${esc(c)}</button>`)
            .join('')}
        </div>
      </div>

      <div class="field">
        <label>Mode of Payment *</label>
        <input id="roMode" type="text" required class="input" value="${esc(defaultMode)}" />
        <div class="chip-row">
          ${settings.payment_modes
            .map(
              (pm) =>
                `<button type="button" class="chip ${pm === defaultMode ? 'selected' : ''}" data-ro-mode="${esc(pm)}">${esc(pm)}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="field">
        <label>Notes / Details (Optional)</label>
        <input id="roNotes" type="text" class="input" placeholder="e.g. Handed cash after Sunday Mass" />
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelRo">Cancel</button>
        <button type="submit" class="btn btn-primary">Submit for Verification</button>
      </div>
    </form>
    `
  );

  document.querySelectorAll('[data-ro-collector]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('roCollector').value = chip.dataset.roCollector;
      document.querySelectorAll('[data-ro-collector]').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
    });
  });

  document.querySelectorAll('[data-ro-mode]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('roMode').value = chip.dataset.roMode;
      document.querySelectorAll('[data-ro-mode]').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
    });
  });

  document.getElementById('btnCancelRo').addEventListener('click', closeModal);

  document.getElementById('roPaymentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      member_id: memberId,
      month_number: monthNumber,
      amount: Number(document.getElementById('roAmount').value),
      paid_date: document.getElementById('roDate').value,
      submitted_by: document.getElementById('roSubmittedBy').value.trim(),
      collected_by: document.getElementById('roCollector').value.trim(),
      payment_mode: document.getElementById('roMode').value.trim(),
      notes: document.getElementById('roNotes').value.trim(),
    };

    try {
      const res = await api('/api/public-payments', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.data = res.state;
      state.quickDefaults.payment_mode = payload.payment_mode;
      state.quickDefaults.paid_date = payload.paid_date;
      closeModal();
      renderAll();
      await showAlert(
        'Submitted for Verification',
        `Recorded ${fmtINR(payload.amount)} for ${member.name} (${payload.payment_mode} by ${payload.collected_by}). Marked Pending Verify until the Treasurer approves it.`,
        'success'
      );
    } catch (err) {
      await showAlert('Cannot Submit Payment', err.message, 'danger');
    }
  });
}

function openCollectModal(memberId, monthNumber, existingPayment = null) {
  const { members, months, settings } = state.data;
  const u = currentUser();
  const member = members.find((m) => m.id === memberId);
  const monthObj = months.find((m) => m.month_number === monthNumber);
  const due = getMemberDue(member);
  const alreadyPaid = getMemberMonthPaid(memberId, monthNumber);
  const remaining = Math.max(0, due - alreadyPaid);

  const defaultAmt = existingPayment ? existingPayment.amount : remaining || due;
  const defaultCollector =
    u && u.role === 'collector'
      ? u.name
      : existingPayment
        ? existingPayment.collected_by
        : state.quickDefaults.collected_by || settings.collectors[0] || '';
  const defaultMode = existingPayment
    ? existingPayment.payment_mode
    : state.quickDefaults.payment_mode || settings.payment_modes[0] || 'Cash';
  const defaultDate = existingPayment ? existingPayment.paid_date : state.quickDefaults.paid_date;

  const collectorLocked = u && u.role === 'collector';

  openModal(
    existingPayment ? `Edit Payment — ${member.name}` : `Record Payment — ${member.name}`,
    `
    <form id="paymentForm" class="form-grid">
      <div style="background:var(--surface-alt);padding:10px 12px;border-radius:8px;border:1px solid var(--border);font-size:0.85rem">
        <strong>${esc(monthObj?.label || `Month ${monthNumber}`)}</strong> ·
        Shares: <strong>${member.shares}</strong> (${fmtINR(due)} due) ·
        Already Recorded: <strong>${fmtINR(alreadyPaid)}</strong>
      </div>

      <div class="form-row">
        <div class="field">
          <label>Amount Collected (₹)</label>
          <input id="payAmount" type="number" min="1" required class="input" value="${defaultAmt}" />
        </div>
        <div class="field">
          <label>Collection Date</label>
          <input id="payDate" type="date" required class="input" value="${esc(defaultDate)}" />
        </div>
      </div>

      <div class="field">
        <label>Collected By ${collectorLocked ? '(Locked to your login)' : '(Who received the money?)'}</label>
        <input id="payCollector" type="text" required class="input" ${collectorLocked ? 'readonly' : ''} value="${esc(defaultCollector)}" />
        ${
          collectorLocked
            ? ''
            : `<div class="chip-row" id="collectorChips">
                ${settings.collectors
                  .map(
                    (c) =>
                      `<button type="button" class="chip ${c === defaultCollector ? 'selected' : ''}" data-pick-collector="${esc(c)}">${esc(c)}</button>`
                  )
                  .join('')}
              </div>`
        }
      </div>

      <div class="field">
        <label>Mode of Collection</label>
        <input id="payMode" type="text" required class="input" placeholder="e.g. Cash, GPay / UPI" value="${esc(defaultMode)}" />
        <div class="chip-row" id="modeChips">
          ${settings.payment_modes
            .map(
              (pm) =>
                `<button type="button" class="chip ${pm === defaultMode ? 'selected' : ''}" data-pick-mode="${esc(pm)}">${esc(pm)}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="form-row">
        <div class="field">
          <label>Receipt / UPI Ref (Optional)</label>
          <input id="payRef" type="text" class="input" placeholder="UPI txn ID or receipt #" value="${esc(existingPayment?.receipt_ref || '')}" />
        </div>
        <div class="field">
          <label>Notes (Optional)</label>
          <input id="payNotes" type="text" class="input" placeholder="e.g. Paid for 2 shares" value="${esc(existingPayment?.notes || '')}" />
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelModal">Cancel</button>
        <button type="submit" class="btn btn-primary">${existingPayment ? 'Save Changes' : 'Save Payment'}</button>
      </div>
    </form>
    `
  );

  document.querySelectorAll('[data-pick-collector]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('payCollector').value = chip.dataset.pickCollector;
      document.querySelectorAll('[data-pick-collector]').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
    });
  });

  document.querySelectorAll('[data-pick-mode]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('payMode').value = chip.dataset.pickMode;
      document.querySelectorAll('[data-pick-mode]').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
    });
  });

  document.getElementById('btnCancelModal').addEventListener('click', closeModal);

  document.getElementById('paymentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      member_id: memberId,
      month_number: monthNumber,
      amount: Number(document.getElementById('payAmount').value),
      paid_date: document.getElementById('payDate').value,
      collected_by: document.getElementById('payCollector').value.trim(),
      payment_mode: document.getElementById('payMode').value.trim(),
      receipt_ref: document.getElementById('payRef').value.trim(),
      notes: document.getElementById('payNotes').value.trim(),
    };

    try {
      const res = existingPayment
        ? await api(`/api/payments/${existingPayment.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await api('/api/payments', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      state.data = res.state;
      state.quickDefaults.collected_by = payload.collected_by;
      state.quickDefaults.payment_mode = payload.payment_mode;
      state.quickDefaults.paid_date = payload.paid_date;
      closeModal();
      renderAll();
      await showAlert(
        existingPayment ? 'Payment Updated' : 'Payment Saved',
        existingPayment
          ? `Updated payment for ${member.name}.`
          : `Saved ${fmtINR(payload.amount)} for ${member.name} (${payload.payment_mode} by ${payload.collected_by}).`,
        'success'
      );
    } catch (err) {
      await showAlert('Error', err.message, 'danger');
    }
  });
}

function openEditPaymentModal(paymentId) {
  const payment = state.data.payments.find((p) => p.id === paymentId);
  if (!payment) return;
  openCollectModal(payment.member_id, payment.month_number, payment);
}

/* ==================== TAB 2: DRAW WINNERS ==================== */
function renderKulukalTab(container) {
  const { settings, members, months, winners } = state.data;
  const mNum = state.selectedMonth;
  const monthObj = months.find((m) => m.month_number === mNum);
  const monthWinners = winners.filter((w) => w.month_number === mNum);
  const winsMap = getMemberWinsMap();
  const admin = isAdmin();

  const totalSlots = settings.draws_per_month;
  const slots = [];
  for (let d = 1; d <= totalSlots; d++) {
    slots.push({
      drawNumber: d,
      winner: monthWinners.find((w) => w.draw_number === d) || null,
    });
  }

  const paidOutTotal = monthWinners
    .filter((w) => w.payout_status === 'Paid')
    .reduce((s, w) => s + w.payout_amount, 0);

  container.innerHTML = `
    <div class="card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
      <div>
        <h2 style="margin:0;font-size:1.05rem">${esc(monthObj?.label || `Month ${mNum}`)} — Draw Selected Winners</h2>
        <p style="margin:4px 0 0;font-size:0.85rem;color:var(--text-muted)">
          Record the ${totalSlots} winners selected in the church ${esc(getDrawWeekLabel(settings.draw_week))} (${fmtINR(settings.payout_amount)} payout each). ${admin ? '' : '(Admin sign-in required to modify winners)'}
        </p>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <span class="badge badge-info">${monthWinners.length} / ${totalSlots} Recorded</span>
        <span class="badge badge-paid">Paid Out: ${fmtINR(paidOutTotal)}</span>
        ${admin ? `<button id="btnEditMonthDate" class="btn btn-secondary btn-sm no-print">Edit Draw Date (${esc(monthObj?.kulukal_date ? fmtDate(monthObj.kulukal_date) : 'Set')})</button>` : ''}
      </div>
    </div>

    <div class="draws-grid">
      ${slots
        .map(({ drawNumber, winner }) => {
          const wMember = winner ? members.find((m) => m.id === winner.member_id) : null;
          const isPaid = winner?.payout_status === 'Paid';
          return `
            <div class="draw-card">
              <div class="draw-card-head">
                <span class="draw-num">Draw #${drawNumber}</span>
                ${
                  winner
                    ? isPaid
                      ? `<span class="badge badge-paid">Payout Given (${fmtINR(winner.payout_amount)})</span>`
                      : `<span class="badge badge-partial">Payout Pending (${fmtINR(winner.payout_amount)})</span>`
                    : `<span class="badge badge-neutral">Not Recorded</span>`
                }
              </div>

              ${
                winner && wMember
                  ? `
                <div>
                  <div style="font-size:1.05rem;font-weight:700">#${wMember.serial_no} ${esc(wMember.name)}</div>
                  <div style="font-size:0.82rem;color:var(--text-muted)">
                    Holds ${wMember.shares} share(s) · Won ${(winsMap.get(wMember.id) || []).length}/${wMember.shares} times total
                  </div>
                </div>
                <div style="font-size:0.82rem;background:var(--surface-alt);padding:8px 10px;border-radius:7px;border:1px solid var(--border)">
                  ${
                    isPaid
                      ? `Paid <strong>${fmtINR(winner.payout_amount)}</strong> by <strong>${esc(winner.paid_by || '—')}</strong> via <strong>${esc(winner.payout_mode || 'Cash')}</strong> on <strong>${esc(winner.payout_date ? fmtDate(winner.payout_date) : '—')}</strong>`
                      : `Winner recorded — ${fmtINR(winner.payout_amount)} payout not yet marked as given.`
                  }
                  ${winner.notes ? `<div style="margin-top:4px;color:var(--text-muted)">Note: ${esc(winner.notes)}</div>` : ''}
                </div>
                ${
                  admin
                    ? `<div class="no-print" style="display:flex;gap:6px;flex-wrap:wrap">
                        ${
                          !isPaid
                            ? `<button class="btn btn-primary btn-sm" data-edit-winner="${drawNumber}">Mark ₹${winner.payout_amount} Paid</button>`
                            : `<button class="btn btn-secondary btn-sm" data-edit-winner="${drawNumber}">Edit Winner / Payout</button>`
                        }
                        <button class="btn btn-danger btn-sm" data-del-winner="${winner.id}">Clear Slot</button>
                      </div>`
                    : ''
                }
              `
                  : `
                <div style="color:var(--text-muted);font-size:0.86rem;padding:8px 0">
                  No winner recorded for Draw #${drawNumber} yet.
                </div>
                ${
                  admin
                    ? `<div class="no-print">
                        <button class="btn btn-primary btn-sm" data-edit-winner="${drawNumber}">+ Record Winner #${drawNumber}</button>
                      </div>`
                    : ''
                }
              `
              }
            </div>
          `;
        })
        .join('')}
    </div>

    <div class="card">
      <h3 style="margin:0 0 10px;font-size:0.98rem">All Members — Share Eligibility &amp; Draw Wins Summary</h3>
      <div class="table-wrap resp-table-wrap" style="box-shadow:none">
        <table class="resp-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Member Name</th>
              <th class="num">Total Shares</th>
              <th class="num">Times Won</th>
              <th class="num">Remaining Shares</th>
              <th>Won In Months</th>
            </tr>
          </thead>
          <tbody>
            ${members
              .map((m) => {
                const mWins = winsMap.get(m.id) || [];
                const remaining = Math.max(0, m.shares - mWins.length);
                const monthsText =
                  mWins.length > 0
                    ? mWins
                        .map(
                          (w) =>
                            `<span class="badge ${w.payout_status === 'Paid' ? 'badge-paid' : 'badge-partial'}">M${w.month_number} (#${w.draw_number})</span>`
                        )
                        .join(' ')
                    : `<span style="color:var(--text-muted)">None yet</span>`;
                return `
                  <tr>
                    <td class="mono" data-label="Serial #" style="color:var(--text-muted)">${m.serial_no}</td>
                    <td data-label="Member"><strong>${esc(m.name)}</strong></td>
                    <td class="num mono" data-label="Total Shares">${m.shares}</td>
                    <td class="num mono" data-label="Times Won">${mWins.length}</td>
                    <td class="num mono" data-label="Remaining">
                      <span class="badge ${remaining > 0 ? 'badge-info' : 'badge-neutral'}">${remaining} left</span>
                    </td>
                    <td data-label="Won In">${monthsText}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-edit-winner]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openWinnerModal(mNum, Number(btn.dataset.editWinner));
    });
  });

  container.querySelectorAll('[data-del-winner]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Clear Draw Winner Slot',
        messageHtml: '<p style="margin:0">Are you sure you want to clear this Draw winner slot?</p>',
        confirmText: 'Clear Slot',
        cancelText: 'Cancel',
        danger: true,
      });
      if (!ok) return;
      try {
        const res = await api(`/api/winners/${btn.dataset.delWinner}`, { method: 'DELETE' });
        state.data = res.state;
        renderAll();
        await showAlert('Slot Cleared', 'The Draw winner slot has been cleared.', 'success');
      } catch (err) {
        await showAlert('Error', err.message, 'danger');
      }
    });
  });

  const btnEditMonthDate = document.getElementById('btnEditMonthDate');
  if (btnEditMonthDate) {
    btnEditMonthDate.addEventListener('click', () => openEditMonthModal(monthObj));
  }
}

function openWinnerModal(monthNumber, drawNumber) {
  const { members, settings, winners, months } = state.data;
  const existing = winners.find(
    (w) => w.month_number === monthNumber && w.draw_number === drawNumber
  );
  const monthObj = months.find((m) => m.month_number === monthNumber);
  const winsMap = getMemberWinsMap();

  openModal(
    `${monthObj?.label || `Month ${monthNumber}`} — Draw #${drawNumber}`,
    `
    <form id="winnerForm" class="form-grid">
      <div class="field">
        <label>Selected Winner (from Church Draw)</label>
        <select id="winMember" class="select" required>
          <option value="">-- Select Member --</option>
          ${members
            .map((m) => {
              const allWins = (winsMap.get(m.id) || []).filter((w) => w.id !== existing?.id).length;
              const left = m.shares - allWins;
              const disabled = left <= 0 ? 'disabled' : '';
              const selected = existing?.member_id === m.id ? 'selected' : '';
              return `<option value="${m.id}" ${selected} ${disabled}>#${m.serial_no} ${esc(m.name)} — ${m.shares} shares (${left} left)</option>`;
            })
            .join('')}
        </select>
      </div>

      <div class="form-row">
        <div class="field">
          <label>Payout Amount (₹)</label>
          <input id="winAmount" type="number" class="input" required value="${existing ? existing.payout_amount : settings.payout_amount}" />
        </div>
        <div class="field">
          <label>Payout Status</label>
          <select id="winStatus" class="select">
            <option value="Pending" ${existing?.payout_status !== 'Paid' ? 'selected' : ''}>Pending (Not handed over yet)</option>
            <option value="Paid" ${existing?.payout_status === 'Paid' ? 'selected' : ''}>Paid (Handed over to winner)</option>
          </select>
        </div>
      </div>

      <div id="payoutDetailsGroup" class="form-grid" style="${existing?.payout_status === 'Paid' ? '' : 'opacity:0.75'}">
        <div class="form-row">
          <div class="field">
            <label>Paid By (Who gave the ₹${settings.payout_amount}?)</label>
            <input id="winPaidBy" type="text" class="input" placeholder="e.g. Treasurer" value="${esc(existing?.paid_by || state.quickDefaults.collected_by || '')}" />
          </div>
          <div class="field">
            <label>Payout Mode</label>
            <select id="winMode" class="select">
              ${settings.payment_modes
                .map(
                  (pm) =>
                    `<option value="${esc(pm)}" ${pm === (existing?.payout_mode || 'Cash') ? 'selected' : ''}>${esc(pm)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label>Payout Date</label>
          <input id="winDate" type="date" class="input" value="${esc(existing?.payout_date || monthObj?.kulukal_date || todayISO())}" />
        </div>
      </div>

      <div class="field">
        <label>Notes (Optional)</label>
        <input id="winNotes" type="text" class="input" placeholder="e.g. Share #2 of Shyjan" value="${esc(existing?.notes || '')}" />
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelWin">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Draw Winner</button>
      </div>
    </form>
    `
  );

  document.getElementById('btnCancelWin').addEventListener('click', closeModal);
  document.getElementById('winStatus').addEventListener('change', (e) => {
    document.getElementById('payoutDetailsGroup').style.opacity =
      e.target.value === 'Paid' ? '1' : '0.75';
  });

  document.getElementById('winnerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = document.getElementById('winStatus').value;
    const payload = {
      month_number: monthNumber,
      draw_number: drawNumber,
      member_id: Number(document.getElementById('winMember').value),
      payout_amount: Number(document.getElementById('winAmount').value),
      payout_status: status,
      paid_by: status === 'Paid' ? document.getElementById('winPaidBy').value.trim() : '',
      payout_mode: document.getElementById('winMode').value,
      payout_date: status === 'Paid' ? document.getElementById('winDate').value : '',
      notes: document.getElementById('winNotes').value.trim(),
    };

    try {
      const res = await api('/api/winners', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.data = res.state;
      closeModal();
      renderAll();
      await showAlert('Winner Saved', `Draw #${drawNumber} winner has been recorded.`, 'success');
    } catch (err) {
      await showAlert('Error', err.message, 'danger');
    }
  });
}

function openEditMonthModal(monthObj) {
  openModal(
    `Edit Month ${monthObj.month_number} Details`,
    `
    <form id="monthEditForm" class="form-grid">
      <div class="field">
        <label>Month Label</label>
        <input id="moLabel" type="text" class="input" required value="${esc(monthObj.label)}" />
      </div>
      <div class="field">
        <label>${esc(getDrawWeekLabel())} Date</label>
        <input id="moDate" type="date" class="input" value="${esc(monthObj.kulukal_date || '')}" />
      </div>
      <div class="field">
        <label>Notes</label>
        <input id="moNotes" type="text" class="input" value="${esc(monthObj.notes || '')}" />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelMo">Cancel</button>
        <button type="submit" class="btn btn-primary">Save</button>
      </div>
    </form>
    `
  );
  document.getElementById('btnCancelMo').addEventListener('click', closeModal);
  document.getElementById('monthEditForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api(`/api/months/${monthObj.month_number}`, {
        method: 'PUT',
        body: JSON.stringify({
          label: document.getElementById('moLabel').value.trim(),
          kulukal_date: document.getElementById('moDate').value,
          notes: document.getElementById('moNotes').value.trim(),
        }),
      });
      state.data = res.state;
      closeModal();
      renderAll();
      await showAlert('Updated', 'Month details have been updated.', 'success');
    } catch (err) {
      await showAlert('Error', err.message, 'danger');
    }
  });
}

/* ==================== TAB 3: 10-MONTH MATRIX ==================== */
function renderMatrixTab(container) {
  const { members, months, settings } = state.data;
  const winsMap = getMemberWinsMap();

  container.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div>
          <h2 style="margin:0;font-size:1.05rem">Full ${settings.total_months}-Month Savings Register — ${esc(settings.church_name)}</h2>
          <p style="margin:4px 0 0;font-size:0.84rem;color:var(--text-muted)">
            Run by ${esc(settings.organization_name)} · Tap any cell to record or view payments. Swipe sideways inside table for Months 1–10.
          </p>
        </div>
        <button id="btnExportMatrixCsv" class="btn btn-secondary no-print">Export Full Matrix CSV</button>
      </div>
    </div>

    <div class="table-wrap matrix-wrap">
      <table class="matrix-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Member</th>
            <th>Shares</th>
            ${months.map((m) => `<th>M${m.month_number}<br><span style="font-weight:400;font-size:0.68rem">${esc(m.month_ym)}</span></th>`).join('')}
            <th>Total Paid</th>
            <th>Wins</th>
          </tr>
        </thead>
        <tbody>
          ${members
            .map((m) => {
              const due = getMemberDue(m);
              let totalPaid = 0;
              const cells = months
                .map((mo) => {
                  const paid = getMemberMonthPaid(m.id, mo.month_number);
                  totalPaid += paid;
                  let cls = 'matrix-cell-unpaid';
                  let text = '—';
                  if (paid >= due) {
                    cls = 'matrix-cell-paid';
                    text = `✓ ${fmtINR(paid)}`;
                  } else if (paid > 0) {
                    cls = 'matrix-cell-partial';
                    text = fmtINR(paid);
                  }
                  return `<td class="${cls}" style="cursor:pointer" data-jump-month="${mo.month_number}" data-jump-member="${m.id}" title="Click to record payment">${text}</td>`;
                })
                .join('');
              const wins = (winsMap.get(m.id) || []).length;
              return `
                <tr>
                  <td class="mono">${m.serial_no}</td>
                  <td><strong>${esc(m.name)}</strong></td>
                  <td class="mono">${m.shares}</td>
                  ${cells}
                  <td class="mono" style="font-weight:700">${fmtINR(totalPaid)}</td>
                  <td class="mono">${wins}/${m.shares}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('[data-jump-month]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const mNum = Number(cell.dataset.jumpMonth);
      const memberId = Number(cell.dataset.jumpMember);
      state.selectedMonth = mNum;
      ensureSignedIn(() => openCollectModal(memberId, mNum));
    });
  });

  document.getElementById('btnExportMatrixCsv').addEventListener('click', exportMatrixCSV);
}

/* ==================== TAB 4: COLLECTORS & AUDIT ==================== */
function renderReconciliationTab(container) {
  const { payments, winners, members, months, audit_logs } = state.data;
  const filterMonth = state.reconcileMonth;

  const filteredPayments = (
    filterMonth === 'all'
      ? payments
      : payments.filter((p) => p.month_number === Number(filterMonth))
  ).filter((p) => p.verification_status !== 'Rejected');

  const filteredWinners =
    filterMonth === 'all'
      ? winners.filter((w) => w.payout_status === 'Paid')
      : winners.filter((w) => w.payout_status === 'Paid' && w.month_number === Number(filterMonth));

  const modeMap = new Map();
  for (const p of filteredPayments) {
    if (!modeMap.has(p.payment_mode)) modeMap.set(p.payment_mode, { inAmt: 0, outAmt: 0, txns: 0 });
    const entry = modeMap.get(p.payment_mode);
    entry.inAmt += p.amount;
    entry.txns += 1;
  }
  for (const w of filteredWinners) {
    const mode = w.payout_mode || 'Cash';
    if (!modeMap.has(mode)) modeMap.set(mode, { inAmt: 0, outAmt: 0, txns: 0 });
    modeMap.get(mode).outAmt += w.payout_amount;
  }

  const collectorMap = new Map();
  for (const p of filteredPayments) {
    const key = p.collected_by || 'Unknown';
    if (!collectorMap.has(key)) {
      collectorMap.set(key, { collected: 0, pendingAmt: 0, cashIn: 0, digitalIn: 0, paidOut: 0, count: 0 });
    }
    const c = collectorMap.get(key);
    c.collected += p.amount;
    if (p.verification_status === 'Pending') c.pendingAmt += p.amount;
    c.count += 1;
    if (p.payment_mode.toLowerCase().includes('cash')) c.cashIn += p.amount;
    else c.digitalIn += p.amount;
  }
  for (const w of filteredWinners) {
    const key = w.paid_by || 'Unspecified';
    if (!collectorMap.has(key)) {
      collectorMap.set(key, { collected: 0, pendingAmt: 0, cashIn: 0, digitalIn: 0, paidOut: 0, count: 0 });
    }
    collectorMap.get(key).paidOut += w.payout_amount;
  }

  const memberById = new Map(members.map((m) => [m.id, m]));

  container.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div>
          <h2 style="margin:0;font-size:1.05rem">Collectors, Modes &amp; Audit Trail</h2>
          <p style="margin:4px 0 0;font-size:0.84rem;color:var(--text-muted)">
            Reconcile Cash vs UPI/Bank collected by each collector, check pending verifications, and review the full tamper-proof activity log.
          </p>
        </div>
        <div class="toolbar-group no-print">
          <select id="reconcileMonthSelect" class="select">
            <option value="all" ${filterMonth === 'all' ? 'selected' : ''}>All 10 Months</option>
            ${months
              .map(
                (m) =>
                  `<option value="${m.month_number}" ${String(filterMonth) === String(m.month_number) ? 'selected' : ''}>${esc(m.label)}</option>`
              )
              .join('')}
          </select>
          <button id="btnOpenAdminReports" class="btn btn-primary">Export / Print Full Report</button>
          <button id="btnExportLedgerCsv" class="btn btn-secondary">Export Audit CSV</button>
        </div>
      </div>
    </div>

    <div class="split-grid">
      <div class="card">
        <h3 style="margin:0 0 10px;font-size:0.96rem">Breakdown by Mode of Collection</h3>
        <div class="table-wrap resp-table-wrap" style="box-shadow:none">
          <table class="resp-table">
            <thead>
              <tr>
                <th>Mode</th>
                <th class="num">Txns</th>
                <th class="num">In (+)</th>
                <th class="num">Out (-)</th>
                <th class="num">Net</th>
              </tr>
            </thead>
            <tbody>
              ${
                modeMap.size === 0
                  ? `<tr><td colspan="5" class="resp-empty" style="text-align:center;color:var(--text-muted);padding:18px">No transactions recorded yet.</td></tr>`
                  : [...modeMap.entries()]
                      .map(
                        ([mode, info]) => `
                      <tr>
                        <td data-label="Mode"><strong>${esc(mode)}</strong></td>
                        <td class="num mono" data-label="Txns">${info.txns}</td>
                        <td class="num mono" data-label="Collected (+)" style="color:var(--success)">${fmtINR(info.inAmt)}</td>
                        <td class="num mono" data-label="Payouts (-)" style="color:var(--danger)">${fmtINR(info.outAmt)}</td>
                        <td class="num mono" data-label="Net" style="font-weight:700">${fmtINR(info.inAmt - info.outAmt)}</td>
                      </tr>
                    `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;font-size:0.96rem">Breakdown by Collector ("Collected By")</h3>
        <div class="table-wrap resp-table-wrap" style="box-shadow:none">
          <table class="resp-table">
            <thead>
              <tr>
                <th>Collector</th>
                <th class="num">Cash</th>
                <th class="num">UPI/Bank</th>
                <th class="num">Total In</th>
                <th class="num">Pending Verify</th>
                <th class="num">Net Held</th>
              </tr>
            </thead>
            <tbody>
              ${
                collectorMap.size === 0
                  ? `<tr><td colspan="6" class="resp-empty" style="text-align:center;color:var(--text-muted);padding:18px">No collections recorded yet.</td></tr>`
                  : [...collectorMap.entries()]
                      .map(
                        ([name, info]) => `
                      <tr>
                        <td data-label="Collector"><strong>${esc(name)}</strong> <span style="color:var(--text-muted);font-size:0.76rem">(${info.count})</span></td>
                        <td class="num mono" data-label="Cash">${fmtINR(info.cashIn)}</td>
                        <td class="num mono" data-label="UPI / Bank">${fmtINR(info.digitalIn)}</td>
                        <td class="num mono" data-label="Total In" style="color:var(--success);font-weight:600">${fmtINR(info.collected)}</td>
                        <td class="num mono" data-label="Pending Verify" style="color:${info.pendingAmt > 0 ? 'var(--gold)' : 'var(--text-muted)'}">${fmtINR(info.pendingAmt)}</td>
                        <td class="num mono" data-label="Net Held" style="font-weight:700">${fmtINR(info.collected - info.paidOut)}</td>
                      </tr>
                    `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="card">
      <h3 style="margin:0 0 10px;font-size:0.96rem">Collection Transaction History (${filteredPayments.length} entries)</h3>
      <div class="table-wrap resp-table-wrap" style="box-shadow:none">
        <table class="resp-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Month</th>
              <th>Member</th>
              <th class="num">Amount</th>
              <th>Collected By</th>
              <th>Mode</th>
              <th>Verification</th>
              <th>Ref / Notes</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredPayments.length === 0
                ? `<tr><td colspan="8" class="resp-empty" style="text-align:center;color:var(--text-muted);padding:18px">No collection entries yet.</td></tr>`
                : filteredPayments
                    .map((p) => {
                      const m = memberById.get(p.member_id);
                      const vBadge =
                        p.verification_status === 'Approved'
                          ? `<span class="badge badge-paid">✓ Verified</span>`
                          : `<span class="badge badge-partial">⏳ Pending</span>`;
                      return `
                        <tr>
                          <td class="mono" data-label="Date">${esc(fmtDate(p.paid_date))}</td>
                          <td data-label="Month">M${p.month_number}</td>
                          <td data-label="Member"><strong>${esc(m?.name || 'Unknown')}</strong></td>
                          <td class="num mono" data-label="Amount" style="font-weight:600">${fmtINR(p.amount)}</td>
                          <td data-label="Collected By">${esc(p.collected_by)}</td>
                          <td data-label="Mode"><span class="badge badge-info">${esc(p.payment_mode)}</span></td>
                          <td data-label="Verification">${vBadge}</td>
                          <td data-label="Ref / Notes" style="color:var(--text-muted);font-size:0.82rem">${esc([p.receipt_ref, p.notes].filter(Boolean).join(' · ') || '—')}</td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3 style="margin:0 0 10px;font-size:0.96rem">Activity &amp; Audit Log (Who Changed What)</h3>
      <div class="table-wrap resp-table-wrap" style="box-shadow:none">
        <table class="resp-table">
          <thead>
            <tr>
              <th>Time (UTC)</th>
              <th>User</th>
              <th>Role</th>
              <th>Action</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            ${
              (audit_logs || []).length === 0
                ? `<tr><td colspan="5" class="resp-empty" style="text-align:center;color:var(--text-muted);padding:18px">No activity logged yet.</td></tr>`
                : audit_logs
                    .map(
                      (a) => `
                    <tr>
                      <td class="mono" data-label="Time (UTC)" style="font-size:0.78rem;color:var(--text-muted)">${esc(fmtDateTime(a.created_at))}</td>
                      <td data-label="User"><strong>${esc(a.actor_name)}</strong></td>
                      <td data-label="Role"><span class="badge ${a.actor_role === 'admin' ? 'badge-info' : 'badge-neutral'}">${esc(a.actor_role)}</span></td>
                      <td class="mono" data-label="Action" style="font-size:0.78rem">${esc(a.action)}</td>
                      <td data-label="Details" style="font-size:0.83rem">${esc(a.details)}</td>
                    </tr>
                  `
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('reconcileMonthSelect').addEventListener('change', (e) => {
    state.reconcileMonth = e.target.value;
    renderReconciliationTab(container);
  });

  document.getElementById('btnOpenAdminReports')?.addEventListener('click', openAdminReportModal);
  document.getElementById('btnExportLedgerCsv').addEventListener('click', exportAuditCSV);
}

/* ==================== TAB 5: MEMBERS, LOGINS & SETTINGS ==================== */
function renderMembersTab(container) {
  const { members, settings, users, lan_urls, storage_mode } = state.data;
  const totalShares = members.reduce((s, m) => s + m.shares, 0);
  const admin = isAdmin();
  const isCloud = storage_mode === 'turso';

  container.innerHTML = `
    <div class="card" style="background:#fff5f5;border-left:4px solid var(--primary)">
      <h2 style="margin:0 0 6px;font-size:1.02rem;color:var(--primary)">Multi-User Phone &amp; Laptop Access (10+ Collectors)</h2>
      <p style="margin:0 0 8px;font-size:0.85rem;color:var(--text-muted)">
        ${
          isCloud
            ? 'Share this live HTTPS link with all collectors so they can sign in with their PIN from anywhere:'
            : 'Anyone connected to the same church Wi-Fi / hotspot can open this tracker on their phone using the link below, sign in with their personal PIN, and record collections safely:'
        }
      </p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${
          isCloud
            ? `<code style="background:#fff;border:1px solid var(--border);padding:4px 10px;border-radius:6px;font-weight:700;color:var(--primary)">${esc(window.location.origin)}</code>`
            : (lan_urls || []).length > 0
              ? lan_urls.map((u) => `<code style="background:#fff;border:1px solid var(--border);padding:4px 10px;border-radius:6px;font-weight:700;color:var(--primary)">${esc(u)}</code>`).join('')
              : `<code style="background:#fff;border:1px solid var(--border);padding:4px 10px;border-radius:6px">http://localhost:3456</code>`
        }
      </div>
    </div>

    <div class="split-grid">
      <div class="card">
        <div class="toolbar" style="margin-bottom:12px">
          <div>
            <h2 style="margin:0;font-size:1.05rem">Collector &amp; Admin Logins (${(users || []).length} accounts)</h2>
            <p style="margin:3px 0 0;font-size:0.82rem;color:var(--text-muted)">
              Create separate PIN logins for all 10+ collectors so each person's entries are tracked and locked after Admin approval.
            </p>
          </div>
          ${admin ? `<button id="btnAddUser" class="btn btn-primary btn-sm">+ Add Collector Login</button>` : `<span class="badge badge-neutral">Admin Only</span>`}
        </div>

        <div class="table-wrap resp-table-wrap" style="box-shadow:none">
          <table class="resp-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Status</th>
                ${admin ? '<th>Action</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${(users || [])
                .map(
                  (usr) => `
                <tr>
                  <td data-label="Name"><strong>${esc(usr.name)}</strong></td>
                  <td data-label="Role"><span class="badge ${usr.role === 'admin' ? 'badge-info' : 'badge-neutral'}">${usr.role === 'admin' ? 'Admin' : 'Collector'}</span></td>
                  <td data-label="Status"><span class="badge ${usr.active ? 'badge-paid' : 'badge-unpaid'}">${usr.active ? 'Active' : 'Disabled'}</span></td>
                  ${
                    admin
                      ? `<td data-label="Action">
                          <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">
                            <button class="btn btn-secondary btn-sm" data-edit-user="${usr.id}">Edit / Reset PIN</button>
                            ${usr.id !== currentUser()?.id ? `<button class="btn btn-danger btn-sm" data-del-user="${usr.id}">&times;</button>` : ''}
                          </div>
                        </td>`
                      : ''
                  }
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="toolbar" style="margin-bottom:12px">
          <div>
            <h2 style="margin:0;font-size:1.05rem">Registered Members (${members.length}) · ${totalShares} Shares</h2>
            <p style="margin:3px 0 0;font-size:0.82rem;color:var(--text-muted)">
              Pre-loaded from your notebook list. ${admin ? 'Edit any name spelling, share count, or phone.' : '(Admin login required to edit members)'}
            </p>
          </div>
          ${admin ? `<button id="btnAddMember" class="btn btn-primary btn-sm">+ Add Member</button>` : ''}
        </div>

        <div class="table-wrap resp-table-wrap" style="box-shadow:none;max-height:420px;overflow-y:auto">
          <table class="resp-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th class="num">Shares</th>
                <th class="num">Due</th>
                ${admin ? '<th>Action</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${members
                .map(
                  (m) => `
                <tr>
                  <td class="mono" data-label="Serial #">${m.serial_no}</td>
                  <td data-label="Member"><strong>${esc(m.name)}</strong>${m.phone ? `<div style="font-size:0.75rem;color:var(--text-muted)">${esc(m.phone)}</div>` : ''}</td>
                  <td class="num mono" data-label="Shares">${m.shares}</td>
                  <td class="num mono" data-label="Monthly Due">${fmtINR(getMemberDue(m))}</td>
                  ${
                    admin
                      ? `<td data-label="Action">
                          <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">
                            <button class="btn btn-secondary btn-sm" data-edit-member="${m.id}">Edit</button>
                            <button class="btn btn-danger btn-sm" data-del-member="${m.id}">&times;</button>
                          </div>
                        </td>`
                      : ''
                  }
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="split-grid">
      <div class="card">
        <h2 style="margin:0 0 12px;font-size:1.05rem">Church &amp; Savings Configuration</h2>
        <form id="settingsForm" class="form-grid">
          <div class="field">
            <label>Church Name</label>
            <input id="setChurchName" type="text" class="input" value="${esc(settings.church_name)}" ${admin ? '' : 'disabled'} required />
          </div>
          <div class="form-row">
            <div class="field">
              <label>Run By (Organization)</label>
              <input id="setOrgName" type="text" class="input" value="${esc(settings.organization_name)}" ${admin ? '' : 'disabled'} required />
            </div>
            <div class="field">
              <label>Savings Program Title</label>
              <input id="setFundName" type="text" class="input" value="${esc(settings.fund_name)}" ${admin ? '' : 'disabled'} required />
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label>Start Month (Month 1)</label>
              <input id="setStartMonth" type="month" class="input" value="${esc(settings.start_month)}" ${admin ? '' : 'disabled'} required />
            </div>
            <div class="field">
              <label>Per Share / Month (₹)</label>
              <input id="setShareAmt" type="number" class="input" value="${settings.share_amount}" ${admin ? '' : 'disabled'} required />
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label>Draw Payout (₹)</label>
              <input id="setPayoutAmt" type="number" class="input" value="${settings.payout_amount}" ${admin ? '' : 'disabled'} required />
            </div>
            <div class="field">
              <label>Draws per Month</label>
              <input id="setDrawsPerMonth" type="number" class="input" value="${settings.draws_per_month}" ${admin ? '' : 'disabled'} required />
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label>Draw Week (Monthly Schedule)</label>
              <select id="setDrawWeek" class="select" ${admin ? '' : 'disabled'}>
                <option value="1" ${(settings.draw_week || '1') === '1' ? 'selected' : ''}>1st Week (1st Sunday — Default)</option>
                <option value="2" ${settings.draw_week === '2' ? 'selected' : ''}>2nd Week (2nd Sunday)</option>
                <option value="3" ${settings.draw_week === '3' ? 'selected' : ''}>3rd Week (3rd Sunday)</option>
                <option value="4" ${settings.draw_week === '4' ? 'selected' : ''}>4th Week (4th Sunday)</option>
                <option value="last" ${settings.draw_week === 'last' ? 'selected' : ''}>Last Week (Last Sunday)</option>
              </select>
            </div>
            <div class="field">
              <label>Display Date Format</label>
              <select id="setDateFormat" class="select" ${admin ? '' : 'disabled'}>
                <option value="DD/MM/YYYY" ${settings.date_format === 'DD/MM/YYYY' ? 'selected' : ''}>DD/MM/YYYY (e.g. 02/12/2026)</option>
                <option value="DD-MM-YYYY" ${settings.date_format === 'DD-MM-YYYY' ? 'selected' : ''}>DD-MM-YYYY (e.g. 02-12-2026)</option>
                <option value="DD MMM YYYY" ${settings.date_format === 'DD MMM YYYY' ? 'selected' : ''}>DD MMM YYYY (e.g. 02 Dec 2026)</option>
                <option value="YYYY-MM-DD" ${settings.date_format === 'YYYY-MM-DD' ? 'selected' : ''}>YYYY-MM-DD (e.g. 2026-12-02)</option>
                <option value="MM/DD/YYYY" ${settings.date_format === 'MM/DD/YYYY' ? 'selected' : ''}>MM/DD/YYYY (e.g. 12/02/2026)</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label>Read-Only Mode Quick Submit</label>
            <select id="setAllowReadonlySubmit" class="select" ${admin ? '' : 'disabled'}>
              <option value="1" ${settings.allow_readonly_submit !== false ? 'selected' : ''}>Enabled (Anyone can submit with Name &amp; Details — Pending Admin Verify)</option>
              <option value="0" ${settings.allow_readonly_submit === false ? 'selected' : ''}>Disabled (Only PIN-signed Collectors &amp; Admin can submit)</option>
            </select>
          </div>
          <div class="field">
            <label>Quick-Pick Collectors (comma separated)</label>
            <input id="setCollectors" type="text" class="input" value="${esc(settings.collectors.join(', '))}" ${admin ? '' : 'disabled'} />
          </div>
          <div class="field">
            <label>Payment Modes (comma separated)</label>
            <input id="setModes" type="text" class="input" value="${esc(settings.payment_modes.join(', '))}" ${admin ? '' : 'disabled'} />
          </div>
          ${admin ? `<div><button type="submit" class="btn btn-primary">Save Settings</button></div>` : `<div style="font-size:0.82rem;color:var(--text-muted)">Sign in as Admin to edit settings.</div>`}
        </form>
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:1.05rem">Backup &amp; Restore Data</h2>
        <p style="margin:0 0 12px;font-size:0.84rem;color:var(--text-muted)">
          All data is automatically saved in ${isCloud ? '<strong>Turso Cloud SQLite</strong>' : 'local SQLite (<code>data/savings.db</code>)'}. Download a JSON backup anytime or restore (Admin only).
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button id="btnDownloadBackup2" class="btn btn-secondary">Download JSON Backup</button>
          ${
            admin
              ? `<label class="btn btn-secondary" style="cursor:pointer">
                  Restore JSON Backup
                  <input id="restoreFileInput" type="file" accept=".json" style="display:none" />
                </label>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  if (admin) {
    document.getElementById('btnAddUser')?.addEventListener('click', () => openUserModal(null));
    container.querySelectorAll('[data-edit-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const usr = state.data.users.find((x) => x.id === Number(btn.dataset.editUser));
        openUserModal(usr);
      });
    });
    container.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const usr = state.data.users.find((x) => x.id === Number(btn.dataset.delUser));
        const ok = await showConfirm({
          title: 'Remove User Login',
          messageHtml: `<p style="margin:0">Remove login account for <strong>${esc(usr?.name || '')}</strong>?</p>`,
          confirmText: 'Remove',
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await api(`/api/users/${usr.id}`, { method: 'DELETE' });
          state.data = res.state;
          renderAll();
          await showAlert('Removed', `Login account for ${usr?.name} removed.`, 'success');
        } catch (err) {
          await showAlert('Error', err.message, 'danger');
        }
      });
    });

    document.getElementById('btnAddMember')?.addEventListener('click', () => openMemberModal(null));
    container.querySelectorAll('[data-edit-member]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = state.data.members.find((x) => x.id === Number(btn.dataset.editMember));
        openMemberModal(m);
      });
    });
    container.querySelectorAll('[data-del-member]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const m = state.data.members.find((x) => x.id === Number(btn.dataset.delMember));
        const ok = await showConfirm({
          title: 'Remove Member',
          messageHtml: `<p style="margin:0">Are you sure you want to remove <strong>${esc(m?.name || '')}</strong> and all of their recorded payments?</p>`,
          confirmText: 'Remove',
          cancelText: 'Cancel',
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await api(`/api/members/${m.id}`, { method: 'DELETE' });
          state.data = res.state;
          renderAll();
          await showAlert('Member Removed', `${m?.name} has been removed from the list.`, 'success');
        } catch (err) {
          await showAlert('Error', err.message, 'danger');
        }
      });
    });

    document.getElementById('settingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const collectors = document
        .getElementById('setCollectors')
        .value.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payment_modes = document
        .getElementById('setModes')
        .value.split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      try {
        const res = await api('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({
            church_name: document.getElementById('setChurchName').value.trim(),
            organization_name: document.getElementById('setOrgName').value.trim(),
            fund_name: document.getElementById('setFundName').value.trim(),
            start_month: document.getElementById('setStartMonth').value,
            share_amount: Number(document.getElementById('setShareAmt').value),
            payout_amount: Number(document.getElementById('setPayoutAmt').value),
            draws_per_month: Number(document.getElementById('setDrawsPerMonth').value),
            draw_week: document.getElementById('setDrawWeek').value,
            date_format: document.getElementById('setDateFormat').value,
            allow_readonly_submit: document.getElementById('setAllowReadonlySubmit').value,
            collectors,
            payment_modes,
          }),
        });
        state.data = res.state;
        renderAll();
        await showAlert('Settings Saved', 'Church and savings settings have been updated.', 'success');
      } catch (err) {
        await showAlert('Error', err.message, 'danger');
      }
    });

    document.getElementById('restoreFileInput')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const ok = await showConfirm({
        title: 'Restore Backup',
        messageHtml: '<p style="margin:0">Restoring a backup will replace all current data. Do you want to continue?</p>',
        confirmText: 'Restore Backup',
        cancelText: 'Cancel',
        danger: true,
      });
      if (!ok) {
        e.target.value = '';
        return;
      }
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const res = await api('/api/restore', {
          method: 'POST',
          body: JSON.stringify(json),
        });
        state.data = res.state;
        renderAll();
        await showAlert('Backup Restored', 'Your backup data has been restored successfully.', 'success');
      } catch (err) {
        await showAlert('Restore Failed', err.message, 'danger');
      }
    });
  }

  document.getElementById('btnDownloadBackup2').addEventListener('click', downloadBackup);
}

function openUserModal(userObj) {
  openModal(
    userObj ? `Edit Login — ${userObj.name}` : 'Add Collector / Admin Login',
    `
    <form id="userForm" class="form-grid">
      <div class="field">
        <label>Person Name</label>
        <input id="usrName" type="text" required class="input" placeholder="e.g. Antony" value="${esc(userObj?.name || '')}" />
      </div>
      <div class="form-row">
        <div class="field">
          <label>Role</label>
          <select id="usrRole" class="select">
            <option value="collector" ${userObj?.role !== 'admin' ? 'selected' : ''}>Collector (Needs Admin Approval)</option>
            <option value="admin" ${userObj?.role === 'admin' ? 'selected' : ''}>Admin / Treasurer (Full Access)</option>
          </select>
        </div>
        <div class="field">
          <label>Status</label>
          <select id="usrActive" class="select" ${userObj ? '' : 'disabled'}>
            <option value="1" ${userObj?.active !== 0 ? 'selected' : ''}>Active</option>
            <option value="0" ${userObj?.active === 0 ? 'selected' : ''}>Disabled</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label>${userObj ? 'Reset PIN (leave blank to keep current PIN)' : '4-Digit PIN'}</label>
        <input id="usrPin" type="password" inputmode="numeric" class="input" ${userObj ? '' : 'required minlength="4"'} placeholder="${userObj ? 'Optional new PIN' : 'e.g. 2468'}" />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelUsr">Cancel</button>
        <button type="submit" class="btn btn-primary">${userObj ? 'Save Changes' : 'Create Login'}</button>
      </div>
    </form>
    `
  );

  document.getElementById('btnCancelUsr').addEventListener('click', closeModal);
  document.getElementById('userForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById('usrName').value.trim(),
      role: document.getElementById('usrRole').value,
      active: Number(document.getElementById('usrActive').value),
      pin: document.getElementById('usrPin').value.trim(),
    };
    try {
      const res = userObj
        ? await api(`/api/users/${userObj.id}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await api('/api/users', { method: 'POST', body: JSON.stringify(payload) });
      state.data = res.state;
      closeModal();
      renderAll();
      await showAlert(
        userObj ? 'Login Updated' : 'Login Created',
        `${payload.name} (${payload.role}) saved.`,
        'success'
      );
    } catch (err) {
      await showAlert('Error', err.message, 'danger');
    }
  });
}

function openMemberModal(member) {
  openModal(
    member ? `Edit Member — ${member.name}` : 'Add New Member',
    `
    <form id="memberForm" class="form-grid">
      <div class="form-row">
        <div class="field">
          <label>Serial #</label>
          <input id="memSerial" type="number" min="1" class="input" value="${member ? member.serial_no : ''}" placeholder="Auto" />
        </div>
        <div class="field">
          <label>Number of Shares</label>
          <input id="memShares" type="number" min="1" required class="input" value="${member ? member.shares : 1}" />
        </div>
      </div>
      <div class="field">
        <label>Member Name</label>
        <input id="memName" type="text" required class="input" value="${esc(member?.name || '')}" />
      </div>
      <div class="field">
        <label>Phone (Optional)</label>
        <input id="memPhone" type="text" class="input" value="${esc(member?.phone || '')}" />
      </div>
      <div class="field">
        <label>Notes (Optional)</label>
        <input id="memNotes" type="text" class="input" value="${esc(member?.notes || '')}" />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelMem">Cancel</button>
        <button type="submit" class="btn btn-primary">${member ? 'Save Member' : 'Add Member'}</button>
      </div>
    </form>
    `
  );

  document.getElementById('btnCancelMem').addEventListener('click', closeModal);
  document.getElementById('memberForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      serial_no: Number(document.getElementById('memSerial').value || 0),
      shares: Number(document.getElementById('memShares').value),
      name: document.getElementById('memName').value.trim(),
      phone: document.getElementById('memPhone').value.trim(),
      notes: document.getElementById('memNotes').value.trim(),
    };
    try {
      const res = member
        ? await api(`/api/members/${member.id}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await api('/api/members', { method: 'POST', body: JSON.stringify(payload) });
      state.data = res.state;
      closeModal();
      renderAll();
      await showAlert(
        member ? 'Member Updated' : 'Member Added',
        `${payload.name} (${payload.shares} share${payload.shares > 1 ? 's' : ''}) saved.`,
        'success'
      );
    } catch (err) {
      await showAlert('Error', err.message, 'danger');
    }
  });
}

/* ==================== EXPORTS & WHATSAPP ==================== */
function copyWhatsAppSummary(monthNumber) {
  const { settings, members, months, winners } = state.data;
  const monthObj = months.find((m) => m.month_number === monthNumber);
  const st = getMonthStats(monthNumber);
  const monthWinners = winners.filter((w) => w.month_number === monthNumber);

  const paidLines = [];
  const pendingLines = [];

  for (const m of members) {
    const due = getMemberDue(m);
    const pays = getMemberMonthPayments(m.id, monthNumber, false);
    const paid = pays.reduce((s, p) => s + p.amount, 0);
    if (paid >= due) {
      const modes = [...new Set(pays.map((p) => p.payment_mode))].join('+');
      const cols = [...new Set(pays.map((p) => p.collected_by))].join(', ');
      paidLines.push(`✅ ${m.serial_no}. ${m.name} - ${fmtINR(paid)} (${modes} | By: ${cols})`);
    } else if (paid > 0) {
      pendingLines.push(`⏳ ${m.serial_no}. ${m.name} - Paid ${fmtINR(paid)}, Bal ${fmtINR(due - paid)}`);
    } else {
      pendingLines.push(`❌ ${m.serial_no}. ${m.name} - Due ${fmtINR(due)}`);
    }
  }

  let text = `*${settings.church_name}*\n_Run by ${settings.organization_name}_\n*${settings.fund_name} — ${monthObj?.label || `Month ${monthNumber}`}*\n`;
  text += `Collected: ${fmtINR(st.collected)} / ${fmtINR(st.expected)} (${st.pct}%)\n\n`;
  text += `*Paid (${paidLines.length}):*\n${paidLines.join('\n') || 'None yet'}\n\n`;
  if (pendingLines.length > 0) {
    text += `*Pending (${pendingLines.length}):*\n${pendingLines.join('\n')}\n\n`;
  }
  if (monthWinners.length > 0) {
    text += `*Draw Winners (${monthWinners.length}/${settings.draws_per_month}):*\n`;
    for (const w of monthWinners) {
      const mem = members.find((m) => m.id === w.member_id);
      text += `🏆 #${w.draw_number}: ${mem?.name || 'Unknown'} (${fmtINR(w.payout_amount)} - ${w.payout_status})\n`;
    }
  }

  navigator.clipboard.writeText(text).then(
    () => showAlert('Copied for WhatsApp', 'The formatted collection summary has been copied to your clipboard.', 'success'),
    () => showAlert('Copy Failed', 'Could not copy automatically. Please check clipboard permissions.', 'danger')
  );
}

function downloadCSV(filename, rows) {
  const csv = rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    )
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportMonthCSV(monthNumber) {
  const { members } = state.data;
  const rows = [['Serial', 'Name', 'Shares', 'Due', 'Paid', 'Balance', 'Status', 'Collected By', 'Mode', 'Verification', 'Dates']];
  for (const m of members) {
    const due = getMemberDue(m);
    const pays = getMemberMonthPayments(m.id, monthNumber, false);
    const paid = pays.reduce((s, p) => s + p.amount, 0);
    const bal = Math.max(0, due - paid);
    const status = paid >= due ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
    rows.push([
      m.serial_no,
      m.name,
      m.shares,
      due,
      paid,
      bal,
      status,
      [...new Set(pays.map((p) => p.collected_by))].join(' / '),
      [...new Set(pays.map((p) => p.payment_mode))].join(' / '),
      [...new Set(pays.map((p) => p.verification_status))].join(' / '),
      pays.map((p) => fmtDate(p.paid_date)).join(' / '),
    ]);
  }
  downloadCSV(`savings-month-${monthNumber}.csv`, rows);
}

function exportMatrixCSV() {
  const { members, months } = state.data;
  const header = ['Serial', 'Name', 'Shares', ...months.map((m) => `M${m.month_number} (${m.month_ym})`), 'Total Paid'];
  const rows = [header];
  for (const m of members) {
    let total = 0;
    const cols = months.map((mo) => {
      const paid = getMemberMonthPaid(m.id, mo.month_number);
      total += paid;
      return paid;
    });
    rows.push([m.serial_no, m.name, m.shares, ...cols, total]);
  }
  downloadCSV('savings-10-month-matrix.csv', rows);
}

function exportAuditCSV() {
  const { payments, members } = state.data;
  const byId = new Map(members.map((m) => [m.id, m]));
  const rows = [['Payment ID', 'Date', 'Month', 'Serial', 'Member', 'Amount', 'Collected By', 'Mode', 'Verification', 'Verified By', 'Receipt Ref', 'Notes']];
  for (const p of payments) {
    const m = byId.get(p.member_id);
    rows.push([
      p.id,
      fmtDate(p.paid_date),
      p.month_number,
      m?.serial_no || '',
      m?.name || '',
      p.amount,
      p.collected_by,
      p.payment_mode,
      p.verification_status,
      p.verified_by,
      p.receipt_ref,
      p.notes,
    ]);
  }
  downloadCSV('savings-collection-audit.csv', rows);
}

function buildReportDataset(scopeType, monthNumber) {
  const { settings, members, months, payments, winners } = state.data;
  const isMonth = scopeType === 'month';
  const mNum = Number(monthNumber || state.selectedMonth || 1);
  const monthObj = months.find((m) => m.month_number === mNum);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const monthById = new Map(months.map((m) => [m.month_number, m]));
  const winsMap = getMemberWinsMap();

  const validPayments = payments.filter(
    (p) => p.verification_status !== 'Rejected' && (!isMonth || p.month_number === mNum)
  );
  const scopeWinners = winners.filter((w) => !isMonth || w.month_number === mNum);

  const totalShares = members.reduce((s, m) => s + m.shares, 0);
  const expected = isMonth
    ? totalShares * settings.share_amount
    : totalShares * settings.share_amount * settings.total_months;
  const collected = validPayments.reduce((s, p) => s + p.amount, 0);
  const approvedAmt = validPayments
    .filter((p) => p.verification_status === 'Approved')
    .reduce((s, p) => s + p.amount, 0);
  const pendingVerifyAmt = validPayments
    .filter((p) => p.verification_status === 'Pending')
    .reduce((s, p) => s + p.amount, 0);
  const balance = Math.max(0, expected - collected);

  const payoutPaid = scopeWinners
    .filter((w) => w.payout_status === 'Paid')
    .reduce((s, w) => s + w.payout_amount, 0);
  const payoutPending = scopeWinners
    .filter((w) => w.payout_status !== 'Paid')
    .reduce((s, w) => s + w.payout_amount, 0);
  const netFundBalance = collected - payoutPaid;

  const memberRows = members.map((m) => {
    const monthlyDue = getMemberDue(m);
    if (isMonth) {
      const pays = getMemberMonthPayments(m.id, mNum, false);
      const paid = pays.reduce((s, p) => s + p.amount, 0);
      const bal = Math.max(0, monthlyDue - paid);
      const status = paid >= monthlyDue ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
      return {
        serial_no: m.serial_no,
        name: m.name,
        phone: m.phone || '',
        shares: m.shares,
        due: monthlyDue,
        paid,
        balance: bal,
        status,
        collected_by: [...new Set(pays.map((p) => p.collected_by))].join(' / '),
        submitted_by: [...new Set(pays.map((p) => p.entered_by).filter(Boolean))].join(' / '),
        modes: [...new Set(pays.map((p) => p.payment_mode))].join(' / '),
        verification: [...new Set(pays.map((p) => p.verification_status))].join(' / '),
        dates: pays.map((p) => fmtDate(p.paid_date)).join(' / '),
        notes: pays.map((p) => p.notes).filter(Boolean).join(' | '),
      };
    }

    const perMonth = months.map((mo) => getMemberMonthPaid(m.id, mo.month_number));
    const totalPaid = perMonth.reduce((s, v) => s + v, 0);
    const totalExpected = monthlyDue * settings.total_months;
    const bal = Math.max(0, totalExpected - totalPaid);
    const mWins = winsMap.get(m.id) || [];
    const totalWonAmt = mWins.reduce((s, w) => s + w.payout_amount, 0);
    return {
      serial_no: m.serial_no,
      name: m.name,
      phone: m.phone || '',
      shares: m.shares,
      perMonth,
      due: totalExpected,
      paid: totalPaid,
      balance: bal,
      winsCount: mWins.length,
      winsMonths: mWins.map((w) => `M${w.month_number}(#${w.draw_number})`).join(', ') || 'None',
      totalWonAmt,
    };
  });

  const paymentTxns = validPayments.map((p) => {
    const m = memberById.get(p.member_id);
    return {
      id: p.id,
      date: fmtDate(p.paid_date),
      month: `M${p.month_number}`,
      serial_no: m?.serial_no || '',
      member_name: m?.name || 'Unknown',
      amount: p.amount,
      collected_by: p.collected_by,
      submitted_by: p.entered_by || p.collected_by,
      mode: p.payment_mode,
      verification: p.verification_status,
      verified_by: p.verified_by || '',
      notes: p.notes || '',
    };
  });

  const winnerRows = scopeWinners.map((w) => {
    const m = memberById.get(w.member_id);
    const mo = monthById.get(w.month_number);
    return {
      month: `M${w.month_number} (${mo?.month_ym || ''})`,
      draw_date: mo?.kulukal_date ? fmtDate(mo.kulukal_date) : '',
      draw_number: w.draw_number,
      serial_no: m?.serial_no || '',
      member_name: m?.name || 'Unknown',
      phone: m?.phone || '',
      shares: m?.shares || 0,
      payout_amount: w.payout_amount,
      payout_status: w.payout_status,
      paid_by: w.paid_by || '',
      payout_mode: w.payout_mode || '',
      payout_date: w.payout_date ? fmtDate(w.payout_date) : '',
      notes: w.notes || '',
    };
  });

  const modeMap = new Map();
  for (const p of validPayments) {
    if (!modeMap.has(p.payment_mode)) modeMap.set(p.payment_mode, { txns: 0, inAmt: 0, outAmt: 0 });
    const e = modeMap.get(p.payment_mode);
    e.txns += 1;
    e.inAmt += p.amount;
  }
  for (const w of scopeWinners.filter((x) => x.payout_status === 'Paid')) {
    const mode = w.payout_mode || 'Cash';
    if (!modeMap.has(mode)) modeMap.set(mode, { txns: 0, inAmt: 0, outAmt: 0 });
    modeMap.get(mode).outAmt += w.payout_amount;
  }
  const modeRows = [...modeMap.entries()].map(([mode, info]) => ({
    mode,
    txns: info.txns,
    inAmt: info.inAmt,
    outAmt: info.outAmt,
    net: info.inAmt - info.outAmt,
  }));

  const collectorMap = new Map();
  for (const p of validPayments) {
    const key = p.collected_by || 'Unknown';
    if (!collectorMap.has(key)) {
      collectorMap.set(key, { count: 0, cashIn: 0, digitalIn: 0, collected: 0, pendingAmt: 0, paidOut: 0 });
    }
    const c = collectorMap.get(key);
    c.count += 1;
    c.collected += p.amount;
    if (p.verification_status === 'Pending') c.pendingAmt += p.amount;
    if (p.payment_mode.toLowerCase().includes('cash')) c.cashIn += p.amount;
    else c.digitalIn += p.amount;
  }
  for (const w of scopeWinners.filter((x) => x.payout_status === 'Paid')) {
    const key = w.paid_by || 'Unspecified';
    if (!collectorMap.has(key)) {
      collectorMap.set(key, { count: 0, cashIn: 0, digitalIn: 0, collected: 0, pendingAmt: 0, paidOut: 0 });
    }
    collectorMap.get(key).paidOut += w.payout_amount;
  }
  const collectorRows = [...collectorMap.entries()].map(([name, info]) => ({
    name,
    ...info,
    netHeld: info.collected - info.paidOut,
  }));

  return {
    isMonth,
    mNum,
    scopeLabel: isMonth ? monthObj?.label || `Month ${mNum}` : `Overall Report (Months 1–${settings.total_months})`,
    drawDateLabel: isMonth && monthObj?.kulukal_date ? fmtDate(monthObj.kulukal_date) : '',
    generatedAt: fmtDate(todayISO()),
    summary: {
      expected,
      collected,
      approvedAmt,
      pendingVerifyAmt,
      balance,
      payoutPaid,
      payoutPending,
      netFundBalance,
      drawWinnersCount: scopeWinners.length,
      drawSlotsTotal: isMonth ? settings.draws_per_month : settings.total_months * settings.draws_per_month,
    },
    memberRows,
    paymentTxns,
    winnerRows,
    modeRows,
    collectorRows,
    months,
    settings,
  };
}

function exportCompleteReportCSV(scopeType, monthNumber) {
  const ds = buildReportDataset(scopeType, monthNumber);
  const { settings, summary, months } = ds;
  const rows = [
    [settings.church_name, `Run by ${settings.organization_name}`, settings.fund_name],
    ['Report Scope', ds.scopeLabel, 'Generated On', ds.generatedAt],
    [],
    ['=== SUMMARY TOTALS ==='],
    ['Expected Amount (₹)', summary.expected],
    ['Total Collected (₹)', summary.collected],
    ['Verified / Approved (₹)', summary.approvedAmt],
    ['Pending Verification (₹)', summary.pendingVerifyAmt],
    ['Pending Balance Due (₹)', summary.balance],
    ['Draw Payouts Paid (₹)', summary.payoutPaid],
    ['Draw Payouts Pending (₹)', summary.payoutPending],
    ['Net Fund Cash Balance (₹)', summary.netFundBalance],
    ['Draw Winners Recorded', `${summary.drawWinnersCount} / ${summary.drawSlotsTotal}`],
    [],
  ];

  if (ds.isMonth) {
    rows.push(['=== SECTION 1: MEMBER COLLECTION SUMMARY ===']);
    rows.push(['Serial #', 'Member Name', 'Phone', 'Shares', 'Monthly Due (₹)', 'Paid (₹)', 'Balance (₹)', 'Status', 'Collected By', 'Submitted By', 'Mode(s)', 'Verification', 'Dates', 'Notes']);
    for (const r of ds.memberRows) {
      rows.push([r.serial_no, r.name, r.phone, r.shares, r.due, r.paid, r.balance, r.status, r.collected_by, r.submitted_by, r.modes, r.verification, r.dates, r.notes]);
    }
  } else {
    rows.push(['=== SECTION 1: OVERALL 10-MONTH MEMBER REGISTER ===']);
    rows.push(['Serial #', 'Member Name', 'Phone', 'Shares', ...months.map((m) => `M${m.month_number} (${m.month_ym})`), 'Total Due (₹)', 'Total Paid (₹)', 'Total Balance (₹)', 'Draw Wins', 'Won In Months', 'Total Prize Won (₹)']);
    for (const r of ds.memberRows) {
      rows.push([r.serial_no, r.name, r.phone, r.shares, ...r.perMonth, r.due, r.paid, r.balance, `${r.winsCount}/${r.shares}`, r.winsMonths, r.totalWonAmt]);
    }
  }

  rows.push([]);
  rows.push(['=== SECTION 2: DETAILED PAYMENT TRANSACTIONS ===']);
  rows.push(['Payment ID', 'Date', 'Month', 'Serial #', 'Member Name', 'Amount (₹)', 'Collected By', 'Submitted By', 'Mode', 'Verification', 'Verified By', 'Notes']);
  for (const t of ds.paymentTxns) {
    rows.push([t.id, t.date, t.month, t.serial_no, t.member_name, t.amount, t.collected_by, t.submitted_by, t.mode, t.verification, t.verified_by, t.notes]);
  }

  rows.push([]);
  rows.push(['=== SECTION 3: DRAW WINNERS & PAYOUT DETAILS ===']);
  rows.push(['Month', `${getDrawWeekLabel(settings.draw_week)} Date`, 'Draw #', 'Serial #', 'Winner Name', 'Phone', 'Shares', 'Payout Amount (₹)', 'Payout Status', 'Paid By', 'Payout Mode', 'Payout Date', 'Notes']);
  for (const w of ds.winnerRows) {
    rows.push([w.month, w.draw_date, w.draw_number, w.serial_no, w.member_name, w.phone, w.shares, w.payout_amount, w.payout_status, w.paid_by, w.payout_mode, w.payout_date, w.notes]);
  }

  rows.push([]);
  rows.push(['=== SECTION 4A: BREAKDOWN BY PAYMENT MODE ===']);
  rows.push(['Mode', 'Transactions', 'Collected (+ ₹)', 'Payouts (- ₹)', 'Net Balance (₹)']);
  for (const m of ds.modeRows) {
    rows.push([m.mode, m.txns, m.inAmt, m.outAmt, m.net]);
  }

  rows.push([]);
  rows.push(['=== SECTION 4B: BREAKDOWN BY COLLECTOR ===']);
  rows.push(['Collector', 'Transactions', 'Cash In (₹)', 'UPI/Bank In (₹)', 'Total Collected (₹)', 'Pending Verify (₹)', 'Payouts Disbursed (₹)', 'Net Held (₹)']);
  for (const c of ds.collectorRows) {
    rows.push([c.name, c.count, c.cashIn, c.digitalIn, c.collected, c.pendingAmt, c.paidOut, c.netHeld]);
  }

  const fname = ds.isMonth
    ? `sacred-heart-month-${ds.mNum}-complete-report.csv`
    : `sacred-heart-overall-complete-report.csv`;
  downloadCSV(fname, rows);
}

function printCompleteReport(scopeType, monthNumber) {
  const ds = buildReportDataset(scopeType, monthNumber);
  const { settings, summary, months } = ds;
  const printArea = document.getElementById('printReportArea');

  const memberSectionHtml = ds.isMonth
    ? `
      <table class="report-table">
        <thead>
          <tr>
            <th>#</th><th>Member</th><th>Phone</th><th class="num">Shares</th>
            <th class="num">Due</th><th class="num">Paid</th><th class="num">Bal</th>
            <th>Status</th><th>Collected By</th><th>Mode</th><th>Dates / Notes</th>
          </tr>
        </thead>
        <tbody>
          ${ds.memberRows
            .map(
              (r) => `
            <tr>
              <td>${r.serial_no}</td>
              <td><strong>${esc(r.name)}</strong></td>
              <td>${esc(r.phone || '—')}</td>
              <td class="num">${r.shares}</td>
              <td class="num">${fmtINR(r.due)}</td>
              <td class="num">${fmtINR(r.paid)}</td>
              <td class="num">${fmtINR(r.balance)}</td>
              <td>${esc(r.status)}</td>
              <td>${esc(r.collected_by || '—')}</td>
              <td>${esc(r.modes || '—')}</td>
              <td>${esc([r.dates, r.notes].filter(Boolean).join(' · ') || '—')}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`
    : `
      <table class="report-table">
        <thead>
          <tr>
            <th>#</th><th>Member</th><th class="num">Sh</th>
            ${months.map((m) => `<th class="num">M${m.month_number}</th>`).join('')}
            <th class="num">Paid</th><th class="num">Bal</th><th>Wins</th>
          </tr>
        </thead>
        <tbody>
          ${ds.memberRows
            .map(
              (r) => `
            <tr>
              <td>${r.serial_no}</td>
              <td><strong>${esc(r.name)}</strong></td>
              <td class="num">${r.shares}</td>
              ${r.perMonth.map((amt) => `<td class="num">${amt > 0 ? amt : '—'}</td>`).join('')}
              <td class="num"><strong>${fmtINR(r.paid)}</strong></td>
              <td class="num">${fmtINR(r.balance)}</td>
              <td>${r.winsCount}/${r.shares}${r.winsCount > 0 ? ` (${esc(r.winsMonths)})` : ''}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`;

  printArea.innerHTML = `
    <div class="report-head">
      <div class="report-brand">
        <img src="/assets/sacred-heart-logo.jpg" alt="Sacred Heart Logo" />
        <div>
          <div style="font-size:16px;font-weight:800;color:#991b1b">${esc(settings.church_name)}</div>
          <div style="font-size:11.5px;font-weight:700">Run by ${esc(settings.organization_name)} · ${esc(settings.fund_name)}</div>
        </div>
      </div>
      <div style="text-align:right">
        <div style="font-size:13px;font-weight:700;color:#991b1b">${esc(ds.scopeLabel)}</div>
        <div style="font-size:10.5px;color:#555">${ds.drawDateLabel ? `Draw Date: ${esc(ds.drawDateLabel)} · ` : ''}Printed: ${esc(ds.generatedAt)}</div>
      </div>
    </div>

    <div class="report-kpis">
      <div class="report-kpi">
        <div style="font-size:9px;color:#666;text-transform:uppercase;font-weight:700">Collected / Expected</div>
        <div style="font-size:13px;font-weight:800">${fmtINR(summary.collected)} / ${fmtINR(summary.expected)}</div>
        <div style="font-size:9.5px;color:#555">Balance Due: ${fmtINR(summary.balance)}</div>
      </div>
      <div class="report-kpi">
        <div style="font-size:9px;color:#666;text-transform:uppercase;font-weight:700">Verification Status</div>
        <div style="font-size:13px;font-weight:800">${fmtINR(summary.approvedAmt)} Verified</div>
        <div style="font-size:9.5px;color:#555">Pending Verify: ${fmtINR(summary.pendingVerifyAmt)}</div>
      </div>
      <div class="report-kpi">
        <div style="font-size:9px;color:#666;text-transform:uppercase;font-weight:700">Draw Winners &amp; Payouts</div>
        <div style="font-size:13px;font-weight:800">${summary.drawWinnersCount} / ${summary.drawSlotsTotal} Draws</div>
        <div style="font-size:9.5px;color:#555">Paid: ${fmtINR(summary.payoutPaid)} · Pending: ${fmtINR(summary.payoutPending)}</div>
      </div>
      <div class="report-kpi">
        <div style="font-size:9px;color:#666;text-transform:uppercase;font-weight:700">Net Fund Balance</div>
        <div style="font-size:13px;font-weight:800;color:#991b1b">${fmtINR(summary.netFundBalance)}</div>
        <div style="font-size:9.5px;color:#555">Collected minus Payouts Paid</div>
      </div>
    </div>

    <div class="report-section">
      <h3>1. Member Collection Summary</h3>
      ${memberSectionHtml}
    </div>

    <div class="report-section">
      <h3>2. Draw Winners &amp; Payout Details (${ds.winnerRows.length})</h3>
      ${
        ds.winnerRows.length === 0
          ? `<p style="color:#666">No draw winners recorded for this scope yet.</p>`
          : `<table class="report-table">
              <thead>
                <tr>
                  <th>Month</th><th>Draw #</th><th>Winner</th><th>Phone</th><th class="num">Shares</th>
                  <th class="num">Payout</th><th>Status</th><th>Paid By</th><th>Mode</th><th>Payout Date</th><th>Notes</th>
                </tr>
              </thead>
              <tbody>
                ${ds.winnerRows
                  .map(
                    (w) => `
                  <tr>
                    <td>${esc(w.month)}</td>
                    <td>#${w.draw_number}</td>
                    <td><strong>#${w.serial_no} ${esc(w.member_name)}</strong></td>
                    <td>${esc(w.phone || '—')}</td>
                    <td class="num">${w.shares}</td>
                    <td class="num">${fmtINR(w.payout_amount)}</td>
                    <td>${esc(w.payout_status)}</td>
                    <td>${esc(w.paid_by || '—')}</td>
                    <td>${esc(w.payout_mode || '—')}</td>
                    <td>${esc(w.payout_date || '—')}</td>
                    <td>${esc(w.notes || '—')}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`
      }
    </div>

    <div class="report-section">
      <h3>3. Payment Transactions Log (${ds.paymentTxns.length})</h3>
      ${
        ds.paymentTxns.length === 0
          ? `<p style="color:#666">No payment transactions recorded for this scope yet.</p>`
          : `<table class="report-table">
              <thead>
                <tr>
                  <th>Date</th><th>Mo</th><th>Member</th><th class="num">Amount</th>
                  <th>Collected By</th><th>Submitted By</th><th>Mode</th><th>Verify</th><th>Notes</th>
                </tr>
              </thead>
              <tbody>
                ${ds.paymentTxns
                  .map(
                    (t) => `
                  <tr>
                    <td>${esc(t.date)}</td>
                    <td>${esc(t.month)}</td>
                    <td>#${t.serial_no} ${esc(t.member_name)}</td>
                    <td class="num">${fmtINR(t.amount)}</td>
                    <td>${esc(t.collected_by)}</td>
                    <td>${esc(t.submitted_by)}</td>
                    <td>${esc(t.mode)}</td>
                    <td>${esc(t.verification)}</td>
                    <td>${esc(t.notes || '—')}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`
      }
    </div>

    <div class="report-section">
      <h3>4. Mode &amp; Collector Reconciliation</h3>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <table class="report-table">
          <thead><tr><th>Mode</th><th class="num">Txns</th><th class="num">In (+)</th><th class="num">Out (-)</th><th class="num">Net</th></tr></thead>
          <tbody>
            ${ds.modeRows
              .map(
                (m) => `
              <tr>
                <td><strong>${esc(m.mode)}</strong></td>
                <td class="num">${m.txns}</td>
                <td class="num">${fmtINR(m.inAmt)}</td>
                <td class="num">${fmtINR(m.outAmt)}</td>
                <td class="num"><strong>${fmtINR(m.net)}</strong></td>
              </tr>`
              )
              .join('') || '<tr><td colspan="5">No data</td></tr>'}
          </tbody>
        </table>
        <table class="report-table">
          <thead><tr><th>Collector</th><th class="num">Cash</th><th class="num">UPI/Bank</th><th class="num">Total In</th><th class="num">Paid Out</th><th class="num">Net Held</th></tr></thead>
          <tbody>
            ${ds.collectorRows
              .map(
                (c) => `
              <tr>
                <td><strong>${esc(c.name)}</strong> (${c.count})</td>
                <td class="num">${fmtINR(c.cashIn)}</td>
                <td class="num">${fmtINR(c.digitalIn)}</td>
                <td class="num">${fmtINR(c.collected)}</td>
                <td class="num">${fmtINR(c.paidOut)}</td>
                <td class="num"><strong>${fmtINR(c.netHeld)}</strong></td>
              </tr>`
              )
              .join('') || '<tr><td colspan="6">No data</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  closeModal();
  document.body.classList.add('printing-custom-report');
  const cleanupPrint = () => {
    document.body.classList.remove('printing-custom-report');
    window.removeEventListener('afterprint', cleanupPrint);
  };
  window.addEventListener('afterprint', cleanupPrint);
  setTimeout(() => {
    window.print();
    setTimeout(cleanupPrint, 1500);
  }, 60);
}

function openAdminReportModal() {
  if (!isAdmin()) return;
  const { months } = state.data;
  let scopeType = 'month';
  let selectedM = state.selectedMonth || 1;

  openModal(
    'Admin Export & Print Reports',
    `
    <div class="form-grid">
      <div class="field">
        <label>Select Report Scope</label>
        <div class="chip-row">
          <button type="button" class="chip selected" id="repScopeMonth">Month-wise Report</button>
          <button type="button" class="chip" id="repScopeOverall">Overall Report (All 10 Months)</button>
        </div>
      </div>

      <div class="field" id="repMonthPickerWrap">
        <label>Choose Month</label>
        <select id="repMonthSelect" class="select">
          ${months
            .map(
              (m) =>
                `<option value="${m.month_number}" ${m.month_number === selectedM ? 'selected' : ''}>${esc(m.label)}</option>`
            )
            .join('')}
        </select>
      </div>

      <div id="repSummaryPreview" style="background:var(--surface-alt);border:1px solid var(--border);border-radius:8px;padding:10px 12px;font-size:0.84rem"></div>

      <div style="font-size:0.8rem;color:var(--text-muted)">
        Includes all details: Member Collection Ledger, Individual Payment Logs (Collected By, Submitted By, Mode, Verification, Notes), Draw Winners &amp; Payouts, and Collector/Mode Totals.
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="btnCancelRep">Cancel</button>
        <button type="button" class="btn btn-secondary" id="btnRepDownloadCsv">Download Complete CSV</button>
        <button type="button" class="btn btn-primary" id="btnRepPrintPdf">Print / Save PDF</button>
      </div>
    </div>
    `
  );

  const updatePreview = () => {
    const ds = buildReportDataset(scopeType, selectedM);
    const { summary } = ds;
    document.getElementById('repMonthPickerWrap').classList.toggle('hidden', scopeType !== 'month');
    document.getElementById('repSummaryPreview').innerHTML = `
      <div><strong>${esc(ds.scopeLabel)}</strong></div>
      <div>Collected: <strong>${fmtINR(summary.collected)}</strong> / ${fmtINR(summary.expected)} (Balance: ${fmtINR(summary.balance)})</div>
      <div>Transactions: <strong>${ds.paymentTxns.length}</strong> · Draw Winners: <strong>${ds.winnerRows.length}/${summary.drawSlotsTotal}</strong> (Payouts Paid: ${fmtINR(summary.payoutPaid)})</div>
      <div>Net Fund Balance: <strong style="color:var(--primary)">${fmtINR(summary.netFundBalance)}</strong></div>
    `;
  };

  updatePreview();

  document.getElementById('repScopeMonth').addEventListener('click', () => {
    scopeType = 'month';
    document.getElementById('repScopeMonth').classList.add('selected');
    document.getElementById('repScopeOverall').classList.remove('selected');
    updatePreview();
  });

  document.getElementById('repScopeOverall').addEventListener('click', () => {
    scopeType = 'overall';
    document.getElementById('repScopeOverall').classList.add('selected');
    document.getElementById('repScopeMonth').classList.remove('selected');
    updatePreview();
  });

  document.getElementById('repMonthSelect').addEventListener('change', (e) => {
    selectedM = Number(e.target.value);
    updatePreview();
  });

  document.getElementById('btnCancelRep').addEventListener('click', closeModal);
  document.getElementById('btnRepDownloadCsv').addEventListener('click', () => {
    exportCompleteReportCSV(scopeType, selectedM);
  });
  document.getElementById('btnRepPrintPdf').addEventListener('click', () => {
    printCompleteReport(scopeType, selectedM);
  });
}

async function downloadBackup() {
  try {
    const res = await fetch('/api/backup', {
      headers: state.token ? { 'X-Auth-Token': state.token } : {},
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Backup download failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sacred-heart-savings-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    await showAlert('Backup Failed', err.message, 'danger');
  }
}

/* ==================== MODAL & BOOTSTRAP ==================== */
function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
}

document.getElementById('modalClose').addEventListener('click', closeModal);
document.getElementById('modalBackdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modalBackdrop') closeModal();
});

document.getElementById('btnAuthAction').addEventListener('click', async () => {
  if (currentUser()) {
    const choice = await showConfirm({
      title: 'Switch User or Sign Out',
      messageHtml: `<p style="margin:0">Currently signed in as <strong>${esc(currentUser().name)}</strong>. Sign out so another collector or Admin can sign in?</p>`,
      confirmText: 'Sign Out',
      cancelText: 'Stay Signed In',
    });
    if (!choice) return;
    await api('/api/logout', { method: 'POST' });
    state.token = '';
    localStorage.removeItem(AUTH_TOKEN_KEY);
    state.dismissedLoginPrompt = false;
    await loadInitialState();
  } else {
    openLoginModal();
  }
});

document.getElementById('btnChangePin').addEventListener('click', openChangePinModal);

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeTab = btn.dataset.tab;
    renderAll();
  });
});

document.getElementById('btnAdminReports').addEventListener('click', openAdminReportModal);
document.getElementById('btnBackupJson').addEventListener('click', downloadBackup);
document.getElementById('btnPrint').addEventListener('click', () => window.print());

loadInitialState().catch((err) => {
  showAlert('Load Failed', 'Failed to load savings data: ' + err.message, 'danger');
});
