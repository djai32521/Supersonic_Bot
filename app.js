/* 슈퍼소닉 봇 — 목소리 크기(마이크 음량)로 조종하는 무한 러너 + Google AI Studio(Gemini API)
 * 마이크 소리는 음량(RMS)만 측정하고 녹음·전송하지 않습니다. 마이크가 없으면 스페이스/클릭/터치로 플레이. */
(() => {
const $ = (s) => document.querySelector(s);
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const DEFAULT_MODEL = "gemini-4-neon";
const Q = new URLSearchParams(location.search);
const DEMO = Q.has("demo");
const LS = (k, v) => (v === undefined ? localStorage.getItem("supersonic." + k) : localStorage.setItem("supersonic." + k, v));
const state = {
  lang: Q.get("lang") || LS("lang") || "ko",
  key: LS("key") || "",
  model: LS("model") || DEFAULT_MODEL,
  sound: LS("sound") !== "off",
  best: +(LS("best") || 0),
  plan: null, src: "demo", mode: "keys",
};
const t = (k, v = {}) => String(I18N[state.lang][k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2600); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const plan = () => state.plan || I18N[state.lang].plan;

/* ---------- Gemini ---------- */
async function gemini(text, schema, temperature = 0.9) {
  if (!state.key) throw new Error(t("needKey"));
  const body = { contents: [{ role: "user", parts: [{ text }] }], generationConfig: { temperature } };
  if (schema) Object.assign(body.generationConfig, { responseMimeType: "application/json", responseSchema: schema });
  const r = await fetch(API + encodeURIComponent(state.model) + ":generateContent", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": state.key }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  const out = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return schema ? JSON.parse(out) : out;
}
const COURSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING", description: "코스 이름" },
    zones: { type: "ARRAY", minItems: 3, maxItems: 6, items: { type: "OBJECT", properties: {
      name: { type: "STRING", description: "구역 이름(짧게)" },
      sky: { type: "ARRAY", minItems: 2, maxItems: 2, items: { type: "STRING", description: "#RRGGBB 하늘 위/아래 색" } },
      accent: { type: "STRING", description: "#RRGGBB 네온 강조색(철탑 테두리)" },
      gap: { type: "STRING", enum: ["large", "medium", "small"], description: "철탑 틈 크기(뒤로 갈수록 좁게)" },
      drones: { type: "NUMBER", description: "드론 출현 확률 0~0.8(뒤로 갈수록 높게)" },
      length: { type: "INTEGER", description: "구역 길이(m) 180~360" },
      radio: { type: "STRING", description: "구역 진입 시 로봇 BOT-7의 무전 한 줄(조작 팁 포함)" },
    }, required: ["name", "sky", "accent", "gap", "drones", "length", "radio"] } },
  },
  required: ["title", "zones"],
};
const REPORT_SCHEMA = {
  type: "OBJECT",
  properties: { grade: { type: "STRING", enum: ["S", "A", "B", "C"] }, summary: { type: "STRING", description: "2문장 총평" }, tips: { type: "ARRAY", minItems: 3, maxItems: 3, items: { type: "STRING" } } },
  required: ["grade", "summary", "tips"],
};

/* ---------- 사운드(WebAudio 합성) ---------- */
let AC = null, jetGain = null, jetOsc = null;
function ac() { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); return AC; }
function beep(notes, type = "triangle", vol = 0.14) {
  if (!state.sound) return;
  try {
    const A = ac(); let t0 = A.currentTime;
    for (const [f, d] of notes) {
      const o = A.createOscillator(), g = A.createGain();
      o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      o.connect(g).connect(A.destination); o.start(t0); o.stop(t0 + d + 0.02); t0 += d * 0.75;
    }
  } catch { /* 오디오 미지원 */ }
}
function jet(level) {
  try {
    if (!state.sound || G.phase !== "play") { if (jetGain) jetGain.gain.value = 0; return; }
    const A = ac();
    if (!jetOsc) { jetOsc = A.createOscillator(); jetOsc.type = "sawtooth"; jetGain = A.createGain(); const f = A.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 600; jetOsc.connect(f).connect(jetGain).connect(A.destination); jetGain.gain.value = 0; jetOsc.start(); }
    jetOsc.frequency.value = 70 + level * 90; jetGain.gain.value = level * 0.035;
  } catch { /* 무시 */ }
}

/* ---------- 마이크(음량만) ---------- */
const MIC = { on: false, an: null, buf: null, floor: 0.01, level: 0, calib: 0 };
async function enableMic() {
  toast(t("micAsk"));
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
    const A = ac(); const src = A.createMediaStreamSource(st);
    MIC.an = A.createAnalyser(); MIC.an.fftSize = 1024; MIC.buf = new Float32Array(MIC.an.fftSize);
    src.connect(MIC.an); MIC.on = true; MIC.calib = 1; MIC.samples = [];
    toast(t("micOk"));
    return true;
  } catch { toast(t("micFail")); return false; }
}
function micRead(dt) {
  if (!MIC.on) { MIC.level = 0; return 0; }
  MIC.an.getFloatTimeDomainData(MIC.buf);
  let s = 0; for (const v of MIC.buf) s += v * v;
  const rms = Math.sqrt(s / MIC.buf.length);
  if (MIC.calib > 0) { MIC.samples.push(rms); MIC.calib -= dt; if (MIC.calib <= 0) { MIC.floor = Math.max(0.004, MIC.samples.sort((a, b) => a - b)[Math.floor(MIC.samples.length * 0.8)] || 0.01); toast(t("micReady")); } return 0; }
  const raw = clamp((rms - MIC.floor * 1.6) / 0.09, 0, 1);
  MIC.level += (raw - MIC.level) * Math.min(1, dt * 14);
  return MIC.level;
}

/* ---------- 게임 상태 ---------- */
const cv = $("#cv"), ctx = cv.getContext("2d");
const H0 = 600, FLOOR = 556, CEIL = 26, BOT_R = 20;
let scale = 1, VW = 1000, OY = 0;
const GAPS = { large: 236, medium: 196, small: 168 };
const G = { phase: "menu", x: 0, y: 300, vy: 0, thrust: 0, held: false, obs: [], drones: [], bolts: [], parts: [], nextX: 600, bolt: 0, time: 0, zone: 0, why: "", shake: 0, thrustSum: 0, lastGap: 300, seed: 1, deadAt: 0, radioT: 0 };
let rnd = Math.random;
function seeded(s) { return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
const meters = () => Math.floor(G.x / 10);
function zoneAt(m) { const z = plan().zones; let acc = 0; for (let i = 0; i < z.length; i++) { acc += i === z.length - 1 ? 1e9 : +z[i].length || 250; if (m < acc) return i; } return z.length - 1; }
const speed = () => Math.min(560, 300 + meters() * 0.22);
const botX = () => VW * 0.28;

function resetRun() {
  Object.assign(G, { phase: "play", x: 0, y: 300, vy: 0, thrust: 0, obs: [], drones: [], bolts: [], parts: [], nextX: VW * 0.95, bolt: 0, time: 0, zone: -1, why: "", shake: 0, thrustSum: 0, lastGap: 300, deadAt: 0 });
  G.seed = Q.has("seed") ? +Q.get("seed") : Math.floor(Math.random() * 1e9) + 1; rnd = seeded(G.seed);
}
function spawn() {
  while (G.nextX < G.x + VW + 200) {
    const m = G.nextX / 10, z = plan().zones[zoneAt(m)];
    const gh = GAPS[z.gap] || GAPS.medium;
    const cy = clamp(G.lastGap + (rnd() - 0.5) * 360, CEIL + gh / 2 + 30, FLOOR - gh / 2 - 30);
    G.lastGap = cy;
    G.obs.push({ x: G.nextX, w: 74, top: cy - gh / 2, bot: cy + gh / 2, passed: false });
    if (rnd() < 0.55) G.bolts.push({ x: G.nextX + 37, y: cy, got: false });
    const space = 360 + rnd() * 120;
    if (rnd() < (+z.drones || 0)) G.drones.push({ x: G.nextX + space / 2 + 37, y0: clamp(cy + (rnd() - 0.5) * 120, 120, 480), amp: 50 + rnd() * 50, ph: rnd() * 6.28, r: 19 });
    else if (rnd() < 0.5) for (let k = 0; k < 3; k++) G.bolts.push({ x: G.nextX + 120 + k * 50, y: cy + Math.sin(k) * 30, got: false });
    G.nextX += space;
  }
  G.obs = G.obs.filter((o) => o.x + o.w > G.x - 100); G.drones = G.drones.filter((d) => d.x > G.x - 100); G.bolts = G.bolts.filter((b) => b.x > G.x - 100 && !b.got);
}
function burst(x, y, col, n = 16, sp = 260) { for (let i = 0; i < n; i++) { const a = rnd() * 6.28, v = sp * (0.3 + rnd()); G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + rnd() * 0.5, col }); } }

function step(dt) {
  const voice = micRead(dt);
  if (G.phase !== "play") { G.parts.forEach((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt; p.life -= dt; }); G.parts = G.parts.filter((p) => p.life > 0); jet(0); return; }
  G.thrust = Math.max(G.held ? 1 : 0, voice);
  G.time += dt; G.thrustSum += G.thrust * dt;
  G.vy += (1500 - G.thrust * 3050) * dt; G.vy = clamp(G.vy, -640, 760);
  G.y += G.vy * dt;
  G.x += speed() * dt;
  spawn();
  const z = zoneAt(meters());
  if (z !== G.zone) { G.zone = z; zoneBanner(); }
  const bx = G.x + botX() * 0 , px = botX();
  // 충돌
  if (G.y > FLOOR - BOT_R) return crash("whyFloor");
  if (G.y < CEIL + BOT_R) return crash("whyCeil");
  const wx = G.x + px;
  for (const o of G.obs) {
    if (wx + BOT_R > o.x && wx - BOT_R < o.x + o.w) {
      const nx = clamp(wx, o.x, o.x + o.w);
      const hitTop = Math.hypot(wx - nx, G.y - clamp(G.y, CEIL - 50, o.top)) < BOT_R - 3;
      const hitBot = Math.hypot(wx - nx, G.y - clamp(G.y, o.bot, FLOOR + 50)) < BOT_R - 3;
      if (hitTop || hitBot) return crash("whyPillar");
    }
    if (!o.passed && o.x + o.w < wx) { o.passed = true; beep([[880, 0.04]], "sine", 0.05); }
  }
  for (const d of G.drones) { const dy = d.y0 + Math.sin(G.time * 2.2 + d.ph) * d.amp; d.y = dy; if (Math.hypot(wx - d.x, G.y - dy) < BOT_R + d.r - 6) return crash("whyDrone"); }
  for (const b of G.bolts) if (!b.got && Math.hypot(wx - b.x, G.y - b.y) < BOT_R + 14) { b.got = true; G.bolt++; beep([[1175, 0.05], [1568, 0.08]], "square", 0.05); burst(b.x, b.y, "#ffd23f", 8, 140); }
  // 제트 불꽃 입자
  if (G.thrust > 0.05 && rnd() < 0.9) G.parts.push({ x: wx - 22, y: G.y + 14, vx: -speed() * 0.3 - 120 * rnd(), vy: 120 + 140 * rnd() * G.thrust, life: 0.25 + 0.2 * rnd(), col: rnd() < 0.5 ? "#ffcf3d" : "#ff4fa3" });
  G.parts.forEach((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }); G.parts = G.parts.filter((p) => p.life > 0);
  if (G.radioT > 0) { G.radioT -= dt; if (G.radioT <= 0) $("#radio").hidden = true; }
  jet(G.thrust);
}
function zoneBanner() {
  const z = plan().zones[G.zone]; if (!z) return;
  const el = $("#biome"); el.textContent = `ZONE ${G.zone + 1} · ${z.name}`; el.style.color = z.accent; el.classList.add("on");
  clearTimeout(zoneBanner.h); zoneBanner.h = setTimeout(() => el.classList.remove("on"), 2400);
  $("#radioTxt").textContent = z.radio || ""; $("#radio").hidden = !z.radio; G.radioT = 5;
  if (G.zone > 0) beep([[523, 0.1], [784, 0.16]], "sine", 0.1);
}
function crash(why) {
  G.phase = "dead"; G.why = why; G.shake = 0.5; G.deadAt = G.time;
  const wx = G.x + botX(); burst(wx, G.y, "#ff4fa3", 30, 380); burst(wx, G.y, "#36e2ff", 20, 300);
  beep([[220, 0.18], [110, 0.35]], "sawtooth", 0.12); jet(0);
  const m = meters(); if (m > state.best) { state.best = m; LS("best", m); }
  setTimeout(showEnd, 1100);
}
function stats() {
  const z = plan().zones[Math.max(0, G.zone)];
  return { distance_m: meters(), bolts: G.bolt, zone: z?.name, zone_index: G.zone + 1, zones_total: plan().zones.length, crash: t(G.why), avg_thrust_pct: Math.round((G.thrustSum / Math.max(0.1, G.time)) * 100), seconds: Math.round(G.time), mode: state.mode, best_m: state.best };
}
function showEnd() {
  const s = stats();
  $("#crashWhy").textContent = `${t("crashed")} — ${s.crash}`;
  $("#endDist").textContent = s.distance_m + t("m");
  $("#endKpis").innerHTML = `<div>${t("kBolts")} <b>${s.bolts}</b></div><div>${t("kBiome")} <b>${esc(s.zone)}</b></div><div>${t("kThrust")} <b>${s.avg_thrust_pct}%</b></div><div>${t("kTime")} <b>${s.seconds}s</b></div>`;
  $("#report").className = "muted"; $("#report").textContent = t("reportEmpty");
  $("#endScr").hidden = false; hud();
}

/* ---------- 그리기 ---------- */
const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || "") || [0, "888888"]; return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)); };
const mixC = (a, b, k) => { const A = hexRgb(a), B = hexRgb(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(",")})`; };
function zoneColors() {
  const zs = plan().zones, m = G.x / 10; const i = zoneAt(m); let start = 0; for (let k = 0; k < i; k++) start += +zs[k].length || 250;
  const z = zs[i], n = zs[i + 1]; const len = +z.length || 250; const k = n && i < zs.length - 1 ? clamp((m - start - (len - 25)) / 25, 0, 1) : 0;
  return { a: n ? mixC(z.sky[0], n.sky[0], k) : z.sky[0], b: n ? mixC(z.sky[1], n.sky[1], k) : z.sky[1], acc: k > 0.5 && n ? n.accent : z.accent };
}
function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }
function draw() {
  const W = cv.width, H = cv.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const zc = zoneColors();
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, zc.a); g.addColorStop(1, zc.b);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const sh = G.shake > 0 ? (Math.random() - 0.5) * 16 * G.shake : 0;
  ctx.setTransform(scale, 0, 0, scale, sh * scale, OY);
  // 별
  ctx.fillStyle = "rgba(255,255,255,.55)";
  for (let i = 0; i < 60; i++) { const x = ((hash(i) * 2000 - G.x * 0.05) % 2000 + 2000) % 2000; if (x < VW) ctx.fillRect(x, hash(i + 99) * 300, 2, 2); }
  // 태양
  ctx.fillStyle = "rgba(255,230,180,.25)"; ctx.beginPath(); ctx.arc(VW * 0.78, 190, 90, 0, 7); ctx.fill();
  // 원경 빌딩 2겹
  for (const [par, base, alpha, wid] of [[0.15, 400, 0.22, 90], [0.35, 450, 0.38, 70]]) {
    ctx.fillStyle = `rgba(10,5,30,${alpha})`;
    const off = G.x * par, i0 = Math.floor(off / wid);
    for (let i = i0; i < i0 + VW / wid + 2; i++) { const h = 60 + hash(i * (par * 10 + 1)) * 180; ctx.fillRect(i * wid - off, base - h + 100, wid - 6, h + 200); }
  }
  // 바닥
  ctx.fillStyle = "rgba(10,5,30,.85)"; ctx.fillRect(0, FLOOR, VW, H0 - FLOOR + 50 + OY / scale);
  ctx.strokeStyle = zc.acc; ctx.globalAlpha = 0.7; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, FLOOR); ctx.lineTo(VW, FLOOR); ctx.stroke();
  ctx.globalAlpha = 0.25; ctx.lineWidth = 1.5;
  for (let x = -(G.x % 60); x < VW; x += 60) { ctx.beginPath(); ctx.moveTo(x, FLOOR); ctx.lineTo(x - 40, H0 + 50); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "rgba(10,5,30,.85)"; ctx.fillRect(0, -OY / scale, VW, CEIL + OY / scale);
  ctx.translate(-G.x, 0);
  // 철탑
  for (const o of G.obs) {
    for (const [y0, y1] of [[CEIL - 10, o.top], [o.bot, FLOOR + 10]]) {
      const gr = ctx.createLinearGradient(o.x, 0, o.x + o.w, 0); gr.addColorStop(0, "#1b1440"); gr.addColorStop(0.5, "#3a2f6b"); gr.addColorStop(1, "#160f36");
      ctx.fillStyle = gr; ctx.fillRect(o.x, y0, o.w, y1 - y0);
      ctx.strokeStyle = zc.acc; ctx.lineWidth = 3; ctx.shadowColor = zc.acc; ctx.shadowBlur = 12; ctx.strokeRect(o.x + 1.5, y0, o.w - 3, y1 - y0); ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,.08)"; for (let y = y0 + 14; y < y1 - 8; y += 26) ctx.fillRect(o.x + 10, y, o.w - 20, 6);
    }
    ctx.fillStyle = zc.acc; ctx.fillRect(o.x - 6, o.top - 10, o.w + 12, 10); ctx.fillRect(o.x - 6, o.bot, o.w + 12, 10);
  }
  // 볼트
  for (const b of G.bolts) if (!b.got) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(G.time * 3);
    ctx.fillStyle = "#ffd23f"; ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; ctx.lineTo(Math.cos(a) * 12, Math.sin(a) * 12); } ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#6b4c00"; ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, 7); ctx.fill(); ctx.restore();
  }
  // 드론
  for (const d of G.drones) {
    const y = d.y ?? d.y0;
    ctx.fillStyle = "#2a2250"; ctx.beginPath(); ctx.arc(d.x, y, d.r, 0, 7); ctx.fill();
    ctx.strokeStyle = "#ff4f6d"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#ff4f6d"; ctx.shadowColor = "#ff4f6d"; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(d.x - 4, y, 6, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
    ctx.strokeStyle = "#bbb"; ctx.lineWidth = 2; const rw = 16 * Math.abs(Math.sin(G.time * 30));
    ctx.beginPath(); ctx.moveTo(d.x - rw, y - d.r - 5); ctx.lineTo(d.x + rw, y - d.r - 5); ctx.stroke();
  }
  // 입자
  for (const p of G.parts) { ctx.globalAlpha = clamp(p.life * 2, 0, 1); ctx.fillStyle = p.col; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); }
  ctx.globalAlpha = 1;
  // 로봇
  if (G.phase !== "dead" || G.time - G.deadAt < 0.05) drawBot(G.x + botX(), G.y);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
function drawBot(x, y) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(clamp(G.vy / 1600, -0.35, 0.45));
  const th = G.thrust;
  if (th > 0.03) { // 불꽃
    const L = 18 + th * 34 + Math.random() * 6;
    const fg = ctx.createLinearGradient(-6, 16, -6, 16 + L); fg.addColorStop(0, "#fff6c2"); fg.addColorStop(0.4, "#ffcf3d"); fg.addColorStop(1, "rgba(255,79,163,0)");
    ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(-14, 14); ctx.lineTo(2, 14); ctx.lineTo(-6, 16 + L); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = "#c9d2ff"; ctx.strokeStyle = "#1a1038"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-22, -20, 44, 36, 12) : ctx.rect(-22, -20, 44, 36); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#1a1038"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-4, -13, 24, 16, 7) : ctx.rect(-4, -13, 24, 16); ctx.fill();
  ctx.fillStyle = "#36e2ff"; ctx.shadowColor = "#36e2ff"; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(10 + th * 2, -5, 4 + th * 1.5, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = "#1a1038"; ctx.beginPath(); ctx.moveTo(-8, -20); ctx.lineTo(-10, -32); ctx.stroke();
  ctx.fillStyle = "#ff4fa3"; ctx.beginPath(); ctx.arc(-10, -34, 5, 0, 7); ctx.fill();
  ctx.fillStyle = "#8e98d8"; ctx.fillRect(-20, 16, 12, 6);
  ctx.restore();
}
function resize() {
  const d = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(innerWidth * d); cv.height = Math.round(innerHeight * d);
  // 세로 화면에서도 앞을 충분히 볼 수 있게 가로 시야 최소 560 보장(남는 위아래는 하늘·바닥으로 채움)
  scale = Math.min(cv.height / H0, cv.width / 560); VW = cv.width / scale; OY = Math.max(0, (cv.height - H0 * scale) / 2);
}

/* ---------- HUD ---------- */
function hud() {
  $("#hDist").textContent = meters() + t("m"); $("#hBolts").textContent = G.bolt; $("#hBest").textContent = state.best + t("m");
  $("#meterFill").style.width = Math.round(G.thrust * 100) + "%";
  $("#meterTh").style.left = "8%";
  $("#meterLbl").textContent = state.mode === "voice" && MIC.on ? "🎤" : "⌨️";
}
function renderPlan() {
  const p = plan();
  $("#planTag").textContent = state.src === "ai" ? t("srcAI") : t("srcDemo");
  $("#planList").innerHTML = `<li style="list-style:none;margin-left:-20px"><b>${esc(p.title)}</b></li>` + p.zones.map((z, i) => `<li${i ? "" : " value=\"1\""}><i style="background:linear-gradient(${z.sky[0]},${z.sky[1]})"></i><b>${esc(z.name)}</b> · ${t(z.gap === "small" ? "gapS" : z.gap === "large" ? "gapL" : "gapM")} · ${t("drones", { n: Math.round((+z.drones || 0) * 100) })}${+z.length < 5000 ? ` · ${z.length}m` : " · ∞"}</li>`).join("");
}
function setMode(m) { state.mode = m; $("#voiceBtn").classList.toggle("on", m === "voice"); $("#keysBtn").classList.toggle("on", m === "keys"); }

/* ---------- AI ---------- */
function sanitizePlan(p) {
  const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : d);
  const zones = (p.zones || []).slice(0, 6).map((z, i, a) => ({
    name: String(z.name || "ZONE").slice(0, 24), sky: [hex(z.sky?.[0], "#2b1055"), hex(z.sky?.[1], "#d53a9d")], accent: hex(z.accent, "#36e2ff"),
    gap: ["large", "medium", "small"].includes(z.gap) ? z.gap : i < 1 ? "large" : i < 3 ? "medium" : "small",
    drones: clamp(+z.drones || 0, 0, 0.8), length: i === a.length - 1 ? 9999 : clamp(Math.round(+z.length || 250), 150, 400), radio: String(z.radio || "").slice(0, 90),
  }));
  if (zones.length) zones[0].gap = "large";
  return { title: String(p.title || "AI").slice(0, 40), zones };
}
async function genCourse() {
  const btn = $("#genBtn");
  const theme = $("#themeIn").value.trim() || (state.lang === "ko" ? "밤하늘 놀이공원" : "night-time amusement park");
  if (DEMO) {
    btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${t("generating")}`;
    await new Promise((r) => setTimeout(r, 1200));
    state.plan = I18N[state.lang].demoAIPlan; state.src = "ai";
  } else {
    if (!state.key) { toast(t("needKey")); $("#keyBtn").click(); return; }
    btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${t("generating")}`;
    try {
      const r = await gemini(`당신은 목소리로 조종하는 무한 러너 게임 "슈퍼소닉 봇"의 코스 디자이너입니다. 테마: "${theme}"
로봇 BOT-7이 철탑 사이 틈을 날아 통과합니다. 4~5개 구역으로 코스를 설계하세요.
- 앞 구역은 쉽게(넓은 틈, 드론 적게), 뒤로 갈수록 어렵게
- sky 두 색은 테마 분위기의 하늘 그라데이션, accent는 어두운 철탑에서 잘 보이는 밝은 네온색
- radio는 BOT-7이 구역에 들어설 때 하는 무전(재치 + 조작 팁, 40자 이내)
- 모든 텍스트는 ${t("lang")}로`, COURSE_SCHEMA, 0.95);
      state.plan = sanitizePlan(r); state.src = "ai";
    } catch (e) { toast(t("fail") + ": " + e.message); btn.disabled = false; btn.textContent = t("gen"); return; }
  }
  btn.disabled = false; btn.textContent = t("gen");
  renderPlan(); toast(t("genDone", { title: plan().title })); beep([[659, 0.1], [988, 0.15]], "sine");
}
async function report() {
  const box = $("#report"), btn = $("#reportBtn"), s = stats();
  let r;
  if (DEMO || !state.key) {
    if (!DEMO) { toast(t("needKey")); return; }
    const grade = s.distance_m > 900 ? "S" : s.distance_m > 500 ? "A" : s.distance_m > 220 ? "B" : "C";
    const tl = s.avg_thrust_pct > 62 ? t("thrustHi") : s.avg_thrust_pct < 40 ? t("thrustLo") : t("thrustOk");
    box.className = ""; box.innerHTML = esc(t("demoReport", { grade, dist: s.distance_m, zone: s.zone, why: s.crash, thrust: s.avg_thrust_pct, thrustLine: tl })).replace(/\n/g, "<br>").replace(/^(등급|Grade) (\w)/, '<div class="g">$1 $2</div>');
    return;
  }
  btn.disabled = true; box.textContent = t("thinking");
  try {
    r = await gemini(`당신은 로봇 BOT-7의 다정하지만 날카로운 관제탑 AI입니다. 아래 주행 기록(JSON)을 보고 ${t("lang")}로 리포트를 쓰세요.
avg_thrust_pct는 비행 시간 중 평균 추진 세기(%)이며 mode가 voice면 목소리로 조종했습니다.
코스: ${JSON.stringify(plan().zones.map((z) => ({ name: z.name, gap: z.gap, drones: z.drones })))}
기록: ${JSON.stringify(s)}
- grade: S/A/B/C, summary: 2문장 총평(충돌 원인 언급), tips: 구체적인 다음 주행 팁 3개`, REPORT_SCHEMA, 0.8);
  } catch (e) { box.textContent = t("fail") + ": " + e.message; btn.disabled = false; return; }
  btn.disabled = false; box.className = "";
  box.innerHTML = `<div class="g">${esc(r.grade)}</div><div>${esc(r.summary)}</div><ol style="margin:6px 0 0;padding-left:20px">${r.tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
}

/* ---------- 흐름 ---------- */
async function start() {
  $("#startScr").hidden = true; $("#endScr").hidden = true; $("#hud").hidden = false;
  if (state.mode === "voice" && !MIC.on) { const ok = await enableMic(); if (!ok) setMode("keys"); }
  try { ac().resume(); } catch { /* 무시 */ }
  $("#ctrlHint").textContent = t(state.mode === "voice" && MIC.on ? "hintVoice" : "hintKeys");
  resetRun(); G.held = false;
}
function menu() { G.phase = "menu"; $("#endScr").hidden = true; $("#hud").hidden = true; $("#startScr").hidden = false; renderPlan(); }
const press = (v) => { G.held = v; };
window.addEventListener("keydown", (e) => {
  if ($("#keyDlg").open || e.target.matches?.("input,select")) return;
  if ([" ", "ArrowUp", "w", "W"].includes(e.key)) { e.preventDefault(); if (G.phase === "play") press(true); }
  if (e.key === "Enter") { if (!$("#startScr").hidden || !$("#endScr").hidden) start(); }
});
window.addEventListener("keyup", (e) => { if ([" ", "ArrowUp", "w", "W"].includes(e.key)) press(false); });
cv.addEventListener("pointerdown", (e) => { if (G.phase === "play") { e.preventDefault(); press(true); } });
window.addEventListener("pointerup", () => press(false));
window.addEventListener("pointercancel", () => press(false));
window.addEventListener("blur", () => press(false));

function applyLang() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $("#langBtn").textContent = state.lang === "ko" ? "EN" : "한국어";
  $("#soundBtn").textContent = state.sound ? "🔊" : "🔇";
  document.title = state.lang === "ko" ? "슈퍼소닉 봇 — 목소리로 조종하는 무한 러너 (Google AI Studio · Gemini)" : "Supersonic Bot — voice-controlled endless runner (Google AI Studio · Gemini)";
  renderPlan(); hud();
}
const PRESETS = ["gemini-4-neon", "gemini-4-carbon", "gemini-helium"];
$("#keyBtn").onclick = () => {
  $("#keyIn").value = state.key; const preset = PRESETS.includes(state.model);
  $("#modelSel").value = preset ? state.model : "custom"; $("#modelIn").value = preset ? "" : state.model;
  $("#customWrap").hidden = preset; $("#keyDlg").showModal();
};
$("#modelSel").onchange = () => { $("#customWrap").hidden = $("#modelSel").value !== "custom"; };
$("#keySave").onclick = () => {
  state.key = $("#keyIn").value.trim(); const sel = $("#modelSel").value;
  state.model = sel === "custom" ? $("#modelIn").value.trim() || DEFAULT_MODEL : sel;
  LS("key", state.key); LS("model", state.model); toast(t("saved", { m: state.model }));
};
$("#langBtn").onclick = () => { state.lang = state.lang === "ko" ? "en" : "ko"; LS("lang", state.lang); if (state.src !== "ai") state.plan = null; else if (DEMO) state.plan = I18N[state.lang].demoAIPlan; applyLang(); };
$("#soundBtn").onclick = () => { state.sound = !state.sound; LS("sound", state.sound ? "on" : "off"); applyLang(); };
$("#voiceBtn").onclick = () => setMode("voice");
$("#keysBtn").onclick = () => setMode("keys");
$("#genBtn").onclick = genCourse;
$("#startBtn").onclick = start; $("#againBtn").onclick = start; $("#menuBtn").onclick = menu;
$("#reportBtn").onclick = report;
window.addEventListener("resize", resize);

let last = performance.now(), hudT = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt); if (G.shake > 0) G.shake -= dt;
  draw();
  hudT += dt; if (hudT > 0.08) { hudT = 0; if (G.phase !== "menu") hud(); }
  requestAnimationFrame(loop);
}

// 스크린샷·녹화용 훅
window.__sb = { G, state, start, crash, showEnd, report, genCourse, setMode, press, stats, menu,
  warp(m) { G.x = m * 10; G.nextX = G.x + VW * 0.95; G.obs = []; G.drones = []; G.bolts = []; },
  // 다음 틈의 중앙 높이(녹화 스크립트가 실제 키 입력을 결정할 때 사용)
  target() { const wx = G.x + botX(); const o = G.obs.find((q) => q.x + q.w > wx - BOT_R); return o ? { gap: (o.top + o.bot) / 2, dx: o.x - wx, top: o.top, bot: o.bot } : { gap: 300, dx: 999 }; },
  drone() { const wx = G.x + botX(); const d = G.drones.filter((q) => q.x > wx - 30).sort((a, b) => a.x - b.x)[0]; return d ? { dx: d.x - wx, y: d.y ?? d.y0 } : null; },
  me: () => ({ y: G.y, vy: G.vy, phase: G.phase, m: meters() }) };

resize(); applyLang();
if (DEMO) { $("#demoBadge").hidden = false; toast(t("demoLoaded")); }
requestAnimationFrame(loop);
})();
