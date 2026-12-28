'use strict';

// ---------- 설정 ----------
const COLS = 10;
const VISIBLE_ROWS = 20;
const HIDDEN_ROWS = 2; // 화면 위쪽의 보이지 않는 여유 줄
const ROWS = VISIBLE_ROWS + HIDDEN_ROWS;
const CELL = 30;
const PREVIEW_CELL = 24;

const LOCK_DELAY = 500;
const REPEAT_DELAY = 170; // 좌우 키를 누르고 있을 때 반복이 시작되기까지(ms)
const REPEAT_INTERVAL = 50;
const LINE_SCORES = [0, 100, 300, 500, 800];
const KICKS = [0, 1, -1, 2, -2];
const BEST_KEY = 'tetris-best-score';

const PIECES = {
  I: { color: '#4dd0f5', shape: ['....', 'XXXX', '....', '....'] },
  O: { color: '#ffd43b', shape: ['XX', 'XX'] },
  T: { color: '#b15be8', shape: ['.X.', 'XXX', '...'] },
  S: { color: '#51cf66', shape: ['.XX', 'XX.', '...'] },
  Z: { color: '#fa5252', shape: ['XX.', '.XX', '...'] },
  J: { color: '#4270f5', shape: ['X..', 'XXX', '...'] },
  L: { color: '#ff922b', shape: ['..X', 'XXX', '...'] },
};

// ---------- 화면 요소 ----------
const $ = (id) => document.getElementById(id);
const boardCtx = $('board').getContext('2d');
const nextCtx = $('next').getContext('2d');
const holdCtx = $('hold').getContext('2d');

// ---------- 상태 ----------
let state = 'ready'; // ready | playing | paused | over
let board = [];
let bag = [];
let current = null; // { type, matrix, x, y, lowestY }
let nextType = null;
let holdType = null;
let holdUsed = false;
let score = 0;
let lines = 0;
let level = 1;
let best = loadBest();
let fallTimer = 0;
let lockTimer = 0;
let lastTime = 0;
const heldKeys = new Map(); // 키 코드 -> 다음 반복까지 남은 시간

// localStorage가 막힌 환경에서도 게임은 계속되어야 한다.
function loadBest() {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest() {
  try {
    localStorage.setItem(BEST_KEY, String(best));
  } catch {
    // 저장하지 못하면 이번 실행 동안만 유지한다.
  }
}

// ---------- 블록 ----------
const emptyRow = () => Array(COLS).fill(null);

// 7-bag: 7종을 한 묶음으로 섞어서 차례로 꺼낸다.
function drawFromBag() {
  if (bag.length === 0) {
    bag = Object.keys(PIECES);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  return bag.pop();
}

function spawn(type) {
  const matrix = PIECES[type].shape.map((row) => [...row].map((c) => c === 'X'));
  const y = type === 'I' ? HIDDEN_ROWS - 1 : HIDDEN_ROWS; // I는 첫 줄이 비어 있다
  const x = Math.floor((COLS - matrix[0].length) / 2);
  current = { type, matrix, x, y, lowestY: y };
  fallTimer = 0;
  lockTimer = 0;
  if (collides(matrix, x, y)) gameOver();
}

function spawnNext() {
  const type = nextType;
  nextType = drawFromBag();
  spawn(type);
}

function forEachCell(matrix, fn) {
  matrix.forEach((row, y) => row.forEach((filled, x) => filled && fn(x, y)));
}

function collides(matrix, px, py) {
  let hit = false;
  forEachCell(matrix, (cx, cy) => {
    const x = px + cx;
    const y = py + cy;
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS || board[y][x]) hit = true;
  });
  return hit;
}

function rotated(matrix, dir) {
  const n = matrix.length;
  return matrix.map((row, y) =>
    row.map((_, x) => (dir > 0 ? matrix[n - 1 - x][y] : matrix[x][n - 1 - y])));
}

// ---------- 동작 ----------
function move(dx) {
  if (!collides(current.matrix, current.x + dx, current.y)) current.x += dx;
}

function rotate(dir) {
  const matrix = rotated(current.matrix, dir);
  for (const dx of KICKS) {
    if (!collides(matrix, current.x + dx, current.y)) {
      current.matrix = matrix;
      current.x += dx;
      return;
    }
  }
}

function isGrounded() {
  return collides(current.matrix, current.x, current.y + 1);
}

function stepDown() {
  if (isGrounded()) return false;
  current.y++;
  // 더 낮은 줄로 내려갔을 때만 고정 시간을 다시 센다.
  if (current.y > current.lowestY) {
    current.lowestY = current.y;
    lockTimer = 0;
  }
  return true;
}

function softDrop() {
  if (stepDown()) {
    fallTimer = 0;
    addScore(1);
  }
}

function hardDrop() {
  const distance = ghostY() - current.y;
  current.y += distance;
  addScore(distance * 2);
  lockPiece();
}

function ghostY() {
  let y = current.y;
  while (!collides(current.matrix, current.x, y + 1)) y++;
  return y;
}

function hold() {
  if (holdUsed) return;
  const swapped = holdType;
  holdType = current.type;
  holdUsed = true;
  if (swapped) spawn(swapped);
  else spawnNext();
}

function lockPiece() {
  forEachCell(current.matrix, (cx, cy) => {
    board[current.y + cy][current.x + cx] = current.type;
  });
  clearLines();
  holdUsed = false;
  spawnNext();
}

function clearLines() {
  const remaining = board.filter((row) => row.some((cell) => !cell));
  const cleared = ROWS - remaining.length;
  if (cleared === 0) return;
  board = [...Array.from({ length: cleared }, emptyRow), ...remaining];
  addScore(LINE_SCORES[cleared] * level);
  lines += cleared;
  level = Math.floor(lines / 10) + 1;
}

function addScore(points) {
  score += points;
  if (score > best) {
    best = score;
    saveBest();
  }
}

function fallInterval() {
  return Math.max(100, 1000 - (level - 1) * 80);
}

// ---------- 게임 진행 ----------
function startGame() {
  board = Array.from({ length: ROWS }, emptyRow);
  bag = [];
  holdType = null;
  holdUsed = false;
  score = 0;
  lines = 0;
  level = 1;
  heldKeys.clear();
  state = 'playing';
  hideOverlay();
  nextType = drawFromBag();
  spawnNext();
}

function pause() {
  state = 'paused';
  heldKeys.clear();
  showOverlay('일시정지', 'P 키를 누르면 계속합니다', '계속하기', true);
}

function resume() {
  state = 'playing';
  hideOverlay();
}

function gameOver() {
  state = 'over';
  heldKeys.clear();
  showOverlay('게임 오버', `점수 ${score.toLocaleString()}\n최고 점수 ${best.toLocaleString()}`, '다시 시작');
}

function showOverlay(title, text, buttonLabel, withRestart = false) {
  $('overlay-title').textContent = title;
  $('overlay-text').textContent = text;
  $('primary-btn').textContent = buttonLabel;
  $('restart-btn').hidden = !withRestart;
  $('overlay').hidden = false;
}

function hideOverlay() {
  $('overlay').hidden = true;
}

function update(dt) {
  for (const [code, remaining] of [...heldKeys]) {
    let left = remaining - dt;
    while (left <= 0) {
      REPEATABLE[code]();
      left += REPEAT_INTERVAL;
    }
    heldKeys.set(code, left);
  }

  if (isGrounded()) {
    fallTimer = 0;
    lockTimer += dt;
    if (lockTimer >= LOCK_DELAY) lockPiece();
    return;
  }
  fallTimer += dt;
  while (fallTimer >= fallInterval() && stepDown()) {
    fallTimer -= fallInterval();
  }
}

// ---------- 그리기 ----------
function drawCell(ctx, x, y, size, type) {
  ctx.fillStyle = PIECES[type].color;
  ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(x + 1, y + 1, size - 2, 3);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.fillRect(x + 1, y + size - 4, size - 2, 3);
}

function drawBoard() {
  const ctx = boardCtx;
  ctx.fillStyle = '#0c0e16';
  ctx.fillRect(0, 0, COLS * CELL, VISIBLE_ROWS * CELL);
  ctx.fillStyle = '#1e2130';
  for (let x = 1; x < COLS; x++) ctx.fillRect(x * CELL, 0, 1, VISIBLE_ROWS * CELL);
  for (let y = 1; y < VISIBLE_ROWS; y++) ctx.fillRect(0, y * CELL, COLS * CELL, 1);

  const drawAt = (x, y, type) =>
    drawCell(ctx, x * CELL, (y - HIDDEN_ROWS) * CELL, CELL, type);

  board.forEach((row, y) => row.forEach((type, x) => type && drawAt(x, y, type)));

  if (!current) return;
  if (state !== 'over') {
    const gy = ghostY();
    ctx.globalAlpha = 0.3;
    forEachCell(current.matrix, (cx, cy) => drawAt(current.x + cx, gy + cy, current.type));
    ctx.globalAlpha = 1;
  }
  forEachCell(current.matrix, (cx, cy) => drawAt(current.x + cx, current.y + cy, current.type));
}

function drawPreview(ctx, type, alpha = 1) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  if (!type) return;
  const rows = PIECES[type].shape.filter((row) => row.includes('X'));
  const left = (width - rows[0].length * PREVIEW_CELL) / 2;
  const top = (height - rows.length * PREVIEW_CELL) / 2;
  ctx.globalAlpha = alpha;
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === 'X') drawCell(ctx, left + x * PREVIEW_CELL, top + y * PREVIEW_CELL, PREVIEW_CELL, type);
  }));
  ctx.globalAlpha = 1;
}

function render() {
  drawBoard();
  drawPreview(nextCtx, nextType);
  drawPreview(holdCtx, holdType, holdUsed ? 0.35 : 1);
  $('score').textContent = score.toLocaleString();
  $('best').textContent = best.toLocaleString();
  $('level').textContent = level;
  $('lines').textContent = lines;
}

function loop(time) {
  const dt = Math.min(time - lastTime, 100); // 잠깐 멈췄다 돌아와도 블록이 건너뛰지 않게 한다
  lastTime = time;
  if (state === 'playing') update(dt);
  render();
  requestAnimationFrame(loop);
}

// ---------- 입력 ----------
// e.code를 쓰면 한글 입력 상태에서도 Z, C, P 키가 동작한다.
const REPEATABLE = {
  ArrowLeft: () => move(-1),
  ArrowRight: () => move(1),
  ArrowDown: softDrop,
};
const SINGLE = {
  ArrowUp: () => rotate(1),
  KeyZ: () => rotate(-1),
  Space: hardDrop,
  KeyC: hold,
  KeyP: pause,
};

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (state === 'paused' && e.code === 'KeyP' && !e.repeat) {
    resume();
    return;
  }
  if (state !== 'playing') return;

  const action = REPEATABLE[e.code] || SINGLE[e.code];
  if (!action) return;
  e.preventDefault();
  if (e.repeat) return; // 반복 입력은 update()에서 직접 처리한다

  if (REPEATABLE[e.code]) {
    if (e.code === 'ArrowLeft') heldKeys.delete('ArrowRight');
    if (e.code === 'ArrowRight') heldKeys.delete('ArrowLeft');
    heldKeys.set(e.code, e.code === 'ArrowDown' ? REPEAT_INTERVAL : REPEAT_DELAY);
  }
  action();
});

document.addEventListener('keyup', (e) => heldKeys.delete(e.code));

window.addEventListener('blur', () => {
  if (state === 'playing') pause();
});

$('primary-btn').addEventListener('click', () => (state === 'paused' ? resume() : startGame()));
$('restart-btn').addEventListener('click', startGame);

// ---------- 시작 ----------
board = Array.from({ length: ROWS }, emptyRow);
$('overlay-text').textContent = '시작 버튼을 눌러 주세요';
requestAnimationFrame(loop);
