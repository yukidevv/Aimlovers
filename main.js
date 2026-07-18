import * as THREE from 'three';

// ============================== 定数 ==============================
const GAME_TIME = 60;          // 制限時間(秒)
const TARGET_RADIUS = 0.35;
const COUNTDOWN_TIME = 3;
const MAX_DECALS = 40;         // 弾痕の最大表示数

// レベル定義
const LEVELS = {
  1: { name: 'Gridshot', targetCount: 3 },
  2: { name: 'Moving Targets', targetCount: 3 },
  3: { name: 'Reaction Targets', targetCount: 2 },
};

// Lv.2 設定: 移動速度(時間経過で start→end へ上昇)、方向転換間隔(秒)
const MOVE_SPEED = { start: 2.0, end: 4.5 };
const TURN_INTERVAL = [0.8, 2.0];

// Lv.3 設定: 表示時間(時間経過で start→end へ短縮)、再出現までの間隔(秒)
const REACT_LIFE = { start: 1.5, end: 0.8 };
const RESPAWN_DELAY = [0.3, 0.8];

// ターゲット出現範囲
const SPAWN = {
  x: [-8.5, 8.5],
  y: [0.8, 6.5],
  z: [-14, -8],
};
const MIN_SPACING = 1.6;       // ターゲット同士の最小距離

// ============================== DOM ==============================
const canvas = document.getElementById('game');
const ui = {
  crosshair: document.getElementById('crosshair'),
  hitmarker: document.getElementById('hitmarker'),
  hud: document.getElementById('hud'),
  hudScore: document.querySelector('#hud-score .hud-value'),
  hudTimer: document.getElementById('hud-timer'),
  hudTimerValue: document.querySelector('#hud-timer .hud-value'),
  hudAcc: document.querySelector('#hud-acc .hud-value'),
  hudCombo: document.getElementById('hud-combo'),
  hudComboValue: document.querySelector('#hud-combo .hud-value'),
  countdown: document.getElementById('countdown'),
  menu: document.getElementById('menu'),
  pause: document.getElementById('pause'),
  result: document.getElementById('result'),
  startBtn: document.getElementById('start-btn'),
  resumeBtn: document.getElementById('resume-btn'),
  quitBtn: document.getElementById('quit-btn'),
  retryBtn: document.getElementById('retry-btn'),
  menuBtn: document.getElementById('menu-btn'),
  levelBtns: document.querySelectorAll('.level-btn'),
  sens: document.getElementById('sens'),
  sensVal: document.getElementById('sens-val'),
  fov: document.getElementById('fov'),
  fovVal: document.getElementById('fov-val'),
  resLevel: document.getElementById('res-level'),
  resScore: document.getElementById('res-score'),
  resAcc: document.getElementById('res-acc'),
  resShots: document.getElementById('res-shots'),
  resBest: document.getElementById('res-best'),
  newRecord: document.getElementById('new-record'),
  // Lv.2 用
  statTracking: document.getElementById('stat-tracking'),
  resTracking: document.getElementById('res-tracking'),
  // Lv.3 用
  statAvgReaction: document.getElementById('stat-avg-reaction'),
  resAvgReaction: document.getElementById('res-avg-reaction'),
  statBestReaction: document.getElementById('stat-best-reaction'),
  resBestReaction: document.getElementById('res-best-reaction'),
  statMaxCombo: document.getElementById('stat-max-combo'),
  resMaxCombo: document.getElementById('res-max-combo'),
};

// ============================== 状態 ==============================
// 旧キー aimlovers_best を Lv.1 用キーへ移行
const oldBest = localStorage.getItem('aimlovers_best');
if (oldBest !== null) {
  if (localStorage.getItem('aimlovers_best_1') === null) {
    localStorage.setItem('aimlovers_best_1', oldBest);
  }
  localStorage.removeItem('aimlovers_best');
}

const state = {
  mode: 'menu', // 'menu' | 'countdown' | 'playing' | 'paused' | 'result'
  level: 1,
  score: 0,
  shots: 0,
  hits: 0,
  timeLeft: GAME_TIME,
  countdownLeft: 0,
  sensitivity: 1,
  best: {
    1: Number(localStorage.getItem('aimlovers_best_1') || 0),
    2: Number(localStorage.getItem('aimlovers_best_2') || 0),
    3: Number(localStorage.getItem('aimlovers_best_3') || 0),
  },
  // Lv.2 用: 追従精度の計測
  trackTime: 0, // 照準がターゲット上にあった累積時間
  playTime: 0,  // プレイ累積時間
  // Lv.3 用
  combo: 0,
  maxCombo: 0,
  escapes: 0,    // 消えてしまったターゲット数
  reactions: [], // 反応時間(秒)の記録
};

// 設定の復元
try {
  const saved = JSON.parse(localStorage.getItem('aimlovers_settings') || '{}');
  if (saved.sens) {
    state.sensitivity = saved.sens;
    ui.sens.value = saved.sens;
  }
  if (saved.fov) ui.fov.value = saved.fov;
} catch { /* 設定が壊れていても無視 */ }
ui.sensVal.textContent = Number(ui.sens.value).toFixed(2);
ui.fovVal.textContent = ui.fov.value;

function updateBestDisplays() {
  for (const lv of [1, 2, 3]) {
    document.getElementById(`best-${lv}`).textContent = state.best[lv];
  }
}
updateBestDisplays();

// ============================== Three.js ==============================
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9bdc7);

const camera = new THREE.PerspectiveCamera(
  Number(ui.fov.value),
  window.innerWidth / window.innerHeight,
  0.1,
  100
);
camera.position.set(0, 1.7, 5);

// 照明
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.1));
const dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
dirLight.position.set(4, 10, 6);
scene.add(dirLight);

// ---------- 部屋 ----------
const room = new THREE.Group();
const wallMat = new THREE.MeshStandardMaterial({ color: 0xd6d9df, roughness: 0.9 });
const floorMat = new THREE.MeshStandardMaterial({ color: 0x9ea3ad, roughness: 0.95 });

function addPlane(w, h, mat, pos, rot) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  room.add(mesh);
  return mesh;
}

addPlane(40, 40, floorMat, [0, 0, 0], [-Math.PI / 2, 0, 0]);        // 床
addPlane(40, 40, wallMat, [0, 10, 0], [Math.PI / 2, 0, 0]);         // 天井
addPlane(40, 20, wallMat, [0, 5, -16], [0, 0, 0]);                  // 奥の壁
addPlane(40, 20, wallMat, [-14, 5, 0], [0, Math.PI / 2, 0]);        // 左壁
addPlane(40, 20, wallMat, [14, 5, 0], [0, -Math.PI / 2, 0]);        // 右壁
addPlane(40, 20, wallMat, [0, 5, 12], [0, Math.PI, 0]);             // 後ろの壁

const grid = new THREE.GridHelper(40, 40, 0x7a7f8a, 0x8f949e);
grid.position.y = 0.01;
room.add(grid);
scene.add(room);

// ---------- ターゲット ----------
const targetGeo = new THREE.SphereGeometry(TARGET_RADIUS, 32, 24);
const targetMat = new THREE.MeshStandardMaterial({
  color: 0xe5484d,
  roughness: 0.35,
  metalness: 0.1,
});
const targets = [];
for (let i = 0; i < 3; i++) {
  const t = new THREE.Mesh(targetGeo, targetMat.clone());
  t.userData.spawnAnim = 0;   // 出現アニメーション用(0→1)
  t.userData.vel = new THREE.Vector3(); // Lv.2: 速度ベクトル
  t.userData.turnTimer = 0;   // Lv.2: 方向転換までの時間
  t.userData.phase = 'idle';  // Lv.3: 'active'(出現中) | 'idle'(待機中)
  t.userData.life = 0;        // Lv.3: 消えるまでの残り時間
  t.userData.appearAt = 0;    // Lv.3: 出現時刻(反応時間計測用)
  t.userData.respawnTimer = 0;// Lv.3: 再出現までの時間
  t.visible = false; // ゲーム開始までは非表示
  targets.push(t);
  scene.add(t);
}

// 現在レベルで使用中のターゲット
function levelTargets() {
  return targets.slice(0, LEVELS[state.level].targetCount);
}

// ヒット判定対象(Lv.3 は出現中のみ)
function shootableTargets() {
  return levelTargets().filter(
    (t) => t.visible && (state.level !== 3 || t.userData.phase === 'active')
  );
}

// ゲーム進行度(0→1)。難易度カーブに使用
function gameProgress() {
  return (GAME_TIME - state.timeLeft) / GAME_TIME;
}

function currentMoveSpeed() {
  return THREE.MathUtils.lerp(MOVE_SPEED.start, MOVE_SPEED.end, gameProgress());
}

function currentReactLife() {
  return THREE.MathUtils.lerp(REACT_LIFE.start, REACT_LIFE.end, gameProgress());
}

function randomSpawnPos(self) {
  const pos = new THREE.Vector3();
  for (let attempt = 0; attempt < 30; attempt++) {
    pos.set(
      THREE.MathUtils.randFloat(...SPAWN.x),
      THREE.MathUtils.randFloat(...SPAWN.y),
      THREE.MathUtils.randFloat(...SPAWN.z)
    );
    const tooClose = levelTargets().some(
      (t) => t !== self && t.visible && t.position.distanceTo(pos) < MIN_SPACING
    );
    if (!tooClose) break;
  }
  return pos;
}

// Lv.2: ランダムな方向へ速度を設定(壁面上なので z 成分は 0)
function setRandomDirection(t, speed) {
  const angle = Math.random() * Math.PI * 2;
  t.userData.vel.set(Math.cos(angle) * speed, Math.sin(angle) * speed, 0);
}

function spawnTarget(t) {
  t.position.copy(randomSpawnPos(t));
  t.userData.spawnAnim = 0;
  t.visible = true;
  if (state.level === 2) {
    setRandomDirection(t, currentMoveSpeed());
    t.userData.turnTimer = THREE.MathUtils.randFloat(...TURN_INTERVAL);
  } else if (state.level === 3) {
    t.userData.phase = 'active';
    t.userData.life = currentReactLife();
    t.userData.appearAt = performance.now();
  }
}

// Lv.3: ターゲットを消して再出現を予約
function scheduleRespawn(t) {
  t.userData.phase = 'idle';
  t.visible = false;
  t.userData.respawnTimer = THREE.MathUtils.randFloat(...RESPAWN_DELAY);
}

// ---------- 射撃エフェクト ----------
const raycaster = new THREE.Raycaster();
const SCREEN_CENTER = new THREE.Vector2(0, 0);

const tracerMat = new THREE.LineBasicMaterial({
  color: 0xfff2b0,
  transparent: true,
  opacity: 0.9,
});

const tracers = [];
function showTracer(end) {
  const start = camera.position.clone();
  // 銃口っぽく少し右下から出す
  const offset = new THREE.Vector3(0.12, -0.12, 0).applyQuaternion(camera.quaternion);
  start.add(offset);
  const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
  const line = new THREE.Line(geo, tracerMat);
  line.userData.life = 0.06;
  scene.add(line);
  tracers.push(line);
}

const particles = [];
const particleGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
function spawnHitParticles(pos, color) {
  for (let i = 0; i < 10; i++) {
    const mat = new THREE.MeshBasicMaterial({ color });
    const p = new THREE.Mesh(particleGeo, mat);
    p.position.copy(pos);
    p.userData.vel = new THREE.Vector3(
      THREE.MathUtils.randFloatSpread(4),
      THREE.MathUtils.randFloat(0.5, 3.5),
      THREE.MathUtils.randFloatSpread(4)
    );
    p.userData.life = 0.45;
    scene.add(p);
    particles.push(p);
  }
}

const decals = [];
const decalGeo = new THREE.CircleGeometry(0.045, 12);
const decalMat = new THREE.MeshBasicMaterial({ color: 0x3a3d44 });
function addDecal(point, normal) {
  const d = new THREE.Mesh(decalGeo, decalMat);
  d.position.copy(point).addScaledVector(normal, 0.01);
  d.lookAt(point.clone().add(normal));
  scene.add(d);
  decals.push(d);
  if (decals.length > MAX_DECALS) {
    const old = decals.shift();
    scene.remove(old);
  }
}

// ============================== 効果音 ==============================
const audio = {
  ctx: null,
  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  shoot() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(60, t + 0.08);
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  },
  hit() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(1320, t + 0.06);
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  },
};

// ============================== 視点操作 ==============================
let yaw = 0;
let pitch = 0;
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const BASE_SENS = 0.0022;

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (state.mode !== 'playing' && state.mode !== 'countdown') return;
  yaw -= e.movementX * BASE_SENS * state.sensitivity;
  pitch -= e.movementY * BASE_SENS * state.sensitivity;
  pitch = THREE.MathUtils.clamp(pitch, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
  euler.set(pitch, yaw, 0);
  camera.quaternion.setFromEuler(euler);
});

// ============================== 射撃 ==============================
document.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (state.mode !== 'playing' || document.pointerLockElement !== canvas) return;

  state.shots++;
  audio.shoot();

  raycaster.setFromCamera(SCREEN_CENTER, camera);
  const hitTargets = raycaster.intersectObjects(shootableTargets());

  let endPoint;
  if (hitTargets.length > 0) {
    const hit = hitTargets[0];
    state.hits++;
    endPoint = hit.point;
    audio.hit();
    showHitmarker();
    spawnHitParticles(hit.point, 0xe5484d);
    onHitTarget(hit.object);
  } else {
    // ミス
    if (state.level === 3) state.combo = 0;
    // 壁との交点を求めて弾痕を残す(GridHelper等のLineは除外)
    const wallHits = raycaster.intersectObjects(
      room.children.filter((c) => c.isMesh),
      false
    );
    if (wallHits.length > 0) {
      const wh = wallHits[0];
      endPoint = wh.point;
      if (wh.face) {
        const normal = wh.face.normal.clone().transformDirection(wh.object.matrixWorld);
        addDecal(wh.point, normal);
      }
    } else {
      endPoint = raycaster.ray.at(50, new THREE.Vector3());
    }
  }
  showTracer(endPoint);

  // クロスヘアの発火アニメーション
  ui.crosshair.classList.remove('fire');
  void ui.crosshair.offsetWidth; // リフローで再トリガー
  ui.crosshair.classList.add('fire');

  updateHud();
});

function onHitTarget(t) {
  if (state.level === 3) {
    // 反応時間の記録とコンボ(5コンボごとにボーナス点)
    const reaction = (performance.now() - t.userData.appearAt) / 1000;
    state.reactions.push(reaction);
    state.combo++;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
    state.score += 1;
    if (state.combo % 5 === 0) state.score += 1;
    scheduleRespawn(t);
  } else {
    state.score++;
    spawnTarget(t);
  }
}

function showHitmarker() {
  ui.hitmarker.classList.remove('show');
  void ui.hitmarker.offsetWidth;
  ui.hitmarker.classList.add('show');
}

// ============================== ゲームフロー ==============================
function resetView() {
  yaw = 0;
  pitch = 0;
  euler.set(0, 0, 0);
  camera.quaternion.setFromEuler(euler);
}

function startGame() {
  state.score = 0;
  state.shots = 0;
  state.hits = 0;
  state.timeLeft = GAME_TIME;
  state.countdownLeft = COUNTDOWN_TIME;
  state.mode = 'countdown';
  // レベル別状態のリセット
  state.trackTime = 0;
  state.playTime = 0;
  state.combo = 0;
  state.maxCombo = 0;
  state.escapes = 0;
  state.reactions = [];

  resetView();
  targets.forEach((t, i) => {
    if (i < LEVELS[state.level].targetCount) spawnTarget(t);
    else t.visible = false;
  });
  clearEffects();
  updateHud();
  setOverlay(null);
  ui.countdown.textContent = COUNTDOWN_TIME;
  ui.crosshair.classList.remove('hidden');
  ui.hud.classList.remove('hidden');
  ui.hudCombo.classList.toggle('hidden', state.level !== 3);
  ui.countdown.classList.remove('hidden');
}

// 弾痕・トレーサー・パーティクルを全消去
function clearEffects() {
  for (const d of decals) scene.remove(d);
  decals.length = 0;
  for (const tr of tracers) {
    scene.remove(tr);
    tr.geometry.dispose();
  }
  tracers.length = 0;
  for (const p of particles) {
    scene.remove(p);
    p.material.dispose();
  }
  particles.length = 0;
}

function endGame() {
  state.mode = 'result';
  document.exitPointerLock();
  ui.crosshair.classList.add('hidden');
  ui.hud.classList.add('hidden');

  // Lv.3 はタイムアウト(逃がした的)もミスとして命中率の分母に含める
  const accDenominator = state.level === 3 ? state.shots + state.escapes : state.shots;
  const acc = accDenominator > 0 ? (state.hits / accDenominator) * 100 : 0;

  const bestKey = `aimlovers_best_${state.level}`;
  const isRecord = state.score > state.best[state.level];
  if (isRecord) {
    state.best[state.level] = state.score;
    localStorage.setItem(bestKey, String(state.score));
  }

  ui.resLevel.textContent = `Lv.${state.level} ${LEVELS[state.level].name} — RESULT`;
  ui.resScore.textContent = state.score;
  ui.resAcc.textContent = acc.toFixed(1) + '%';
  ui.resShots.textContent = state.shots;
  ui.resBest.textContent = state.best[state.level];
  ui.newRecord.classList.toggle('hidden', !isRecord);
  updateBestDisplays();

  // Lv.2: 追従精度
  ui.statTracking.classList.toggle('hidden', state.level !== 2);
  if (state.level === 2) {
    const tracking = state.playTime > 0 ? (state.trackTime / state.playTime) * 100 : 0;
    ui.resTracking.textContent = tracking.toFixed(1) + '%';
  }

  // Lv.3: 反応時間・コンボ
  const isL3 = state.level === 3;
  ui.statAvgReaction.classList.toggle('hidden', !isL3);
  ui.statBestReaction.classList.toggle('hidden', !isL3);
  ui.statMaxCombo.classList.toggle('hidden', !isL3);
  if (isL3) {
    if (state.reactions.length > 0) {
      const avg = state.reactions.reduce((a, b) => a + b, 0) / state.reactions.length;
      const fastest = Math.min(...state.reactions);
      ui.resAvgReaction.textContent = Math.round(avg * 1000) + 'ms';
      ui.resBestReaction.textContent = Math.round(fastest * 1000) + 'ms';
    } else {
      ui.resAvgReaction.textContent = '--ms';
      ui.resBestReaction.textContent = '--ms';
    }
    ui.resMaxCombo.textContent = state.maxCombo;
  }

  setOverlay('result');
}

let pausedFrom = 'playing'; // ポーズ時のモード(再開時に復帰するため)

function pauseGame() {
  if (state.mode !== 'playing' && state.mode !== 'countdown') return;
  pausedFrom = state.mode;
  state.mode = 'paused';
  setOverlay('pause');
  ui.crosshair.classList.add('hidden');
}

function resumeGame() {
  state.mode = pausedFrom;
  setOverlay(null);
  ui.crosshair.classList.remove('hidden');
  if (pausedFrom === 'countdown') ui.countdown.classList.remove('hidden');
}

function quitToMenu() {
  state.mode = 'menu';
  targets.forEach((t) => (t.visible = false));
  setOverlay('menu');
  ui.crosshair.classList.add('hidden');
  ui.hud.classList.add('hidden');
}

function setOverlay(name) {
  ui.menu.classList.toggle('hidden', name !== 'menu');
  ui.pause.classList.toggle('hidden', name !== 'pause');
  ui.result.classList.toggle('hidden', name !== 'result');
  if (name !== null) ui.countdown.classList.add('hidden');
}

// ============================== HUD ==============================
function updateHud() {
  ui.hudScore.textContent = state.score;
  const accDenominator = state.level === 3 ? state.shots + state.escapes : state.shots;
  const acc = accDenominator > 0 ? (state.hits / accDenominator) * 100 : null;
  ui.hudAcc.textContent = acc === null ? '--%' : acc.toFixed(0) + '%';
  if (state.level === 3) ui.hudComboValue.textContent = 'x' + state.combo;
}

// ============================== Pointer Lock 管理 ==============================
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (!locked) {
    // プレイ中にロックが外れた(ESC等) → ポーズ
    if (state.mode === 'playing' || state.mode === 'countdown') pauseGame();
  } else {
    // ポーズ中にロックが戻った → 再開
    if (state.mode === 'paused') resumeGame();
  }
});

function requestLock() {
  canvas.requestPointerLock();
}

// ゲーム中にロックが外れたままの場合の保険(クリックで再ロック)
canvas.addEventListener('click', () => {
  if (
    (state.mode === 'playing' || state.mode === 'countdown') &&
    document.pointerLockElement !== canvas
  ) {
    requestLock();
  }
});

// ============================== UI イベント ==============================
ui.levelBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    ui.levelBtns.forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.level = Number(btn.dataset.level);
  });
});

ui.startBtn.addEventListener('click', () => {
  audio.ensure();
  startGame();
  requestLock();
});

ui.resumeBtn.addEventListener('click', () => {
  audio.ensure();
  requestLock(); // lock 取得後に pointerlockchange で resumeGame が呼ばれる
});

ui.quitBtn.addEventListener('click', quitToMenu);

ui.retryBtn.addEventListener('click', () => {
  audio.ensure();
  startGame();
  requestLock();
});

ui.menuBtn.addEventListener('click', quitToMenu);

document.addEventListener('keydown', (e) => {
  if (e.code === 'KeyR' && state.mode === 'result') {
    audio.ensure();
    startGame();
    requestLock();
  }
});

ui.sens.addEventListener('input', () => {
  state.sensitivity = Number(ui.sens.value);
  ui.sensVal.textContent = state.sensitivity.toFixed(2);
  saveSettings();
});

ui.fov.addEventListener('input', () => {
  camera.fov = Number(ui.fov.value);
  camera.updateProjectionMatrix();
  ui.fovVal.textContent = ui.fov.value;
  saveSettings();
});

function saveSettings() {
  localStorage.setItem(
    'aimlovers_settings',
    JSON.stringify({ sens: state.sensitivity, fov: Number(ui.fov.value) })
  );
}

// ============================== メインループ ==============================
let last = performance.now();

function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  // カウントダウン
  if (state.mode === 'countdown') {
    const prev = Math.ceil(state.countdownLeft);
    state.countdownLeft -= dt;
    const cur = Math.ceil(state.countdownLeft);
    if (cur !== prev && cur > 0) ui.countdown.textContent = cur;
    if (state.countdownLeft <= 0) {
      state.mode = 'playing';
      ui.countdown.classList.add('hidden');
    }
  }

  // タイマー
  if (state.mode === 'playing') {
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      endGame();
    }
    ui.hudTimerValue.textContent = state.timeLeft.toFixed(1);
    ui.hudTimer.classList.toggle('low', state.timeLeft <= 10);

    // ---------- Lv.2: ターゲット移動 ----------
    if (state.level === 2) {
      const speed = currentMoveSpeed();
      for (const t of levelTargets()) {
        t.userData.turnTimer -= dt;
        if (t.userData.turnTimer <= 0) {
          setRandomDirection(t, speed);
          t.userData.turnTimer = THREE.MathUtils.randFloat(...TURN_INTERVAL);
        }
        t.userData.vel.setLength(speed); // 時間経過で徐々に加速
        t.position.addScaledVector(t.userData.vel, dt);
        // 出現範囲の端で反射
        for (const axis of ['x', 'y']) {
          const [min, max] = SPAWN[axis];
          if (t.position[axis] < min + TARGET_RADIUS) {
            t.position[axis] = min + TARGET_RADIUS;
            t.userData.vel[axis] *= -1;
          } else if (t.position[axis] > max - TARGET_RADIUS) {
            t.position[axis] = max - TARGET_RADIUS;
            t.userData.vel[axis] *= -1;
          }
        }
      }
      // 追従精度の計測(照準がターゲット上にある時間の割合)
      state.playTime += dt;
      raycaster.setFromCamera(SCREEN_CENTER, camera);
      if (raycaster.intersectObjects(shootableTargets()).length > 0) {
        state.trackTime += dt;
      }
    }

    // ---------- Lv.3: 出現・消滅の管理 ----------
    if (state.level === 3) {
      let escaped = false;
      for (const t of levelTargets()) {
        if (t.userData.phase === 'active') {
          t.userData.life -= dt;
          if (t.userData.life <= 0) {
            state.escapes++;
            state.combo = 0;
            escaped = true;
            scheduleRespawn(t);
          }
        } else {
          t.userData.respawnTimer -= dt;
          if (t.userData.respawnTimer <= 0) spawnTarget(t);
        }
      }
      if (escaped) updateHud();
    }
  }

  // ターゲットのスケール(出現アニメーション + Lv.3 は消滅前に縮小)
  for (const t of targets) {
    if (!t.visible) continue;
    let s = 1;
    if (t.userData.spawnAnim < 1) {
      t.userData.spawnAnim = Math.min(t.userData.spawnAnim + dt * 6, 1);
      const a = t.userData.spawnAnim;
      s = 1 - (1 - a) * (1 - a) * 0.999;
    }
    if (state.level === 3 && t.userData.phase === 'active') {
      const shrinkStart = 0.3;
      if (t.userData.life < shrinkStart) {
        s *= Math.max(t.userData.life / shrinkStart, 0.05);
      }
    }
    t.scale.setScalar(s);
  }

  // トレーサー更新
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i];
    tr.userData.life -= dt;
    if (tr.userData.life <= 0) {
      scene.remove(tr);
      tr.geometry.dispose();
      tracers.splice(i, 1);
    }
  }

  // パーティクル更新
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.userData.life -= dt;
    if (p.userData.life <= 0) {
      scene.remove(p);
      p.material.dispose();
      particles.splice(i, 1);
      continue;
    }
    p.userData.vel.y -= 9.8 * dt;
    p.position.addScaledVector(p.userData.vel, dt);
    p.rotation.x += dt * 8;
    p.rotation.y += dt * 6;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

// ============================== リサイズ ==============================
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
