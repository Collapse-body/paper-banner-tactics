// Paper Banner Tactics — engine, AI, rendering and input.
// Initiative tactics: every unit acts once per round in speed order (the
// top bar). On your activation: move through blue tiles (terrain costs),
// then strike a red target — the forecast card prices the blow first.
import { W, H, TERRAIN, CLASSES, MAGIC, COMPANY, CHAPTERS } from './data.js';
import { sfx, setMuted, isMuted } from './audio.js';

const TILE = 64;
const cv = document.getElementById('board');
const ctx = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = (parseInt(params.get('seed') || '7', 10) || 7) >>> 0;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const key = (x, y) => x + ',' + y;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const inBoard = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

let G = null;          // game state
let anims = [];        // floating texts / flashes / slides
let busy = false;      // AI or animation in flight: input locked
let cursor = { x: 1, y: 4 };
let hover = null;

// ---------- setup ----------
function makeUnit(name, cls, side, x, y, carry) {
  const c = CLASSES[cls];
  const lv = carry ? carry.lv : 1;
  const bonus = lv - 1;
  return {
    id: name + side, name, cls, side, x, y, lv,
    maxhp: c.hp + bonus * 2, hp: carry ? Math.min(c.hp + bonus * 2, carry.hp + 8) : c.hp,
    atk: c.atk + bonus, def: c.def + Math.floor(bonus / 2),
    mov: c.mov, rng: c.rng, spd: c.spd, xp: carry ? carry.xp : 0,
    acted: false, movedTiles: 0, alive: true, flash: 0, px: x, py: y,
  };
}

function startChapter(idx, carry) {
  const ch = CHAPTERS[idx];
  const units = [];
  COMPANY.forEach((m, i) => {
    const [x, y] = ch.player[i];
    units.push(makeUnit(m.name, m.cls, 'p', x, y, carry && carry[m.name]));
  });
  ch.enemy.forEach(([cls, name, x, y]) => units.push(makeUnit(name, cls, 'e', x, y)));
  G = {
    idx, ch, units, round: 1, order: [], turn: 0, phase: 'play',
    selected: null, moveTiles: new Map(), targets: [], healTargets: [],
    movedFrom: null, log: [], kills: 0, losses: 0, over: null,
  };
  log(ch.intro, '');
  log('Objective: ' + ch.objective, 'good');
  newRound(true);
  $('title').classList.add('hidden');
  $('endscreen').classList.add('hidden');
  refresh();
}

function terrainAt(x, y) { return TERRAIN[G.ch.map[y][x]]; }
function unitAt(x, y) { return G.units.find(u => u.alive && u.x === x && u.y === y); }
function active() { return G.order[G.turn] || null; }

function newRound(first = false) {
  if (!first) {
    G.round++;
    for (const u of G.units) {
      if (!u.alive) continue;
      const t = terrainAt(u.x, u.y);
      if (t.heal && u.hp < u.maxhp) {
        const n = Math.min(t.heal, u.maxhp - u.hp);
        u.hp += n; floatText(u, '+' + n, '#2e6b1e');
        log(`${u.name} rests at the ${t.name.toLowerCase()} (+${n} HP).`, u.side === 'p' ? 'good' : '');
      }
    }
    log(`— Round ${G.round} —`, '');
  }
  for (const u of G.units) { u.acted = false; u.movedTiles = 0; }
  G.order = G.units.filter(u => u.alive)
    .sort((a, b) => b.spd - a.spd || (a.side === b.side ? 0 : a.side === 'p' ? -1 : 1));
  G.turn = 0;
  beginActivation();
}

function beginActivation() {
  while (G.turn < G.order.length && !G.order[G.turn].alive) G.turn++;
  if (G.turn >= G.order.length) { newRound(); return; }
  const u = active();
  u.movedTiles = 0;
  G.movedFrom = null;
  cursor = { x: u.x, y: u.y };
  if (u.side === 'p') {
    select(u);
    hint(`<b>${u.name}</b> (${CLASSES[u.cls].label}) — click a blue tile to move, ` +
         `a red enemy to strike, or Wait.`);
    sfx.turn();
  } else {
    G.selected = u; G.moveTiles = new Map(); G.targets = []; G.healTargets = [];
    hint(`Enemy turn — <b>${u.name}</b> (${CLASSES[u.cls].label}) is moving…`);
    refresh();
    if (!SHOT) setTimeout(() => aiAct(u), 620);
  }
  refresh();
}

// ---------- movement & targeting ----------
function reachable(u) {
  // Dijkstra over terrain costs; enemies block, allies can be passed.
  const best = new Map([[key(u.x, u.y), 0]]);
  const prev = new Map();
  const pq = [[0, u.x, u.y]];
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [cost, x, y] = pq.shift();
    if (cost > best.get(key(x, y))) continue;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inBoard(nx, ny)) continue;
      const t = terrainAt(nx, ny);
      if (t.cost >= 99) continue;
      const occ = unitAt(nx, ny);
      if (occ && occ.side !== u.side) continue;
      const nc = cost + t.cost;
      if (nc > u.mov) continue;
      if (nc < (best.get(key(nx, ny)) ?? 99)) {
        best.set(key(nx, ny), nc);
        prev.set(key(nx, ny), key(x, y));
        pq.push([nc, nx, ny]);
      }
    }
  }
  for (const k of [...best.keys()]) {
    const [x, y] = k.split(',').map(Number);
    const occ = unitAt(x, y);
    if (occ && occ !== u) best.delete(k); // cannot stop on another unit
  }
  return { tiles: best, prev };
}

function pathTo(prev, x, y) {
  const path = [];
  let k = key(x, y);
  while (k) { const [px, py] = k.split(',').map(Number); path.unshift({ x: px, y: py }); k = prev.get(k); }
  return path;
}

function targetsFrom(u, x, y) {
  return G.units.filter(v => v.alive && v.side !== u.side &&
    dist({ x, y }, v) >= u.rng[0] && dist({ x, y }, v) <= u.rng[1]);
}
function healTargetsFrom(u, x, y) {
  if (u.cls !== 'cleric') return [];
  return G.units.filter(v => v.alive && v.side === u.side && v !== u &&
    v.hp < v.maxhp && dist({ x, y }, v) >= 1 && dist({ x, y }, v) <= 2);
}

function select(u) {
  G.selected = u;
  const r = reachable(u);
  G.moveTiles = r.tiles; G.prev = r.prev;
  G.targets = targetsFrom(u, u.x, u.y);
  G.healTargets = healTargetsFrom(u, u.x, u.y);
  sfx.select();
  refresh();
}

// ---------- combat ----------
function forecast(att, def, fromX = att.x, fromY = att.y, moved = att.movedTiles) {
  const dt = terrainAt(def.x, def.y);
  let dmg = att.atk - def.def - (MAGIC.has(att.cls) ? 0 : dt.def);
  if (att.cls === 'rider' && moved >= 4) dmg += 3;      // charge
  dmg = Math.max(1, dmg);
  const hit = Math.max(35, Math.min(98, 90 - dt.avo - (def.spd - att.spd) * 2));
  const crit = att.spd - def.spd >= 4 ? 12 : 0;
  let counter = null;
  const d = dist({ x: fromX, y: fromY }, def);
  if (d >= def.rng[0] && d <= def.rng[1]) {
    const at = terrainAt(fromX, fromY);
    const cd = Math.max(1, def.atk - att.def - (MAGIC.has(def.cls) ? 0 : at.def));
    const ch = Math.max(35, Math.min(98, 90 - at.avo - (att.spd - def.spd) * 2));
    counter = { dmg: cd, hit: ch };
  }
  return { dmg, hit, crit, counter };
}

function strike(att, def) {
  const f = forecast(att, def);
  const roll = rnd() * 100;
  if (roll > f.hit) {
    floatText(def, 'MISS', '#555');
    log(`${att.name} strikes at ${def.name} — miss! (${f.hit}% to hit)`, att.side === 'p' ? 'bad' : 'good');
    sfx.miss();
    return;
  }
  const crit = rnd() * 100 < f.crit;
  const dmg = crit ? Math.ceil(f.dmg * 1.5) : f.dmg;
  def.hp -= dmg; def.flash = 1;
  floatText(def, (crit ? 'CRIT ' : '') + '-' + dmg, crit ? '#c46a1e' : '#a02c1e');
  log(`${att.name} hits ${def.name} for ${dmg}${crit ? ' (critical!)' : ''}. ` +
      `${def.name} ${Math.max(0, def.hp)}/${def.maxhp} HP.`,
      att.side === 'p' ? 'good' : 'bad');
  crit ? sfx.crit() : sfx.hit();
  gainXp(att, def.hp <= 0 ? 34 : 14);
  if (def.hp <= 0) kill(def, att);
}

function kill(u, by) {
  u.alive = false; u.hp = 0;
  floatText(u, 'FALLEN', '#333');
  log(`${u.name} falls${by ? ' to ' + by.name : ''}!`, u.side === 'p' ? 'bad' : 'good');
  sfx.death();
  if (u.side === 'e') G.kills++; else G.losses++;
}

function gainXp(u, n) {
  if (u.side !== 'p' || !u.alive) return;
  u.xp += n;
  if (u.xp >= 100) {
    u.xp -= 100; u.lv++; u.maxhp += 2; u.hp = Math.min(u.maxhp, u.hp + 6);
    u.atk += 1; if (u.lv % 2 === 0) u.def += 1;
    floatText(u, 'LEVEL ' + u.lv + '!', '#7a5c1e');
    log(`${u.name} reaches level ${u.lv}! (+ATK, +HP)`, 'good');
    sfx.level();
  }
}

function doAttack(att, def) {
  strike(att, def);
  if (def.alive && att.alive) {
    const f = forecast(att, def);
    if (f.counter) {
      log(`${def.name} counters!`, '');
      strike(def, att);
    }
  }
  endActivation();
}

function doHeal(att, ally) {
  const n = Math.min(11, ally.maxhp - ally.hp);
  ally.hp += n;
  floatText(ally, '+' + n, '#2e6b1e');
  log(`${att.name} mends ${ally.name} (+${n} HP).`, 'good');
  sfx.heal(); gainXp(att, 18);
  endActivation();
}

function checkEnd() {
  const pAlive = G.units.some(u => u.alive && u.side === 'p');
  const eAlive = G.units.some(u => u.alive && u.side === 'e');
  const seized = G.units.some(u => u.alive && u.side === 'p' && G.ch.map[u.y][u.x] === 'C');
  if (!pAlive) return finish(false, 'The banner falls');
  if (!eAlive) return finish(true, 'Rout complete');
  if (seized) return finish(true, 'Castle seized');
  return false;
}

function endActivation() {
  const u = active();
  if (u) u.acted = true;
  G.moveTiles = new Map(); G.targets = []; G.healTargets = []; G.movedFrom = null;
  refresh();
  if (checkEnd()) return;
  G.turn++;
  setTimeout(beginActivation, SHOT ? 0 : 380);
}

function finish(won, how) {
  G.over = { won, how };
  const standing = G.units.filter(u => u.alive && u.side === 'p');
  const last = G.idx >= CHAPTERS.length - 1;
  won ? sfx.win() : sfx.lose();
  const carry = {};
  for (const u of G.units) if (u.side === 'p')
    carry[u.name] = { lv: u.lv, xp: u.xp, hp: u.alive ? u.hp : Math.ceil(u.maxhp / 2) };
  $('endpanel').innerHTML = `
    <div class="banner">${won ? '⚑ ⚑ ⚑' : '✕ ✕ ✕'}</div>
    <h2>${won ? (last ? 'The valley unfolds!' : 'Chapter won — ' + how) : 'Defeat — ' + how}</h2>
    <p class="sub">${won
      ? (last ? 'Captain Harrow\'s ledger is torn, the tolls are ash, and the paper banner flies over every ford. The campaign is complete.'
              : 'The company folds its banner, mends its paper, and marches on. Wounds partly heal between chapters.')
      : 'The Ashen Company keeps its tolls — for now. Re-fold the map and try a different road.'}</p>
    <div class="vstats">
      <div><b>${G.round}</b><span>ROUNDS</span></div>
      <div><b>${G.kills}</b><span>ENEMIES FELLED</span></div>
      <div><b>${standing.length}/6</b><span>STILL STANDING</span></div>
      <div><b>${Math.max(...standing.map(u => u.lv), 1)}</b><span>HIGHEST LEVEL</span></div>
    </div>
    <button class="bigbtn" id="btn-next">${won ? (last ? 'Play the campaign again' : 'Next chapter →') : 'Retry chapter'}</button>`;
  $('endscreen').classList.remove('hidden');
  $('btn-next').onclick = () => {
    if (won && !last) startChapter(G.idx + 1, carry);
    else if (won) startChapter(0, null);
    else startChapter(G.idx, null);
  };
  refresh();
  return true;
}

// ---------- enemy AI ----------
function aiAct(u) {
  if (!G || G.over || !u.alive) return;
  busy = true;
  const { tiles, prev } = reachable(u);
  let best = null;
  for (const k of tiles.keys()) {
    const [x, y] = k.split(',').map(Number);
    const moved = pathTo(prev, x, y).length - 1;
    for (const t of targetsFrom(u, x, y)) {
      const f = forecast(u, t, x, y, moved);
      let score = f.dmg * f.hit / 100 + (f.dmg >= t.hp ? 30 : 0) + (t.cls === 'cleric' ? 4 : 0);
      if (f.counter) score -= f.counter.dmg * f.counter.hit / 140;
      score += terrainAt(x, y).def * 0.7;
      if (!best || score > best.score) best = { x, y, target: t, score };
    }
  }
  if (!best) {
    // Advance on the nearest banner soldier; the captain holds the castle
    // until round 3 or until someone comes within 4 tiles.
    const foes = G.units.filter(v => v.alive && v.side === 'p');
    const near = Math.min(...foes.map(v => dist(u, v)));
    if (u.cls === 'captain' && G.round < 3 && near > 4) {
      log(`${u.name} holds the castle gate, watching.`, '');
      busy = false; endActivation(); return;
    }
    let bs = -1e9;
    for (const k of tiles.keys()) {
      const [x, y] = k.split(',').map(Number);
      const d = Math.min(...foes.map(v => Math.abs(v.x - x) + Math.abs(v.y - y)));
      const score = -d * 10 + terrainAt(x, y).def * 2 + terrainAt(x, y).avo / 10;
      if (score > bs) { bs = score; best = { x, y, target: null }; }
    }
  }
  const path = pathTo(prev, best.x, best.y);
  slide(u, path, () => {
    u.x = best.x; u.y = best.y; u.movedTiles = path.length - 1;
    busy = false;
    if (best.target && best.target.alive) doAttack(u, best.target);
    else endActivation();
  });
}

function slide(u, path, done) {
  if (SHOT || path.length < 2) { u.px = path.at(-1).x; u.py = path.at(-1).y; done(); return; }
  sfx.move();
  anims.push({ kind: 'slide', u, path, t: 0, done });
}

// ---------- rendering ----------
function floatText(u, text, col) {
  anims.push({ kind: 'text', x: u.x, y: u.y, text, col, t: 0 });
}
function log(msg, cls) {
  G.log.unshift({ msg, cls });
  G.log = G.log.slice(0, 30);
}
function hint(html) { $('hint').innerHTML = html; }

function drawTerrain(x, y, now) {
  const ch = G.ch.map[y][x], t = TERRAIN[ch];
  const px = x * TILE, py = y * TILE;
  ctx.fillStyle = t.col[(x + y) % 2];
  ctx.fillRect(px, py, TILE, TILE);
  // deterministic speckle so the meadow is not flat
  ctx.fillStyle = 'rgba(255,255,255,.07)';
  const s = ((x * 31 + y * 17) % 5);
  ctx.fillRect(px + 8 + s * 9, py + 12 + s * 7, 7, 3);
  ctx.fillRect(px + 40 - s * 6, py + 44 - s * 5, 6, 3);
  if (ch === 'F') {
    for (const [ox, oy, r] of [[20, 38, 15], [42, 30, 18], [30, 48, 13]]) {
      ctx.fillStyle = '#5a4028'; ctx.fillRect(px + ox - 2, py + oy, 4, 10);
      ctx.fillStyle = '#2f6134';
      ctx.beginPath(); ctx.moveTo(px + ox, py + oy - r - 12);
      ctx.lineTo(px + ox - r * .72, py + oy + 2); ctx.lineTo(px + ox + r * .72, py + oy + 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3c7a42';
      ctx.beginPath(); ctx.moveTo(px + ox, py + oy - r - 12);
      ctx.lineTo(px + ox - r * .45, py + oy - 2); ctx.lineTo(px + ox + r * .45, py + oy - 2);
      ctx.closePath(); ctx.fill();
    }
  } else if (ch === 'M') {
    ctx.fillStyle = '#6f6c60';
    ctx.beginPath(); ctx.moveTo(px + 6, py + 54); ctx.lineTo(px + 32, py + 10);
    ctx.lineTo(px + 58, py + 54); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7d7a6e';
    ctx.beginPath(); ctx.moveTo(px + 32, py + 10); ctx.lineTo(px + 58, py + 54);
    ctx.lineTo(px + 32, py + 54); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f4f6f2';
    ctx.beginPath(); ctx.moveTo(px + 32, py + 10); ctx.lineTo(px + 24, py + 24);
    ctx.lineTo(px + 29, py + 21); ctx.lineTo(px + 33, py + 26); ctx.lineTo(px + 38, py + 21);
    ctx.lineTo(px + 40, py + 24); ctx.closePath(); ctx.fill();
  } else if (ch === 'W') {
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const wy = py + 16 + i * 17, off = SHOT ? 0 : Math.sin(now / 700 + x + i) * 3;
      ctx.beginPath();
      ctx.moveTo(px + 8 + off, wy);
      ctx.quadraticCurveTo(px + 20 + off, wy - 5, px + 32 + off, wy);
      ctx.quadraticCurveTo(px + 44 + off, wy + 5, px + 56 + off, wy);
      ctx.stroke();
    }
  } else if (ch === 'B') {
    ctx.fillStyle = '#3f7fae'; ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = '#b08a5c'; ctx.fillRect(px, py + 12, TILE, 40);
    ctx.strokeStyle = '#7d5c36'; ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(px + i * 16, py + 12); ctx.lineTo(px + i * 16, py + 52); ctx.stroke(); }
    ctx.fillStyle = '#8a683f'; ctx.fillRect(px, py + 10, TILE, 5); ctx.fillRect(px, py + 49, TILE, 5);
  } else if (ch === 'V') {
    for (const [ox, oy] of [[14, 26], [36, 34]]) {
      ctx.fillStyle = '#f0e2c0'; ctx.fillRect(px + ox, py + oy, 20, 16);
      ctx.fillStyle = '#b23a2e';
      ctx.beginPath(); ctx.moveTo(px + ox - 3, py + oy); ctx.lineTo(px + ox + 10, py + oy - 11);
      ctx.lineTo(px + ox + 23, py + oy); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5a4028'; ctx.fillRect(px + ox + 7, py + oy + 7, 6, 9);
    }
  } else if (ch === 'C') {
    ctx.fillStyle = '#8f8a80'; ctx.fillRect(px + 10, py + 18, 44, 38);
    ctx.fillStyle = '#7c776d';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 10 + i * 12, py + 10, 8, 10);
    ctx.fillStyle = '#6d685f'; ctx.fillRect(px + 24, py + 2, 16, 22);
    ctx.fillStyle = '#b23a2e';
    ctx.beginPath(); ctx.moveTo(px + 32, py + 2); ctx.lineTo(px + 46, py + 6); ctx.lineTo(px + 32, py + 11);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a352c';
    ctx.beginPath(); ctx.arc(px + 32, py + 56, 9, Math.PI, 0); ctx.fill();
    ctx.fillRect(px + 23, py + 44, 18, 12);
    ctx.fillStyle = '#ffd75e'; ctx.fillRect(px + 29, py + 28, 6, 8);
  } else if (ch === 'R') {
    ctx.fillStyle = 'rgba(122,92,30,.25)';
    ctx.fillRect(px + 6, py + 28, 10, 4); ctx.fillRect(px + 28, py + 36, 10, 4); ctx.fillRect(px + 48, py + 26, 10, 4);
  }
  ctx.strokeStyle = 'rgba(30,50,30,.28)'; ctx.lineWidth = 1;
  ctx.strokeRect(px + .5, py + .5, TILE - 1, TILE - 1);
}

function drawUnit(u, now) {
  const px = u.px * TILE + TILE / 2, py = u.py * TILE + TILE / 2;
  const mine = u.side === 'p';
  const main = mine ? '#1f7a8c' : '#b23a2e';
  const dark = mine ? '#14525e' : '#7e271c';
  const bob = SHOT ? 0 : Math.sin(now / 480 + u.x * 2 + u.y) * 1.6;
  // shadow + team ring
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath(); ctx.ellipse(px, py + 22, 19, 6, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = u === active() && !G.over ? '#ffd75e' : 'rgba(255,255,255,.85)';
  ctx.lineWidth = u === active() && !G.over ? 3.5 : 2;
  ctx.beginPath(); ctx.ellipse(px, py + 21, 20, 7, 0, 0, 7); ctx.stroke();
  const by = py + bob;
  // banner pole + flag
  ctx.strokeStyle = '#5a4028'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(px - 15, by + 16); ctx.lineTo(px - 15, by - 26); ctx.stroke();
  ctx.fillStyle = main;
  ctx.beginPath(); ctx.moveTo(px - 15, by - 26); ctx.lineTo(px - 1, by - 21);
  ctx.lineTo(px - 15, by - 15); ctx.closePath(); ctx.fill();
  // body cloak
  ctx.fillStyle = u.flash > 0 ? '#fff' : main;
  ctx.beginPath();
  ctx.moveTo(px - 13, by + 20); ctx.quadraticCurveTo(px - 15, by - 4, px - 6, by - 10);
  ctx.lineTo(px + 6, by - 10); ctx.quadraticCurveTo(px + 15, by - 4, px + 13, by + 20);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = u.flash > 0 ? '#ffe' : dark;
  ctx.beginPath();
  ctx.moveTo(px, by - 10); ctx.lineTo(px + 6, by - 10);
  ctx.quadraticCurveTo(px + 15, by - 4, px + 13, by + 20); ctx.lineTo(px, by + 20);
  ctx.closePath(); ctx.fill();
  // head + helm/hood
  ctx.fillStyle = '#f2c99a';
  ctx.beginPath(); ctx.arc(px, by - 16, 8.5, 0, 7); ctx.fill();
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(px, by - 18, 9, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
  ctx.fillRect(px - 9, by - 19, 18, 3.4);
  // class weapon / emblem
  ctx.strokeStyle = '#e8e2d0'; ctx.fillStyle = '#ffd75e'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  if (u.cls === 'blade' || u.cls === 'brute' || u.cls === 'captain') {
    ctx.beginPath(); ctx.moveTo(px + 10, by + 8); ctx.lineTo(px + 20, by - 12); ctx.stroke();
    ctx.strokeStyle = '#c8a24a'; ctx.beginPath(); ctx.moveTo(px + 7, by + 3); ctx.lineTo(px + 14, by + 8); ctx.stroke();
    if (u.cls === 'captain') { ctx.fillStyle = '#ffd75e'; ctx.fillRect(px - 8, by - 30, 16, 5); }
  } else if (u.cls === 'archer') {
    ctx.strokeStyle = '#8a683f'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(px + 13, by - 2, 13, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.4;
    const ax = px + 13 + Math.cos(1.25) * 13, ay = by - 2 + Math.sin(1.25) * 13;
    const bx = px + 13 + Math.cos(-1.25) * 13, byy = by - 2 + Math.sin(-1.25) * 13;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, byy); ctx.stroke();
  } else if (u.cls === 'rider') {
    ctx.fillStyle = mine ? '#6b4a2a' : '#4e3423';
    ctx.beginPath(); ctx.ellipse(px, by + 15, 20, 9, 0, 0, 7); ctx.fill();      // horse body
    ctx.beginPath(); ctx.moveTo(px + 14, by + 12); ctx.lineTo(px + 24, by - 2);
    ctx.lineTo(px + 29, by + 2); ctx.lineTo(px + 20, by + 16); ctx.closePath(); ctx.fill(); // neck+head
    ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(px + 8, by + 6); ctx.lineTo(px + 26, by - 16); ctx.stroke(); // lance
  } else if (u.cls === 'mage' || u.cls === 'hexer') {
    ctx.strokeStyle = '#5a4028'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(px + 12, by + 16); ctx.lineTo(px + 16, by - 20); ctx.stroke();
    ctx.fillStyle = u.cls === 'mage' ? '#7ee2ff' : '#c792ff';
    ctx.beginPath(); ctx.arc(px + 16, by - 23, 5.5, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.beginPath(); ctx.arc(px + 14.5, by - 24.5, 1.8, 0, 7); ctx.fill();
  } else if (u.cls === 'cleric') {
    ctx.strokeStyle = '#f6efdb'; ctx.lineWidth = 4.4;
    ctx.beginPath(); ctx.moveTo(px + 13, by - 14); ctx.lineTo(px + 13, by + 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + 6, by - 8); ctx.lineTo(px + 20, by - 8); ctx.stroke();
  }
  if (u.acted && u !== active()) { ctx.fillStyle = 'rgba(20,30,20,.34)'; ctx.fillRect(u.px * TILE, u.py * TILE, TILE, TILE); }
  // name + HP
  ctx.font = 'bold 12.5px Georgia'; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  const label = u.name + (u.lv > 1 ? ' Lv' + u.lv : '');
  const tw = ctx.measureText(label).width + 10;
  ctx.beginPath(); ctx.roundRect(px - tw / 2, py - 44, tw, 16, 8); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillText(label, px, py - 32);
  const bw = 46, frac = Math.max(0, u.hp / u.maxhp);
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(px - bw / 2 - 1, py + 25, bw + 2, 8);
  ctx.fillStyle = frac > .5 ? '#58c14a' : frac > .25 ? '#e8a13a' : '#e04a3a';
  ctx.fillRect(px - bw / 2, py + 26, bw * frac, 6);
  ctx.font = 'bold 10.5px Georgia'; ctx.fillStyle = '#fff';
  ctx.fillText(u.hp + '/' + u.maxhp, px, py + 32);
}

function draw(now) {
  if (!G) return;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) drawTerrain(x, y, now);
  const u = active();
  const myTurn = u && u.side === 'p' && !G.over;
  if (myTurn) {
    // attack reach (red wash) under move tiles' edges
    const reach = new Set();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      for (const k of G.moveTiles.keys()) {
        const [mx, my] = k.split(',').map(Number);
        const d = Math.abs(mx - x) + Math.abs(my - y);
        if (d >= u.rng[0] && d <= u.rng[1]) { reach.add(key(x, y)); break; }
      }
    }
    ctx.fillStyle = 'rgba(224,74,58,.26)';
    for (const k of reach) { const [x, y] = k.split(',').map(Number); ctx.fillRect(x * TILE, y * TILE, TILE, TILE); }
    ctx.fillStyle = 'rgba(70,150,255,.30)';
    for (const k of G.moveTiles.keys()) {
      const [x, y] = k.split(',').map(Number);
      if (x === u.x && y === u.y) continue;
      ctx.fillRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4);
    }
    ctx.strokeStyle = 'rgba(180,220,255,.9)'; ctx.lineWidth = 2;
    for (const k of G.moveTiles.keys()) {
      const [x, y] = k.split(',').map(Number);
      ctx.strokeRect(x * TILE + 2.5, y * TILE + 2.5, TILE - 5, TILE - 5);
    }
    for (const t of G.targets) {
      ctx.strokeStyle = '#ff5a3a'; ctx.lineWidth = 3.4;
      ctx.strokeRect(t.x * TILE + 3, t.y * TILE + 3, TILE - 6, TILE - 6);
      ctx.fillStyle = '#ff5a3a'; ctx.font = 'bold 17px Georgia'; ctx.textAlign = 'center';
      ctx.fillText('⚔', t.x * TILE + TILE - 12, t.y * TILE + 20);
    }
    for (const t of G.healTargets) {
      ctx.strokeStyle = '#58c14a'; ctx.lineWidth = 3.4;
      ctx.strokeRect(t.x * TILE + 3, t.y * TILE + 3, TILE - 6, TILE - 6);
    }
  }
  const sorted = [...G.units].filter(v => v.alive).sort((a, b) => a.py - b.py);
  for (const v of sorted) drawUnit(v, now);
  // cursor
  if (!G.over) {
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 3;
    const c = hover || cursor, inset = 1.5 + (SHOT ? 0 : Math.sin(now / 260) * 1.2);
    ctx.strokeRect(c.x * TILE + inset, c.y * TILE + inset, TILE - inset * 2, TILE - inset * 2);
  }
  for (const a of anims) {
    if (a.kind === 'text') {
      ctx.font = 'bold 21px Georgia'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      const tx = a.x * TILE + TILE / 2, ty = a.y * TILE + 8 - a.t * 34;
      ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 4;
      ctx.strokeText(a.text, tx, ty);
      ctx.fillStyle = a.col === '#555' ? '#ddd' : a.col;
      ctx.fillText(a.text, tx, ty);
    }
  }
}

function tick(now) {
  for (const a of [...anims]) {
    if (a.kind === 'text') { a.t += 0.016; if (a.t > 1.15) anims = anims.filter(v => v !== a); }
    if (a.kind === 'slide') {
      a.t += 0.09;
      const i = Math.min(a.path.length - 1, Math.floor(a.t));
      const f = Math.min(1, a.t - i);
      const p0 = a.path[i], p1 = a.path[Math.min(a.path.length - 1, i + 1)];
      a.u.px = p0.x + (p1.x - p0.x) * f; a.u.py = p0.y + (p1.y - p0.y) * f;
      if (a.t >= a.path.length - 1) {
        anims = anims.filter(v => v !== a);
        a.u.px = a.path.at(-1).x; a.u.py = a.path.at(-1).y;
        a.done();
      }
    }
  }
  if (G) for (const u of G.units) if (u.flash > 0) u.flash = Math.max(0, u.flash - 0.06);
  draw(now);
  requestAnimationFrame(tick);
}

// ---------- side panel / top bar ----------
function refresh() {
  if (!G) return;
  $('chapter').textContent = G.ch.title;
  $('objective').textContent = '⚑ ' + G.ch.objective;
  $('round').textContent = 'Round ' + G.round;
  const order = $('order');
  order.innerHTML = '<span class="lbl">TURN ORDER</span>' + G.order.map((u, i) => `
    <div class="chip ${u.side} ${i === G.turn && !G.over ? 'active' : ''} ${u.acted || !u.alive ? 'done' : ''}">
      <span class="dot">${CLASSES[u.cls].glyph}</span>${u.name}
      <span class="hp">${u.alive ? u.hp : '✕'}</span></div>`).join('');
  const focus = (hover && unitAt(hover.x, hover.y)) || G.selected || active();
  if (focus) {
    const c = CLASSES[focus.cls], t = terrainAt(focus.x, focus.y);
    const frac = Math.max(0, focus.hp / focus.maxhp);
    $('unitcard').innerHTML = `
      <h2>${focus.name} <span class="cls">${c.label} · Lv ${focus.lv}</span>
        <span class="side" style="color:${focus.side === 'p' ? '#1f7a8c' : '#b23a2e'}">
        ${focus.side === 'p' ? '⚑ PAPER BANNER' : 'ASHEN COMPANY'}</span></h2>
      <p class="blurb">${c.blurb}</p>
      <div class="hpbar ${frac <= .35 ? 'low' : ''}"><i style="width:${frac * 100}%"></i></div>
      <div class="stats">
        <div><b>${focus.hp}/${focus.maxhp}</b><span>HP</span></div>
        <div><b>${focus.atk}</b><span>ATK</span></div>
        <div><b>${focus.def}</b><span>DEF</span></div>
        <div><b>${focus.mov}</b><span>MOVE</span></div>
        <div><b>${focus.rng[0] === focus.rng[1] ? focus.rng[0] : focus.rng[0] + '–' + focus.rng[1]}</b><span>RANGE</span></div>
        <div><b>${focus.spd}</b><span>SPEED</span></div>
      </div>
      <p id="terrainline">Standing on <b>${t.name}</b>${t.def ? ` — +${t.def} defence, ${t.avo}% evade` : ''}${t.heal ? `, heals ${t.heal}/round` : ''}${focus.side === 'p' ? ` · XP ${focus.xp}/100` : ''}</p>`;
  }
  refreshForecast();
  $('logbody').innerHTML = G.log.slice(0, 9).reverse()
    .map(l => `<p class="${l.cls}">${l.msg}</p>`).join('');
  const u = active();
  const mine = u && u.side === 'p' && !G.over && !busy;
  $('btn-wait').disabled = !mine;
  $('btn-undo').disabled = !(mine && G.movedFrom);
  $('status').textContent = G.over ? (G.over.won ? 'Victory' : 'Defeat')
    : u ? `${u.name}'s activation, round ${G.round}` : '';
}

function refreshForecast() {
  const u = active();
  const box = $('forecast');
  const target = hover && unitAt(hover.x, hover.y);
  if (u && u.side === 'p' && target && G.targets.includes(target)) {
    const f = forecast(u, target);
    const lethal = f.dmg >= target.hp;
    box.innerHTML = `<h3>⚔ FORECAST — ${u.name} → ${target.name}</h3>
      <div class="row"><span>Damage</span><span class="big">${f.dmg}${lethal ? ' — lethal!' : ''}</span></div>
      <div class="row"><span>Hit chance</span><span class="big">${f.hit}%</span></div>
      ${f.crit ? `<div class="row"><span>Critical</span><span>${f.crit}% for ${Math.ceil(f.dmg * 1.5)}</span></div>` : ''}
      <div class="row"><span>Counter</span><span>${f.counter
        ? f.counter.dmg + ' dmg · ' + f.counter.hit + '% hit' : 'none — out of their range'}</span></div>
      <p class="dim">Click ${target.name} to commit the attack.</p>`;
  } else if (u && u.side === 'p' && target && G.healTargets.includes(target)) {
    box.innerHTML = `<h3>✚ MEND — ${u.name} → ${target.name}</h3>
      <div class="row"><span>Heals</span><span class="big">${Math.min(11, target.maxhp - target.hp)} HP</span></div>
      <p class="dim">Click ${target.name} to mend them.</p>`;
  } else if (u && u.side === 'p') {
    box.innerHTML = `<h3>⚔ FORECAST</h3>
      <p class="dim">Blue tiles are ${u.name}'s move (terrain costs apply);
      the red wash is everywhere ${u.name} can strike after moving.
      Hover a red-outlined enemy to price the blow — damage, hit chance
      and counter — before you commit.</p>`;
  } else if (u) {
    const f = null;
    box.innerHTML = `<h3>ENEMY ACTIVATION</h3>
      <p class="dim">${u.name} (${CLASSES[u.cls].label}) moves ${u.mov},
      strikes at range ${u.rng[0] === u.rng[1] ? u.rng[0] : u.rng[0] + '–' + u.rng[1]}.
      Forests and peaks blunt the blow.</p>`;
  }
}

// ---------- input ----------
function tileFromEvent(e) {
  const r = cv.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) / r.width * W);
  const y = Math.floor((e.clientY - r.top) / r.height * H);
  return inBoard(x, y) ? { x, y } : null;
}

function actOnTile(x, y) {
  const u = active();
  if (!u || u.side !== 'p' || busy || G.over) return;
  cursor = { x, y };
  const occ = unitAt(x, y);
  if (occ && G.targets.includes(occ)) { busy = true; doAttack(u, occ); busy = false; return; }
  if (occ && G.healTargets.includes(occ)) { doHeal(u, occ); return; }
  if (G.moveTiles.has(key(x, y)) && !(x === u.x && y === u.y)) {
    const from = { x: u.x, y: u.y };
    const path = pathTo(G.prev, x, y);
    busy = true;
    slide(u, path, () => {
      busy = false;
      u.x = x; u.y = y; u.movedTiles = path.length - 1;
      G.movedFrom = from;
      G.moveTiles = new Map([[key(x, y), 0]]);
      G.targets = targetsFrom(u, x, y);
      G.healTargets = healTargetsFrom(u, x, y);
      if (checkEnd()) { refresh(); return; }   // seized the castle
      hint(G.targets.length
        ? `<b>${u.name}</b> moved — click a red enemy to strike, or Wait. Esc undoes.`
        : `<b>${u.name}</b> moved — no target in range. Wait, or Esc to undo.`);
      refresh();
    });
    return;
  }
  if (occ) { hover = { x, y }; refresh(); }
}

cv.addEventListener('mousemove', (e) => {
  const t = tileFromEvent(e);
  if (t && (!hover || hover.x !== t.x || hover.y !== t.y)) { hover = t; cursor = t; refresh(); }
});
cv.addEventListener('mouseleave', () => { hover = null; refresh(); });
cv.addEventListener('click', (e) => {
  const t = tileFromEvent(e);
  if (t) actOnTile(t.x, t.y);
});

function undoMove() {
  const u = active();
  if (!u || u.side !== 'p' || !G.movedFrom || busy) return;
  u.x = G.movedFrom.x; u.y = G.movedFrom.y; u.px = u.x; u.py = u.y;
  u.movedTiles = 0; G.movedFrom = null;
  select(u);
  hint(`<b>${u.name}</b> — click a blue tile to move, a red enemy to strike, or Wait.`);
}

$('btn-wait').onclick = () => {
  const u = active();
  if (u && u.side === 'p' && !busy && !G.over) { log(`${u.name} waits, banner planted.`, ''); endActivation(); }
};
$('btn-undo').onclick = undoMove;
$('btn-restart').onclick = () => startChapter(G ? G.idx : 0, null);
$('btn-title').onclick = () => { $('title').classList.remove('hidden'); $('endscreen').classList.add('hidden'); };
$('btn-mute').onclick = () => {
  setMuted(!isMuted());
  $('btn-mute').textContent = 'Sound: ' + (isMuted() ? 'off' : 'on');
};
$('btn-start').onclick = () => startChapter(0, null);

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (!$('title').classList.contains('hidden')) {
    if (k === 'enter' || k === ' ') { e.preventDefault(); startChapter(0, null); }
    return;
  }
  const dirs = { arrowup: [0,-1], w: [0,-1], arrowdown: [0,1], s: [0,1],
                 arrowleft: [-1,0], a: [-1,0], arrowright: [1,0], d: [1,0] };
  if (dirs[k]) {
    e.preventDefault();
    cursor = { x: Math.max(0, Math.min(W - 1, cursor.x + dirs[k][0])),
               y: Math.max(0, Math.min(H - 1, cursor.y + dirs[k][1])) };
    hover = { ...cursor }; refresh();
  } else if (k === 'enter') { e.preventDefault(); actOnTile(cursor.x, cursor.y); }
  else if (k === ' ') { e.preventDefault(); $('btn-wait').click(); }
  else if (k === 'escape') undoMove();
  else if (k === 'm') $('btn-mute').click();
});

// fit the 1280x800 stage into any window
function fit() {
  const s = Math.min(innerWidth / 1280, innerHeight / 800);
  $('stage').style.transform = `scale(${s})`;
}
addEventListener('resize', fit); fit();

// title-screen class cards
$('classrow').innerHTML = ['blade', 'archer', 'rider', 'mage', 'cleric'].map(cls => {
  const c = CLASSES[cls];
  return `<div class="classcard"><div class="dot">${c.glyph}</div><b>${c.label}</b>
    Move ${c.mov} · Range ${c.rng[0] === c.rng[1] ? c.rng[0] : c.rng[0] + '–' + c.rng[1]}<br>${c.blurb}</div>`;
}).join('');

// ---------- screenshot staging: real states, deterministically posed ----------
function stageShot(name) {
  if (name === 'title') { startChapter(0, null); $('title').classList.remove('hidden'); return; }
  if (name === 'battle') {
    startChapter(1, null);
    // mid-battle: round 3, wounds on both sides, company pushed to the road
    const put = (n, x, y, hp) => { const u = G.units.find(v => v.name === n);
      u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; };
    put('Wren', 5, 4, 19); put('Tova', 4, 3, 15); put('Bram', 6, 4, 17);
    put('Ilya', 4, 5, 17); put('Sella', 3, 4, 19); put('Odo', 5, 3, 21);
    put('Marn', 7, 4, 14); put('Garr', 8, 4, 22); put('Voss', 9, 5, 16);
    G.round = 3; G.kills = 1;
    G.log = [];
    log('Objective: ' + G.ch.objective, 'good');
    log('— Round 3 —', '');
    log('Tova hits Pell for 7. Pell 12/19 HP.', 'good');
    log('Voss hits Bram for 6. Bram 17/23 HP.', 'bad');
    log('Ilya hits Garr for 9 — magic ignores the pines. Garr 21/30 HP.', 'good');
    newRoundOrderOnly();
    // make it Bram's activation with his move + charge reach showing
    setActive('Bram');
    hover = { x: 7, y: 4 }; cursor = { x: 7, y: 4 };
    hint('<b>Bram</b> (Rider) — click a blue tile to move, a red enemy to strike, or Wait.');
    refresh(); return;
  }
  if (name === 'range') {
    startChapter(0, null);
    const put = (n, x, y, hp) => { const u = G.units.find(v => v.name === n);
      u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; };
    put('Wren', 5, 4, 22); put('Tova', 4, 4, 19); put('Bram', 3, 6, 23);
    put('Ilya', 3, 3, 17); put('Sella', 2, 5, 19); put('Odo', 4, 2, 26);
    put('Garr', 8, 3, 24); put('Marn', 7, 4, 20);
    G.round = 2;
    G.log = [];
    log('Objective: ' + G.ch.objective, 'good');
    log('— Round 2 —', '');
    log('Wren holds the bridge. The castle banner is in sight.', 'good');
    newRoundOrderOnly();
    setActive('Tova');           // archer: blue move tiles + red 2–3 range wash
    hover = { x: 7, y: 4 }; cursor = { x: 7, y: 4 };
    // Tova at (4,4) to Marn (7,4) is range 3: forecast shows
    hint('<b>Tova</b> (Archer) — blue is her move, red wash her 2–3 tile range. Forecast prices the shot.');
    refresh(); return;
  }
  if (name === 'victory') {
    startChapter(2, null);
    const put = (n, x, y, hp) => { const u = G.units.find(v => v.name === n);
      u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; };
    put('Wren', 9, 4, 18); put('Tova', 7, 3, 14); put('Bram', 10, 5, 12);
    put('Ilya', 7, 5, 17); put('Sella', 6, 4, 19); put('Odo', 8, 3, 20);
    for (const u of G.units) if (u.side === 'e') { u.alive = false; u.hp = 0; }
    for (const n of ['Wren', 'Bram']) { const u = G.units.find(v => v.name === n); u.lv = 3; u.maxhp += 4; u.atk += 2; }
    G.round = 6; G.kills = 7;
    G.log = [];
    log('Harrow falls to Wren!', 'good');
    log('Rout complete — the Castle of Creases is yours.', 'good');
    newRoundOrderOnly();
    finish(true, 'Rout complete');
    refresh(); return;
  }
  startChapter(0, null);
}
function newRoundOrderOnly() {
  for (const u of G.units) u.acted = false;
  G.order = G.units.filter(u => u.alive)
    .sort((a, b) => b.spd - a.spd || (a.side === b.side ? 0 : a.side === 'p' ? -1 : 1));
  G.turn = 0;
}
function setActive(name) {
  const i = G.order.findIndex(u => u.name === name);
  G.order.forEach((u, j) => { u.acted = j < i; });
  G.turn = i;
  const u = active();
  u.movedTiles = 0; G.movedFrom = null;
  cursor = { x: u.x, y: u.y };
  select(u);
}

// ---------- boot ----------
startChapter(0, null);
$('title').classList.remove('hidden');
if (SHOT) stageShot(SHOT);
requestAnimationFrame(tick);
