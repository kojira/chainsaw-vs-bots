'use strict';
(() => {
const $ = id => document.getElementById(id);
const cv = $('game'); let c = cv.getContext('2d');
const W = 1700, H = 1700, TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 保存不可でも遊べる */ } }
};
let relayMode = false, best = 0, muted = store.get('chainsaw-mute') === '1';
let vw, vh, scale, dpr;
function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2); vw = innerWidth; vh = innerHeight;
  cv.width = vw * dpr; cv.height = vh * dpr;
  scale = clamp(Math.min(vw, vh) / 620, .62, 1.5);
}
addEventListener('resize', resize); resize();

// 床の汚れは別キャンバスに描き溜める
const floor = document.createElement('canvas'); floor.width = W / 2; floor.height = H / 2;
const f = floor.getContext('2d');
function resetFloor() {
  f.setTransform(.5, 0, 0, .5, 0, 0);
  f.fillStyle = '#59636b'; f.fillRect(0, 0, W, H);
  for (let i = 0; i < 1500; i++) { f.fillStyle = Math.random() < .5 ? '#626d75' : '#515a62'; f.fillRect(rnd(0, W), rnd(0, H), rnd(2, 7), rnd(2, 5)); }
  f.strokeStyle = '#d9d3b8'; f.lineWidth = 7;
  for (let y = 180; y < H - 100; y += 520) for (let x = 130; x < W - 100; x += 180) { f.beginPath(); f.moveTo(x, y); f.lineTo(x, y + 270); f.stroke(); }
  f.strokeStyle = '#ffc93c'; f.lineWidth = 14; f.strokeRect(12, 12, W - 24, H - 24);
}
function stain(x, y, bot, big) {
  f.fillStyle = bot ? 'rgba(25,29,38,.5)' : 'rgba(92,150,48,.5)';
  for (let i = 0; i < (big ? 18 : 6); i++) { f.beginPath(); f.arc(x + rnd(-1, 1) * (big ? 80 : 24), y + rnd(-1, 1) * (big ? 80 : 24), rnd(3, big ? 26 : 12), 0, TAU); f.fill(); }
}

// 音
let ac, master, sawOsc, sawGain;
function audio() {
  if (ac) { ac.resume(); return; }
  const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
  ac = new A(); master = ac.createGain(); master.gain.value = muted ? 0 : .5; master.connect(ac.destination);
  sawOsc = ac.createOscillator(); sawOsc.type = 'sawtooth'; sawOsc.frequency.value = 55;
  const lp = ac.createBiquadFilter(); lp.frequency.value = 900;
  sawGain = ac.createGain(); sawGain.gain.value = 0;
  sawOsc.connect(lp).connect(sawGain).connect(master); sawOsc.start();
}
function beep(freq, to, t, type = 'square', vol = .12) {
  if (!ac || muted) return;
  const o = ac.createOscillator(), g = ac.createGain(), n = ac.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, n); o.frequency.exponentialRampToValueAtTime(to, n + t);
  g.gain.setValueAtTime(vol, n); g.gain.exponentialRampToValueAtTime(.001, n + t);
  o.connect(g).connect(master); o.start(); o.stop(n + t);
}
function setMute(v) { muted = v; store.set('chainsaw-mute', v ? '1' : '0'); if (master) master.gain.value = v ? 0 : .5; $('muteBtn').textContent = '音: ' + (v ? 'オフ' : 'オン'); }
setMute(muted);

const TYPES = {
  zombie:  { hp: 30, sp: 62, r: 19, dmg: 9, pt: 10 },
  runner:  { hp: 18, sp: 135, r: 15, dmg: 7, pt: 15 },
  brute:   { hp: 150, sp: 46, r: 32, dmg: 18, pt: 50 },
  bot:     { hp: 26, sp: 84, r: 17, dmg: 8, pt: 12, bot: 1 },
  spammer: { hp: 42, sp: 58, r: 20, dmg: 8, pt: 30, bot: 1, shoot: 2.4 },
  bossBot: { hp: 1100, sp: 42, r: 62, dmg: 24, pt: 600, bot: 1, shoot: 1.7, boss: 1 },
  bossZombie: { hp: 1300, sp: 68, r: 60, dmg: 26, pt: 600, boss: 1 }
};
const SPAM = ['当選!', '副業', 'GM', '無料', '投資', '稼げる'];
const UPS = [
  ['ロングバー', '刃が長くなる', p => p.len += 20],
  ['ハイオク燃料', '切れ味が30%上がる', p => p.power *= 1.3],
  ['ワイドチェーン', '切れる幅が広がる', p => p.arc += .16],
  ['安全靴', '移動が12%速くなる', p => p.sp *= 1.12],
  ['防護エプロン', '最大体力+30、体力を30回復', p => { p.max += 30; p.hp = Math.min(p.max, p.hp + 30); }],
  ['混合油', '大回転が40%たまりやすくなる', p => p.gain *= 1.4],
  ['救急箱', '体力を全回復する', p => p.hp = p.max],
  ['磁石', 'ハートを遠くから引き寄せる', p => p.magnet += 130]
];

// リレーモード: r.kojira.io の kind 1 を受け取り、文字をゾンビに変える
const RELAY = 'wss://r.kojira.io', bestKey = () => relayMode ? 'chainsaw-best-relay' : 'chainsaw-best';
const feed = { ws: null, on: false, ok: false, eose: false, fresh: [], old: [], used: [], seen: new Set(), retry: 0, timer: 0 };
function cleanPost(ev) {
  if (!ev || ev.kind !== 1 || typeof ev.content !== 'string' || !Array.isArray(ev.tags)) return '';
  if (ev.tags.some(t => t[0] === 'content-warning')) return '';
  return ev.content.slice(0, 2000).replace(/https?:\/\/\S+/g, ' ').replace(/(nostr:)?(npub|nprofile|note|nevent|naddr)1[a-z0-9]+/g, ' ')
    .replace(/:[a-zA-Z0-9_-]+:/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
}
function feedOpen() {
  feed.on = true; if (feed.ws) return;
  clearTimeout(feed.timer);
  let ws; try { ws = new WebSocket(RELAY); } catch { return; }
  feed.ws = ws; feed.eose = false;
  ws.onopen = () => { feed.ok = true; feed.retry = 0; ws.send(JSON.stringify(['REQ', 'zombies', { kinds: [1], limit: 150 }])); };
  ws.onmessage = m => {
    let d; try { d = JSON.parse(m.data); } catch { return; }
    if (!Array.isArray(d)) return;
    if (d[0] === 'EOSE') { feed.eose = true; return; }
    if (d[0] === 'CLOSED') { ws.close(); return; }
    if (d[0] !== 'EVENT' || !d[2] || feed.seen.has(d[2].id)) return;
    if (feed.seen.size > 5000) feed.seen.clear();
    feed.seen.add(d[2].id);
    const s = cleanPost(d[2]); if (!s) return;
    if (feed.eose) { feed.fresh.push({ s, live: true }); if (feed.fresh.length > 40) feed.fresh.shift(); }
    else feed.old.push({ s, live: false });
  };
  ws.onclose = () => { if (feed.ws !== ws) return; feed.ws = null; feed.ok = false; if (feed.on) feed.timer = setTimeout(feedOpen, Math.min(20000, 1000 * 2 ** feed.retry++)); };
}
function feedClose() { feed.on = false; clearTimeout(feed.timer); const ws = feed.ws; feed.ws = null; feed.ok = false; if (ws) ws.close(); }
function takePost() {
  if (!feed.fresh.length && !feed.old.length && feed.used.length) feed.old = feed.used.splice(0).sort(() => Math.random() - .5);
  const p = feed.fresh.shift() || feed.old.shift(); if (!p) return null;
  feed.used.push({ s: p.s, live: false }); if (feed.used.length > 200) feed.used.shift();
  return p;
}
const split = s => typeof Intl !== 'undefined' && Intl.Segmenter ? Array.from(new Intl.Segmenter('ja').segment(s), x => x.segment) : Array.from(s);
const POST_FONT = '800 21px "Hiragino Sans","Noto Sans JP",sans-serif', MORPH_T = 2.6;
const lab = document.createElement('canvas'), lc = lab.getContext('2d', { willReadFrequently: true });
function sample(n) {
  const w = lab.width, h = lab.height, d = lc.getImageData(0, 0, w, h).data, hit = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (d[(y * w + x) * 4 + 3] > 150) hit.push(y * w + x);
  const out = []; if (!hit.length) return out;
  for (let i = 0; i < n; i++) { const k = hit[Math.floor(Math.random() * hit.length)]; out.push({ x: k % w - w / 2, y: Math.floor(k / w) - h / 2, c: [d[k * 4], d[k * 4 + 1], d[k * 4 + 2]] }); }
  return out;
}
const bodies = {};
function bodyPoints(type) {
  if (bodies[type]) return bodies[type];
  const T = TYPES[type]; lab.width = lab.height = Math.ceil(T.r * 4); lc.translate(lab.width / 2, lab.height / 2);
  const keep = c; c = lc; drawEnemy({ type, ...T, x: 0, y: 0, a: 0, w: 0, hit: 0, hp: 1, mhp: 1 }); c = keep;
  return bodies[type] = sample(240);
}
function spawnPost(post) {
  const chars = split(post.s), type = chars.length <= 8 ? 'runner' : chars.length >= 80 ? 'brute' : 'zombie';
  const body = bodyPoints(type), maxW = Math.min(280, vw / scale * .6);
  lc.font = POST_FONT; const lines = ['']; let cut = false;
  for (const ch of chars) {
    const i = lines.length - 1;
    if (lines[i] && lc.measureText(lines[i] + ch).width > maxW) { if (lines.length === 3) { cut = true; break; } lines.push(ch.trim()); } else lines[i] += ch;
  }
  if (cut) lines[2] = split(lines[2]).slice(0, -1).join('') + '…';
  lab.width = maxW + 40; lab.height = lines.length * 27 + 10; lc.font = POST_FONT; lc.textAlign = 'center'; lc.textBaseline = 'middle'; lc.fillStyle = '#fff';
  lines.forEach((s, i) => lc.fillText(s, lab.width / 2, 5 + 27 * (i + .5)));
  const from = sample(240).sort((a, b) => a.x - b.x), flip = 1, to = body.slice().sort((a, b) => a.x - b.x);
  // 画面内の、プレイヤーと他の文字から離れた場所に出す
  const cam = camera(), w = vw / scale, h = vh / scale; let bx = 0, by = 0, bs = -1e9;
  for (let i = 0; i < 24; i++) {
    const x = clamp(cam.x + rnd(maxW / 2 + 10, w - maxW / 2 - 10), 60, W - 60), y = clamp(cam.y + rnd(110, h - 150 / scale), 60, H - 60);
    let s = Math.min(260, Math.hypot(x - S.p.x, y - S.p.y)) * 2;
    for (const e of S.en) if (e.morph < 1) s = Math.min(s, Math.max(Math.abs(e.x - x) / 2.6, Math.abs(e.y - y)) * 3);
    if (s > bs) { bs = s; bx = x; by = y; }
  }
  spawn(type, bx, by);
  const e = S.en[S.en.length - 1], label = split(post.s);
  e.morph = 0; e.live = post.live; e.lines = lines; e.label = label.length > 12 ? label.slice(0, 12).join('') + '…' : post.s; e.chars = label.filter(x => x.trim()).slice(0, 14);
  e.pts = from.map((a, i) => ({ x: a.x, y: a.y, tx: to[i].x * flip, ty: to[i].y, c: to[i].c, d: clamp(.5 + a.x / 300 + rnd(-.15, .15), 0, 1), q: a.x * .06 + rnd(0, .8), g: 16 + 14 * Math.sin(a.x * .11) + rnd(0, 8) }));
  beep(post.live ? 330 : 95, post.live ? 90 : 45, .5, 'sine', .12);
}
const ease = u => u * u * (3 - 2 * u);
function drawMorph(e) {
  const m = e.morph, col = e.live ? [255, 201, 60] : [247, 241, 227];
  c.save(); c.translate(e.x, e.y);
  const ta = m < .1 ? m / .1 : clamp(1 - (m - .32) / .14, 0, 1);
  if (ta > 0) {
    c.globalAlpha = ta; c.font = POST_FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 6; c.strokeStyle = '#14171d'; c.fillStyle = `rgb(${col})`;
    const wob = calm ? 0 : clamp((m - .12) / .25, 0, 1);
    e.lines.forEach((s, i) => { const y = 27 * (i + .5 - e.lines.length / 2); c.save(); c.translate(0, y); c.transform(1, Math.sin(m * 26 + i) * .05 * wob, Math.sin(m * 21 + i) * .22 * wob, 1 + wob * .3, 0, 0); c.strokeText(s, 0, 0); c.fillText(s, 0, 0); c.restore(); });
    c.textBaseline = 'alphabetic';
  }
  if (!calm && m > .3) {
    const pa = clamp((m - .3) / .08, 0, 1) * clamp((1 - m) / .1, 0, 1), pos = [];
    for (const o of e.pts) {
      const u = ease(clamp((m - .34 - o.d * .16) / .4, 0, 1)), melt = Math.sin(Math.PI * u), sag = clamp((m - .3) / .15, 0, 1) * (1 - u) * o.g * .35;
      pos.push(o.x + (o.tx - o.x) * u + Math.sin(o.q + m * 14) * 7 * melt, o.y + (o.ty - o.y) * u + melt * o.g + sag, 2 + melt * 5.5 + u * 1.2, u);
    }
    c.globalAlpha = pa; c.fillStyle = '#4d7a2c'; c.beginPath();
    for (let i = 0; i < pos.length; i += 4) { const R = pos[i + 2] + 2.4 + 3 * Math.sin(Math.PI * pos[i + 3]); c.moveTo(pos[i] + R, pos[i + 1]); c.arc(pos[i], pos[i + 1], R, 0, TAU); }
    c.fill();
    for (let i = 0; i < pos.length; i += 4) {
      const u = pos[i + 3], b = e.pts[i / 4].c, R = pos[i + 2]; c.fillStyle = `rgb(${col.map((v, k) => Math.round(v + (b[k] - v) * u))})`;
      c.beginPath(); c.arc(pos[i], pos[i + 1], R, 0, TAU); c.fill();
    }
  }
  c.restore();
  const za = clamp((m - (calm ? .4 : .84)) / .14, 0, 1); if (za > 0) { c.globalAlpha = za; drawEnemy(e, true); c.globalAlpha = 1; }
}

let S = null, mode = 'title', shake = 0, bannerT = 0;
const keys = {}, mouse = { x: 0, y: 0, on: false }, stick = { id: null, x: 0, y: 0, dx: 0, dy: 0 };
function fresh() {
  return { p: { x: W / 2, y: H / 2, r: 17, hp: 100, max: 100, sp: 205, a: 0, len: 88, arc: .42, power: 170, gain: 1, magnet: 70, inv: 0, spin: 0, walk: 0 },
    en: [], shots: [], fx: [], parts: [], items: [], score: 0, kills: 0, combo: 0, comboT: 0, maxCombo: 0, rage: 0, wave: 0, queue: [], spawnT: 0, t: 0, cutting: 0, clearT: 0 };
}
function panel(id) { for (const n of ['title', 'upgrade', 'pause', 'over']) $(n).hidden = n !== id; const play = !id; $('hud').hidden = id === 'title'; $('spinBtn').hidden = !play; }
function clearInput() { for (const k in keys) keys[k] = false; stick.id = null; stick.dx = stick.dy = 0; }
function start(relay) { audio(); relayMode = relay; best = +store.get(bestKey()) || 0; if (relay) feedOpen(); else feedClose(); S = fresh(); resetFloor(); clearInput(); mode = 'play'; panel(null); nextWave(); }
function banner(t) { $('banner').textContent = t; $('banner').classList.add('on'); bannerT = 1.6; }
function nextWave() {
  const w = ++S.wave, n = Math.min(14 + w * 12, 200), q = [];
  for (let i = 0; i < n; i++) {
    const r = Math.random();
    q.push(w >= 4 && r < .06 ? 'brute' : w >= 3 && r < .18 ? 'spammer' : w >= 2 && r < .36 ? 'runner' : r < .68 ? 'zombie' : 'bot');
  }
  if (w % 3 === 0) q.splice(Math.floor(n * .3), 0, w % 6 === 0 ? 'bossZombie' : 'bossBot');
  if (relayMode) { const boss = q.find(t => TYPES[t].boss); q.length = 0; for (let i = 0; i < Math.min(6 + w * 5, 60); i++) q.push('post'); if (boss) q.splice(Math.floor(q.length / 2), 0, 'bossZombie'); }
  S.queue = q; S.spawnT = .7; S.clearT = 0;
  banner(w % 3 === 0 ? `ウェーブ${w} ボス襲来` : `ウェーブ${w}`);
}
function spawn(type, x, y) {
  const T = TYPES[type], p = S.p;
  if (x === undefined) {
    const d = Math.hypot(vw, vh) / scale / 2 + 40;
    for (let i = 0; i < 12; i++) { const a = rnd(0, TAU); x = p.x + Math.cos(a) * d; y = p.y + Math.sin(a) * d; if (x > 0 && y > 0 && x < W && y < H) break; }
    x = clamp(x, T.r, W - T.r); y = clamp(y, T.r, H - T.r);
    if (Math.hypot(x - p.x, y - p.y) < 230) { x = p.x < W / 2 ? W - T.r : T.r; }
  }
  const hp = T.hp * (1 + (S.wave - 1) * .16);
  S.en.push({ type, ...T, x, y, hp, mhp: hp, sp: T.sp * rnd(.88, 1.12) * (1.12 + Math.min(S.wave * .03, .5)), kx: 0, ky: 0, hit: 0, cd: rnd(1, 2.5), w: rnd(0, 6), a: 0 });
}
function burst(x, y, bot, n, sp = 260) {
  for (let i = 0; i < n && S.parts.length < 380; i++) { const a = rnd(0, TAU), v = rnd(40, sp); S.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rnd(2, 6), t: rnd(.25, .7), a: rnd(0, 6), col: bot ? ['#ffc93c', '#aebccc', '#5e6b7d'][i % 3] : ['#8bcf4a', '#5c9630', '#c4e88a'][i % 3] }); }
}
function text(x, y, s, col, size = 18) { if (S.fx.length < 50) S.fx.push({ x, y, s, col, size, t: .8 }); }
function kill(e) {
  S.kills++; S.combo++; S.comboT = 2.4; S.maxCombo = Math.max(S.maxCombo, S.combo);
  const pt = Math.round(e.pt * (1 + Math.min(S.combo, 100) * .03)); S.score += pt;
  if (S.p.spin <= 0) S.rage = Math.min(100, S.rage + (e.boss ? 50 : 3) * S.p.gain);
  burst(e.x, e.y, e.bot, e.boss ? 90 : 14, e.boss ? 520 : 280); stain(e.x, e.y, e.bot, e.boss);
  text(e.x, e.y - e.r, '+' + pt, '#fff', e.boss ? 40 : 17);
  shake = Math.max(shake, e.boss ? 20 : 3);
  if (e.chars) for (const ch of e.chars) if (S.parts.length < 380) { const a = rnd(0, TAU), v = rnd(90, 330); S.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 6, t: rnd(.6, 1.1), a: rnd(-1, 1), col: e.live ? '#ffc93c' : '#f7f1e3', ch }); }
  beep(e.bot ? 520 : 190, e.bot ? 90 : 45, e.boss ? .7 : .13, e.bot ? 'square' : 'sawtooth', .1);
  if (e.boss) { for (let i = 0; i < 4; i++) S.items.push({ x: e.x + rnd(-50, 50), y: e.y + rnd(-50, 50), t: 20 }); }
  else if (Math.random() < .035) S.items.push({ x: e.x, y: e.y, t: 12 });
}
function hurt(d) {
  const p = S.p; if (p.inv > 0 || p.spin > 0) return;
  p.hp -= d; p.inv = .55; shake = Math.max(shake, 9); beep(130, 50, .22, 'sawtooth', .25); text(p.x, p.y - 30, '-' + d, '#ff7070', 23);
  if (p.hp <= 0) { p.hp = 0; gameOver(); }
}
function gameOver() {
  mode = 'over'; clearInput(); const rec = S.score > best; if (rec) { best = S.score; store.set(bestKey(), best); }
  $('result').innerText = `${rec ? '自己ベスト更新！\n' : ''}スコア ${S.score.toLocaleString()}\nウェーブ${S.wave}まで到達、${S.kills}体撃破\n最大${S.maxCombo}コンボ`;
  updateHud(); panel('over'); $('againBtn').focus();
}
function spin() { if (mode !== 'play' || S.rage < 100) return; S.rage = 0; S.p.spin = 2.6; banner('大回転！'); beep(90, 700, .5, 'sawtooth', .2); }
function offerUpgrade() {
  mode = 'upgrade'; clearInput(); const box = $('cards'); box.replaceChildren();
  const pool = UPS.filter(u => u[0] !== '救急箱' || S.p.hp < S.p.max * .8).sort(() => Math.random() - .5).slice(0, 3);
  for (const u of pool) { const b = document.createElement('button'), h = document.createElement('b'), s = document.createElement('span'); h.textContent = u[0]; s.textContent = u[1]; b.append(h, s); b.onclick = () => { if (mode !== 'upgrade') return; u[2](S.p); S.p.hp = Math.min(S.p.max, S.p.hp + 12); mode = 'play'; panel(null); nextWave(); }; box.append(b); }
  panel('upgrade');
}
function pause(v) { if (v && mode === 'play') { mode = 'pause'; clearInput(); panel('pause'); } else if (!v && mode === 'pause') { mode = 'play'; panel(null); } }

function step(dt) {
  const p = S.p; S.t += dt;
  let mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), my = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
  if (stick.id !== null) { mx = stick.dx; my = stick.dy; }
  const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  const boost = p.spin > 0 ? 1.3 : 1;
  p.x = clamp(p.x + mx * p.sp * boost * dt, 30, W - 30); p.y = clamp(p.y + my * p.sp * boost * dt, 30, H - 30);
  if (ml > .1) p.walk += dt * 11;
  p.inv -= dt;
  let near = null, nd = 1e9;
  for (const e of S.en) { if (e.morph < 1) continue; const d = Math.hypot(e.x - p.x, e.y - p.y) - e.r; if (d < nd) { nd = d; near = e; } }
  if (p.spin > 0) { p.spin -= dt; p.a += 19 * dt; if (p.spin <= 0) p.inv = .6; }
  else {
    let ta = p.a;
    if (mouse.on) { const cam = camera(); ta = Math.atan2(mouse.y / scale + cam.y - p.y, mouse.x / scale + cam.x - p.x); }
    else if (near && nd < 270) ta = Math.atan2(near.y - p.y, near.x - p.x);
    else if (ml > .1) ta = Math.atan2(my, mx);
    p.a += clamp(angDiff(ta, p.a), -(mouse.on ? 18 : 8.5) * dt, (mouse.on ? 18 : 8.5) * dt);
  }
  // 刃の判定
  const spinning = p.spin > 0, reach = p.len * (spinning ? 1.45 : 1); S.cutting = Math.max(0, S.cutting - dt * 6);
  for (const e of S.en) {
    if (e.morph < 1) continue;
    const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
    e.hit -= dt;
    const wide = p.arc + Math.asin(Math.min(1, e.r / Math.max(d, e.r))) * .65;
    if (d < reach + e.r && (spinning || Math.abs(angDiff(a, p.a)) < wide)) {
      e.hp -= p.power * (spinning ? 2.2 : 1) * dt; e.hit = .06; S.cutting = 1;
      const k = (e.boss ? 15 : e.type === 'brute' ? 40 : 130) * dt; e.kx += dx / d * k * 3; e.ky += dy / d * k * 3;
      if (Math.random() < dt * 24) burst(e.x - dx / d * e.r * .6, e.y - dy / d * e.r * .6, e.bot, 2, 300);
    }
  }
  for (let i = S.en.length - 1; i >= 0; i--) if (S.en[i].hp <= 0) { const e = S.en[i]; S.en.splice(i, 1); kill(e); }
  // 敵
  for (let i = 0; i < S.en.length; i++) {
    if (S.en[i].morph < 1) { const e = S.en[i]; e.morph += dt / MORPH_T; if (e.morph >= 1) { e.pts = e.lines = null; beep(120, 70, .3, 'sawtooth', .07); } continue; }
    const e = S.en[i], dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1; e.w += dt * e.sp * .1; e.a = Math.atan2(dy, dx);
    let s = e.sp * (e.hit > 0 ? .6 : 1);
    if (e.shoot) {
      if (!e.boss && d < 235) s *= -.5;
      e.cd -= dt;
      if (e.cd < 0 && d < 520 && S.shots.length < 70) {
        e.cd = e.shoot * rnd(.85, 1.2); const n = e.boss ? 7 : 1;
        for (let k = 0; k < n; k++) { const a = e.a + (k - (n - 1) / 2) * .27; S.shots.push({ x: e.x, y: e.y, vx: Math.cos(a) * 165, vy: Math.sin(a) * 165, t: 4.5, s: SPAM[Math.floor(rnd(0, SPAM.length))] }); }
        beep(850, 420, .09, 'square', .04);
      }
    }
    const wob = e.bot ? 0 : Math.sin(e.w) * .35, a = e.a + wob;
    e.x += (Math.cos(a) * s + e.kx) * dt; e.y += (Math.sin(a) * s + e.ky) * dt; const fr = Math.exp(-7 * dt); e.kx *= fr; e.ky *= fr;
    for (let j = i + 1; j < S.en.length; j++) { const o = S.en[j]; if (o.morph < 1) continue; const ox = o.x - e.x, oy = o.y - e.y, m = (e.r + o.r) * .85; if (Math.abs(ox) < m && Math.abs(oy) < m) { const q = Math.hypot(ox, oy) || 1; if (q < m) { const u = (m - q) / q * .25, we = o.r / (e.r + o.r); e.x -= ox * u * we * 2; e.y -= oy * u * we * 2; o.x += ox * u * (1 - we) * 2; o.y += oy * u * (1 - we) * 2; } } }
    e.x = clamp(e.x, e.r, W - e.r); e.y = clamp(e.y, e.r, H - e.r);
    if (Math.hypot(p.x - e.x, p.y - e.y) < e.r + p.r - 3) hurt(e.dmg);
    if (mode !== 'play') return;
  }
  // スパム弾。刃で切れる
  for (let i = S.shots.length - 1; i >= 0; i--) {
    const b = S.shots[i]; b.x += b.vx * dt; b.y += b.vy * dt; b.t -= dt; const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy);
    if (d < reach + 6 && (spinning || Math.abs(angDiff(Math.atan2(dy, dx), p.a)) < p.arc + .12)) { burst(b.x, b.y, 1, 4); S.score += 3; S.shots.splice(i, 1); }
    else if (d < p.r + 9) { S.shots.splice(i, 1); hurt(8); if (mode !== 'play') return; }
    else if (b.t < 0 || b.x < 0 || b.y < 0 || b.x > W || b.y > H) S.shots.splice(i, 1);
  }
  for (let i = S.items.length - 1; i >= 0; i--) {
    const o = S.items[i], dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 1; o.t -= dt;
    if (d < p.magnet) { o.x += dx / d * 330 * dt; o.y += dy / d * 330 * dt; }
    if (d < 32) { p.hp = Math.min(p.max, p.hp + 15); text(p.x, p.y - 30, '+15', '#7dffa0', 22); beep(500, 1000, .16, 'sine', .2); S.items.splice(i, 1); } else if (o.t < 0) S.items.splice(i, 1);
  }
  if (S.comboT > 0 && (S.comboT -= dt) <= 0) S.combo = 0;
  // 出現
  S.spawnT -= dt;
  if (relayMode) {
    const forming = S.en.reduce((n, e) => n + (e.morph < 1 ? 1 : 0), 0), cap = Math.min(3 + Math.floor(S.wave / 2), vw < 600 ? 5 : 8);
    // いま流れてきた投稿は順番待ちに割り込む
    if (feed.fresh.length && S.queue.length && forming < cap + 2 && S.en.length < 75) { const i = S.queue.indexOf('post'); if (i >= 0) S.queue.splice(i, 1); spawnPost(takePost()); }
    else if (S.queue.length && S.spawnT <= 0 && S.en.length < 75) {
      if (S.queue[0] !== 'post') spawn(S.queue.shift());
      else if (forming < cap) { const post = takePost(); if (post) { S.queue.shift(); spawnPost(post); } }
      S.spawnT = Math.max(.28, .8 - S.wave * .06);
    }
  } else
  if (S.queue.length && S.spawnT <= 0 && S.en.length < 75) { const n = Math.min(S.queue.length, 3 + Math.floor(S.wave * .8)); for (let i = 0; i < n; i++) spawn(S.queue.shift()); S.spawnT = Math.max(.3, .85 - S.wave * .05); }
  if (!S.queue.length && !S.en.length) { S.shots.length = 0; S.clearT += dt; if (S.clearT > 1) offerUpgrade(); }
}
function effects(dt) {
  shake = Math.max(0, shake - dt * 32);
  for (const a of [S.parts, S.fx]) for (let i = a.length - 1; i >= 0; i--) { const o = a[i]; o.t -= dt; if (o.vx !== undefined) { o.x += o.vx * dt; o.y += o.vy * dt; o.vx *= .95; o.vy *= .95; } else o.y -= 45 * dt; if (o.t <= 0) a.splice(i, 1); }
}
function camera() { const w = vw / scale, h = vh / scale, m = 70; return { x: w > W + 2 * m ? (W - w) / 2 : clamp(S.p.x - w / 2, -m, W - w + m), y: h > H + 2 * m ? (H - h) / 2 : clamp(S.p.y - h / 2, -m, H - h + m) }; }

function ell(x, y, rx, ry, col) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); }
function box(x, y, w, h, r, col) { c.fillStyle = col; c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); c.fill(); }
function drawEnemy(e, bare) {
  if (e.morph < 1 && !bare) { drawMorph(e); return; }
  const s = e.r / 19, flash = e.hit > 0 && Math.floor(S.t * 30) % 2;
  c.save(); c.translate(e.x, e.y); ell(0, e.r * .8, e.r, e.r * .4, '#0004'); c.scale(s, s);
  const flip = Math.cos(e.a) < 0 ? -1 : 1, b = Math.sin(e.w) * 2;
  if (e.bot) {
    c.fillStyle = '#272d38'; c.fillRect(-13, 12, 8, 7); c.fillRect(5, 12, 8, 7);
    box(-17, -14 + b, 34, 29, 6, flash ? '#fff' : e.boss ? '#a92e44' : e.type === 'spammer' ? '#d7782a' : '#8fa3b8');
    box(-13, -9 + b, 26, 14, 4, '#18202c');
    const eye = e.shoot ? '#ff5a4d' : '#5ef1ff'; c.fillStyle = eye; c.fillRect(-8 + flip * 2, -5 + b, 5, 6); c.fillRect(4 + flip * 2, -5 + b, 5, 6);
    c.strokeStyle = '#272d38'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(0, -14 + b); c.lineTo(0, -23 + b); c.stroke(); ell(0, -25 + b, 3.5, 3.5, eye);
    c.fillStyle = '#18202c'; for (let i = -2; i < 3; i++) c.fillRect(i * 5 - 1, 8 + b, 3, 3);
  } else {
    const skin = flash ? '#fff' : e.boss ? '#a9c24a' : e.type === 'runner' ? '#c5d96a' : e.type === 'brute' ? '#6f9b57' : '#8fbd62';
    const shirt = e.boss ? '#5a2e63' : e.type === 'runner' ? '#a8433b' : e.type === 'brute' ? '#37506e' : '#6b5a48';
    c.fillStyle = '#343044'; c.fillRect(-9, 10 + b, 7, 10 - b); c.fillRect(3, 10 - b, 7, 10 + b);
    box(-12, -4, 24, 19, 5, shirt);
    c.strokeStyle = skin; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(flip * 6, 1); c.lineTo(flip * 23, -2 + b); c.moveTo(flip * 2, 6); c.lineTo(flip * 20, 7 - b); c.stroke();
    ell(0, -11 + b * .5, 13, 12, skin); ell(-4 + flip * 2, -12 + b * .5, 4, 4, '#fff'); ell(6 + flip * 2, -12 + b * .5, 3, 3, '#fff'); ell(-4 + flip * 3, -12 + b * .5, 1.5, 1.5, '#222'); ell(6 + flip * 3, -12 + b * .5, 1.3, 1.3, '#222');
    c.fillStyle = '#3b2b2b'; c.fillRect(-5 + flip * 3, -5 + b * .5, 10, 3); c.fillStyle = '#4a5532'; c.fillRect(-9, -24 + b * .5, 6, 5); c.fillRect(-1, -25 + b * .5, 5, 5);
  }
  c.restore();
  if (e.label && !bare) { const y = e.y - e.r * 1.65 - 5; c.font = '700 12px "Hiragino Sans","Noto Sans JP",sans-serif'; c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = '#14171d'; c.strokeText(e.label, e.x, y); c.fillStyle = e.live ? '#ffc93c' : '#f7f1e3'; c.fillText(e.label, e.x, y); }
  if (e.boss || (e.type === 'brute' && e.hp < e.mhp)) { const w = e.r * 2; c.fillStyle = '#111b'; c.fillRect(e.x - e.r, e.y - e.r * 1.65, w, 7); c.fillStyle = '#e63b3b'; c.fillRect(e.x - e.r, e.y - e.r * 1.65, w * Math.max(0, e.hp / e.mhp), 7); }
}
function drawPlayer() {
  const p = S.p, on = p.spin > 0, L = p.len * (on ? 1.45 : 1);
  c.save(); c.translate(p.x, p.y); ell(0, 17, 19, 8, '#0005');
  if (on) { c.globalAlpha = .3; ell(0, 0, L, L, '#ff8c2e'); c.globalAlpha = 1; }
  if (p.inv > 0 && Math.floor(S.t * 18) % 2) c.globalAlpha = .45;
  const b = Math.sin(p.walk) * 3, flip = Math.cos(p.a) < 0 ? -1 : 1;
  const saw = () => {
    c.save(); const j = calm ? 0 : rnd(-1, 1) * (S.cutting ? 2 : .7); c.translate(j, 4 + j); c.rotate(p.a);
    c.globalAlpha *= .16; c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, L, -p.arc, p.arc); c.fill(); c.globalAlpha /= .16;
    box(27, -8, L - 27, 16, 8, '#e4e9ee'); box(32, -4, L - 40, 8, 4, '#a4afba');
    c.strokeStyle = '#2a2f38'; c.lineWidth = 4; c.setLineDash([5, 4]); c.lineDashOffset = -S.t * 260; c.beginPath(); c.moveTo(28, -8); c.lineTo(L - 8, -8); c.arc(L - 8, 0, 8, -Math.PI / 2, Math.PI / 2); c.lineTo(28, 8); c.stroke(); c.setLineDash([]);
    box(8, -12, 25, 24, 5, '#ff6b1a'); box(13, -7, 10, 14, 3, '#33251c'); c.strokeStyle = '#222'; c.lineWidth = 4; c.strokeRect(2, -7, 8, 14);
    c.restore();
  };
  if (Math.sin(p.a) < 0) saw();
  c.fillStyle = '#26364f'; c.fillRect(-9, 9 + b, 8, 11 - b); c.fillRect(2, 9 - b, 8, 11 + b);
  box(-13, -5, 26, 19, 6, '#2f6fd0'); box(-7, -1, 14, 15, 3, '#e9d9b0');
  ell(0, -14, 13, 12, '#ffd7b0'); c.fillStyle = '#3a2a22'; c.beginPath(); c.arc(0, -16, 13.5, Math.PI, TAU); c.fill();
  c.fillStyle = '#ffc93c'; c.fillRect(-14, -20, 28, 5);
  ell(-4 + flip * 3, -11, 1.9, 2.5, '#222'); ell(4 + flip * 3, -11, 1.9, 2.5, '#222');
  if (Math.sin(p.a) >= 0) saw();
  c.restore();
}
function draw() {
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#20242b'; c.fillRect(0, 0, vw, vh);
  const cam = camera(), k = calm ? 0 : shake; c.scale(scale, scale); c.translate(-cam.x + rnd(-k, k), -cam.y + rnd(-k, k));
  c.drawImage(floor, 0, 0, W, H);
  for (const o of S.items) { if (o.t < 3 && Math.floor(o.t * 6) % 2) continue; c.font = '26px sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ff4f6d'; c.fillText('♥', o.x, o.y + 8 + Math.sin(S.t * 5) * 3); }
  const m = 90, L = cam.x - m, R = cam.x + vw / scale + m, T = cam.y - m, B = cam.y + vh / scale + m;
  const list = S.en.filter(e => e.x > L && e.x < R && e.y > T && e.y < B); list.push(S.p); list.sort((a, b) => a.y - b.y);
  for (const e of list) e === S.p ? (mode === 'title' || drawPlayer()) : drawEnemy(e);
  c.textAlign = 'center'; c.font = '800 13px sans-serif';
  for (const b of S.shots) { const w = b.s.length * 13 + 12; box(b.x - w / 2, b.y - 11, w, 22, 5, '#ff3d5a'); c.fillStyle = '#fff'; c.fillText(b.s, b.x, b.y + 5); }
  for (const o of S.parts) { c.fillStyle = o.col; c.save(); c.translate(o.x, o.y); c.rotate(o.a + o.t * (o.ch ? 3 : 8)); if (o.ch) { c.font = '800 19px sans-serif'; c.fillText(o.ch, 0, 6); } else c.fillRect(-o.r, -o.r, o.r * 2, o.r * 1.5); c.restore(); }
  for (const o of S.fx) { c.globalAlpha = Math.min(1, o.t * 2); c.font = `900 ${o.size}px sans-serif`; c.lineWidth = 4; c.strokeStyle = '#111'; c.strokeText(o.s, o.x, o.y); c.fillStyle = o.col; c.fillText(o.s, o.x, o.y); } c.globalAlpha = 1;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (stick.id !== null) { c.globalAlpha = .35; ell(stick.x, stick.y, 52, 52, '#fff'); c.globalAlpha = .75; ell(stick.x + stick.dx * 52, stick.y + stick.dy * 52, 23, 23, '#fff'); c.globalAlpha = 1; }
}
function updateHud() {
  const p = S.p; $('hp').style.transform = `scaleX(${p.hp / p.max})`; $('hpText').textContent = `体力 ${Math.ceil(p.hp)}`;
  $('rage').style.transform = `scaleX(${S.rage / 100})`; $('rage').parentNode.classList.toggle('full', S.rage >= 100); $('spinBtn').classList.toggle('ready', S.rage >= 100);
  $('score').textContent = S.score.toLocaleString(); $('wave').textContent = `ウェーブ${S.wave} 残り${S.en.length + S.queue.length}`;
  $('relay').hidden = !relayMode; if (relayMode) $('relay').textContent = !feed.ok ? 'r.kojira.io 再接続中' : feed.eose || feed.old.length ? 'r.kojira.io 受信中' : 'r.kojira.io 投稿待ち';
  $('combo').textContent = S.combo > 2 && mode === 'play' ? S.combo + 'コンボ' : '';
}

const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', e => {
  if (mode === 'play' && (MOVE.includes(e.code) || e.code === 'Space')) e.preventDefault();
  if (MOVE.includes(e.code) && mode === 'play') keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'Space') spin(); else if (e.code === 'KeyP' || e.code === 'Escape') pause(mode === 'play'); else if (e.code === 'KeyM') setMute(!muted);
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; mouse.on = true; return; }
  if (e.pointerId === stick.id) { const dx = e.clientX - stick.x, dy = e.clientY - stick.y, d = Math.max(52, Math.hypot(dx, dy)); stick.dx = dx / d; stick.dy = dy / d; }
});
cv.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { spin(); return; } e.preventDefault(); mouse.on = false; if (mode === 'play' && stick.id === null) { stick.id = e.pointerId; stick.x = e.clientX; stick.y = e.clientY; stick.dx = stick.dy = 0; } });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (e.pointerId === stick.id) { stick.id = null; stick.dx = stick.dy = 0; } });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('blur', () => pause(true)); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
$('spinBtn').addEventListener('pointerdown', e => { e.preventDefault(); spin(); });
$('startBtn').onclick = () => start(false); $('relayBtn').onclick = () => start(true); $('againBtn').onclick = () => start(relayMode); for (const b of document.querySelectorAll('.toTitle')) b.onclick = toTitle; $('pauseBtn').onclick = () => pause(true); $('resumeBtn').onclick = () => pause(false); $('muteBtn').onclick = () => setMute(!muted);
function toTitle() {
  feedClose(); clearInput(); S = fresh(); resetFloor(); mode = 'title'; $('combo').textContent = ''; $('banner').classList.remove('on');
  const a = +store.get('chainsaw-best') || 0, b = +store.get('chainsaw-best-relay') || 0;
  $('best').textContent = [a && `自己ベスト ${a.toLocaleString()}`, b && `リレーモード ${b.toLocaleString()}`].filter(Boolean).join(' / ');
  for (let i = 0; i < 26; i++) { const t = rnd(0, TAU), d = rnd(150, 520); S.wave = 1; spawn(['zombie', 'bot', 'runner', 'spammer'][i % 4], W / 2 + Math.cos(t) * d, H / 2 + Math.sin(t) * d); }
  panel('title');
}
toTitle();
let last = performance.now();
function frame(now) {
  let dt = Math.min(.1, (now - last) / 1000); last = now;
  if (mode === 'play') { effects(dt); while (dt > 0 && mode === 'play') { const s = Math.min(dt, 1 / 60); step(s); dt -= s; } updateHud(); if (bannerT > 0 && (bannerT -= (1 / 60)) <= 0) $('banner').classList.remove('on'); }
  else if (mode === 'title') { S.t += dt; for (const e of S.en) e.w += dt * 5; }
  else { effects(dt); $('banner').classList.remove('on'); }
  if (sawGain) { const p = mode === 'play'; sawGain.gain.setTargetAtTime(p ? (S.cutting ? .17 : .07) : 0, ac.currentTime, .04); sawOsc.frequency.setTargetAtTime(S.p.spin > 0 ? 170 : S.cutting ? 118 : 62, ac.currentTime, .05); }
  draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { get state() { return S; }, get mode() { return mode; }, feed };
})();
