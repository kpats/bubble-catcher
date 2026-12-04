import './style.css';
import { CameraManager } from './camera/CameraManager';
import { HandTracker } from './tracking/HandTracker';
import { BubbleEngine } from './game/BubbleEngine';
import { AudioManager } from './audio/AudioManager';

const video = document.querySelector<HTMLVideoElement>('#camera')!;
const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas')!;
const ctx = canvas.getContext('2d')!;
const welcome = document.querySelector<HTMLElement>('#welcome')!;
const errorPanel = document.querySelector<HTMLElement>('#error')!;
const errorMessage = document.querySelector<HTMLElement>('#error-message')!;
const status = document.querySelector<HTMLElement>('#status')!;
const startButton = document.querySelector<HTMLButtonElement>('#start-button')!;
const retryButton = document.querySelector<HTMLButtonElement>('#retry-button')!;
const pauseButton = document.querySelector<HTMLButtonElement>('#pause-button')!;
const soundButton = document.querySelector<HTMLButtonElement>('#sound-button')!;
const repeatPromptButton = document.querySelector<HTMLButtonElement>('#repeat-prompt-button')!;
const modeSelect = document.querySelector<HTMLSelectElement>('#learning-mode')!;

const camera = new CameraManager(video);
const tracker = new HandTracker();
const bubbles = new BubbleEngine();
const audio = new AudioManager();

window.addEventListener('error', (event) => {
  if (!welcome.hidden) status.textContent = `Game setup failed: ${event.message || 'please refresh and try again.'}`;
});
window.addEventListener('unhandledrejection', (event) => {
  if (!welcome.hidden) status.textContent = `Game setup failed: ${event.reason?.message || 'please refresh and try again.'}`;
});

let running = false;
let paused = false;
let previousFrame = 0;
let lastHands: ReturnType<HandTracker['detect']> = [];
let speechErrorMessage = '';

function showSpeechError(reason: string): void {
  speechErrorMessage = reason === 'not-allowed'
    ? 'This browser blocked speech. Speech does not need a permission prompt; try Chrome or Safari and check device volume.'
    : reason === 'voice-unavailable'
      ? 'No English speech voice is available on this device. Try Chrome or Safari.'
      : `Speech could not play (${reason}). Check device volume or try Chrome or Safari.`;
  status.textContent = speechErrorMessage;
}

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

async function start(): Promise<void> {
  startButton.disabled = true;
  startButton.textContent = 'Starting camera…';
  retryButton.disabled = true;
  status.textContent = 'Getting the camera ready…';
  // Speak directly in the click gesture; some browsers block speech begun only
  // after camera and model setup have awaited network/device work.
  const promptStarted = audio.say(
    `Hello, little explorer! Find ${bubbles.targetPrompt} and catch its bubble!`,
    false,
    showSpeechError,
  );
  if (!promptStarted) {
    speechErrorMessage = 'Voice is not available in this browser. You can still play using the on-screen prompt.';
    status.textContent = speechErrorMessage;
  }
  let cameraReady = false;
  try {
    await audio.unlock();
    await camera.start();
    cameraReady = true;
    status.textContent = 'Camera ready! Getting hand tracking ready…';
    await tracker.initialize();
    welcome.hidden = true;
    errorPanel.hidden = true;
    pauseButton.hidden = false;
    repeatPromptButton.hidden = false;
    if (!speechErrorMessage) status.textContent = `Find ${bubbles.targetPrompt}!`;
    running = true;
    paused = false;
    requestAnimationFrame(loop);
  } catch (error) {
    tracker.close();
    // If the camera is already working, keep its stream alive. A tracking/model
    // initialization error must not be reported as a camera-access failure.
    if (!cameraReady) camera.stop();
    const detail = error instanceof Error ? error.message : 'Unknown startup error.';
    errorMessage.textContent = cameraReady
      ? `The camera is working, but hand tracking could not start. Check your internet connection and retry. Details: ${detail}`
      : detail || 'The camera could not start. Check camera permission and try again.';
    welcome.hidden = true;
    errorPanel.hidden = false;
    status.textContent = cameraReady ? 'Hand tracking could not start.' : 'The camera could not start.';
  } finally {
    startButton.disabled = false;
    startButton.textContent = "Let's play!";
    retryButton.disabled = false;
  }
}

function loop(now: number): void {
  if (!running) return;
  requestAnimationFrame(loop);
  if (paused) return;

  const dt = Math.min((now - (previousFrame || now)) / 1000, .05);
  previousFrame = now;

  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

  const detected = tracker.detect(video, now);
  if (detected.length) lastHands = detected;
  else if (now - (lastHands[0]?.timestamp ?? 0) > 250) lastHands = [];

  const before = performance.now();
  const burstCount = bubbles.update(ctx, lastHands, now, dt);
  for (let i = 0; i < burstCount; i++) audio.pop();
  const caught = bubbles.lastCorrectCatch;
  if (caught) {
    audio.say(successMessage(caught, modeSelect.value));
    audio.say(`Now find ${bubbles.targetPrompt}.`);
    status.textContent = `Find ${bubbles.targetPrompt}!`;
  }
  bubbles.draw(ctx, now);

  // Hand indicators are deliberately subtle; no face analysis or recording is performed.
  for (const hand of lastHands) {
    const x = hand.x * window.innerWidth;
    const y = hand.y * window.innerHeight;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  void before;
}

function successMessage(label: string, mode: string): string {
  if (mode === 'letters') {
    const sounds: Record<string, string> = { A: 'ah', B: 'buh', C: 'kuh', D: 'duh', E: 'eh', F: 'fff' };
    return `Great catching the letter ${label}! ${label} says ${sounds[label] ?? label}.`;
  }
  if (mode === 'animals') {
    const sounds: Record<string, string> = { Cat: 'meow', Dog: 'woof', Duck: 'quack', Bird: 'tweet' };
    return sounds[label] ? `You found the ${label.toLowerCase()}! It says ${sounds[label]}!` : `You found the ${label.toLowerCase()}! Great job!`;
  }
  return `Great job! You found ${label}!`;
}

function stop(): void {
  running = false;
  camera.stop();
  tracker.close();
  window.speechSynthesis?.cancel();
}

document.addEventListener('bubble-catcher-start', () => { void start(); });
retryButton.addEventListener('click', start);
pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  status.textContent = paused ? 'Taking a little break!' : `Find ${bubbles.targetPrompt}!`;
  if (!paused) previousFrame = 0;
});
soundButton.addEventListener('click', () => {
  const enabled = soundButton.getAttribute('aria-pressed') !== 'true';
  soundButton.setAttribute('aria-pressed', String(enabled));
  soundButton.textContent = enabled ? 'Sound on' : 'Sound off';
  audio.setEnabled(enabled);
});
repeatPromptButton.addEventListener('click', () => {
  const prompt = `Find ${bubbles.targetPrompt} and catch its bubble!`;
  if (!audio.isEnabled) {
    status.textContent = 'Sound is off. Turn sound on to hear the prompt.';
    return;
  }
  const started = audio.say(prompt, false, showSpeechError, () => {
    status.textContent = `Speaking: Find ${bubbles.targetPrompt}!`;
  });
  status.textContent = started
    ? `Listen: Find ${bubbles.targetPrompt}!`
    : `Voice is not available here. ${`Find ${bubbles.targetPrompt}!`}`;
  if (!started) speechErrorMessage = status.textContent;
});
modeSelect.addEventListener('change', () => {
  bubbles.setMode(modeSelect.value as import('./game/BubbleEngine').LearningMode);
  status.textContent = `Ready to learn ${modeSelect.options[modeSelect.selectedIndex].text.toLowerCase()}!`;
});
window.addEventListener('pagehide', stop);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) paused = true;
});
