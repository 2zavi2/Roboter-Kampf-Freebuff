'use strict';
// Prompt-Roboter: Multiplayer-KI-Duell (bis 4 Spieler) auf Node.js + ws
const http = require('http'), fs = require('fs'), path = require('path'), { WebSocketServer } = require('ws');
const { analyze, analyzeLocal } = require('./brain');

const PORT = process.env.PORT || 3000;
const W = 1000, H = 640, R = 22, MAXP = 4, DT = 1 / 60, HP = 10, ROUND_T = 90;
const SEND_EVERY = 3; // 60 Hz Simulation, 20 Hz Netzwerk
const HUES = [190, 330, 50, 130];
const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

// Hindernisse der Map "crates". Jede Kiste hält 6 Treffer aus.
const CRATES = [{ x: 260, y: 150, w: 120, h: 80 }, { x: 620, y: 410, w: 120, h: 80 }, { x: 440, y: 280, w: 120, h: 80 }];
const CRATE_HP = 6;
function mkCrates() { return CRATES.map(q => ({ x: q.x, y: q.y, w: q.w, h: q.h, hp: CRATE_HP, max: CRATE_HP })); }
const MAPS = ['arena', 'crates', 'roof', 'lava'];
const MAP_LABEL = { arena: 'Arena', crates: 'Kisten-Arena', roof: 'Dach bei Nacht', lava: 'Lavahalle' };
// Power-ups: 0 = Heilung, 1 = Tempo, 2 = Schnellfeuer
const BOT_PRESETS = [
  'Strecke die Arme aus, stürme auf den Gegner zu und stoße ihn um.',
  'Mach einen Backflip und feuere aus dem Fuß in der Luft einen Laser ab.',
  'Blocke Angriffe mit einem Schild und weiche aus.',
  'Wirble herum und schieße in alle Richtungen.'
];
const TAUNT_LINES = ['Du nennst das kämpfen? 😂', 'Mein Blech ist härter als du!', 'Hol dir Verstärkung!', 'Ich hab dich schon im Visier!', 'Chrome glänzt, du nicht! 🔥'];

const srv = http.createServer((q, s) => {
  if (q.url === '/health') return s.end('ok');
  s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  s.end(html);
});
const wss = new WebSocketServer({ server: srv, maxPayload: 4096 });

const rd = v => Math.round(v * 10) / 10;
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
function cleanText(v, max) { return String(v == null ? '' : v).replace(/[<>&"]/g, '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }

// ---------- Räume ----------
const rooms = new Map();
function room(name) {
  let r = rooms.get(name);
  if (!r) {
    r = {
      name, ps: new Map(), ph: 'lobby', host: 0, nid: 0, tick: 0, rt: 0, cd: 0, acc: 0, last: Date.now(), winner: null, winnerTeam: -1,
      ev: [], bullets: [], force: false, zone: 0, chat: [], map: 'arena', mode: 'ffa', pickups: [], pkT: 0, botN: 0, botChatT: 0, crates: []
    };
    rooms.set(name, r);
  }
  return r;
}
const send = (ws, o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
function roomChat(r, id, n, h, text, sys) {
  const msg = { t: 'chat', id, n, h, text };
  if (sys) msg.sys = 1;
  r.chat.push(msg); if (r.chat.length > 30) r.chat.shift();
  for (const q of r.ps.values()) send(q.ws, msg);
}

function spawnPos(slot) {
  const a = -Math.PI / 2 + slot * Math.PI / 2;
  return { x: W / 2 + Math.cos(a) * 230, y: H / 2 + Math.sin(a) * 230, angle: a };
}

// Fabrik für Spieler und Computer-Bots (ein Ort für alle Startwerte)
function mkPlayer(r, name, slot, ws, bot, prompt) {
  const s = spawnPos(slot);
  const p = {
    id: ++r.nid, ws, name, hue: HUES[slot], slot, bot: !!bot, prompt: '', plan: null, source: '', note: '', thinking: false, wins: 0, promptAt: 0, chatAt: 0,
    x: s.x, y: s.y, z: 0, vx: 0, vy: 0, angle: s.angle + Math.PI, hp: HP, alive: true, armsOut: false, armFlash: 0, stunT: 0,
    shootCd: 0, pushCd: 0, dashCd: 0, blockCd: 0, blockT: 0, spinCd: 0, spinT: 0, spinFire: 0, tauntCd: 0, dashT: 0, dodgeCd: 0, trickCd: 0,
    trick: '', trickT: 0, trickDur: 0, trickShot: '', trickFireT: 0, footLaser: false, tgtCd: 0, targetId: 0, orbitDir: Math.random() < 0.5 ? -1 : 1,
    stormT: 0, team: slot % 2, seqIdx: -1, seqT: 0, combo: 0, comboT: 0, hasteT: 0, rapidT: 0
  };
  if (prompt) {
    p.prompt = prompt;
    p.plan = analyzeLocal(prompt);
    p.source = 'regeln'; p.note = 'Computer-Bot';
    p.armsOut = !!p.plan.armsOut;
    p.footLaser = p.plan.trickShot === 'foot_shoot';
    p.seqIdx = (p.plan.sequence && p.plan.sequence.length) ? 0 : -1;
  }
  r.ps.set(p.id, p);
  return p;
}

function resetRound(r) {
  for (const p of r.ps.values()) {
    const s = spawnPos(p.slot);
    Object.assign(p, {
      x: s.x, y: s.y, z: 0, vx: 0, vy: 0, angle: s.angle + Math.PI, hp: HP, alive: true, team: p.slot % 2,
      armsOut: !!(p.plan && p.plan.armsOut), armFlash: 0, stunT: 0,
      shootCd: 0, pushCd: 0, dashCd: 0, blockCd: 0, blockT: 0, spinCd: 0, spinT: 0, spinFire: 0, tauntCd: 0, dashT: 0, dodgeCd: 0, trickCd: 0,
      trick: '', trickT: 0, trickDur: 0, trickShot: '', trickFireT: 0, footLaser: !!(p.plan && p.plan.trickShot === 'foot_shoot'),
      tgtCd: 0, targetId: 0, orbitDir: Math.random() < 0.5 ? -1 : 1, stormT: 0,
      seqIdx: (p.plan && p.plan.sequence && p.plan.sequence.length) ? 0 : -1, seqT: 0, combo: 0, comboT: 0, hasteT: 0, rapidT: 0
    });
  }
  r.bullets = []; r.ev = []; r.tick = 0; r.rt = 0; r.winner = null; r.winnerTeam = -1; r.acc = 0; r.last = Date.now(); r.zone = 0;
  r.pickups = []; r.pkT = 4; r.botChatT = 6; r.cd = 0;
  r.crates = r.map === 'crates' ? mkCrates() : [];
}

const SEQ_LABEL = { charge: 'Sturm', push: 'Stoß', shoot: 'Schuss', dash: 'Sprint', dodge: 'Dodge', block: 'Schild', circle: 'Kreisen', strafe_left: 'Links', strafe_right: 'Rechts', retreat: 'Rückzug', spin: 'Wirbel', taunt: 'Spruch', arms_out: 'Arme raus', arms_in: 'Arme rein', stop: 'Stopp', berserk: 'Berserker', flip: 'Flip', backflip: 'Backflip', frontflip: 'Frontflip', sideflip: 'Sideflip', jump: 'Sprung' };

function stateMsg(r) {
  return {
    t: 'u', ph: r.ph, host: r.host, room: r.name, tick: r.tick, rt: rd(r.rt), tmax: ROUND_T, winner: r.winner, w: W, h: H, zone: rd(r.zone || 0), hpm: HP,
    cd: rd(r.cd || 0), map: r.map, mode: r.mode, wt: r.winnerTeam == null ? -1 : r.winnerTeam, pk: r.pickups.map(q => [q.x, q.y, q.t]),
    cr: r.crates.map(q => [q.x, q.y, q.w, q.h, q.hp, q.max]),
    ps: [...r.ps.values()].sort((a, b) => a.slot - b.slot).map(p => {
      const pl = p.plan;
      return {
        id: p.id, n: p.name, h: p.hue, s: p.slot, w: p.wins || 0, bt: p.bot ? 1 : 0, tm: r.mode === 'team' ? p.team : -1,
        ty: pl ? (pl.trick && pl.trick !== 'none' ? 2 : pl.useBlock ? 3 : pl.useSpin ? 4 : pl.armsOut ? 1 : (pl.usePush && !pl.useShoot ? 1 : 0)) : 0,
        rn: pl ? pl.robotName : '', pr: p.prompt || '', sum: pl ? pl.summary : '', src: p.source || '', nt: p.note || '', th: p.thinking ? 1 : 0,
        tg: pl ? [pl.strategy, pl.approach, pl.target].join('|') : '',
        ab: pl ? [
          pl.sequence && pl.sequence.length && ('Ablauf: ' + pl.sequence.map(x => SEQ_LABEL[x] || x).join(' → ')),
          pl.trick && pl.trick !== 'none' && ('Trick: ' + TRICK_LABEL[pl.trick] + (pl.trickShot === 'foot_shoot' ? ' + Fuß-Laser' : pl.trickShot === 'air_shoot' ? ' + Luft-Schuss' : '')),
          pl.armsOut && 'Arme raus', pl.useShoot && 'Schießen', pl.usePush && 'Umstoßen', pl.useBlock && 'Schild', pl.useDash && 'Sprint', pl.useSpin && 'Wirbel', pl.dodge >= 0.7 && 'Ausweichen', pl.useTaunt && 'Sprüche'
        ].filter(Boolean).join(' · ') : '',
        x: rd(p.x), y: rd(p.y), a: +p.angle.toFixed(2), hp: p.hp, al: p.alive ? 1 : 0,
        f: (p.armsOut || p.armFlash > 0 ? 1 : 0) | (p.blockT > 0 ? 2 : 0) | (p.spinT > 0 ? 4 : 0) | (p.stunT > 0 ? 8 : 0) | (p.dashT > 0 ? 16 : 0) | (p.footLaser ? 32 : 0),
        st: +Math.max(0, p.stunT).toFixed(2),
        z: rd(p.z || 0), tk: TRICK_CODE[p.trick] || 0, tp: p.trick ? +Math.min(1, p.trickT / p.trickDur).toFixed(2) : 0
      };
    }),
    bl: r.bullets.map(b => [rd(b.x), rd(b.y), b.hue, Math.round(b.z == null ? 46 : b.z)]),
    ev: r.ev
  };
}
function broadcast(r) {
  const s = JSON.stringify(stateMsg(r));
  for (const p of r.ps.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(s);
  r.ev = [];
  r.force = false;
}

// ---------- Kampf-Logik ----------
function fire(r, p, angle, spread) {
  const a = angle + (Math.random() * 2 - 1) * (spread || 0);
  const sp = 640;
  const tx = p.x + Math.cos(a) * (R + 6), ty = p.y + Math.sin(a) * (R + 6);
  let x = tx, y = ty;
  // Nicht durch eine Kiste schießen, wenn der Roboter direkt davor steht
  if (r.map === 'crates') for (const q of r.crates) { if (tx > q.x && tx < q.x + q.w && ty > q.y && ty < q.y + q.h) { x = p.x + Math.cos(a) * 4; y = p.y + Math.sin(a) * 4; } }
  r.bullets.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, own: p.id, ttl: 1.5, hue: p.hue, z: 46, foot: 0, team: r.mode === 'team' ? p.team : -1, dead: false });
  r.ev.push(['shot', rd(p.x), rd(p.y), +a.toFixed(2), p.hue]);
}

// ---------- Luft-Tricks (Backflip, Frontflip, Sideflip, Sprung) ----------
const TRICK_CODE = { backflip: 1, frontflip: 2, sideflip: 3, jump: 4 };
const TRICK_LABEL = { backflip: 'Backflip', frontflip: 'Frontflip', sideflip: 'Sideflip', jump: 'Sprung' };
const TRICK_DUR = { backflip: 0.62, frontflip: 0.62, sideflip: 0.58, jump: 0.46 };
const TRICK_CD = { backflip: 2.4, frontflip: 2.4, sideflip: 2.2, jump: 1.5 };

function footFire(r, p, angle) {
  const a = angle + (Math.random() * 2 - 1) * 0.04;
  const sp = 700;
  r.bullets.push({ x: p.x + Math.cos(a) * 14, y: p.y + Math.sin(a) * 14, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, own: p.id, ttl: 1.5, hue: p.hue, z: rd(p.z || 0) + 10, foot: 1, team: r.mode === 'team' ? p.team : -1, dead: false });
  r.ev.push(['footshot', rd(p.x), rd(p.y), +a.toFixed(2), p.hue, rd(p.z || 0)]);
}

function startTrick(r, p, kind, shot) {
  if (!p || !p.alive || p.stunT > 0 || p.trick || p.trickCd > 0 || p.spinT > 0) return false;
  if (!TRICK_DUR[kind]) kind = 'backflip';
  p.trick = kind; p.trickT = 0; p.trickDur = TRICK_DUR[kind]; p.trickCd = TRICK_CD[kind];
  p.trickShot = shot || ''; p.trickFireT = 0.14;
  // Absprung-Impuls: Backflip springt nach hinten, Frontflip nach vorn
  const Fx = Math.cos(p.angle), Fy = Math.sin(p.angle);
  if (kind === 'backflip') { p.vx -= Fx * 190; p.vy -= Fy * 190; }
  else if (kind === 'frontflip') { p.vx += Fx * 190; p.vy += Fy * 190; }
  r.ev.push(['flip', rd(p.x), rd(p.y), p.hue, kind]);
  return true;
}

function clearTrick(p) { p.trick = ''; p.trickT = 0; p.trickDur = 0; p.z = 0; p.trickShot = ''; }

function landTrick(r, p) {
  const was = p.trick;
  clearTrick(p);
  r.ev.push(['land', rd(p.x), rd(p.y), p.hue, was || '']);
}

function foes(r, p) {
  return [...r.ps.values()].filter(q => q !== p && q.alive && !(r.mode === 'team' && q.team === p.team));
}

function pickTarget(r, p) {
  const en = foes(r, p);
  if (!en.length) return null;
  const d = q => Math.hypot(q.x - p.x, q.y - p.y) + (q.blockT > 0 ? 500 : 0) + (q.z > 24 ? 260 : 0);
  const t = p.plan ? p.plan.target : 'nearest';
  if (t === 'random') return en[(Math.random() * en.length) | 0];
  if (t === 'weakest') return en.sort((a, b) => a.hp - b.hp || d(a) - d(b))[0];
  if (t === 'strongest' || t === 'leader') return en.sort((a, b) => b.hp - a.hp || d(a) - d(b))[0];
  return en.sort((a, b) => d(a) - d(b))[0];
}

function botLine(pl) {
  const one = a => a[(Math.random() * a.length) | 0];
  if (pl && pl.trick && pl.trick !== 'none') return one(['Schaut her, mein Salto!', 'Backflip aus dem Stand – kein Problem!', 'In der Luft bin ich unschlagbar!', 'Gleich kommt der Fußlaser!']);
  if (pl && pl.useBlock) return one(['Mein Schild hält alles ab!', 'Kommt nur her, ich bin sicher!', 'Blocken ist auch eine Kunst!']);
  if (pl && pl.useSpin) return one(['Ich wirble euch alle um!', 'Rundherum Laser für alle!']);
  if (pl && pl.usePush) return one(['Komm näher, wenn du dich traust!', 'Ich stoße dich um!', 'Zu langsam, Freundchen!']);
  return one(['Mein Laser trifft immer.', 'Ich bin unaufhaltsam!', 'Gute Nacht!', 'Das war erst der Anfang!']);
}

function nearestThreat(r, p) {
  let best = null, bd = 1e9;
  for (const b of r.bullets) {
    if (b.own === p.id || (r.mode === 'team' && b.team === p.team)) continue;
    const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy), bs = Math.hypot(b.vx, b.vy) || 1;
    if (d > 330 || d < 1) continue;
    if ((b.vx * dx + b.vy * dy) / (bs * d) < 0.9) continue;
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

function condMet(r, p, t, dist, c) {
  switch (c) {
    case 'always': return true;
    case 'enemy_close': return dist < 140;
    case 'enemy_far': return dist > 300;
    case 'enemy_aiming': return foes(r, p).some(q => {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d > 430) return false;
      return Math.abs(angDiff(Math.atan2(p.y - q.y, p.x - q.x), q.angle)) < 0.45;
    });
    case 'enemy_knocked': return !!t && t.stunT > 0;
    case 'enemy_arms': return !!t && t.armsOut;
    case 'me_low_hp': return p.hp <= 2;
    case 'enemy_low_hp': return !!t && t.hp <= 2;
    case 'outnumbered': return foes(r, p).length > 1;
    case 'cornered': return p.x < 90 || p.x > W - 90 || p.y < 90 || p.y > H - 90;
    case 'enemy_blocking': return !!t && t.blockT > 0;
    case 'enemy_shooting': return !!t && r.bullets.some(b => b.own === t.id);
    case 'incoming_shot': return r.bullets.some(b => {
      if (r.mode === 'team' && b.team === p.team) return false;
      const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy), bs = Math.hypot(b.vx, b.vy) || 1;
      if (d > 240 || d < 1) return false;
      return (b.vx * dx + b.vy * dy) / (bs * d) > 0.985;
    });
  }
  return false;
}

function crateAt(r, x, y) {
  if (r.map !== 'crates') return false;
  for (const q of r.crates) if (x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h) return true;
  return false;
}

// Roboter gegen Kiste schieben (Kreis gegen Rechteck)
function pushOut(p, q) {
  const cx = Math.max(q.x, Math.min(p.x, q.x + q.w)), cy = Math.max(q.y, Math.min(p.y, q.y + q.h));
  const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
  if (d >= R) return;
  if (d < 0.001) {
    const l = p.x - q.x, rr = q.x + q.w - p.x, tp = p.y - q.y, bt = q.y + q.h - p.y;
    const m = Math.min(l, rr, tp, bt);
    if (m === l) { p.x = q.x - R; p.vx = -Math.abs(p.vx) * 0.3; }
    else if (m === rr) { p.x = q.x + q.w + R; p.vx = Math.abs(p.vx) * 0.3; }
    else if (m === tp) { p.y = q.y - R; p.vy = -Math.abs(p.vy) * 0.3; }
    else { p.y = q.y + q.h + R; p.vy = Math.abs(p.vy) * 0.3; }
    return;
  }
  const nx = dx / d, ny = dy / d;
  p.x = cx + nx * R; p.y = cy + ny * R;
  const vn = p.vx * nx + p.vy * ny;
  if (vn < 0) { p.vx -= vn * nx * 1.2; p.vy -= vn * ny * 1.2; }
}

function stepRobot(r, p, dt) {
  if (!p.alive) { if (p.trick) landTrick(r, p); return; }
  if (p.stunT > 0) p.stunT = Math.max(0, p.stunT - dt);
  if (p.blockT > 0) p.blockT = Math.max(0, p.blockT - dt);
  if (p.armFlash > 0) p.armFlash = Math.max(0, p.armFlash - dt);
  if (p.dashT > 0) p.dashT = Math.max(0, p.dashT - dt);
  if (p.comboT > 0) { p.comboT -= dt; if (p.comboT <= 0) p.combo = 0; }
  if (p.hasteT > 0) p.hasteT = Math.max(0, p.hasteT - dt);
  if (p.rapidT > 0) p.rapidT = Math.max(0, p.rapidT - dt);
  for (const k of ['shootCd', 'pushCd', 'dashCd', 'blockCd', 'spinCd', 'tauntCd', 'dodgeCd', 'trickCd']) if (p[k] > 0) p[k] = Math.max(0, p[k] - dt);

  // Luft-Tricks: Backflip, Frontflip, Sideflip, Sprung (aus dem KI-Plan)
  if (p.trick) {
    if (!p.alive || p.stunT > 0) { landTrick(r, p); }
    else {
      p.trickT += dt;
      const pr = Math.min(1, p.trickT / p.trickDur);
      p.z = (p.trick === 'jump' ? 36 : 66) * Math.sin(Math.PI * pr);
      // Fuß-Laser: feuert mitten im Trick aus dem Fuß in der Luft
      if (p.trickShot === 'foot_shoot' && pr > 0.12 && pr < 0.94) {
        p.trickFireT -= dt;
        if (p.trickFireT <= 0) {
          p.trickFireT = 0.27;
          let tt = p.targetId ? r.ps.get(p.targetId) : null;
          if (!tt || !tt.alive || tt === p) tt = pickTarget(r, p);
          if (tt) footFire(r, p, Math.atan2(tt.y + tt.vy * 0.06 - p.y, tt.x + tt.vx * 0.06 - p.x));
        }
      }
      if (pr >= 1) landTrick(r, p);
    }
  } else if (p.z > 0) p.z = 0;

  if (p.plan && p.stunT <= 0 && p.spinT > 0) {
    p.spinT = Math.max(0, p.spinT - dt);
    p.angle += dt * 13;
    p.spinFire -= dt;
    if (p.spinFire <= 0) {
      p.spinFire = 0.7;
      for (let k = 0; k < 6; k++) fire(r, p, k * Math.PI / 3 + p.angle, 0);
    }
  }

  if (p.plan && p.stunT <= 0) {
    const pl = p.plan;
    p.tgtCd -= dt;
    let t = p.targetId ? r.ps.get(p.targetId) : null;
    if (!t || !t.alive || t === p || p.tgtCd <= 0 || t.blockT > 0.3 || t.z > 24 || (r.mode === 'team' && t.team === p.team)) { p.tgtCd = 0.5; t = pickTarget(r, p); p.targetId = t ? t.id : 0; }
    if (t) {
      const dx = t.x - p.x, dy = t.y - p.y, dist = Math.hypot(dx, dy) || 1, nx = dx / dist, ny = dy / dist;
      if (p.spinT <= 0) p.angle = Math.atan2(dy, dx);
      const reach = p.armsOut ? 80 : 54;
      const speedBase = (155 + pl.aggression * 85) * (p.hasteT > 0 ? 1.3 : 1);
      const tx = -ny * p.orbitDir, ty = nx * p.orbitDir;
      let mode = '';
      const doPush = () => {
        if (p.pushCd > 0 || p.trick || t.z > 26) return;
        if (dist < reach + R) {
          p.pushCd = 1.0; p.armFlash = 0.3;
          if (t.blockT > 0) { r.ev.push(['block', rd(t.x), rd(t.y), t.hue]); return; }
          if (t.spinT > 0) return; // Wirbel-Bot lässt sich nicht so leicht packen
          t.vx += nx * 760; t.vy += ny * 760; t.stunT = 0.8;
          t.hp -= 1;
          p.combo = (p.comboT > 0 ? p.combo || 0 : 0) + 1; p.comboT = 2.5;
          r.ev.push(['push', rd(t.x), rd(t.y), p.hue, p.combo]);
          if (t.hp <= 0) {
            t.hp = 0; t.alive = false; t.vx = 0; t.vy = 0;
            r.ev.push(['ko', rd(t.x), rd(t.y), t.hue]);
            roomChat(r, 0, 'Arena', 30, '💥 ' + (pl ? pl.robotName : 'Roboter') + ' (' + p.name + ') schaltet ' + t.name + ' aus!', true);
          }
        } else if (dist < reach + R + 50 && p.pushCd <= 0.25) {
          p.pushCd = 0.35; // kurzer Fehlversuch, dann sofort wieder bereit
        }
      };
      // Vorhalten: zielt auf die vorhergesagte Position des Gegners
      const flight = dist / 640, lead = t.stunT > 0 ? 0.92 : 0.7;
      const aimA = Math.atan2(t.y + t.vy * flight * lead - p.y, t.x + t.vx * flight * lead - p.x);
      const doShoot = () => {
        if (p.shootCd > 0) return;
        if (p.trick && p.trickShot === 'foot_shoot') return;
        p.shootCd = 0.82 * (p.rapidT > 0 ? 0.55 : 1);
        fire(r, p, aimA, pl.strategy === 'berserk' ? 0.08 : 0.05);
      };
      const doDash = (ax, ay) => { if (p.dashCd > 0) return; p.dashCd = 2.4; p.vx += ax * 700; p.vy += ay * 700; p.dashT = 0.25; r.ev.push(['dash', rd(p.x), rd(p.y), p.hue]); };
      const doDodge = () => {
        if (p.dodgeCd > 0) return;
        p.dodgeCd = 1.15;
        // Ausweichen quer zur Gefahr (Kugel zuerst, sonst seitlich zum Gegner)
        let ax = -ny, ay = nx;
        const nb = nearestThreat(r, p);
        if (nb) {
          const bs = Math.hypot(nb.vx, nb.vy) || 1; ax = -nb.vy / bs; ay = nb.vx / bs;
          if (ax * (p.x - nb.x) + ay * (p.y - nb.y) < 0) { ax = -ax; ay = -ay; }
        } else if (Math.random() < 0.5) { ax = -ax; ay = -ay; }
        p.vx += ax * 540; p.vy += ay * 540; p.dashT = Math.max(p.dashT, 0.16);
        r.ev.push(['dodge', rd(p.x), rd(p.y), p.hue]);
      };
      const doBlock = () => { if (p.blockCd > 0) return; p.blockCd = 3.4; p.blockT = 1.0; };
      const doSpin = () => { if (p.spinCd > 0 || p.trick) return; p.spinCd = 7.5; p.spinT = 1.5; p.spinFire = 0.25; r.ev.push(['spin', rd(p.x), rd(p.y), p.hue]); };
      const doTaunt = () => {
        if (p.tauntCd > 0) return;
        p.tauntCd = 4; r.ev.push(['taunt', p.id]);
        // Roboter-Sprüche im Chat
        if (Math.random() < 0.45) roomChat(r, p.id, p.name, p.hue, TAUNT_LINES[(Math.random() * TAUNT_LINES.length) | 0]);
      };
      const doTrick = (kind) => {
        const k = kind === 'flip' ? (pl.trick && pl.trick !== 'none' ? pl.trick : 'backflip') : kind;
        startTrick(r, p, k, (pl.trickShot === 'foot_shoot' || p.footLaser) ? 'foot_shoot' : '');
      };
      // Eine Aktion ausführen (für Regeln und Schrittfolgen)
      const execAction = (a) => {
        if (a === 'push') { mode = 'charge'; doPush(); }
        else if (a === 'shoot') doShoot();
        else if (a === 'dash') doDash(nx, ny);
        else if (a === 'dodge') doDodge();
        else if (a === 'block') doBlock();
        else if (a === 'spin') doSpin();
        else if (a === 'taunt') doTaunt();
        else if (a === 'arms_out') p.armsOut = true;
        else if (a === 'arms_in') p.armsOut = false;
        else if (a === 'flip' || a === 'backflip' || a === 'frontflip' || a === 'sideflip' || a === 'jump') doTrick(a);
        else if (a === 'retreat' || a === 'charge' || a === 'circle' || a === 'strafe_left' || a === 'strafe_right' || a === 'stop') mode = a;
        else if (a === 'berserk') mode = 'charge';
      };

      // Schrittfolge aus dem Plan: "Erst springen, dann schießen, danach umstoßen"
      const seq = Array.isArray(pl.sequence) && pl.sequence.length ? pl.sequence : null;
      let seqActive = false;
      if (seq && r.rt >= 0.5 && p.seqIdx >= 0) {
        if (p.seqIdx < seq.length) {
          seqActive = true;
          const a = seq[p.seqIdx];
          execAction(a);
          const isTrick = a === 'flip' || a === 'backflip' || a === 'frontflip' || a === 'sideflip' || a === 'jump';
          p.seqT += dt;
          if (p.seqT >= (isTrick ? 0.7 : 0.8) && !(isTrick && p.trick)) {
            p.seqT = 0; p.seqIdx++;
            if (p.seqIdx >= seq.length) p.seqIdx = -1; // fertig, danach kämpft die normale KI weiter
          }
        }
      }

      if (!seqActive) {
        // Regeln aus dem KI-Gehirn (Priorität von oben nach unten)
        for (const rule of pl.rules) {
          if (!condMet(r, p, t, dist, rule.when)) continue;
          execAction(rule.do);
        }
        // Automatische Fähigkeiten aus dem Plan
        if (p.spinT <= 0) {
          if (pl.usePush || p.armsOut) doPush();
          if (pl.useShoot && dist < 620) doShoot();
        }
        // Luft-Tricks automatisch laut Plan (trick + trickWhen)
        if (!p.trick && pl.trick && pl.trick !== 'none' && p.trickCd <= 0) {
          const tw = pl.trickWhen || 'always';
          if (tw === 'always' ? r.tick % 6 === 0 : condMet(r, p, t, dist, tw)) doTrick(pl.trick);
        }
        if (pl.useDash && (pl.strategy === 'berserk' || pl.approach === 'charge') && dist > 220) doDash(nx, ny);
        // Ausweichen: Kugeln, zielende Gegner und enge Situationen
        const dodge = pl.dodge == null ? 0.5 : pl.dodge;
        if (p.spinT <= 0 && dodge > 0.25) {
          if (condMet(r, p, t, dist, 'incoming_shot')) doDodge();
          else if (dodge > 0.55 && dist < 460 && Math.random() < dt * (1.2 + dodge * 2.6) && condMet(r, p, t, dist, 'enemy_aiming')) doDodge();
          else if (dodge > 0.7 && pl.useDash && dist < 180 && Math.random() < dt * 0.9) doDodge();
        }
        if (pl.useBlock && (dist < 150 || condMet(r, p, t, dist, 'incoming_shot'))) doBlock();
        if (pl.useSpin && dist < 240) doSpin();
        if (pl.useTaunt && Math.random() < dt * 0.3) doTaunt();
      }

      // Bewegungs-Modus
      if (p.spinT > 0) mode = 'spin';
      if (!mode) {
        if (pl.caution > 0.65 && p.hp <= 2 && dist < 170) mode = 'retreat';
        else if (pl.approach === 'charge') mode = 'charge';
        else if (pl.approach === 'circle') mode = 'circle';
        else if (pl.approach === 'keep_distance') mode = 'keep';
        else if (pl.approach === 'flank') mode = 'flank';
        else mode = 'zig';
      }
      let mx = 0, my = 0, speed = speedBase;
      switch (mode) {
        case 'retreat': mx = -nx; my = -ny; speed *= 1.12; break;
        case 'charge': mx = nx + tx * 0.25; my = ny + ty * 0.25; break;
        case 'circle':
          if (dist > reach + 60) { mx = nx * 0.9 + tx * 0.7; my = ny * 0.9 + ty * 0.7; }
          else { mx = tx - nx * 0.4; my = ty - ny * 0.4; }
          break;
        case 'keep':
          if (dist > reach + 90) { mx = nx * 0.9 + tx * 0.3; my = ny * 0.9 + ty * 0.3; }
          else if (dist < reach + 30) { mx = -nx * 0.9 + tx * 0.4; my = -ny * 0.9 + ty * 0.4; }
          else { mx = tx; my = ty; }
          break;
        case 'flank': {
          const off = p.orbitDir * 0.8, ca = Math.cos(off), sa = Math.sin(off);
          const fx = nx * ca - ny * sa, fy = nx * sa + ny * ca;
          if (dist < reach + 40) { mx = tx; my = ty; } else { mx = fx * 0.9 + tx * 0.3; my = fy * 0.9 + ty * 0.3; }
          break;
        }
        case 'strafe_left': mx = tx + nx * (dist > 260 ? 0.8 : 0); my = ty + ny * (dist > 260 ? 0.8 : 0); break;
        case 'strafe_right': mx = -tx + nx * (dist > 260 ? 0.8 : 0); my = -ty + ny * (dist > 260 ? 0.8 : 0); break;
        case 'zig': { const s = Math.sin(r.rt * 6 + p.id * 1.7) * 0.9; mx = nx + tx * s; my = ny + ty * s; break; }
        case 'spin': mx = tx * 0.7; my = ty * 0.7; speed *= 0.8; break;
        case 'stop': mx = 0; my = 0; break;
      }
      // Power-ups einsammeln, wenn sie in der Nähe sind (nicht durch Kisten hindurch)
      let bestPk = null, bestPkD = 300;
      for (const q of r.pickups) {
        const dq = Math.hypot(q.x - p.x, q.y - p.y);
        if (dq < bestPkD && !crateAt(r, (p.x + q.x) / 2, (p.y + q.y) / 2) && !crateAt(r, p.x + (q.x - p.x) * 0.75, p.y + (q.y - p.y) * 0.75) && !crateAt(r, p.x + (q.x - p.x) * 0.4, p.y + (q.y - p.y) * 0.4)) { bestPkD = dq; bestPk = q; }
      }
      if (bestPk && !p.trick && p.spinT <= 0) {
        const pkx = (bestPk.x - p.x) / (bestPkD || 1), pky = (bestPk.y - p.y) / (bestPkD || 1);
        mx = mx * 0.35 + pkx * 1.5; my = my * 0.35 + pky * 1.5;
        if (mode === 'stop' || mode === 'retreat') mode = 'keep';
      }
      // Beim Schießen seitlich tänzeln (schwerer zu treffen) und in der Luft weniger steuern
      if (p.spinT <= 0 && !seqActive && pl.useShoot && dist > 160 && dist < 520 && (mode === 'keep' || mode === 'flank' || mode === 'zig' || mode === 'charge')) {
        const sway = Math.sin(r.rt * 2.8 + p.id * 1.3) * 0.5;
        mx += tx * sway; my += ty * sway;
      }
      if (p.trick) { mx *= 0.3; my *= 0.3; }
      // Nicht in die Ecke laufen: Wandbewegung umkehren und sanft zur Mitte ziehen
      const wm = 130, edge = 70;
      if (mode !== 'spin' && mode !== 'stop') {
        if (p.x < wm && mx < 0) mx = -mx * 0.4 + (wm - p.x) / wm * 1.6;
        if (p.x > W - wm && mx > 0) mx = -mx * 0.4 - (p.x - (W - wm)) / wm * 1.6;
        if (p.y < wm && my < 0) my = -my * 0.4 + (wm - p.y) / wm * 1.6;
        if (p.y > H - wm && my > 0) my = -my * 0.4 - (p.y - (H - wm)) / wm * 1.6;
        if (p.x < edge) mx += (edge - p.x) / edge * 1.4;
        if (p.x > W - edge) mx -= (p.x - (W - edge)) / edge * 1.4;
        if (p.y < edge) my += (edge - p.y) / edge * 1.4;
        if (p.y > H - edge) my -= (p.y - (H - edge)) / edge * 1.4;
      }
      const ml = Math.hypot(mx, my);
      if (ml > 1) { mx /= ml; my /= ml; }
      if (p.blockT > 0) speed *= 0.45;
      const dvx = mx * speed - p.vx, dvy = my * speed - p.vy, dl = Math.hypot(dvx, dvy), am = 1600 * dt;
      if (dl > 0) { const k = Math.min(1, am / dl); p.vx += dvx * k; p.vy += dvy * k; }
    }
  }

  // Physik
  p.x += p.vx * dt; p.y += p.vy * dt;
  const dr = Math.exp(-3.5 * dt); p.vx *= dr; p.vy *= dr;
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > 760) { p.vx *= 760 / sp; p.vy *= 760 / sp; }
  if (p.x < R) { p.x = R; p.vx = Math.abs(p.vx) * 0.35; }
  if (p.x > W - R) { p.x = W - R; p.vx = -Math.abs(p.vx) * 0.35; }
  if (p.y < R) { p.y = R; p.vy = Math.abs(p.vy) * 0.35; }
  if (p.y > H - R) { p.y = H - R; p.vy = -Math.abs(p.vy) * 0.35; }
  if (r.map === 'crates' && p.z <= 26) for (const q of r.crates) pushOut(p, q);
}

function endRound(r, w, teamWin) {
  if (r.ph !== 'playing') return;
  r.ph = 'over';
  r.winner = w ? w.id : null;
  r.winnerTeam = teamWin == null ? -1 : teamWin;
  if (w) w.wins = (w.wins || 0) + 1;
  if (teamWin != null) for (const q of r.ps.values()) if (q.team === teamWin) q.wins = (q.wins || 0) + 1;
  for (const p of r.ps.values()) if (p.trick) landTrick(r, p); // niemand schwebt im Rundenende
  r.bullets = [];
  r.force = true;
}

function stepRoom(r) {
  const dt = DT;
  // Countdown 3-2-1 vor dem Start
  if (r.ph === 'countdown') {
    r.tick++;
    r.cd = Math.max(0, r.cd - dt);
    if (r.cd <= 0) { r.ph = 'playing'; r.force = true; r.last = Date.now(); }
    else if (r.tick % 6 === 0) broadcast(r);
    return;
  }
  r.tick++; r.rt += dt;
  for (const p of r.ps.values()) stepRobot(r, p, dt);

  // Roboter voneinander trennen
  const live = [...r.ps.values()].filter(p => p.alive);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    let dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy), mn = R * 2;
    if (d < mn && d > 0) {
      dx /= d; dy /= d;
      const o = (mn - d) / 2;
      a.x -= dx * o; a.y -= dy * o; b.x += dx * o; b.y += dy * o;
    }
  }

  // Kugeln
  for (const b of r.bullets) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.ttl -= dt;
    if (b.z != null && b.z !== 46) b.z += Math.sign(46 - b.z) * Math.min(Math.abs(46 - b.z), dt * 150);
    if (b.x < 0 || b.x > W || b.y < 0 || b.y > H || b.ttl <= 0) { b.dead = true; continue; }
    // Kisten halten Kugeln auf und zerbrechen nach 6 Treffern
    if (r.crates.length) {
      for (const q of r.crates) {
        if (q.hp > 0 && b.x > q.x - 2 && b.x < q.x + q.w + 2 && b.y > q.y - 2 && b.y < q.y + q.h + 2) {
          b.dead = true; q.hp -= 1;
          r.ev.push(['clank', rd(b.x), rd(b.y), b.hue]);
          if (q.hp <= 0) {
            r.ev.push(['crateBreak', rd(q.x + q.w / 2), rd(q.y + q.h / 2), q.w, q.h]);
            roomChat(r, 0, 'Arena', 40, '📦 Eine Kiste ist zerbrochen!', true);
          }
          break;
        }
      }
      if (b.dead) continue;
    }
    for (const p of r.ps.values()) {
      if (!p.alive || p.id === b.own) continue;
      if (r.mode === 'team' && p.team === b.team) continue; // Teamkameraden treffen sich nicht
      if (p.z > 26) continue; // in der Luft fliegen Bodenschüsse unter dem Roboter durch
      if (Math.hypot(p.x - b.x, p.y - b.y) < R + 5) {
        b.dead = true;
        if (p.blockT > 0) {
          r.ev.push(['block', rd(b.x), rd(b.y), p.hue]);
        } else {
          p.hp -= 1;
          const o = r.ps.get(b.own);
          let cb = 0;
          if (o) { o.combo = (o.comboT > 0 ? o.combo || 0 : 0) + 1; o.comboT = 2.5; cb = o.combo; }
          r.ev.push(['hit', rd(b.x), rd(b.y), p.hue, 1, cb]);
          if (p.hp <= 0) {
            p.hp = 0; p.alive = false; p.vx = 0; p.vy = 0;
            r.ev.push(['ko', rd(p.x), rd(p.y), p.hue]);
            roomChat(r, 0, 'Arena', 30, '💥 ' + (o && o.plan ? o.plan.robotName : 'Roboter') + ' (' + (o ? o.name : '?') + ') schaltet ' + p.name + ' aus!', true);
          }
        }
        break;
      }
    }
  }
  r.bullets = r.bullets.filter(b => !b.dead);
  if (r.crates.some(q => q.hp <= 0)) r.crates = r.crates.filter(q => q.hp > 0);

  // Power-ups: tauchen regelmäßig auf und geben Heilung, Tempo oder Schnellfeuer
  r.pkT -= dt;
  if (r.pkT <= 0) {
    r.pkT = 6.5;
    if (r.pickups.length < 3) {
      for (let tries = 0; tries < 25; tries++) {
        const x = 90 + Math.random() * (W - 180), y = 90 + Math.random() * (H - 180);
        if (r.crates.some(q => x > q.x - 34 && x < q.x + q.w + 34 && y > q.y - 34 && y < q.y + q.h + 34)) continue;
        if (r.pickups.some(q => Math.hypot(q.x - x, q.y - y) < 110)) continue;
        if (live.some(q => Math.hypot(q.x - x, q.y - y) < 70)) continue;
        r.pickups.push({ x: Math.round(x), y: Math.round(y), t: Math.floor(Math.random() * 3) });
        break;
      }
    }
  }
  for (const p of live) {
    if (!p.alive) continue;
    for (let i = r.pickups.length - 1; i >= 0; i--) {
      const q = r.pickups[i];
      if (Math.hypot(p.x - q.x, p.y - q.y) < R + 24) {
        if (q.t === 0) p.hp = Math.min(HP, p.hp + 3);
        else if (q.t === 1) p.hasteT = 5.5;
        else p.rapidT = 6;
        r.ev.push(['pickup', rd(q.x), rd(q.y), p.hue, q.t, p.id]);
        r.pickups.splice(i, 1);
      }
    }
  }

  // Computer-Bots plaudern im Chat
  if (r.botChatT > 0) r.botChatT -= dt;
  else {
    const bots = live.filter(q => q.bot);
    if (bots.length) { const b = bots[(Math.random() * bots.length) | 0]; roomChat(r, b.id, b.name, b.hue, botLine(b.plan)); }
    r.botChatT = 7 + Math.random() * 6;
  }

  // Sturmzone: ab 42 s schrumpft die sichere Fläche. Draußen gibt es Schaden.
  const STORM_T = 42;
  if (r.rt > STORM_T) {
    const kz = Math.min(1, (r.rt - STORM_T) / (ROUND_T - STORM_T));
    const zr = 600 - kz * 470;
    r.zone = zr;
    for (const p of live) {
      if (!p.alive) continue;
      const dx = W / 2 - p.x, dy = H / 2 - p.y, d = Math.hypot(dx, dy) || 1;
      if (d > zr) {
        p.vx += dx / d * 620 * dt; p.vy += dy / d * 620 * dt;
        p.stormT += dt;
        if (p.stormT >= 1.0) {
          p.stormT = 0; p.hp -= 1;
          r.ev.push(['hit', rd(p.x), rd(p.y), 25]);
          if (p.hp <= 0) { p.hp = 0; p.alive = false; p.vx = 0; p.vy = 0; r.ev.push(['ko', rd(p.x), rd(p.y), p.hue]); }
        }
      } else p.stormT = Math.max(0, p.stormT - dt * 2);
    }
  } else r.zone = 0;

  // Rundenende
  if (r.ph === 'playing') {
    const alive = [...r.ps.values()].filter(p => p.alive);
    if (r.mode === 'team') {
      const teams = new Set(alive.map(p => p.team));
      if (teams.size <= 1) endRound(r, null, teams.size === 1 ? [...teams][0] : null);
      else if (r.rt >= ROUND_T) {
        const sum = [0, 0];
        for (const p of alive) sum[p.team] += p.hp;
        endRound(r, null, sum[0] === sum[1] ? null : (sum[0] > sum[1] ? 0 : 1));
      }
    } else {
      if (alive.length <= 1) endRound(r, alive[0] || null, null);
      else if (r.rt >= ROUND_T) {
        alive.sort((a, b) => b.hp - a.hp);
        endRound(r, alive[0].hp === alive[1].hp ? null : alive[0], null);
      }
    }
  }

  if (r.tick % SEND_EVERY === 0 || r.force) broadcast(r);
}

// ---------- Verbindungen ----------
wss.on('connection', ws => {
  let r = null, p = null;

  ws.on('message', async buf => {
    let d; try { d = JSON.parse(buf); } catch (e) { return; }

    if (!r) {
      if (d.t !== 'join') return;
      const name = cleanText(d.name, 14) || 'Spieler';
      const rn = cleanText(d.room, 20).toLowerCase().replace(/[^a-z0-9äöüß_-]/g, '') || 'duell';
      const rr = room(rn);
      if (rr.ph !== 'lobby') return send(ws, { t: 'full', msg: 'In diesem Raum läuft gerade ein Duell. Versuche es gleich nochmal.' });
      if (rr.ps.size >= MAXP) return send(ws, { t: 'full', msg: 'Der Raum ist voll (maximal 4 Spieler).' });
      r = rr;
      const used = new Set([...r.ps.values()].map(q => q.slot));
      const slot = [0, 1, 2, 3].find(i => !used.has(i));
      p = mkPlayer(r, name, slot, ws, false);
      if (!r.ps.has(r.host)) r.host = p.id;
      send(ws, { t: 'welcome', id: p.id, room: r.name, chat: r.chat.slice(-20) });
      broadcast(r);
      return;
    }
    if (!p || !r.ps.has(p.id)) return;

    if (d.t === 'chat') {
      const text = cleanText(d.text, 160);
      if (!text) return;
      const now = Date.now();
      if (now - (p.chatAt || 0) < 350) return;
      p.chatAt = now;
      roomChat(r, p.id, p.name, p.hue, text);
    } else if (d.t === 'kick' && r.host === p.id && r.ph === 'lobby') {
      const id = Number(d.id);
      if (id && id !== p.id) {
        const q = r.ps.get(id);
        if (q) {
          if (q.ws) { send(q.ws, { t: 'kicked', msg: 'Der Host hat dich aus dem Raum entfernt.' }); try { q.ws.close(); } catch (e) {} }
          else { r.ps.delete(id); broadcast(r); }
        }
      }
    } else if (d.t === 'addbot' && r.host === p.id && r.ph === 'lobby' && r.ps.size < MAXP) {
      const used = new Set([...r.ps.values()].map(q => q.slot));
      const slot = [0, 1, 2, 3].find(i => !used.has(i));
      r.botN = (r.botN || 0) + 1;
      mkPlayer(r, 'Bot ' + r.botN, slot, null, true, BOT_PRESETS[(r.botN - 1) % BOT_PRESETS.length]);
      broadcast(r);
    } else if (d.t === 'setup' && r.host === p.id && r.ph === 'lobby') {
      if (MAPS.includes(d.map)) {
        r.map = d.map;
        r.crates = r.map === 'crates' ? mkCrates() : []; // Kisten schon im Hauptmenü zeigen
      }
      if (d.mode === 'team' || d.mode === 'ffa') r.mode = d.mode;
      broadcast(r);
    } else if (d.t === 'prompt') {
      const text = cleanText(d.text, 400);
      if (!text || p.thinking || r.ph === 'over') return;
      const now = Date.now();
      if (now - p.promptAt < 700) return;
      p.promptAt = now;
      p.thinking = true;
      broadcast(r);
      const res = await analyze(text);
      if (!r.ps.has(p.id)) return;
      p.thinking = false;
      p.prompt = text;
      p.plan = res.plan;
      p.source = res.source;
      p.note = res.note || '';
      p.armsOut = !!res.plan.armsOut;
      p.footLaser = res.plan.trickShot === 'foot_shoot';
      p.seqIdx = (res.plan.sequence && res.plan.sequence.length) ? 0 : -1; p.seqT = 0;
      broadcast(r);
    } else if (d.t === 'start' && r.host === p.id && r.ph === 'lobby') {
      if (r.ps.size < 2) return;
      if (![...r.ps.values()].every(q => q.plan && !q.thinking)) return;
      resetRound(r);
      r.ph = 'countdown';
      r.cd = 3.0;
      roomChat(r, 0, 'Arena', 200, 'Duell startet: ' + (r.mode === 'team' ? '2 gegen 2' : 'Jeder für sich') + ' · Map: ' + (MAP_LABEL[r.map] || r.map), true);
      broadcast(r);
    } else if (d.t === 'again' && r.ph === 'over') {
      // Nochmal darf jeder Spieler drücken
      resetRound(r);
      r.ph = 'countdown';
      r.cd = 3.0;
      broadcast(r);
    }
  });

  ws.on('close', () => {
    if (!r || !p) return;
    r.ps.delete(p.id);
    if (!r.ps.size) { rooms.delete(r.name); return; }
    if (r.host === p.id) { const h = [...r.ps.values()].find(q => !q.bot); r.host = h ? h.id : 0; }
    if (r.ph === 'playing' || r.ph === 'countdown') {
      if (r.ph === 'countdown') { r.ph = 'lobby'; r.cd = 0; }
      else { const alive = [...r.ps.values()].filter(q => q.alive); endRound(r, r.mode === 'team' ? null : (alive[0] || null), null); }
      r.force = false;
    }
    broadcast(r);
  });
});

// ---------- Simulations-Schleife ----------
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (r.ph !== 'playing' && r.ph !== 'countdown') { r.last = now; r.acc = 0; continue; }
    r.acc += Math.min(0.1, (now - r.last) / 1000);
    r.last = now;
    let guard = 0;
    while (r.acc >= DT && guard++ < 8) { r.acc -= DT; stepRoom(r); }
  }
}, 10);

srv.listen(PORT, () => console.log('Prompt-Roboter läuft auf Port ' + PORT));
