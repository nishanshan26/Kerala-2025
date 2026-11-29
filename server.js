// Kerala 2050 - game server (no dependencies). Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const ADMIN = process.env.ADMIN_PASSWORD || 'admin123';
const FILE = path.join(__dirname, 'data.json'), PUB = path.join(__dirname, 'public');

const SPECIALS = [
  { id: 's1', type: 'hospital', name: 'Kerala City Hospital', x: 30, z: -30 },
  { id: 's2', type: 'police', name: 'Police Station', x: -30, z: -30 },
  { id: 's3', type: 'food', name: 'Food Shop', x: -30, z: 30 },
  { id: 's4', type: 'restaurant', name: '5 Star Restaurant', x: 30, z: 30 },
  { id: 's5', type: 'garage', name: 'Premium Car Showroom', x: 90, z: 30 },
  { id: 's6', type: 'jobs', name: 'Job Center', x: 90, z: -30 },
];
function genPlots() {
  const sp = new Set(SPECIALS.map(s => s.x + ',' + s.z)); const a = []; let n = 1;
  for (let cx = -210; cx <= 210; cx += 60) for (let cz = -210; cz <= 210; cz += 60) {
    if (sp.has(cx + ',' + cz)) continue;
    a.push({ id: 'p' + n++, x: cx - 14, z: cz }); a.push({ id: 'p' + n++, x: cx + 14, z: cz });
  }
  return a;
}
const defaults = () => ({
  config: { gameName: 'Kerala 2050', tagline: 'Enter the future Kerala', accent: '#f5c98a', hospitalFee: 20, hpTickSeconds: 6, startCash: 100 },
  specials: SPECIALS, plots: genPlots(),
  cars: [
    { id: 'c1', name: 'Old Jeep', price: 0, color: '#d9922e' },
    { id: 'c2', name: 'Premium Sedan', price: 5000, color: '#1c1c22' },
    { id: 'c3', name: 'Sports Car', price: 15000, color: '#c0392b' },
  ],
  jobs: [
    { id: 'j1', name: 'Parcel Delivery', pay: 40, tasks: 6, how: 'Tap WORK repeatedly to deliver all parcels. Pay is given when finished.' },
    { id: 'j2', name: 'Hospital Helper', pay: 70, tasks: 10, how: 'Tap WORK to assist patients. Higher pay, more taps.' },
  ],
  menu: [
    { id: 'm1', place: 'food', name: 'Tea & Parotta', price: 30, heal: 15 },
    { id: 'm2', place: 'food', name: 'Chicken Biryani', price: 120, heal: 35 },
    { id: 'm3', place: 'restaurant', name: 'Kerala Sadya', price: 350, heal: 60 },
    { id: 'm4', place: 'restaurant', name: 'Seafood Platter', price: 600, heal: 80 },
  ],
  users: {}, orders: [],
});
let db; try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = defaults(); }
for (const k of Object.keys(defaults())) if (db[k] === undefined) db[k] = defaults()[k];
let dirty = false; const save = () => { dirty = true; };
setInterval(() => { if (dirty) { dirty = false; fs.writeFile(FILE, JSON.stringify(db), () => {}); } }, 2000);

const players = {}; // live positions
const rid = () => 'x' + crypto.randomBytes(3).toString('hex');
const clean = (s, n = 16) => String(s || '').replace(/[<>"'&]/g, '').trim().slice(0, n);
const pub = u => { const { token, ...r } = u; return r; };
const byToken = t => t && Object.values(db.users).find(u => u.token === t);

function owners() {
  const o = {};
  for (const u of Object.values(db.users)) if (u.instaStatus === 'approved' && u.plot) o[u.plot] = { nick: u.nick, insta: u.insta };
  return o;
}
function world() { return { config: db.config, specials: db.specials, plots: db.plots, cars: db.cars, jobs: db.jobs, menu: db.menu }; }

function body(req) {
  return new Promise(r => { let b = ''; req.on('data', c => { b += c; if (b.length > 3e6) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
}
const send = (res, o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };

http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (!url.startsWith('/api/')) {
    let f = path.normalize(path.join(PUB, url === '/' ? 'index.html' : url));
    if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
    return fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
  }
  const r = url.slice(5), b = req.method === 'POST' ? await body(req) : {};

  // ---------- admin ----------
  if (r.startsWith('admin/')) {
    if (req.headers['x-admin'] !== ADMIN) return send(res, { err: 'Wrong admin password' }, 401);
    const a = r.slice(6);
    if (a === 'all') return send(res, { ...db, users: Object.values(db.users).map(pub), online: Object.keys(players).length });
    if (a === 'config') { Object.assign(db.config, b); save(); return send(res, { ok: 1 }); }
    if (a === 'list' && ['cars', 'jobs', 'menu', 'specials', 'plots'].includes(b.key)) {
      db[b.key] = (b.items || []).map(i => ({ ...i, id: i.id || rid() })); save(); return send(res, { ok: 1 });
    }
    if (a === 'user') {
      const u = db.users[String(b.nick).toLowerCase()]; if (!u) return send(res, { err: 'no user' });
      const p = b.patch || {};
      if (p.cash !== undefined) u.cash = +p.cash || 0;
      if (p.citizen) Object.assign(u.citizen, p.citizen);
      if (b.action === 'approve') {
        u.instaStatus = 'approved';
        if (!u.plot) { const used = new Set(Object.values(db.users).map(x => x.plot)); const f = db.plots.find(pl => !used.has(pl.id)); u.plot = f ? f.id : null; }
      }
      if (b.action === 'reject') { u.instaStatus = 'rejected'; u.plot = null; }
      if (b.action === 'delete') delete db.users[u.nick.toLowerCase()];
      save(); return send(res, { ok: 1 });
    }
    if (a === 'clearorders') { db.orders = []; save(); return send(res, { ok: 1 }); }
    return send(res, { err: 'unknown' }, 404);
  }

  // ---------- public ----------
  if (r === 'world') return send(res, world());
  if (r === 'login') {
    const nick = clean(b.nick); if (nick.length < 2) return send(res, { err: 'Nickname must be 2-16 characters' });
    const key = nick.toLowerCase(); let u = db.users[key];
    if (u && u.token !== b.token) return send(res, { err: 'This nickname is already taken' });
    if (!u) {
      u = db.users[key] = { nick, token: crypto.randomBytes(12).toString('hex'), gender: '', skin: '#e0ac69', shirt: '#3b82f6', cash: db.config.startCash, hp: 100, insta: '', instaStatus: 'none', plot: null, cars: [],
        citizen: { id: 'KL50-' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0'), name: nick, dob: '', about: '', photo: '' } };
      save();
    }
    return send(res, { token: u.token, user: pub(u) });
  }
  const u = byToken(b.token); if (!u) return send(res, { err: 'login' }, 401);
  if (r === 'character') {
    u.gender = b.gender === 'female' ? 'female' : 'male'; u.skin = /^#[0-9a-f]{6}$/i.test(b.skin) ? b.skin : u.skin; u.shirt = /^#[0-9a-f]{6}$/i.test(b.shirt) ? b.shirt : u.shirt; save(); return send(res, { user: pub(u) });
  }
  if (r === 'insta') {
    const i = String(b.insta || '').replace('@', '').toLowerCase().trim();
    if (!/^[a-z0-9._]{1,30}$/.test(i)) return send(res, { err: 'Invalid Instagram username' });
    u.insta = i; u.instaStatus = 'pending'; save(); return send(res, { user: pub(u) });
  }
  if (r === 'me') {
    const c = b.citizen || {};
    if (c.name !== undefined) u.citizen.name = clean(c.name, 30);
    if (c.dob !== undefined) u.citizen.dob = clean(c.dob, 12);
    if (c.about !== undefined) u.citizen.about = clean(c.about, 80);
    if (typeof c.photo === 'string' && c.photo.startsWith('data:image/') && c.photo.length < 400000) u.citizen.photo = c.photo;
    save(); return send(res, { user: pub(u) });
  }
  if (r === 'state') {
    players[u.nick] = { nick: u.nick, x: +b.x || 0, z: +b.z || 0, ry: +b.ry || 0, in: b.in || '', car: b.car || '', g: u.gender, skin: u.skin, shirt: u.shirt, t: Date.now() };
    if (typeof b.hp === 'number') { u.hp = Math.max(0, Math.min(100, b.hp)); save(); }
    const now = Date.now(); for (const k in players) if (now - players[k].t > 6000) delete players[k];
    return send(res, { players: Object.values(players).filter(p => p.nick !== u.nick), owners: owners(), me: pub(u), online: Object.keys(players).length });
  }
  if (r === 'order') {
    let tot = 0, heal = 0; const names = [];
    for (const [id, q] of Object.entries(b.items || {})) { const m = db.menu.find(x => x.id === id); const n = Math.max(0, Math.min(20, +q | 0)); if (m && n) { tot += m.price * n; heal += m.heal * n; names.push(n + 'x ' + m.name); } }
    if (!names.length) return send(res, { err: 'Select something' });
    if (u.cash < tot) return send(res, { err: 'Not enough cash. Do a job to earn!' });
    u.cash -= tot; u.hp = Math.min(100, u.hp + heal);
    db.orders.unshift({ time: new Date().toISOString(), nick: u.nick, place: clean(b.place, 20), items: names.join(', '), total: tot }); db.orders.length = Math.min(db.orders.length, 200);
    save(); return send(res, { user: pub(u) });
  }
  if (r === 'heal') {
    const fee = +db.config.hospitalFee || 0;
    if (u.cash >= fee) u.cash -= fee; else return send(res, { err: 'Not enough cash for treatment (need ' + fee + ')' });
    u.hp = 100; save(); return send(res, { user: pub(u) });
  }
  if (r === 'work') {
    const j = db.jobs.find(x => x.id === b.jobId); if (!j) return send(res, { err: 'no job' });
    u._w = u._w || {}; if (Date.now() - (u._w[j.id] || 0) < (j.tasks * 250)) return send(res, { err: 'Too fast!' });
    u._w[j.id] = Date.now(); u.cash += +j.pay || 0; save(); return send(res, { user: pub(u), paid: j.pay });
  }
  if (r === 'buycar') {
    const c = db.cars.find(x => x.id === b.carId); if (!c) return send(res, { err: 'no car' });
    if (u.cars.includes(c.id) || c.price === 0) return send(res, { user: pub(u) });
    if (u.cash < c.price) return send(res, { err: 'Need ' + (c.price - u.cash) + ' more cash. Do jobs at the Job Center!' });
    u.cash -= c.price; u.cars.push(c.id); save(); return send(res, { user: pub(u) });
  }
  send(res, { err: 'unknown' }, 404);
}).listen(PORT, () => console.log('Game: http://localhost:' + PORT + '   Admin: http://localhost:' + PORT + '/admin.html  (password: ' + ADMIN + ')'));
