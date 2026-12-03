'use strict';

// Cloudflare Worker: Telegram webhook -> Firebase Auth REST -> Firestore REST.
// Simpan token/password/secret sebagai Cloudflare Worker secrets, jangan di file ini.
let authCache = { token: '', uid: '', expiresAt: 0 };

const parseAmount = text => {
  const match = text.match(/(?:rp\s*)?(\d[\d.,]*)(?:\s*(ribu|rb|juta|jt|m|k))?/i);
  if (!match) return null;
  const raw = match[1], suffix = (match[2] || '').toLowerCase();
  const value = suffix && /[.,]\d{1,2}$/.test(raw) ? Number(raw.replace(',', '.')) : Number(raw.replace(/[.,]/g, ''));
  const multiplier = ['ribu', 'rb', 'k'].includes(suffix) ? 1000 : ['juta', 'jt', 'm'].includes(suffix) ? 1000000 : 1;
  const amount = Math.round(value * multiplier);
  return Number.isSafeInteger(amount) && amount > 0 ? { amount, raw: match[0] } : null;
};

const parseTransaction = text => {
  const parsed = parseAmount(text);
  if (!parsed) return null;
  const normalized = text.toLowerCase();
  const income = /\b(pemasukan|pendapatan|gaji|bonus|honor|terima|diterima|masuk|penjualan)\b/.test(normalized);
  const type = income ? 'Pemasukan' : 'Pengeluaran';
  const patterns = income
    ? [['Gaji', /\b(gaji|salary)\b/], ['Usaha', /\b(usaha|jualan|penjualan|bisnis)\b/], ['Bonus', /\b(bonus|thr|komisi)\b/]]
    : [['Makanan', /\b(makan|makanan|kopi|minum|warung|resto|restoran|jajan)\b/], ['Transportasi', /\b(bensin|transport|parkir|tol|ojek|grab|gojek|bus|kereta)\b/], ['Belanja', /\b(belanja|barang|toko)\b/], ['Tagihan', /\b(tagihan|listrik|air|internet|pulsa|wifi)\b/], ['Pendidikan', /\b(sekolah|kuliah|buku|kursus)\b/], ['Kesehatan', /\b(obat|dokter|klinik|rumah sakit|vitamin)\b/], ['Hiburan', /\b(hiburan|nonton|bioskop|game|rekreasi)\b/]];
  const category = patterns.find(([, pattern]) => pattern.test(normalized))?.[0] || 'Lainnya';
  const note = text.replace(parsed.raw, '').replace(/\b(pemasukan|pengeluaran|pendapatan|gaji|bonus|terima|diterima|masuk|penjualan|rp)\b/ig, '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return { type, category, amount: parsed.amount, note };
};

const formatRupiah = amount => `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(amount)}`;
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

async function sendTelegram(env, chatId, text) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  if (!response.ok) console.error('Telegram sendMessage failed:', response.status);
}

function updateWrite(env, path, value, mask, precondition) {
  return {
    update: { name: docName(env, path), fields: encodeFields(value) },
    updateMask: { fieldPaths: mask },
    currentDocument: precondition
  };
}

function createUpdateWrite(env, path, value) {
  return updateWrite(env, path, value, Object.keys(value), { exists: false });
}

async function linkTelegram(env, message, code, updateId, auth) {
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
  if (!memberDoc) return sendTelegram(env, chatId, 'Akun bot belum menjadi anggota keluarga. Tambahkan akun bot melalui kode undangan keluarga terlebih dahulu.');
  if (updateDoc) return;
  const familyChatPath = `families/${link.familyId}/telegram/${chatId}`;
  const mappingPath = `telegramChats/${chatId}`;
  const linkedAt = new Date();
  const familyLink = { chatId, userId: link.requestedBy, username: message.from?.username || '', defaultAccountId: link.defaultAccountId || '', linkedAt };
  const writes = [
    { delete: docName(env, codePath), currentDocument: { updateTime: codeDoc.updateTime } },
    oldChatDoc
      ? updateWrite(env, mappingPath, { familyId: link.familyId, userId: link.requestedBy, defaultAccountId: link.defaultAccountId || '', linkedAt }, ['familyId', 'userId', 'defaultAccountId', 'linkedAt'], { updateTime: oldChatDoc.updateTime })
      : createUpdateWrite(env, mappingPath, { familyId: link.familyId, userId: link.requestedBy, defaultAccountId: link.defaultAccountId || '', linkedAt }),
    familyChatDoc
      ? updateWrite(env, familyChatPath, familyLink, Object.keys(familyLink), { updateTime: familyChatDoc.updateTime })
      : createUpdateWrite(env, familyChatPath, familyLink),
    createUpdateWrite(env, updatePath, { familyId: link.familyId, handledBy: auth.uid, handledAt: linkedAt })
  ];
  await firestoreCommit(env, auth.token, writes);
  await sendTelegram(env, chatId, 'Telegram berhasil ditautkan. Coba kirim: makan siang 45 ribu atau gaji 7,5 juta. Ketik /help untuk bantuan.');
}

async function saveTelegramTransaction(env, message, parsed, updateId, auth) {
  const chatId = String(message.chat.id);
  const mappingPath = `telegramChats/${chatId}`;
  const mappingDoc = await firestoreGet(env, auth.token, mappingPath);
  if (!mappingDoc) return sendTelegram(env, chatId, 'Chat belum ditautkan. Buka Pengaturan → Input transaksi lewat Telegram di aplikasi.');
  const mapping = decodeFields(mappingDoc.fields);
  const statePath = `families/${mapping.familyId}/data/main`;
  const memberPath = `families/${mapping.familyId}/members/${auth.uid}`;
  const updatePath = `telegramUpdates/${updateId}`;

  for (let attempt = 0; attempt < 5; attempt++) {
    const [updateDoc, memberDoc, stateDoc] = await Promise.all([
      firestoreGet(env, auth.token, updatePath),
      firestoreGet(env, auth.token, memberPath),
      firestoreGet(env, auth.token, statePath)
    ]);
    if (updateDoc) return;
    if (!memberDoc || !stateDoc) return sendTelegram(env, chatId, 'Akun bot tidak lagi terhubung dengan keluarga. Hubungkan ulang akun bot.');
    const payload = decodeFields(stateDoc.fields).payload || {};
    const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];
    const account = accounts.find(item => item.id === mapping.defaultAccountId) || accounts[0];
    if (!account) return sendTelegram(env, chatId, 'Belum ada akun Kas & Bank. Tambahkan akun di aplikasi terlebih dahulu.');
    const now = new Date();
    const record = {
      id: `telegram_${updateId}`,
      type: parsed.type,
      date: now.toISOString().slice(0, 10),
      amount: parsed.amount,
      category: parsed.category,
      accountId: account.id,
      toAccountId: '',
      note: parsed.note ? `Telegram: ${parsed.note}` : 'Dicatat lewat Telegram'
    };
    const transactions = Array.isArray(payload.transactions) ? payload.transactions : [];
    const nextPayload = { ...payload, transactions: [...transactions, record] };
    const writes = [
      updateWrite(env, statePath, { payload: nextPayload, updatedAt: now, updatedBy: auth.uid }, ['payload', 'updatedAt', 'updatedBy'], { updateTime: stateDoc.updateTime }),
      createUpdateWrite(env, updatePath, { familyId: mapping.familyId, handledBy: auth.uid, handledAt: now })
    ];
    try {
      await firestoreCommit(env, auth.token, writes);
      await sendTelegram(env, chatId, `✅ Tercatat: ${parsed.type} · ${parsed.category} · ${formatRupiah(parsed.amount)} · ${account.name}${parsed.note ? `\nCatatan: ${parsed.note}` : ''}`);
      return;
    } catch (error) {
      if (error.detail === 'FAILED_PRECONDITION' || error.status === 409) continue;
      throw error;
    }
  }
  await sendTelegram(env, chatId, 'Data sedang berubah di perangkat lain. Kirim pesan ini sekali lagi sebentar lagi.');
}

async function removeTelegramLink(env, chatId, auth) {
  const mappingPath = `telegramChats/${chatId}`;
  const mappingDoc = await firestoreGet(env, auth.token, mappingPath);
  if (!mappingDoc) return;
  const mapping = decodeFields(mappingDoc.fields);
  const familyPath = `families/${mapping.familyId}/telegram/${chatId}`;
  const familyDoc = await firestoreGet(env, auth.token, familyPath);
  const writes = [{ delete: docName(env, mappingPath), currentDocument: { updateTime: mappingDoc.updateTime } }];
  if (familyDoc) writes.push({ delete: docName(env, familyPath), currentDocument: { updateTime: familyDoc.updateTime } });
  await firestoreCommit(env, auth.token, writes);
}

async function handleTelegramUpdate(env, update) {
  const message = update.message;
  if (!message?.text || !message.chat?.id) return;
  const chatId = String(message.chat.id);
  if (message.chat.type !== 'private') return sendTelegram(env, chatId, 'Demi privasi, gunakan bot melalui chat pribadi.');
  const text = message.text.trim();
  const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const argument = text.split(/\s+/).slice(1).join(' ').trim();
  if (command === '/help' || (command === '/start' && !argument)) {
    return sendTelegram(env, chatId, 'Input transaksi keluarga:\n• makan siang 45 ribu\n• bensin 100.000\n• gaji 7,5 juta\n\nKata gaji/bonus/usaha/pemasukan dicatat sebagai pemasukan. Pesan lain sebagai pengeluaran. Hanya chat pribadi yang diterima.');
  }
  const auth = await firebaseToken(env);
  if ((command === '/link' || command === '/start') && argument) {
    if (!/^[a-f0-9]{48}$/i.test(argument)) return sendTelegram(env, chatId, 'Kode tautan tidak valid. Buat kode baru dari Pengaturan.');
    return linkTelegram(env, message, argument, update.update_id, auth);
  }
  if (command === '/unlink') {
    await removeTelegramLink(env, chatId, auth);
    return sendTelegram(env, chatId, 'Telegram telah dilepas dari aplikasi.');
  }
  const parsed = parseTransaction(text);
  if (!parsed) return sendTelegram(env, chatId, 'Nominal belum terbaca. Contoh: makan siang 45 ribu, bensin 100.000, atau gaji 7,5 juta.');
  return saveTelegramTransaction(env, message, parsed, update.update_id, auth);
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Telegram webhook is ready.', { status: 200 });
    const suppliedSecret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!env.TELEGRAM_WEBHOOK_SECRET || suppliedSecret !== env.TELEGRAM_WEBHOOK_SECRET) return new Response('Unauthorized', { status: 401 });
    let update;
    try {
      update = await request.json();
      await handleTelegramUpdate(env, update);
    } catch (error) {
      console.error('Telegram update failed:', error.name, error.status || '', error.detail || '', error.message || '');
      const chatId = update?.message?.chat?.id;
      if (chatId && env.TELEGRAM_BOT_TOKEN) {
        try { await sendTelegram(env, chatId, 'Bot menerima pesan, tetapi gagal membaca data keluarga. Periksa akun bot dan Firestore Rules pada Worker.'); } catch (_) {}
      }
    }
    return new Response('ok', { status: 200 });
  }
};
