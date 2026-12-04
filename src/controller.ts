import './remote/remote.css';
import { CameraManager } from './camera/CameraManager';
import { HandTracker } from './tracking/HandTracker';
import { RemoteLink, type RemoteMessage } from './remote/RemoteLink';

const form = document.querySelector<HTMLFormElement>('#join-form')!;
const codeInput = document.querySelector<HTMLInputElement>('#room-code-input')!;
const cameraPanel = document.querySelector<HTMLElement>('#camera-panel')!;
const video = document.querySelector<HTMLVideoElement>('#camera-preview')!;
const controllerStatus = document.querySelector<HTMLElement>('#controller-status')!;
const error = document.querySelector<HTMLElement>('#controller-error')!;
const disconnectButton = document.querySelector<HTMLButtonElement>('#disconnect-button')!;
const camera = new CameraManager(video);
const tracker = new HandTracker();
let link: RemoteLink | null = null;
let running = false;
let peerConnected = false;
let pairingResolve: (() => void) | null = null;
let pairingReject: ((error: Error) => void) | null = null;

const codeFromUrl = new URLSearchParams(location.search).get('code');
if (codeFromUrl) codeInput.value = codeFromUrl.toUpperCase().slice(0, 10);

function receive(message: RemoteMessage): void {
  if (message.type === 'ready') {
    controllerStatus.textContent = 'Connected. Move your hands in front of the camera.';
    pairingResolve?.();
    pairingResolve = null;
    pairingReject = null;
  } else if (message.type === 'peer') {
    peerConnected = message.connected;
    controllerStatus.textContent = peerConnected
      ? 'TV connected! Move your hands to catch the bubbles.'
      : 'Waiting for the TV to reconnect…';
  } else if (message.type === 'error') {
    pairingReject?.(new Error(message.message));
    pairingResolve = null;
    pairingReject = null;
    showError(message.message);
  }
}

function showError(message: string): void {
  running = false;
  link?.close();
  link = null;
  camera.stop();
  tracker.close();
  error.textContent = message;
  error.hidden = false;
  controllerStatus.textContent = 'Disconnected';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  error.hidden = true;
  const code = codeInput.value.trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code)) {
    error.textContent = 'Enter the 10-character code shown on the TV.';
    error.hidden = false;
    return;
  }
  form.hidden = true;
  cameraPanel.hidden = false;
  controllerStatus.textContent = 'Connecting to the TV…';
  const connected = new Promise<void>((resolve, reject) => {
    pairingResolve = resolve;
    pairingReject = reject;
  });
  link = new RemoteLink(code, 'camera', receive);
  link.connect();

  try {
    // Confirm the room exists before asking for camera permission.
    await connected;
    await camera.start();
    await tracker.initialize();
    running = true;
    requestAnimationFrame(loop);
  } catch (reason) {
    showError(reason instanceof Error ? reason.message : 'Could not start the camera.');
    form.hidden = false;
    cameraPanel.hidden = true;
  }
});

function loop(now: number): void {
  if (!running) return;
  requestAnimationFrame(loop);
  const detected = tracker.detect(video, now).map(({ x, y }) => ({ x, y }));
  // Quiet cameras send no Redis traffic. The TV clears stale hand points after
  // 250ms, so an explicit empty update is unnecessary when a hand disappears.
  if (peerConnected && detected.length) link?.sendHands(detected, now);
  if (!peerConnected) controllerStatus.textContent = 'Camera ready. Waiting for the TV…';
}

function disconnect(): void {
  running = false;
  link?.close();
  link = null;
  camera.stop();
  tracker.close();
  form.hidden = false;
  cameraPanel.hidden = true;
  controllerStatus.textContent = 'Disconnected';
}

disconnectButton.addEventListener('click', disconnect);
window.addEventListener('pagehide', () => {
  running = false;
  link?.close();
  camera.stop();
  tracker.close();
});
