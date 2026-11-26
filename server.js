// WA Blaster: server tanpa dependensi (butuh Node 18+). Jalankan: node server.js
const http = require('http'), fs = require('fs'), path = require('path');
try { fs.readFileSync('.env', 'utf8').split('\n').forEach(l => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }); } catch {}
const { WA_TOKEN, WA_PHONE_ID, VERIFY_TOKEN = 'verify-me', PORT = 3000, APP_PASSWORD = '', DEMO_MODE = '', ANTHROPIC_API_KEY = '', AI_MODEL = 'claude-sonnet-5-5', GOOGLE_PLACES_KEY = '' } = process.env;
const AI_OK = !!(DEMO_MODE || ANTHROPIC_API_KEY);

let db = { optout: [], campaigns: {}, contacts: [], messages: [], settings: { autoReply: false, prompt: 'Anda adalah asisten layanan pelanggan bisnis kami. Jawab ramah dan singkat. Isi di sini profil bisnis, produk, harga, dan jam operasional.' } };
try { db = Object.assign(db, JSON.parse(fs.readFileSync('data.json'))); } catch {}
const save = () => fs.writeFileSync('data.json', JSON.stringify(db));
const norm = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '62' + d.slice(1); return d; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GRAPH = () => `https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`;
function logMsg(phone, dir, text, by, status = '', id = '') { db.messages.push({ at: Date.now(), phone, dir, text, by, status, id }); if (db.messages.length > 2000) db.messages.shift(); save(); }
function upsert(d) {
  const p = norm(d.phone); let c = db.contacts.find(x => (d.id && x.id === d.id) || (p && x.phone === p));
  if (!c) { if (!p) return null; c = { id: Math.random().toString(36).slice(2, 10), phone: p, name: '', company: '', status: 'lead', optin: false, source: 'manual', handoff: false, at: Date.now() }; db.contacts.push(c); }
  const name = d.name || d.nama; if (name) c.name = name;
  for (const k of ['company', 'status', 'source', 'website', 'address', 'optin', 'handoff']) if (d[k] !== undefined && d[k] !== '') c[k] = d[k];
  return c;
}
const merge = a => { const o = []; for (const m of a) { if (o.length && o.at(-1).role === m.role) o.at(-1).content += '\n' + m.content; else o.push({ role: m.role, content: m.content }); } while (o.length && o[0].role !== 'user') o.shift(); return o; };
const sysPrompt = () => db.settings.prompt + '\n\nAturan: jawab dalam bahasa yang dipakai pelanggan, maksimal 3 kalimat. Jangan mengarang harga atau fakta yang tidak ada di atas; bila tidak tahu, tawarkan untuk menyambungkan ke tim kami.';
async function ai(system, messages) {
  if (DEMO_MODE) return '[Demo AI] Terima kasih, pesan Anda sudah kami terima: "' + (messages.at(-1)?.content || '').slice(0, 60) + '"';
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: AI_MODEL, max_tokens: 500, system, messages }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
  return j.content.map(c => c.text || '').join('');
}
async function sendText(to, text) {
  if (DEMO_MODE) return 'demo-' + Math.random().toString(36).slice(2);
  const r = await fetch(GRAPH(), { method: 'POST', headers: { Authorization: 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status); return j.messages[0].id;
}
async function incoming(m, name) {
  const text = m.text?.body || ''; if (!text) return;
  if (/^\s*(stop|berhenti|unsub)\s*$/i.test(text)) { if (!db.optout.includes(m.from)) db.optout.push(m.from); return save(); }
  const c = upsert({ phone: m.from, name, optin: true }); logMsg(m.from, 'in', text, 'customer');
  if (!db.settings.autoReply || c.handoff || !AI_OK) return;
  try {
    let reply;
    if (/\b(manusia|admin|cs|agen|operator)\b/i.test(text)) { c.handoff = true; reply = 'Baik, kami teruskan ke tim kami. Mohon tunggu ya.'; }
    else reply = await ai(sysPrompt(), merge(db.messages.filter(x => x.phone === m.from).slice(-12).map(x => ({ role: x.dir === 'in' ? 'user' : 'assistant', content: x.text }))));
    logMsg(m.from, 'out', reply, 'ai', 'terkirim', await sendText(m.from, reply));
  } catch (e) { logMsg(m.from, 'out', '[AI gagal] ' + e.message, 'ai', 'gagal'); }
}
async function leads(q) {
  if (DEMO_MODE) return [1, 2, 3].map(i => ({ name: 'PT Contoh Usaha ' + i, address: 'Jakarta (data contoh)', phone: '+62 812 0000 00' + i + '1', website: '' }));
  if (!GOOGLE_PLACES_KEY) throw new Error('GOOGLE_PLACES_KEY belum diisi di .env');
  const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.internationalPhoneNumber,places.websiteUri' }, body: JSON.stringify({ textQuery: q, languageCode: 'id', regionCode: 'ID', pageSize: 20 }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
  return (j.places || []).map(p => ({ name: p.displayName?.text, address: p.formattedAddress, phone: p.internationalPhoneNumber || '', website: p.websiteUri || '' }));
}

async function sendOne(row, camp) {
  if (DEMO_MODE) { await sleep(300); if (row.phone.endsWith('0')) throw new Error('Demo: simulasi gagal'); return 'demo-' + Math.random().toString(36).slice(2); }
  const params = camp.params.map(k => ({ type: 'text', text: String(row.data[k] ?? '') }));
  const payload = {
    messaging_product: 'whatsapp', to: row.phone, type: 'template',
    template: { name: camp.template, language: { code: camp.lang }, components: params.length ? [{ type: 'body', parameters: params }] : [] }
  };
  const r = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
  return j.messages[0].id;
}

async function run(camp) {
  for (const row of camp.rows) {
    if (camp.stopped) break;
    if (row.status !== 'antre') continue;
    if (db.optout.includes(row.phone)) { row.status = 'dilewati'; row.error = 'opt-out'; continue; }
    try { row.msgId = await sendOne(row, camp); row.status = 'terkirim'; logMsg(row.phone, 'out', '[Template ' + camp.template + '] ' + camp.params.map(k => row.data[k]).join(', '), 'blast', 'terkirim', row.msgId); }
    catch (e) { row.status = 'gagal'; row.error = e.message; logMsg(row.phone, 'out', '[Template ' + camp.template + ']', 'blast', 'gagal'); }
    save(); await sleep(camp.delay * 1000);
  }
  camp.done = true; save();
}

const send = (res, code, obj, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(obj) : obj); };
const readBody = req => new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');

  // Webhook Meta (tanpa password): verifikasi + status pesan + balasan STOP
  if (url.pathname === '/webhook') {
    if (req.method === 'GET') {
      return url.searchParams.get('hub.verify_token') === VERIFY_TOKEN ? send(res, 200, url.searchParams.get('hub.challenge'), 'text/plain') : send(res, 403, {});
    }
    const b = await readBody(req);
    for (const e of b.entry || []) for (const ch of e.changes || []) {
      const v = ch.value || {};
      for (const s of v.statuses || []) { const lm = db.messages.find(x => x.id === s.id); if (lm && ['delivered', 'read', 'failed'].includes(s.status)) lm.status = { delivered: 'sampai', read: 'dibaca', failed: 'gagal' }[s.status]; }
      for (const s of v.statuses || []) for (const c of Object.values(db.campaigns)) {
        const row = c.rows.find(x => x.msgId === s.id);
        if (row && ['delivered', 'read', 'failed'].includes(s.status)) row.status = { delivered: 'sampai', read: 'dibaca', failed: 'gagal' }[s.status];
      }
      for (const m of v.messages || []) incoming(m, v.contacts?.[0]?.profile?.name).catch(() => {});
    }
    save(); return send(res, 200, {});
  }

  if (APP_PASSWORD) {
    const [, pw] = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().split(/:(.*)/s);
    if (pw !== APP_PASSWORD) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="WA Blaster"' }); return res.end(); }
  }

  if (url.pathname === '/') return send(res, 200, fs.readFileSync(path.join(__dirname, 'public/index.html')), 'text/html; charset=utf-8');
  if (url.pathname === '/api/config') return send(res, 200, { ready: !!(DEMO_MODE || (WA_TOKEN && WA_PHONE_ID)), demo: !!DEMO_MODE, ai: AI_OK, leads: !!(DEMO_MODE || GOOGLE_PLACES_KEY) });

  if (url.pathname === '/api/optout') {
    if (req.method === 'POST') { const { phones = [] } = await readBody(req); phones.map(norm).filter(Boolean).forEach(p => { if (!db.optout.includes(p)) db.optout.push(p); }); save(); }
    if (req.method === 'DELETE') { db.optout = db.optout.filter(p => p !== url.searchParams.get('phone')); save(); }
    return send(res, 200, db.optout);
  }

  if (url.pathname === '/api/campaign' && req.method === 'POST') {
    if (!DEMO_MODE && (!WA_TOKEN || !WA_PHONE_ID)) return send(res, 400, { error: 'WA_TOKEN / WA_PHONE_ID belum diisi di .env' });
    const b = await readBody(req);
    if (!b.template || !Array.isArray(b.contacts) || !b.contacts.length) return send(res, 400, { error: 'Template dan kontak wajib diisi' });
    const seen = new Set(), rows = [];
    for (const c of b.contacts) {
      const phone = norm(c.phone);
      if (phone.length < 9 || seen.has(phone)) continue;
      seen.add(phone); rows.push({ phone, data: c, status: 'antre' });
    }
    const id = Date.now().toString(36);
    const camp = db.campaigns[id] = { id, template: b.template, lang: b.lang || 'id', params: b.params || [], delay: Math.max(1, +b.delay || 5), at: Date.now(), rows, done: false, stopped: false };
    run(camp); return send(res, 200, { id });
  }

  const m = url.pathname.match(/^\/api\/campaign\/(\w+)(\/stop)?$/);
  if (m && db.campaigns[m[1]]) {
    const c = db.campaigns[m[1]];
    if (m[2]) { c.stopped = true; save(); }
    return send(res, 200, { id: c.id, done: c.done, stopped: c.stopped, rows: c.rows.map(r => ({ phone: r.phone, status: r.status, error: r.error })) });
  }
  if (url.pathname === '/api/crm') {
    if (req.method === 'POST') { const c = upsert(await readBody(req)); if (!c) return send(res, 400, { error: 'Nomor tidak valid' }); save(); return send(res, 200, c); }
    if (req.method === 'DELETE') { db.contacts = db.contacts.filter(c => c.id !== url.searchParams.get('id')); save(); }
    return send(res, 200, db.contacts);
  }
  if (url.pathname === '/api/crm/import') {
    const { contacts = [], optin, source, status } = await readBody(req);
    contacts.forEach(c => upsert({ ...c, optin: optin || undefined, source, status })); save(); return send(res, 200, { total: db.contacts.length });
  }
  if (url.pathname === '/api/history') {
    const cs = Object.values(db.campaigns).sort((a, b) => b.at - a.at).map(c => { const n = f => c.rows.filter(r => f.includes(r.status)).length; return { id: c.id, at: c.at, template: c.template, total: c.rows.length, berhasil: n(['terkirim', 'sampai', 'dibaca']), gagal: n(['gagal']), antre: n(['antre']) }; });
    return send(res, 200, { campaigns: cs, messages: db.messages.slice(-200).reverse() });
  }
  if (url.pathname === '/api/leads') { try { return send(res, 200, await leads(url.searchParams.get('q') || '')); } catch (e) { return send(res, 400, { error: e.message }); } }
  if (url.pathname === '/api/settings') {
    if (req.method === 'POST') { const b = await readBody(req); db.settings = { autoReply: !!b.autoReply, prompt: String(b.prompt || '').slice(0, 6000) }; save(); }
    return send(res, 200, db.settings);
  }
  if (url.pathname === '/api/ai/chat') {
    if (!AI_OK) return send(res, 400, { error: 'ANTHROPIC_API_KEY belum diisi di .env' });
    try { const b = await readBody(req); return send(res, 200, { reply: await ai(sysPrompt(), merge(b.messages || [])) }); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (url.pathname === '/api/simulate' && DEMO_MODE) { const b = await readBody(req); await incoming({ from: norm(b.phone) || '6281200000000', text: { body: b.text || '' } }, 'Pelanggan Demo'); return send(res, 200, {}); }
  send(res, 404, { error: 'Tidak ditemukan' });
}).listen(PORT, () => console.log('WA Blaster berjalan di http://localhost:' + PORT));
