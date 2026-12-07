'use strict';

// Cloudflare Worker webhook: Telegram -> Firebase Auth REST -> Firestore REST.
// No AI service is called: Indonesian phrases are interpreted by explicit rules.
// Keep all credentials in encrypted Cloudflare Worker Secrets, never in this file.
let authCache = { token: '', uid: '', expiresAt: 0 };

const CATEGORIES = {
  Pemasukan: ['Gaji', 'Usaha', 'Bonus', 'Lainnya'],
  Pengeluaran: ['Makanan', 'Transportasi', 'Belanja', 'Tagihan', 'Pendidikan', 'Kesehatan', 'Hiburan', 'Lainnya']
};
const MONTHS = {
  januari: 1, jan: 1, februari: 2, feb: 2, maret: 3, mar: 3, april: 4, apr: 4,
  mei: 5, juni: 6, jun: 6, juli: 7, jul: 7, agustus: 8, agu: 8, september: 9, sep: 9,
  oktober: 10, okt: 10, november: 11, nov: 11, desember: 12, des: 12
};
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const amountRegex = /(?:rp\s*)?(\d[\d.,]*)(?:\s*(ribu|rb|juta|jt|m|k))?/i;

function parseAmount(text) {
  const match = String(text).match(amountRegex);
  if (!match) return null;
  const raw = match[0].trim();
  const number = match[1];
  const suffix = normalize(match[2] || '');
  const value = suffix && /[.,]\d{1,2}$/.test(number) ? Number(number.replace(',', '.')) : Number(number.replace(/[.,]/g, ''));
  const multiplier = ['ribu', 'rb', 'k'].includes(suffix) ? 1000 : ['juta', 'jt', 'm'].includes(suffix) ? 1000000 : 1;
  const amount = Math.round(value * multiplier);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  return { amount, raw, index: match.index, end: match.index + match[0].length };
}

function todayJakarta() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date()).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDays(iso, count) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + count));
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function parseDate(text) {
  const source = normalize(text);
  const today = todayJakarta();
  let match = source.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = source.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})\b/);
  if (match) { let year = Number(match[3]); if (year < 100) year += 2000; return isoDate(year, Number(match[2]), Number(match[1])); }
  if (/\bhari ini\b/.test(source)) return today;
  if (/\bbesok\b/.test(source)) return addDays(today, 1);
  if (/\blusa\b/.test(source)) return addDays(today, 2);
  if (/\bminggu depan\b/.test(source)) return addDays(today, 7);
  match = source.match(/\b(\d+)\s+hari\s+lagi\b/);
  if (match) return addDays(today, Number(match[1]));
  match = source.match(/\b(\d+)\s+minggu\s+lagi\b/);
  if (match) return addDays(today, Number(match[1]) * 7);
  match = source.match(/\b(\d{1,2})\s+(januari|jan|februari|feb|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agu|september|sep|oktober|okt|november|nov|desember|des)(?:\s+(20\d{2}))?\b/);
  if (match) {
    const [todayYear, todayMonth] = today.split('-').map(Number);
    let year = Number(match[3] || todayYear);
    const month = MONTHS[match[2]], day = Number(match[1]);
    let result = isoDate(year, month, day);
    if (!match[3] && result && result < today) result = isoDate(++year, month, day);
    return result;
  }
  return null;
}

function formatRupiah(amount) {
  return `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(amount) || 0)}`;
}

function formatMonth(month) {
  const date = new Date(`${month}-01T00:00:00Z`);
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function transactionBalance(account, transactions) {
  return Number(account.opening || 0) + transactions.reduce((sum, tx) =>
    sum + (tx.accountId === account.id ? (tx.type === 'Pemasukan' ? Number(tx.amount) : tx.type === 'Pengeluaran' ? -Number(tx.amount) : 0) : 0)
    + (tx.type === 'Transfer' && tx.toAccountId === account.id ? Number(tx.amount) : 0)
    - (tx.type === 'Transfer' && tx.accountId === account.id ? Number(tx.amount) : 0), 0);
}

const docUrl = (env, path) => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/databases/(default)/documents/${path.split('/').map(encodeURIComponent).join('/')}`;
const docName = (env, path) => `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`;

async function firebaseToken(env) {
  if (authCache.token && Date.now() < authCache.expiresAt) return authCache;
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: env.FIREBASE_BOT_EMAIL, password: env.FIREBASE_BOT_PASSWORD, returnSecureToken: true })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`Firebase sign-in failed (${response.status})`);
  authCache = { token: result.idToken, uid: result.localId, expiresAt: Date.now() + Math.max(60, Number(result.expiresIn) - 300) * 1000 };
  return authCache;
}

async function firestoreGet(env, token, path) {
  const response = await fetch(docUrl(env, path), { headers: { authorization: `Bearer ${token}` } });
  if (response.status === 404) return null;
  const body = await response.json();
  if (!response.ok) throw new Error(`Firestore read failed (${response.status})`);
  return body;
}

function decodeValue(value) {
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return value.timestampValue;
  if ('mapValue' in value) return decodeFields(value.mapValue.fields || {});
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decodeValue);
  return null;
}

function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  return { mapValue: { fields: encodeFields(value) } };
}

function encodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => [key, encodeValue(value)]));
}

async function firestoreCommit(env, token, writes) {
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/databases/(default)/documents:commit`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ writes })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Firestore write failed (${response.status})`);
    error.status = response.status;
    error.detail = body.error?.status || '';
    throw error;
  }
  return body;
}

function updateWrite(env, path, value, mask, precondition) {
  return { update: { name: docName(env, path), fields: encodeFields(value) }, updateMask: { fieldPaths: mask }, currentDocument: precondition };
}

function createWrite(env, path, value) {
  return updateWrite(env, path, value, Object.keys(value), { exists: false });
}

async function sendTelegram(env, chatId, text) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  if (!response.ok) console.error('Telegram sendMessage failed:', response.status);
}

function categoryKey(type) { return type === 'Pemasukan' ? 'pemasukan' : type === 'Pengeluaran' ? 'pengeluaran' : type; }
function getCategories(payload, key) {
  const defaults = key === 'pemasukan' ? CATEGORIES.Pemasukan : key === 'pengeluaran' ? CATEGORIES.Pengeluaran : ['Umum'];
  const custom = payload?.categories?.[key];
  return Array.isArray(custom) && custom.length ? custom : defaults;
}
function findCategory(type, phrase, payload = {}) {
  const categories = getCategories(payload, categoryKey(type));
  const key = normalize(phrase).replace(/\b(kategori|untuk|bulan ini)\b/g, '').trim();
  const aliases = { makan: 'Makanan', bensin: 'Transportasi', sekolah: 'Pendidikan', obat: 'Kesehatan', tagihan: 'Tagihan' };
  if (aliases[key] && categories.includes(aliases[key])) return aliases[key];
  return categories.find(category => normalize(category) === key) || null;
}

function findAccount(accounts, phrase) {
  const key = normalize(phrase);
  return accounts.find(account => normalize(account.name) === key)
    || accounts.find(account => normalize(account.name).endsWith(` ${key}`))
    || null;
}

function findGoal(goals, phrase) {
  const key = normalize(phrase);
  return goals.find(goal => normalize(goal.name) === key) || null;
}

function normalizeBudgetMap(budgets) {
  if (!budgets || typeof budgets !== 'object' || Array.isArray(budgets)) return {};
  const rows = Object.entries(budgets);
  if (!rows.length) return {};
  if (rows.every(([, value]) => typeof value === 'number')) return { [todayJakarta().slice(0, 7)]: budgets };
  return Object.fromEntries(rows.filter(([month, value]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && value && typeof value === 'object' && !Array.isArray(value)));
}

function budgetForMonth(budgets, month) {
  return normalizeBudgetMap(budgets)[month] || {};
}

function parseTransaction(text, accounts, defaultAccountId, payload = {}, recordDate = todayJakarta()) {
  const parsed = parseAmount(text);
  if (!parsed) return null;
  const clean = normalize(text);
  const accountHint = text.slice(0, parsed.index).match(/\b(?:masuk ke|setor ke|simpan ke|menuju|ke)\s+(.+)$/i);
  const income = /\b(pemasukan|pendapatan|gaji|bonus|honor|terima|diterima|masuk|penjualan|usaha)\b/.test(clean);
  const type = income ? 'Pemasukan' : 'Pengeluaran';
  const patterns = income
    ? [['Gaji', /\b(gaji|salary)\b/], ['Usaha', /\b(usaha|jualan|penjualan|bisnis)\b/], ['Bonus', /\b(bonus|thr|komisi)\b/]]
    : [['Makanan', /\b(makan|makanan|kopi|minum|warung|resto|restoran|jajan)\b/], ['Transportasi', /\b(bensin|transport|parkir|tol|ojek|grab|gojek|bus|kereta)\b/], ['Belanja', /\b(belanja|barang|toko)\b/], ['Tagihan', /\b(tagihan|listrik|air|internet|pulsa|wifi)\b/], ['Pendidikan', /\b(sekolah|kuliah|buku|kursus)\b/], ['Kesehatan', /\b(obat|dokter|klinik|rumah sakit|vitamin)\b/], ['Hiburan', /\b(hiburan|nonton|bioskop|game|rekreasi)\b/]];
  const customMatch = getCategories(payload, income ? 'pemasukan' : 'pengeluaran').slice().sort((a,b)=>normalize(b).length-normalize(a).length).find(category=>clean.includes(normalize(category)));
  const mapped = patterns.find(([, pattern]) => pattern.test(clean))?.[0];
  const categoryList = getCategories(payload, income ? 'pemasukan' : 'pengeluaran');
  const category = customMatch || (categoryList.includes(mapped) ? mapped : categoryList.includes('Lainnya') ? 'Lainnya' : categoryList[0]);
  const account = accountHint
    ? findAccount(accounts, accountHint[1])
    : accounts.find(item => item.id === defaultAccountId) || accounts[0];
  if (accountHint && !account) return { error: `Akun “${accountHint[1]}” tidak ditemukan. Ketik “daftar akun” untuk melihat nama akun.` };
  if (!account) return { error: 'Belum ada akun. Tambahkan akun di Kas & Bank dahulu.' };
  let noteSource = text.replace(text.slice(parsed.index, parsed.end), '');
  if (accountHint) noteSource = noteSource.replace(accountHint[0], '');
  const note = noteSource.replace(/\b(pemasukan|pengeluaran|pendapatan|gaji|bonus|terima|diterima|masuk|penjualan|rp)\b/ig, '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return { operation: { kind: 'transaction', type, category, amount: parsed.amount, accountId: account.id, toAccountId: '', date: recordDate, note: note || 'dicatat lewat telegram' } };
}


// ---- Identitas pencatat (id orang) ----
const PERSON_KEYS = ['p1', 'p2'];
const PERSON_DEFAULT_NAMES = { p1: 'Suami', p2: 'Istri' };
const PERSON_REQUIRED_KINDS = new Set(['transaction', 'debtSettle', 'goalDeposit', 'investmentAdd']);
function personName(payload, key) {
  return (payload?.people?.[key]?.name || '').trim() || PERSON_DEFAULT_NAMES[key];
}
function personAliases(payload) {
  const rows = [];
  PERSON_KEYS.forEach((key, i) => {
    const n = i + 1, name = normalize(personName(payload, key));
    [`id ${n}`, `id${n}`, `id:${n}`, `p${n}`, `#${n}`, name].forEach(alias => { if (alias) rows.push({ key, alias }); });
  });
  rows.push({ key: 'b', alias: 'bersama' }, { key: 'b', alias: 'id b' });
  return rows.sort((a, b) => b.alias.length - a.alias.length);
}
// Mengambil identitas orang dari awal teks. Mengembalikan { key, rest } atau null.
function extractPerson(text, payload) {
  const clean = String(text || '').trim();
  const norm = normalize(clean);
  for (const { key, alias } of personAliases(payload)) {
    if (norm === alias) return { key, rest: '' };
    if (norm.startsWith(alias)) {
      const next = norm.charAt(alias.length);
      if (/[\s:,\-–]/.test(next)) {
        // normalize() hanya menghapus aksen & menurunkan huruf, panjang karakter awal tetap sama untuk teks biasa
        const rest = clean.slice(alias.length).replace(/^[\s:,\-–]+/, '').trim();
        return { key, rest };
      }
    }
  }
  return null;
}

function ownPersonKey(payload, userId) {
  return PERSON_KEYS.find(key => userId && payload?.people?.[key]?.uid === userId) || '';
}
function accountAllowed(payload, accountId, ownKey) {
  if (!accountId) return true;
  const account = (payload.accounts || []).find(a => a.id === accountId);
  if (!account) return true;
  return !PERSON_KEYS.includes(account.owner) || account.owner === ownKey;
}

function parseIntent(text, payload, mapping, recordDate = todayJakarta()) {
  const clean = normalize(text);
  const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];
  const month = recordDate.slice(0, 7);
  const budgets = budgetForMonth(payload.budgets, month);
  const debts = kind => Array.isArray(payload[kind]) ? payload[kind] : [];
  const inventory = Array.isArray(payload.inventory) ? payload.inventory : [];
  const goals = Array.isArray(payload.goals) ? payload.goals : [];
  const investments = Array.isArray(payload.investments) ? payload.investments : [];
  const cat = (key) => getCategories(payload, key);

  if (/^(daftar )?(akun|rekening|kas dan bank)( daftar)?$/.test(clean) || /^(daftar akun|saldo akun|daftar rekening)$/.test(clean)) {
    return { read: accounts.length ? accounts.map(a => `${a.name}: ${formatRupiah(transactionBalance(a, payload.transactions || []))}`).join('\n') : 'Belum ada akun Kas & Bank.' };
  }
  if (/^(daftar )?anggaran$/.test(clean)) {
    const rows = Object.entries(budgets).map(([cat, amount]) => `${cat}: ${formatRupiah(amount)}`);
    return { read: rows.length ? `Anggaran ${formatMonth(month)}:\n${rows.join('\n')}` : `Belum ada anggaran untuk ${formatMonth(month)}.` };
  }
  if (/^(daftar )?piutang$/.test(clean)) return { read: debts('receivables').length ? debts('receivables').map(x => `${x.name}: ${formatRupiah(x.amount)}${x.due ? ` · jatuh tempo ${x.due}` : ''}`).join('\n') : 'Belum ada piutang.' };
  if (/^(daftar )?utang$/.test(clean)) return { read: debts('payables').length ? debts('payables').map(x => `${x.name}: ${formatRupiah(x.amount)}${x.due ? ` · jatuh tempo ${x.due}` : ''}`).join('\n') : 'Belum ada utang.' };
  if (/^(daftar )?(stok|persediaan)$/.test(clean)) return { read: inventory.length ? inventory.map(x => `${x.name}: ${x.qty} unit`).join('\n') : 'Persediaan masih kosong.' };
  if (/^(daftar )?(target|target tabungan)$/.test(clean)) return { read: goals.length ? goals.map(x => `${x.name}: ${formatRupiah(x.saved || 0)} dari ${formatRupiah(x.target)}${x.due ? ` · tenggat ${x.due}` : ''}`).join('\n') : 'Belum ada target tabungan.' };
  if (/^(daftar )?(investasi|portofolio|saham)$/.test(clean)) return { read: investments.length ? investments.map(x => `${x.name}: ${formatRupiah(x.value)} · ${x.kind || 'Investasi'} · ${x.date || ''}`).join('\n') : 'Belum ada catatan investasi.' };
  let match = clean.match(/^saldo\s+(.+)$/);
  if (match) {
    const account = findAccount(accounts, match[1]);
    return account ? { read: `${account.name}: ${formatRupiah(transactionBalance(account, payload.transactions || []))}` } : { error: `Akun “${match[1]}” tidak ditemukan. Ketik “daftar akun” untuk melihat nama akun.` };
  }

  if ((match = text.match(/^hapus\s+anggaran\s+(.+)$/i))) {
    const category = findCategory('Pengeluaran', match[1], payload);
    return category ? { operation: { kind: 'budgetRemove', category, month } } : { error: 'Kategori tidak dikenali. Contoh: hapus anggaran Makanan.' };
  }
  if ((match = text.match(/^anggaran\s+(.+)$/i))) {
    const amount = parseAmount(match[1]);
    if (!amount) return { error: 'Nominal anggaran belum terbaca. Contoh: anggaran makanan 10000.' };
    const categoryPhrase = match[1].slice(0, amount.index).trim();
    const category = findCategory('Pengeluaran', categoryPhrase, payload);
    return category ? { operation: { kind: 'budgetSet', category, amount: amount.amount, month } } : { error: `Kategori anggaran tidak dikenali. Kategori tersedia: ${cat('pengeluaran').join(', ')}.` };
  }

  if ((match = text.match(/^akun\s+tambah\s+(.+)$/i))) {
    let rest = match[1].trim(), opening = 0, type = 'Bank';
    const openingMatch = rest.match(/\bsaldo\s+awal\s+(.+)$/i);
    if (openingMatch) {
      const amount = parseAmount(openingMatch[1]);
      if (!amount) return { error: 'Saldo awal belum terbaca. Contoh: akun tambah BNI jenis bank saldo awal 500000.' };
      opening = amount.amount;
      rest = rest.slice(0, openingMatch.index).trim();
    }
    const typeMatch = rest.match(/\s+jenis\s+(.+)$/i);
    if (typeMatch) {
      const selectedType = cat('akun').find(x => normalize(x) === normalize(typeMatch[1]));
      if (!selectedType) return { error: `Jenis akun tidak dikenali. Pilihan: ${cat('akun').join(', ')}.` };
      type = selectedType; rest = rest.slice(0, typeMatch.index).trim();
    }
    if (!rest) return { error: 'Nama akun belum diisi. Contoh: akun tambah Bank Jago jenis bank saldo awal 500000.' };
    if (accounts.some(a => normalize(a.name) === normalize(rest))) return { error: `Akun “${rest}” sudah ada.` };
    return { operation: { kind: 'accountAdd', name: rest.slice(0, 60), type, opening, createdAt: recordDate } };
  }
  if ((match = text.match(/^(?:akun\s+)?saldo\s+awal\s+(.+)$/i))) {
    const amount = parseAmount(match[1]);
    if (!amount) return { error: 'Format saldo awal: saldo awal <nama akun> <nominal>.' };
    const name = match[1].slice(0, amount.index).trim();
    const account = findAccount(accounts, name);
    return account ? { operation: { kind: 'accountOpening', accountId: account.id, name: account.name, opening: amount.amount, effectiveDate: recordDate } } : { error: `Akun “${name}” tidak ditemukan.` };
  }

  if ((match = text.match(/^(piutang|utang)\s+tambah\s+(.+)$/i))) {
    const kind = normalize(match[1]) === 'piutang' ? 'receivables' : 'payables';
    const amount = parseAmount(match[2]);
    if (!amount) return { error: `Format ${kind === 'receivables' ? 'piutang' : 'utang'}: ${kind === 'receivables' ? 'piutang' : 'utang'} tambah <nama> <nominal> [jatuh tempo tanggal].` };
    const name = match[2].slice(0, amount.index).trim().replace(/^(dari|kepada|untuk)\s+/i, '');
    if (!name) return { error: 'Nama orang belum terbaca.' };
    let dueText = match[2].slice(amount.end).trim();
    const categoryMatch = dueText.match(/\bkategori\s+(.+?)(?=\s+jatuh tempo\b|$)/i);
    const category = categoryMatch ? findCategory(kind === 'receivables' ? 'piutang' : 'utang', categoryMatch[1], payload) : cat(kind === 'receivables' ? 'piutang' : 'utang')[0];
    if (categoryMatch) dueText = dueText.replace(categoryMatch[0], '').trim();
    if (!category) return { error: `Kategori tidak ditemukan. Pilihan: ${cat(kind === 'receivables' ? 'piutang' : 'utang').join(', ')}.` };
    const due = parseDate(dueText) || '';
    if (dueText && /(jatuh tempo|hari ini|besok|lusa|minggu depan|\d+\s+(hari|minggu)\s+lagi|20\d{2}-|\d{1,2}[/.]\d{1,2}[/.]|\d{1,2}\s+(jan|januari|feb|februari|mar|maret|apr|april|mei|jun|juni|jul|juli|agu|agustus|sep|september|okt|oktober|nov|november|des|desember))/i.test(dueText) && !due) {
      return { error: 'Tanggal jatuh tempo tidak valid atau formatnya belum dikenali. Gunakan YYYY-MM-DD, DD/MM/YYYY, “besok”, atau “20 Desember”.' };
    }
    return { operation: { kind: 'debtAdd', debtType: kind, name: name.slice(0, 80), amount: amount.amount, due, category, createdAt: recordDate } };
  }
  if ((match = text.match(/^(piutang|utang)\s+bayar\s+(.+)$/i))) {
    const kind = normalize(match[1]) === 'piutang' ? 'receivables' : 'payables';
    const amount = parseAmount(match[2]);
    const name = (amount ? match[2].slice(0, amount.index) : match[2]).trim();
    let candidates = debts(kind).filter(x => normalize(x.name) === normalize(name));
    if (amount) candidates = candidates.filter(x => Number(x.amount) === amount.amount);
    if (candidates.length !== 1) return { error: candidates.length ? 'Ada beberapa catatan dengan nama/nominal serupa. Ketik “daftar piutang” atau “daftar utang”, lalu sertakan nama dan nominal yang tepat.' : `Catatan ${kind === 'receivables' ? 'piutang' : 'utang'} untuk “${name}” tidak ditemukan.` };
    const debt = candidates[0];
    return { operation: { kind: 'debtSettle', debtType: kind, debtId: debt.id, name: debt.name, amount: Number(debt.amount), accountId: mapping.defaultAccountId || accounts[0]?.id || '', date: recordDate } };
  }

  if ((match = text.match(/^(transfer(?:\s+dari)?)\s+(.+)$/i))) {
    const amount = parseAmount(match[2]);
    if (!amount) return { error: 'Format transfer: transfer dari BNI ke GoPay 50000.' };
    const phrase = match[2].slice(0, amount.index).trim();
    const split = phrase.match(/^(.+?)\s+ke\s+(.+)$/i);
    if (!split) return { error: 'Sebutkan akun sumber dan tujuan, misalnya: transfer dari BNI ke GoPay 50000.' };
    const from = findAccount(accounts, split[1]), to = findAccount(accounts, split[2]);
    if (!from || !to) return { error: 'Nama akun sumber atau tujuan tidak ditemukan. Ketik “daftar akun”.' };
    if (from.id === to.id) return { error: 'Akun sumber dan tujuan harus berbeda.' };
    return { operation: { kind: 'transaction', type: 'Transfer', category: 'Transfer', amount: amount.amount, accountId: from.id, toAccountId: to.id, date: recordDate, note: 'transfer lewat telegram' } };
  }

  if ((match = text.match(/^(?:persediaan|stok)\s+tambah\s+(.+)$/i))) {
    let rest = match[1].trim();
    const categoryMatch = rest.match(/\bkategori\s+(.+?)(?=\s+jumlah\b|\s+harga\s+beli\b|\s+harga\s+jual\b|$)/i);
    const category = categoryMatch ? findCategory('persediaan', categoryMatch[1], payload) : cat('persediaan')[0];
    if (!category) return { error: `Kategori persediaan tidak ditemukan. Pilihan: ${cat('persediaan').join(', ')}.` };
    if (categoryMatch) rest = rest.replace(categoryMatch[0], '').trim();
    const buyMatch = rest.match(/\bharga\s+beli\s+(.+?)(?=\s+harga\s+jual\b|$)/i);
    const sellMatch = rest.match(/\bharga\s+jual\s+(.+)$/i);
    const buy = buyMatch ? parseAmount(buyMatch[1])?.amount || 0 : null;
    const sell = sellMatch ? parseAmount(sellMatch[1])?.amount || 0 : null;
    rest = rest.replace(/\s+harga\s+beli\s+.+$/i, '').replace(/\s+harga\s+jual\s+.+$/i, '').trim();
    let quantity = 1;
    const qtyMatch = rest.match(/\bjumlah\s+(\d+)\b/i) || rest.match(/\s+(\d+)\s*$/);
    if (qtyMatch) { quantity = Number(qtyMatch[1]); rest = rest.slice(0, qtyMatch.index).trim(); }
    const name = rest.replace(/^barang\s+/i, '').trim();
    if (!name || !Number.isSafeInteger(quantity) || quantity <= 0) return { error: 'Format stok: stok tambah Beras jumlah 5 harga beli 10000 harga jual 12000.' };
    return { operation: { kind: 'inventoryAdd', name: name.slice(0, 80), category, quantity, buy, sell, date: recordDate } };
  }
  if ((match = text.match(/^(?:persediaan|stok)\s+kurang\s+(.+)$/i))) {
    let rest = match[1].trim(), quantity = 1;
    const qtyMatch = rest.match(/\bjumlah\s+(\d+)\b/i) || rest.match(/\s+(\d+)\s*$/);
    if (qtyMatch) { quantity = Number(qtyMatch[1]); rest = rest.slice(0, qtyMatch.index).trim(); }
    const item = inventory.find(x => normalize(x.name) === normalize(rest));
    if (!item) return { error: `Barang “${rest}” tidak ditemukan.` };
    return { operation: { kind: 'inventoryRemove', itemId: item.id, name: item.name, quantity, date: recordDate } };
  }

  if ((match = text.match(/^(?:target|target tabungan)\s+(?:tambah|buat)\s+(.+)$/i))) {
    const amount = parseAmount(match[1]);
    if (!amount) return { error: 'Format target: target tambah Liburan 5000000 tenggat 2027-06-01.' };
    const name = match[1].slice(0, amount.index).trim();
    if (!name) return { error: 'Nama target belum diisi.' };
    let tail = match[1].slice(amount.end);
    const categoryMatch = tail.match(/\bkategori\s+(.+?)(?=\s+tenggat\b|$)/i);
    const category = categoryMatch ? findCategory('target', categoryMatch[1], payload) : cat('target')[0];
    if (categoryMatch) tail = tail.replace(categoryMatch[0], '');
    if (!category) return { error: `Kategori target tidak ditemukan. Pilihan: ${cat('target').join(', ')}.` };
    return { operation: { kind: 'goalAdd', name: name.slice(0, 80), category, target: amount.amount, due: parseDate(tail) || '', createdAt: recordDate } };
  }
  if ((match = text.match(/^(?:investasi|saham)\s+(beli|pembelian|sesuaikan|penyesuaian)\s+(.+)$/i))) {
    const amount = parseAmount(match[2]);
    if (!amount) return { error: 'Format investasi: investasi beli BBCA 100000 [dari BNI], atau investasi sesuaikan BBCA 1200000.' };
    const name = match[2].slice(0, amount.index).trim();
    let sourceText = match[2].slice(amount.end).trim();
    const categoryMatch = sourceText.match(/\bkategori\s+(.+)$/i);
    const category = categoryMatch ? findCategory('investasi', categoryMatch[1], payload) : cat('investasi')[0];
    if (categoryMatch) sourceText = sourceText.slice(0, categoryMatch.index).trim();
    sourceText = sourceText.replace(/^dari\s+/i, '');
    if (!category) return { error: `Kategori investasi tidak ditemukan. Pilihan: ${cat('investasi').join(', ')}.` };
    const account = sourceText ? findAccount(accounts, sourceText) : (accounts.find(item => item.id === mapping.defaultAccountId) || accounts[0]);
    if (!name) return { error: 'Nama saham/investasi belum diisi.' };
    if (sourceText && !account) return { error: `Akun sumber “${sourceText}” tidak ditemukan.` };
    if (!account) return { error: 'Belum ada akun sumber dana. Tambahkan akun di Kas & Bank.' };
    return { operation: { kind: 'investmentAdd', category, investmentType: /^(beli|pembelian)$/i.test(match[1]) ? 'Pembelian' : 'Penyesuaian nilai', name: name.slice(0, 80), amount: amount.amount, accountId: account.id, date: recordDate } };
  }
  if ((match = text.match(/^(?:setoran|target setor|tambah setoran)\s+(.+)$/i))) {
    const amount = parseAmount(match[1]);
    if (!amount) return { error: 'Format setoran: setoran Liburan 50000.' };
    const name = match[1].slice(0, amount.index).trim();
    const goal = findGoal(goals, name);
    const account = accounts.find(item => item.id === mapping.defaultAccountId) || accounts[0];
    if (!goal) return { error: `Target “${name}” tidak ditemukan.` };
    if (!account) return { error: 'Belum ada akun Kas & Bank.' };
    return { operation: { kind: 'goalDeposit', goalId: goal.id, name: goal.name, amount: amount.amount, accountId: account.id, date: recordDate } };
  }

  const moduleWords = /^(anggaran|hapus anggaran|akun|saldo awal|saldo|piutang|utang|transfer|stok|persediaan|target|setoran|tambah setoran|investasi|saham|portofolio)\b/;
  if (moduleWords.test(clean)) return { error: 'Format catatan belum dikenali. Ketik “bantuan” untuk melihat contoh.' };
  const transaction = parseTransaction(text, accounts, mapping.defaultAccountId, payload, recordDate);
  if (transaction?.error) return transaction;
  return transaction || { error: 'Pesan belum terbaca. Ketik “bantuan” untuk melihat contoh pencatatan.' };
}

function operationSummary(op) {
  const who = op.by ? `[${op.byName || op.by}] ` : '';
  return who + operationSummaryBody(op);
}

function operationSummaryBody(op) {
  switch (op.kind) {
    case 'transaction': return op.type === 'Transfer'
      ? `Transfer ${formatRupiah(op.amount)} dari ${op.accountNameFrom || 'akun sumber'} ke ${op.accountNameTo || 'akun tujuan'} · tanggal ${op.date}`
      : `${op.type} ${formatRupiah(op.amount)} · ${op.category} · tanggal ${op.date}${op.note ? ` · ${op.note}` : ''}`;
    case 'budgetSet': return `Anggaran ${op.category} menjadi ${formatRupiah(op.amount)} untuk ${formatMonth(op.month || todayJakarta().slice(0, 7))}`;
    case 'budgetRemove': return `Hapus anggaran ${op.category} untuk ${formatMonth(op.month || todayJakarta().slice(0, 7))}`;
    case 'accountAdd': return `Tambah akun ${op.name} (${op.type}) dengan saldo awal ${formatRupiah(op.opening)} · tanggal ${op.createdAt || todayJakarta()}`;
    case 'accountOpening': return `Ubah saldo awal ${op.name} menjadi ${formatRupiah(op.opening)} · berlaku sejak ${op.effectiveDate || todayJakarta()}`;
    case 'debtAdd': return `Catat ${op.debtType === 'receivables' ? 'piutang' : 'utang'} ${op.name} sebesar ${formatRupiah(op.amount)} · tanggal catat ${op.createdAt}${op.due ? `, jatuh tempo ${op.due}` : ', tanpa tanggal jatuh tempo'}`;
    case 'debtSettle': return `${op.debtType === 'receivables' ? 'Terima pembayaran piutang' : 'Bayar utang'} ${op.name} sebesar ${formatRupiah(op.amount)} · tanggal ${op.date}`;
    case 'inventoryAdd': return `Tambah stok ${op.name} sebanyak ${op.quantity} · tanggal ${op.date || todayJakarta()}`;
    case 'inventoryRemove': return `Kurangi stok ${op.name} sebanyak ${op.quantity} · tanggal ${op.date || todayJakarta()}`;
    case 'goalAdd': return `Buat target ${op.name} sebesar ${formatRupiah(op.target)} · tanggal ${op.createdAt || todayJakarta()}${op.due ? `, tenggat ${op.due}` : ''}`;
    case 'goalDeposit': return `Setor ${formatRupiah(op.amount)} ke target ${op.name} · tanggal ${op.date}`;
    case 'investmentAdd': return `${op.investmentType} ${op.name} sebesar ${formatRupiah(op.amount)} · tanggal ${op.date}${op.investmentType === 'Pembelian' ? ` · dari ${op.accountName || 'akun sumber'}` : ''}`;
    default: return 'Simpan catatan ini';
  }
}

function applyOperation(payload, op, updateId, today) {
  const next = { ...payload };
  next.accounts = Array.isArray(payload.accounts) ? [...payload.accounts] : [];
  next.transactions = Array.isArray(payload.transactions) ? [...payload.transactions] : [];
  next.receivables = Array.isArray(payload.receivables) ? [...payload.receivables] : [];
  next.payables = Array.isArray(payload.payables) ? [...payload.payables] : [];
  next.inventory = Array.isArray(payload.inventory) ? [...payload.inventory] : [];
  next.goals = Array.isArray(payload.goals) ? [...payload.goals] : [];
  next.investments = Array.isArray(payload.investments) ? [...payload.investments] : [];
  next.budgets = normalizeBudgetMap(payload.budgets);
  switch (op.kind) {
    case 'transaction': {
      if (!next.accounts.some(a => a.id === op.accountId)) throw new Error('Akun transaksi sudah tidak ada. Buat ulang catatannya.');
      if (op.type === 'Transfer' && !next.accounts.some(a => a.id === op.toAccountId)) throw new Error('Akun tujuan sudah tidak ada.');
      if (next.transactions.some(tx => tx.id === `telegram_${updateId}`)) return { payload: next, message: 'Catatan ini sudah tersimpan.' };
      next.transactions.push({ ...(op.by ? { by: op.by } : {}), id: `telegram_${updateId}`, type: op.type, date: op.date || today, amount: op.amount, category: op.category, accountId: op.accountId, toAccountId: op.toAccountId || '', note: op.note || 'dicatat lewat telegram' });
      return { payload: next, message: `✅ Tersimpan: ${operationSummary(op)}.` };
    }
    case 'budgetSet': { const month = op.month || today.slice(0, 7); next.budgets[month] = { ...(next.budgets[month] || {}), [op.category]: op.amount }; break; }
    case 'budgetRemove': { const month = op.month || today.slice(0, 7); delete next.budgets[month]?.[op.category]; if (next.budgets[month] && !Object.keys(next.budgets[month]).length) delete next.budgets[month]; break; }
    case 'accountAdd':
      if (next.accounts.some(a => normalize(a.name) === normalize(op.name))) throw new Error(`Akun “${op.name}” sudah ada.`);
      next.accounts.push({ ...(op.owner ? { owner: op.owner } : {}), id: `telegram_${updateId}`, name: op.name, type: op.type, opening: op.opening, createdAt: op.createdAt || today, openingDate: op.createdAt || today });
      break;
    case 'accountOpening': {
      const account = next.accounts.find(a => a.id === op.accountId);
      if (!account) throw new Error('Akun tidak ditemukan.');
      account.opening = op.opening;
      account.openingDate = op.effectiveDate || today;
      break;
    }
    case 'debtAdd': {
      const list = op.debtType === 'receivables' ? next.receivables : next.payables;
      list.push({ id: `telegram_${updateId}`, name: op.name, amount: op.amount, due: op.due || '', category: op.category || 'Umum', createdAt: op.createdAt || today });
      break;
    }
    case 'debtSettle': {
      const list = op.debtType === 'receivables' ? next.receivables : next.payables;
      const index = list.findIndex(x => x.id === op.debtId);
      if (index < 0) throw new Error('Catatan utang/piutang sudah berubah. Ketik “daftar piutang” atau “daftar utang”, lalu coba lagi.');
      if (!next.accounts.some(a => a.id === op.accountId)) throw new Error('Akun pembayaran tidak ditemukan.');
      const item = list[index];
      next.transactions.push({ ...(op.by ? { by: op.by } : {}), id: `telegram_${updateId}`, type: op.debtType === 'receivables' ? 'Pemasukan' : 'Pengeluaran', date: op.date || today, amount: Number(item.amount), category: 'Lainnya', accountId: op.accountId, toAccountId: '', note: `${op.debtType === 'receivables' ? 'Pelunasan piutang' : 'Pembayaran utang'}: ${item.name}` });
      list.splice(index, 1);
      break;
    }
    case 'inventoryAdd': {
      let item = next.inventory.find(x => normalize(x.name) === normalize(op.name));
      if (!item) { item = { id: `telegram_${updateId}`, name: op.name, category: op.category || 'Umum', qty: 0, buy: 0, sell: 0, createdAt: op.date || today, stockMovements: [] }; next.inventory.push(item); }
      item.qty = Number(item.qty || 0) + op.quantity;
      item.stockMovements = Array.isArray(item.stockMovements) ? item.stockMovements : [];
      item.stockMovements.push({ id: `telegram_${updateId}`, date: op.date || today, type: 'Tambah', quantity: op.quantity });
      item.lastMovementAt = op.date || today;
      if (op.buy !== null && op.buy !== undefined) item.buy = op.buy;
      if (op.sell !== null && op.sell !== undefined) item.sell = op.sell;
      break;
    }
    case 'inventoryRemove': {
      const item = next.inventory.find(x => x.id === op.itemId);
      if (!item) throw new Error('Barang tidak ditemukan.');
      if (Number(item.qty) < op.quantity) throw new Error(`Stok ${item.name} hanya ${item.qty}.`);
      item.qty = Number(item.qty) - op.quantity;
      item.stockMovements = Array.isArray(item.stockMovements) ? item.stockMovements : [];
      item.stockMovements.push({ id: `telegram_${updateId}`, date: op.date || today, type: 'Kurang', quantity: op.quantity });
      item.lastMovementAt = op.date || today;
      break;
    }
    case 'goalAdd':
      if (next.goals.some(g => normalize(g.name) === normalize(op.name))) throw new Error(`Target “${op.name}” sudah ada.`);
      next.goals.push({ id: `telegram_${updateId}`, name: op.name, category: op.category || 'Umum', target: op.target, saved: 0, due: op.due || '', createdAt: op.createdAt || today });
      break;
    case 'goalDeposit': {
      const goal = next.goals.find(g => g.id === op.goalId);
      if (!goal) throw new Error('Target tabungan tidak ditemukan.');
      if (!next.accounts.some(a => a.id === op.accountId)) throw new Error('Akun sumber dana tidak ditemukan.');
      goal.saved = Number(goal.saved || 0) + op.amount;
      next.transactions.push({ ...(op.by ? { by: op.by } : {}), id: `telegram_${updateId}`, type: 'Pengeluaran', date: op.date || today, amount: op.amount, category: 'Tabungan', accountId: op.accountId, toAccountId: '', note: `Setoran target: ${goal.name}` });
      break;
    }
    case 'investmentAdd': {
      if (!next.accounts.some(a => a.id === op.accountId)) throw new Error('Akun sumber dana tidak ditemukan.');
      const entryId = `telegram_${updateId}`;
      if (op.investmentType === 'Pembelian') next.transactions.push({ ...(op.by ? { by: op.by } : {}), id: entryId, type: 'Pengeluaran', date: op.date || today, amount: op.amount, category: 'Investasi', accountId: op.accountId, toAccountId: '', note: `Pembelian ${op.name}` });
      next.investments.push({ id: entryId, name: op.name, category: op.category || 'Investasi', date: op.date || today, value: op.amount, kind: op.investmentType });
      break;
    }
    default: throw new Error('Jenis catatan belum didukung.');
  }
  return { payload: next, message: `✅ Tersimpan: ${operationSummary(op)}.` };
}

async function stageOperation(env, auth, mapping, operation, chatId) {
  const operations = Array.isArray(operation) ? operation : [operation];
  const summary = operations.length > 1
    ? operations.map((item, index) => `${index + 1}. ${operationSummary(item)}`).join('\n')
    : operationSummary(operations[0]);
  const pendingPath = `telegramPending/${chatId}`;
  const existing = await firestoreGet(env, auth.token, pendingPath);
  if (existing) {
    const prior = decodeFields(existing.fields);
    if (Date.parse(prior.expiresAt || '') <= Date.now()) {
      await firestoreCommit(env, auth.token, [{ delete: docName(env, pendingPath), currentDocument: { updateTime: existing.updateTime } }]);
    } else {
      await sendTelegram(env, chatId, `Masih ada catatan menunggu konfirmasi:\n${prior.summary}\n\nBalas “ya” untuk simpan atau “tidak” untuk batalkan.`);
      return;
    }
  }
  const now = new Date();
  const pending = { familyId: mapping.familyId, handledBy: auth.uid, operation: operations.length === 1 ? operations[0] : null, operations: operations.length > 1 ? operations : null, summary, createdAt: now, expiresAt: new Date(now.getTime() + 10 * 60 * 1000) };
  await firestoreCommit(env, auth.token, [createWrite(env, pendingPath, pending)]);
  await sendTelegram(env, chatId, `📝 Saya memahami ${operations.length > 1 ? `${operations.length} catatan` : 'catatan ini'}:\n${summary}\n\nBalas “ya” untuk simpan semuanya atau “tidak” untuk membatalkan semuanya. Konfirmasi berlaku 10 menit.`);
}

async function cancelPending(env, auth, chatId) {
  const path = `telegramPending/${chatId}`;
  const doc = await firestoreGet(env, auth.token, path);
  if (!doc) return sendTelegram(env, chatId, 'Tidak ada catatan yang menunggu konfirmasi.');
  await firestoreCommit(env, auth.token, [{ delete: docName(env, path), currentDocument: { updateTime: doc.updateTime } }]);
  await sendTelegram(env, chatId, 'Catatan dibatalkan; tidak ada perubahan yang disimpan.');
}

async function confirmPending(env, auth, mapping, chatId, updateId) {
  const pendingPath = `telegramPending/${chatId}`;
  const pendingDoc = await firestoreGet(env, auth.token, pendingPath);
  if (!pendingDoc) return sendTelegram(env, chatId, 'Tidak ada catatan yang menunggu konfirmasi.');
  const pending = decodeFields(pendingDoc.fields);
  if (pending.familyId !== mapping.familyId) return sendTelegram(env, chatId, 'Catatan tertunda berasal dari keluarga lain.');
  if (Date.parse(pending.expiresAt || '') <= Date.now()) {
    await firestoreCommit(env, auth.token, [{ delete: docName(env, pendingPath), currentDocument: { updateTime: pendingDoc.updateTime } }]);
    return sendTelegram(env, chatId, 'Waktu konfirmasi habis. Kirim ulang catatan jika masih ingin menyimpannya.');
  }
  const statePath = `families/${mapping.familyId}/data/main`;
  const memberPath = `families/${mapping.familyId}/members/${auth.uid}`;
  const updatePath = `telegramUpdates/${updateId}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const [updateDoc, memberDoc, stateDoc, latestPending] = await Promise.all([
      firestoreGet(env, auth.token, updatePath),
      firestoreGet(env, auth.token, memberPath),
      firestoreGet(env, auth.token, statePath),
      firestoreGet(env, auth.token, pendingPath)
    ]);
    if (updateDoc) return sendTelegram(env, chatId, 'Konfirmasi ini sudah diproses.');
    if (!memberDoc || !stateDoc || !latestPending) return sendTelegram(env, chatId, 'Akun bot atau catatan tertunda tidak ditemukan.');
    let applied;
    try {
      const operations = Array.isArray(pending.operations) && pending.operations.length ? pending.operations : [pending.operation];
      let nextPayload = decodeFields(stateDoc.fields).payload || {};
      const summaries = [];
      for (let index = 0; index < operations.length; index++) {
        const result = applyOperation(nextPayload, operations[index], operations.length > 1 ? `${updateId}_${index + 1}` : updateId, todayJakarta());
        nextPayload = result.payload;
        summaries.push(`${index + 1}. ${operationSummary(operations[index])}`);
      }
      applied = { payload: nextPayload, message: operations.length > 1 ? `✅ ${operations.length} catatan tersimpan:\n${summaries.join('\n')}` : `✅ Tersimpan: ${operationSummary(operations[0])}.` };
    } catch (error) {
      await firestoreCommit(env, auth.token, [{ delete: docName(env, pendingPath), currentDocument: { updateTime: latestPending.updateTime } }]);
      return sendTelegram(env, chatId, error.message);
    }
    const now = new Date();
    const writes = [
      updateWrite(env, statePath, { payload: applied.payload, updatedAt: now, updatedBy: auth.uid }, ['payload', 'updatedAt', 'updatedBy'], { updateTime: stateDoc.updateTime }),
      createWrite(env, updatePath, { familyId: mapping.familyId, handledBy: auth.uid, handledAt: now }),
      { delete: docName(env, pendingPath), currentDocument: { updateTime: latestPending.updateTime } }
    ];
    try {
      await firestoreCommit(env, auth.token, writes);
      return sendTelegram(env, chatId, applied.message);
    } catch (error) {
      if (error.detail === 'FAILED_PRECONDITION' || error.status === 409) continue;
      throw error;
    }
  }
  await sendTelegram(env, chatId, 'Data sedang berubah di perangkat lain. Balas “ya” sekali lagi sebentar lagi.');
}

async function telegramLink(env, message, code, updateId, auth) {
  const chatId = String(message.chat.id);
  const codePath = `telegramLinkCodes/${code}`;
  const updatePath = `telegramUpdates/${updateId}`;
  const codeDoc = await firestoreGet(env, auth.token, codePath);
  if (!codeDoc) return sendTelegram(env, chatId, 'Kode tidak ditemukan atau sudah tidak berlaku. Buat kode baru dari Pengaturan.');
  const link = decodeFields(codeDoc.fields);
  if (!link.expiresAt || Date.parse(link.expiresAt) <= Date.now()) {
    await firestoreCommit(env, auth.token, [{ delete: docName(env, codePath), currentDocument: { updateTime: codeDoc.updateTime } }]);
    return sendTelegram(env, chatId, 'Kode tautan sudah kedaluwarsa. Buat kode baru dari Pengaturan.');
  }
  const [memberDoc, updateDoc, oldChatDoc, familyChatDoc] = await Promise.all([
    firestoreGet(env, auth.token, `families/${link.familyId}/members/${auth.uid}`),
    firestoreGet(env, auth.token, updatePath),
    firestoreGet(env, auth.token, `telegramChats/${chatId}`),
    firestoreGet(env, auth.token, `families/${link.familyId}/telegram/${chatId}`)
  ]);
  if (!memberDoc) return sendTelegram(env, chatId, 'Akun bot belum menjadi anggota keluarga. Tambahkan akun bot melalui kode undangan keluarga dahulu.');
  if (updateDoc) return;
  const stateDoc = await firestoreGet(env, auth.token, `families/${link.familyId}/data/main`);
  const linkPayload = stateDoc ? (decodeFields(stateDoc.fields).payload || {}) : {};
  if (!ownPersonKey(linkPayload, link.requestedBy)) return sendTelegram(env, chatId, 'Akun Anda belum ditandai sebagai salah satu orang. Buka aplikasi → Pengaturan → Pasangan & identitas, tekan “Ini saya”, lalu buat kode tautan baru.');
  const listResponse = await fetch(`${docUrl(env, `families/${link.familyId}/telegram`)}?pageSize=50`, { headers: { authorization: `Bearer ${auth.token}` } });
  if (listResponse.ok) {
    const listed = await listResponse.json();
    const clash = (listed.documents || []).map(d => decodeFields(d.fields)).find(d => d.userId === link.requestedBy && String(d.chatId) !== chatId);
    if (clash) return sendTelegram(env, chatId, 'Akun ini sudah tertaut ke satu chat Telegram lain (1 akun = 1 chat). Kirim /unlink dari chat yang lama dulu, lalu tautkan ulang.');
  }
  const familyChatPath = `families/${link.familyId}/telegram/${chatId}`;
  const mappingPath = `telegramChats/${chatId}`;
  const linkedAt = new Date();
  const familyLink = { chatId, userId: link.requestedBy, username: message.from?.username || '', defaultAccountId: link.defaultAccountId || '', linkedAt };
  const writes = [
    { delete: docName(env, codePath), currentDocument: { updateTime: codeDoc.updateTime } },
    oldChatDoc
      ? updateWrite(env, mappingPath, { familyId: link.familyId, userId: link.requestedBy, defaultAccountId: link.defaultAccountId || '', linkedAt }, ['familyId', 'userId', 'defaultAccountId', 'linkedAt'], { updateTime: oldChatDoc.updateTime })
      : createWrite(env, mappingPath, { familyId: link.familyId, userId: link.requestedBy, defaultAccountId: link.defaultAccountId || '', linkedAt }),
    familyChatDoc
      ? updateWrite(env, familyChatPath, familyLink, Object.keys(familyLink), { updateTime: familyChatDoc.updateTime })
      : createWrite(env, familyChatPath, familyLink),
    createWrite(env, updatePath, { familyId: link.familyId, handledBy: auth.uid, handledAt: linkedAt })
  ];
  await firestoreCommit(env, auth.token, writes);
  await sendTelegram(env, chatId, 'Telegram berhasil ditautkan. Coba: makan siang 45 ribu, anggaran makanan 10000, atau piutang tambah Budi 2000.');
}

async function processTelegramMessage(env, update) {
  const message = update.message;
  if (!message?.text || !message.chat?.id) return;
  const chatId = String(message.chat.id);
  if (message.chat.type !== 'private') return sendTelegram(env, chatId, 'Demi privasi, gunakan bot melalui chat pribadi.');
  const text = message.text.trim();
  const firstWord = text.split(/\s+/)[0];
  const command = firstWord.split('@')[0].toLowerCase();
  const argument = text.split(/\s+/).slice(1).join(' ').trim();
  if (command === '/help' || command === '/start' && !argument || normalize(text) === 'bantuan') {
    return sendTelegram(env, chatId,
      'Kirim catatan tanpa garis miring. Chat ini terkunci ke satu orang: semua catatan otomatis atas nama pemilik chat dan tidak bisa mengatasnamakan pasangan. Bisa satu catatan atau beberapa baris sekaligus. Contoh:\n• 12/12/26 makan siang 20k (tanggal transaksi)\n• pemasukan ke Reksa Dana 50k (akun tujuan pemasukan)\n• 04/12/26 pemasukan ke Kas Tunai 300\n• 04/12/26 pengeluaran Lainnya ke Kas Tunai 300\n• 01/12/26 pemasukan ke Kas Tunai 1k\n• 12/12/26 anggaran makanan 20k (anggaran Desember 2026)\n• 12/12/26 stok tambah Beras jumlah 5 (tanggal pergerakan stok)\n• 12/12/26 piutang tambah Budi 20000 (tanggal pencatatan piutang)\n• gaji 7,5 juta (tanggal hari ini)\n• anggaran makanan 10000 (anggaran bulan ini)\n• utang tambah Budi 20000 jatuh tempo besok\n• akun tambah BNI jenis bank saldo awal 500000\n• transfer dari BNI ke GoPay 100000\n• investasi beli BBCA 100000 dari BNI\n• investasi sesuaikan BBCA 1200000\n• target tambah Liburan 5000000 tenggat 20 Desember\n\nUntuk daftar, tulis satu catatan pada tiap baris. Tanggal di awal tiap baris menerima DD/MM/YY, DD/MM/YYYY, atau YYYY-MM-DD; tahun dua digit berarti tahun 20xx. Tanpa tanggal, bot memakai hari ini. Daftar maksimal 8 baris dan dikonfirmasi sekaligus; balas “ya” untuk simpan semua atau “tidak” untuk membatalkan semua. Ketik “daftar akun”, “daftar piutang”, “daftar utang”, “daftar stok”, “daftar target”, atau “daftar investasi” untuk melihat catatan.');
  }
  const auth = await firebaseToken(env);
  const linkMatch = text.match(/^(?:\/link|\/start|hubungkan|tautkan)\s+([a-f0-9]{48})$/i);
  if (linkMatch) return telegramLink(env, message, linkMatch[1], update.update_id, auth);
  if (command === '/unlink') return removeTelegramLink(env, chatId, auth);

  const mappingDoc = await firestoreGet(env, auth.token, `telegramChats/${chatId}`);
  if (!mappingDoc) return sendTelegram(env, chatId, 'Chat belum ditautkan. Buka Pengaturan → Input transaksi lewat Telegram di aplikasi.');
  const mapping = decodeFields(mappingDoc.fields);
  const answer = normalize(text);
  if (/^(tidak|ga|gak|enggak|batal|batalkan|cancel|no)$/.test(answer)) return cancelPending(env, auth, chatId);
  if (/^(ya|iya|betul|benar|ok|oke|simpan|setuju|yes)$/.test(answer)) return confirmPending(env, auth, mapping, chatId, update.update_id);

  const stateDoc = await firestoreGet(env, auth.token, `families/${mapping.familyId}/data/main`);
  if (!stateDoc) return sendTelegram(env, chatId, 'Data keluarga belum ditemukan. Pastikan akun bot masih menjadi anggota keluarga.');
  const payload = decodeFields(stateDoc.fields).payload || {};
  const lines = text.split(/\r?\n/).map(line => line.trim().replace(/^(?:[•*-]|\d+[.)])\s*/, '')).filter(Boolean);
  if (!lines.length) return sendTelegram(env, chatId, 'Pesan kosong. Ketik “bantuan” untuk melihat contoh.');
  if (lines.length > 8) return sendTelegram(env, chatId, 'Daftar maksimal 8 baris. Bagi menjadi beberapa pesan, lalu konfirmasi satu per satu.');
  const operations = [];
  const ownKey = ownPersonKey(payload, mapping.userId);
  if (!ownKey) return sendTelegram(env, chatId, 'Akun Anda belum ditandai sebagai salah satu orang. Buka aplikasi → Pengaturan → Pasangan & identitas, tekan “Ini saya”, lalu tautkan ulang Telegram.');
  const ownName = personName(payload, ownKey);
  const dateRe = /^((?:\d{1,2}[/.]\d{1,2}[/.]\d{2,4})|(?:20\d{2}-\d{1,2}-\d{1,2}))\s+(.+)$/;
  for (let index = 0; index < lines.length; index++) {
    let intentText = lines[index], recordDate = todayJakarta();
    // Chat ini terkunci ke satu orang. Nama/id di awal pesan boleh ditulis, tetapi harus milik sendiri.
    let found = extractPerson(intentText, payload);
    if (found) {
      if (found.key !== ownKey) return sendTelegram(env, chatId, `Baris ${index + 1}: chat ini hanya untuk ${ownName}. Anda tidak bisa mencatat atas nama ${found.key === 'b' ? 'Bersama' : personName(payload, found.key)}.`);
      if (!found.rest) continue;
      intentText = found.rest;
    }
    const dated = intentText.match(dateRe);
    if (dated) {
      recordDate = parseDate(dated[1]);
      if (!recordDate) return sendTelegram(env, chatId, `Baris ${index + 1}: tanggal tidak valid. Gunakan DD/MM/YY, DD/MM/YYYY, atau YYYY-MM-DD.`);
      intentText = dated[2];
      found = extractPerson(intentText, payload);
      if (found) {
        if (found.key !== ownKey) return sendTelegram(env, chatId, `Baris ${index + 1}: chat ini hanya untuk ${ownName}. Anda tidak bisa mencatat atas nama ${found.key === 'b' ? 'Bersama' : personName(payload, found.key)}.`);
        if (found.rest) intentText = found.rest;
      }
    }
    const result = parseIntent(intentText, payload, mapping, recordDate);
    if (result.error) return sendTelegram(env, chatId, `Baris ${index + 1}: ${result.error}`);
    if (result.read !== undefined) {
      if (lines.length > 1) return sendTelegram(env, chatId, `Baris ${index + 1}: perintah daftar tidak dapat dicampur dengan catatan. Kirim perintah daftar secara terpisah.`);
      if (dated && normalize(intentText) !== 'daftar anggaran') return sendTelegram(env, chatId, 'Tanggal di awal hanya dapat dipakai untuk melihat anggaran per bulan.');
      return sendTelegram(env, chatId, result.read);
    }
    if (!result.operation) return sendTelegram(env, chatId, `Baris ${index + 1}: catatan belum terbaca. Ketik “bantuan” untuk contoh.`);
    const op = result.operation;
    if (PERSON_REQUIRED_KINDS.has(op.kind)) {
      op.by = ownKey;
      op.byName = ownName;
    }
    if (['transaction', 'debtSettle', 'goalDeposit', 'investmentAdd', 'accountOpening'].includes(op.kind)) {
      if (!accountAllowed(payload, op.accountId, ownKey) || !accountAllowed(payload, op.toAccountId, ownKey)) {
        return sendTelegram(env, chatId, `Baris ${index + 1}: akun itu milik pasangan Anda. Chat ini hanya bisa memakai akun ${ownName} atau akun tanpa pemilik.`);
      }
    }
    if (op.kind === 'accountAdd') op.owner = ownKey;
    if (result.operation.kind === 'transaction' && result.operation.type === 'Transfer') {
      const accounts = payload.accounts || [];
      result.operation.accountNameFrom = accounts.find(a => a.id === result.operation.accountId)?.name;
      result.operation.accountNameTo = accounts.find(a => a.id === result.operation.toAccountId)?.name;
    }
    if (result.operation.kind === 'investmentAdd') result.operation.accountName = (payload.accounts || []).find(a => a.id === result.operation.accountId)?.name;
    operations.push(result.operation);
  }
  if (!operations.length) return sendTelegram(env, chatId, 'Nama sudah dikenali, tetapi belum ada catatannya. Contoh: “makan siang 20k”.');
  return stageOperation(env, auth, mapping, operations.length === 1 ? operations[0] : operations, chatId);
}

async function removeTelegramLink(env, chatId, auth) {
  const mappingPath = `telegramChats/${chatId}`;
  const mappingDoc = await firestoreGet(env, auth.token, mappingPath);
  if (!mappingDoc) return sendTelegram(env, chatId, 'Chat ini belum ditautkan.');
  const mapping = decodeFields(mappingDoc.fields);
  const familyPath = `families/${mapping.familyId}/telegram/${chatId}`;
  const familyDoc = await firestoreGet(env, auth.token, familyPath);
  const pendingPath = `telegramPending/${chatId}`;
  const pendingDoc = await firestoreGet(env, auth.token, pendingPath);
  const writes = [{ delete: docName(env, mappingPath), currentDocument: { updateTime: mappingDoc.updateTime } }];
  if (familyDoc) writes.push({ delete: docName(env, familyPath), currentDocument: { updateTime: familyDoc.updateTime } });
  if (pendingDoc) writes.push({ delete: docName(env, pendingPath), currentDocument: { updateTime: pendingDoc.updateTime } });
  await firestoreCommit(env, auth.token, writes);
  await sendTelegram(env, chatId, 'Telegram telah dilepas dari aplikasi.');
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Telegram webhook is ready.', { status: 200 });
    const suppliedSecret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!env.TELEGRAM_WEBHOOK_SECRET || suppliedSecret !== env.TELEGRAM_WEBHOOK_SECRET) return new Response('Unauthorized', { status: 401 });
    let update;
    try {
      update = await request.json();
      await processTelegramMessage(env, update);
    } catch (error) {
      console.error('Telegram update failed:', error.name, error.status || '', error.detail || '', error.message || '', error.stack || '');
      const chatId = update?.message?.chat?.id;
      if (chatId && env.TELEGRAM_BOT_TOKEN) {
        try { await sendTelegram(env, chatId, 'Bot menerima pesan, tetapi gagal memprosesnya. Periksa konfigurasi Worker dan Firestore Rules.'); } catch (_) {}
      }
    }
    return new Response('ok', { status: 200 });
  }
};
