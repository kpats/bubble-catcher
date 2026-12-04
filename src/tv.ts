import './remote/remote.css';
import { AudioManager } from './audio/AudioManager';
import { BubbleEngine, type LearningMode } from './game/BubbleEngine';
import { createRoomCode, RemoteLink, type RemoteMessage } from './remote/RemoteLink';
import type { HandPoint } from './types';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas')!;
const ctx = canvas.getContext('2d')!;
const setup = document.querySelector<HTMLElement>('#setup-screen')!;
const createRoomButton = document.querySelector<HTMLButtonElement>('#create-room-button')!;
const pairingPanel = document.querySelector<HTMLElement>('#pairing-panel')!;
const roomCodeLabel = document.querySelector<HTMLElement>('#room-code')!;
const connectionStatus = document.querySelector<HTMLElement>('#connection-status')!;
const startButton = document.querySelector<HTMLButtonElement>('#start-game-button')!;
const status = document.querySelector<HTMLElement>('#status')!;
const usageIndicator = document.querySelector<HTMLElement>('#usage-indicator')!;
const controls = document.querySelector<HTMLElement>('.tv-controls')!;
const changeModeButton = document.querySelector<HTMLButtonElement>('#change-mode-button')!;
const pauseButton = document.querySelector<HTMLButtonElement>('#pause-button')!;
const repeatButton = document.querySelector<HTMLButtonElement>('#repeat-prompt-button')!;
const soundButton = document.querySelector<HTMLButtonElement>('#sound-button')!;
const modeSelect = document.querySelector<HTMLSelectElement>('#learning-mode')!;

const bubbles = new BubbleEngine();
const audio = new AudioManager();
let link: RemoteLink | null = null;
let running = false;
let paused = false;
let controllerConnected = false;
let lastHands: HandPoint[] = [];
let previousFrame = 0;

function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function receive(message: RemoteMessage): void {
  if (message.type === 'error') {
    connectionStatus.textContent = message.message;
    link?.close();
    link = null;
    createRoomButton.disabled = false;
    createRoomButton.textContent = 'Try again';
    createRoomButton.hidden = false;
    pairingPanel.hidden = true;
  } else if (message.type === 'peer') {
    controllerConnected = message.connected;
    setup.classList.toggle('camera-ready', controllerConnected);
    startButton.disabled = !controllerConnected;
    connectionStatus.textContent = controllerConnected
      ? 'Camera connected! You are ready to play.'
      : 'Waiting for your camera…';
    if (!controllerConnected && running) {
      paused = true;
      pauseButton.textContent = 'Resume';
      status.textContent = 'Camera disconnected. Reconnect to keep playing.';
    } else if (controllerConnected && running && paused) {
      status.textContent = 'Camera reconnected. Press Resume when ready.';
    }
  } else if (message.type === 'hands') {
    lastHands = message.hands.map((hand, id) => ({
      ...hand,
      id,
      confidence: 1,
      timestamp: performance.now(),
    }));
  } else if (message.type === 'usage') {
    usageIndicator.textContent = `Approx. free Redis left: ${message.remainingPercent}%`;
    usageIndicator.hidden = false;
  }
}

createRoomButton.addEventListener('click', () => {
  const code = createRoomCode();
  roomCodeLabel.textContent = code;
  pairingPanel.hidden = false;
  createRoomButton.hidden = true;
  connectionStatus.textContent = 'Connecting…';
  link = new RemoteLink(code, 'tv', receive);
  link.connect();
});

startButton.addEventListener('click', async () => {
  if (!controllerConnected) return;
  await audio.unlock();
  audio.playClips([`find-${bubbles.targetLabel.toLowerCase()}`]);
  setup.hidden = true;
  canvas.hidden = false;
  controls.hidden = false;
  status.hidden = false;
  status.textContent = `Find ${bubbles.targetLabel}`;
  running = true;
  paused = false;
  requestAnimationFrame(loop);
});

changeModeButton.addEventListener('click', () => {
  running = false;
  paused = false;
  previousFrame = 0;
  lastHands = [];
  canvas.hidden = true;
  controls.hidden = true;
  status.hidden = true;
  setup.hidden = false;
  modeSelect.focus();
});

function loop(now: number): void {
  if (!running) return;
  requestAnimationFrame(loop);
  if (paused) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dt = Math.min((now - (previousFrame || now)) / 1000, .05);
  previousFrame = now;
  if (now - (lastHands[0]?.timestamp ?? 0) > 250) lastHands = [];
  ctx.clearRect(0, 0, width, height);
  const burstCount = bubbles.update(ctx, lastHands, now, dt);
  for (let i = 0; i < burstCount; i++) audio.pop();
  if (bubbles.lastCorrectCatch) {
    audio.playClips([`find-${bubbles.targetLabel.toLowerCase()}`]);
    status.textContent = `Find ${bubbles.targetLabel}`;
  }
  bubbles.draw(ctx, now);
  for (const hand of lastHands) {
    const x = hand.x * width;
    const y = hand.y * height;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
}

pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  status.textContent = paused ? 'Taking a little break!' : `Find ${bubbles.targetLabel}`;
  if (!paused) previousFrame = 0;
});
repeatButton.addEventListener('click', () => {
  audio.playClips([`find-${bubbles.targetLabel.toLowerCase()}`]);
});
soundButton.addEventListener('click', () => {
  const enabled = soundButton.getAttribute('aria-pressed') !== 'true';
  soundButton.setAttribute('aria-pressed', String(enabled));
  soundButton.textContent = enabled ? 'Sound on' : 'Sound off';
  audio.setEnabled(enabled);
});
modeSelect.addEventListener('change', () => {
  bubbles.setMode(modeSelect.value as LearningMode);
  status.textContent = `Ready to learn ${modeSelect.options[modeSelect.selectedIndex].text.toLowerCase()}!`;
});
window.addEventListener('pagehide', () => {
  running = false;
  link?.close();
});
