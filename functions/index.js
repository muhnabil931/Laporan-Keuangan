'use strict';

const crypto = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { defineSecret } = require('firebase-functions/params');
const { onRequest } = require('firebase-functions/v2/https');

initializeApp();
const db = getFirestore();
const botToken = defineSecret('TELEGRAM_BOT_TOKEN');
const webhookSecret = defineSecret('TELEGRAM_WEBHOOK_SECRET');
const CATEGORIES = {
  Pemasukan: ['Gaji', 'Usaha', 'Bonus', 'Lainnya'],
  Pengeluaran: ['Makanan', 'Transportasi', 'Belanja', 'Tagihan', 'Pendidikan', 'Kesehatan', 'Hiburan', 'Lainnya']
};

function parseAmount(text) {
  const match = text.match(/(?:rp\s*)?(\d[\d.,]*)(?:\s*(ribu|rb|juta|jt|m|k))?/i);
  if (!match) return null;
  const raw = match[1];
  const suffix = (match[2] || '').toLowerCase();
  let value;
  if (suffix && /[.,]\d{1,2}$/.test(raw)) value = Number(raw.replace(',', '.'));
  else value = Number(raw.replace(/[.,]/g, ''));
  if (!Number.isFinite(value) || value <= 0) return null;
  const multiplier = ['ribu', 'rb', 'k'].includes(suffix) ? 1000 : ['juta', 'jt', 'm'].includes(suffix) ? 1000000 : 1;
  const amount = Math.round(value * multiplier);
  return Number.isSafeInteger(amount) && amount > 0 ? { amount, raw: match[0] } : null;
}

function parseTransaction(text) {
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
}

function formatRupiah(amount) {
  return `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(amount)}`;
}

async function sendTelegram(chatId, text) {
  const response = await fetch(`https://api.telegram.org/bot${botToken.value()}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  if (!response.ok) console.error('Telegram sendMessage failed:', response.status);
}

async function handleLink(message, code, updateId) {
  const chatId = String(message.chat.id);
  const codeRef = db.collection('telegramLinkCodes').doc(code);
  const updateRef = db.collection('telegramUpdates').doc(String(updateId));
  let result = 'Kode tidak ditemukan atau sudah kedaluwarsa. Buat kode baru dari Pengaturan.';
  await db.runTransaction(async transaction => {
    const [codeSnap, updateSnap] = await Promise.all([transaction.get(codeRef), transaction.get(updateRef)]);
    if (updateSnap.exists) return;
    if (!codeSnap.exists) {
      transaction.create(updateRef, { handledAt: FieldValue.serverTimestamp() });
      return;
    }
    const link = codeSnap.data();
    if (!(link.expiresAt instanceof Timestamp) || link.expiresAt.toMillis() <= Date.now()) {
      transaction.delete(codeRef);
      transaction.create(updateRef, { handledAt: FieldValue.serverTimestamp() });
      return;
    }
    const memberRef = db.doc(`families/${link.familyId}/members/${link.requestedBy}`);
    const memberSnap = await transaction.get(memberRef);
    if (!memberSnap.exists) {
      transaction.delete(codeRef);
      transaction.create(updateRef, { handledAt: FieldValue.serverTimestamp() });
      return;
    }
    transaction.set(db.doc(`families/${link.familyId}/telegram/${chatId}`), {
      chatId,
      userId: link.requestedBy,
      username: message.from?.username || '',
      defaultAccountId: link.defaultAccountId || '',
      linkedAt: FieldValue.serverTimestamp()
    });
    transaction.set(db.doc(`telegramChats/${chatId}`), {
      familyId: link.familyId,
      userId: link.requestedBy,
      defaultAccountId: link.defaultAccountId || '',
      linkedAt: FieldValue.serverTimestamp()
    });
    transaction.delete(codeRef);
    transaction.create(updateRef, { handledAt: FieldValue.serverTimestamp() });
    result = 'Telegram berhasil ditautkan. Kirim contoh: makan siang 45 ribu atau gaji 7,5 juta. Perintah /help menampilkan bantuan.';
  });
  await sendTelegram(chatId, result);
}

async function saveTelegramTransaction(message, parsed, updateId) {
  const chatId = String(message.chat.id);
  const chatRef = db.doc(`telegramChats/${chatId}`);
  const chatSnap = await chatRef.get();
  if (!chatSnap.exists) {
    await sendTelegram(chatId, 'Chat ini belum ditautkan. Hubungkan dari aplikasi: Pengaturan → Input transaksi lewat Telegram.');
    return;
  }
  const link = chatSnap.data();
  const familyId = link.familyId;
  const stateRef = db.doc(`families/${familyId}/data/main`);
  const memberRef = db.doc(`families/${familyId}/members/${link.userId}`);
  const updateRef = db.collection('telegramUpdates').doc(String(updateId));
  let responseText = '';
  await db.runTransaction(async transaction => {
    const [updateSnap, linkSnap, stateSnap, memberSnap] = await Promise.all([transaction.get(updateRef), transaction.get(chatRef), transaction.get(stateRef), transaction.get(memberRef)]);
    if (updateSnap.exists) return;
    if (!linkSnap.exists || !stateSnap.exists || !memberSnap.exists) {
      transaction.create(updateRef, { handledAt: FieldValue.serverTimestamp() });
      responseText = 'Koneksi keluarga tidak ditemukan. Tautkan Telegram kembali dari aplikasi.';
      return;
    }
    const latestLink = linkSnap.data();
    const payload = stateSnap.data().payload || {};
    const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];
    const account = accounts.find(item => item.id === latestLink.defaultAccountId) || accounts[0];
    if (!account) {
      transaction.create(updateRef, { handledAt: FieldValue.serverTimestamp() });
      responseText = 'Belum ada akun Kas & Bank. Tambahkan akun di aplikasi terlebih dahulu.';
      return;
    }
    const transactionId = `telegram_${updateId}`;
    const record = {
      id: transactionId,
      type: parsed.type,
      date: new Date().toISOString().slice(0, 10),
      amount: parsed.amount,
      category: parsed.category,
      accountId: account.id,
      toAccountId: '',
      note: parsed.note ? `Telegram: ${parsed.note}` : 'Dicatat lewat Telegram'
    };
    const transactions = Array.isArray(payload.transactions) ? payload.transactions : [];
    transaction.update(stateRef, {
      'payload.transactions': [...transactions, record],
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: 'telegram'
    });
    transaction.create(updateRef, { handledAt: FieldValue.serverTimestamp() });
    responseText = `✅ Tercatat: ${parsed.type} · ${parsed.category} · ${formatRupiah(parsed.amount)} · ${account.name}${parsed.note ? `\nCatatan: ${parsed.note}` : ''}`;
  });
  if (responseText) await sendTelegram(chatId, responseText);
}

async function processUpdate(update) {
  const message = update.message;
  if (!message?.text || !message.chat?.id) return;
  const chatId = String(message.chat.id);
  if (message.chat.type !== 'private') {
    await sendTelegram(chatId, 'Demi privasi, bot hanya menerima pesan di chat pribadi.');
    return;
  }
  const text = message.text.trim();
  const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const argument = text.split(/\s+/).slice(1).join(' ').trim();
  if ((command === '/link' || command === '/start') && argument) {
    if (!/^[a-f0-9]{48}$/i.test(argument)) {
      await sendTelegram(chatId, 'Kode tautan tidak valid. Buat kode baru dari Pengaturan di aplikasi.');
      return;
    }
    await handleLink(message, argument, update.update_id);
    return;
  }
  if (command === '/start' || command === '/help') {
    await sendTelegram(chatId, 'Input transaksi keluarga:\n• makan siang 45 ribu\n• bensin 100.000\n• gaji 7,5 juta\n\nPemasukan dikenali dari kata gaji, bonus, usaha, atau pemasukan. Pesan lain dicatat sebagai pengeluaran. Hanya chat pribadi yang diterima.');
    return;
  }
  if (command === '/unlink') {
    const chatRef = db.doc(`telegramChats/${chatId}`), chatSnap = await chatRef.get();
    if (chatSnap.exists) {
      const link = chatSnap.data();
      await Promise.all([chatRef.delete(), db.doc(`families/${link.familyId}/telegram/${chatId}`).delete()]);
    }
    await sendTelegram(chatId, 'Telegram telah dilepas dari aplikasi.');
    return;
  }
  const parsed = parseTransaction(text);
  if (!parsed) {
    await sendTelegram(chatId, 'Nominal belum terbaca. Contoh: makan siang 45 ribu, bensin 100.000, atau gaji 7,5 juta.');
    return;
  }
  await saveTelegramTransaction(message, parsed, update.update_id);
}

exports.telegramWebhook = onRequest({
  region: 'asia-southeast2',
  secrets: [botToken, webhookSecret],
  timeoutSeconds: 30,
  maxInstances: 3
}, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  const expected = Buffer.from(webhookSecret.value());
  const received = Buffer.from(req.get('X-Telegram-Bot-Api-Secret-Token') || '');
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    return res.status(401).send('Unauthorized');
  }
  try {
    await processUpdate(req.body || {});
  } catch (error) {
    console.error('Telegram webhook processing failed:', error);
  }
  return res.status(200).send('ok');
});
