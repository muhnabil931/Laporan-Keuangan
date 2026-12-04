/** Cloudflare Worker webhook for a shared household ledger.
 * Configure secrets: TELEGRAM_BOT_TOKEN, WEBHOOK_SECRET, FIREBASE_DATABASE_URL,
 * FIREBASE_ROOM. Configure TELEGRAM_CHAT_ID (optional, recommended).
 * Point Telegram webhook at https://YOUR-WORKER/?secret=WEBHOOK_SECRET
 * Then setWebhook URL with secret_token=WEBHOOK_SECRET.
 */
export default { async fetch(request, env) {
  if (request.method === 'GET') return new Response('Laporan Keuangan bot siap.');
  if (request.method !== 'POST') return new Response('Method not allowed', {status:405});
  const url = new URL(request.url);
  if (url.searchParams.get('secret') !== env.WEBHOOK_SECRET) return new Response('Unauthorized', {status:401});
  try {
    const update = await request.json();
    const msg = update.message;
    if (!msg?.text || (env.TELEGRAM_CHAT_ID && String(msg.chat.id) !== String(env.TELEGRAM_CHAT_ID))) return new Response('ok');
    const text = msg.text.trim();
    const parsed = parseEntry(text);
    if (!parsed) { await reply(env, msg.chat.id, 'Aku belum menangkap nominalnya. Contoh: “12/12/2026 makan siang 45 ribu”, “gaji 8 juta”, atau “12/12/2026 anggaran makanan 300k”.'); return new Response('ok'); }
    const base = env.FIREBASE_DATABASE_URL.replace(/\/$/, '') + '/laporan-keuangan/' + encodeURIComponent(env.FIREBASE_ROOM);
    const get = await fetch(base + '.json');
    if (!get.ok) throw new Error('Firebase read failed');
    const cloud = await get.json() || {};
    const data = cloud.payload || {};
    data.accounts ||= []; data.transactions ||= [];
    if (parsed.kind === 'budget') {
      data.budgets ||= [];
      const existing = data.budgets.find(b => b.month === parsed.date.slice(0,7) && b.category === parsed.category);
      if (existing) existing.amount = parsed.amount;
      else data.budgets.push({id:crypto.randomUUID(),month:parsed.date.slice(0,7),category:parsed.category,amount:parsed.amount});
      const put = await fetch(base+'.json',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({updatedAt:Date.now(),payload:data})});
      if (!put.ok) throw new Error('Firebase write failed');
      await reply(env,msg.chat.id,'Anggaran '+parsed.category+' '+rupiah(parsed.amount)+' tersimpan untuk '+parsed.date.slice(0,7)+'.');
      return new Response('ok');
    }
    const words = parsed.accountHint;
    const acct = data.accounts.find(a => words && a.name.toLowerCase().includes(words)) || data.accounts.find(a => /kas tunai/i.test(a.name)) || data.accounts[0];
    if (!acct) { await reply(env,msg.chat.id,'Tambahkan akun di aplikasi terlebih dahulu.'); return new Response('ok'); }
    let to = null;
    if (parsed.toHint) to = data.accounts.find(a=>a.name.toLowerCase().includes(parsed.toHint));
    if (parsed.type==='Transfer' && !to) { await reply(env,msg.chat.id,'Akun tujuan transfer tidak ditemukan. Tambahkan/pastikan nama akun di aplikasi.'); return new Response('ok'); }
    const tx = {id:crypto.randomUUID(),type:parsed.type,date:parsed.date,amount:parsed.amount,category:parsed.type==='Transfer'?'Transfer':categorize(text,parsed.type),accountId:acct.id,toAccountId:to?.id||'',note:text};
    data.transactions.push(tx);
    const put = await fetch(base+'.json',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({updatedAt:Date.now(),payload:data})});
    if (!put.ok) throw new Error('Firebase write failed');
    await reply(env,msg.chat.id,`Tersimpan: ${parsed.type} ${rupiah(parsed.amount)}${parsed.type==='Transfer'?' ke '+to.name:''} · ${tx.category} · ${acct.name}`);
    return new Response('ok');
  } catch(e) { return new Response('Webhook error: '+e.message,{status:500}); }
} };
function parseEntry(raw) {
  const s=raw.toLowerCase();
  const dateMatch=s.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  let date=new Date().toISOString().slice(0,10);
  let amountText=s;
  if(dateMatch){
    const day=Number(dateMatch[1]),month=Number(dateMatch[2]),year=Number(dateMatch[3]);
    const check=new Date(Date.UTC(year,month-1,day));
    if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)return null;
    date=String(year)+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
    amountText=s.replace(dateMatch[0],' ');
  }
  const amountMatch=amountText.match(/(?:rp\s*)?([\d][\d.,]*)\s*(ribu|rb|k|juta|jt|m)?\b/i);
  if(!amountMatch)return null;
  let n=Number(amountMatch[1].replace(/[.,]/g,''));const unit=(amountMatch[2]||'').toLowerCase();if(['ribu','rb','k'].includes(unit))n*=1000;if(['juta','jt','m'].includes(unit))n*=1000000;if(!n)return null;
  const isBudget=/\banggaran\b/.test(s);
  const category=categorize(s,'Pengeluaran');
  if(isBudget)return {kind:'budget',date,amount:n,category};
  const type=/\b(transfer|pindah(?:kan)?|kirim)\b/.test(s)?'Transfer':/\b(gaji|pemasukan|dapat|terima|penjualan|bonus|masuk)\b/.test(s)?'Pemasukan':'Pengeluaran';
  let accountHint=null,toHint=null;const from=s.match(/\b(?:dari|from)\s+([a-z ]+?)(?=\s+(?:ke|untuk|buat)\b|$)/);const to=s.match(/\b(?:ke|menuju)\s+([a-z ]+?)(?=\s+(?:untuk|catatan)\b|$)/);if(from)accountHint=from[1].trim();if(to)toHint=to[1].trim();
  return {kind:'transaction',type,amount:n,accountHint,toHint,date};
}
function categorize(s,type){if(type==='Pemasukan'){if(/gaji|salary/.test(s))return'Gaji';if(/usaha|jualan|penjualan/.test(s))return'Usaha';if(/bonus/.test(s))return'Bonus';return'Lainnya'}if(/makan|kopi|resto|sarapan|makan siang/.test(s))return'Makanan';if(/bensin|ojek|gojek|grab|parkir|transport/.test(s))return'Transportasi';if(/belanja|beli|market|mall/.test(s))return'Belanja';if(/listrik|air|internet|tagihan|pulsa/.test(s))return'Tagihan';if(/obat|dokter|klinik|kesehatan/.test(s))return'Kesehatan';if(/sekolah|buku|kursus|pendidikan/.test(s))return'Pendidikan';if(/film|hiburan|game/.test(s))return'Hiburan';return'Lainnya'}
function rupiah(n){return 'Rp '+new Intl.NumberFormat('id-ID',{maximumFractionDigits:0}).format(n)}
async function reply(env,chat_id,text){await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id,text})})}



