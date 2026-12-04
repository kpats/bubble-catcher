export class CameraManager {
  private stream: MediaStream | null = null;

  constructor(private readonly video: HTMLVideoElement) {}

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access is unavailable in this browser. Open the HTTPS link in the latest Chrome or Edge and allow camera access.');
    }

    // Reuse an already-live stream when the user retries after a tracking setup error.
    if (this.stream?.getVideoTracks().some(track => track.readyState === 'live')) {
      this.video.srcObject = this.stream;
      await this.video.play();
      return;
    }

    this.stop();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw new Error('Camera permission was denied. Allow camera access for this site in your browser settings, then try again.');
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        throw new Error('No camera was found. Connect or enable a camera, then try again.');
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        throw new Error('The camera is busy in another app. Close other apps or browser tabs using it, then try again.');
      }
      throw new Error(`Unable to start the camera${error instanceof Error ? `: ${error.message}` : '.'}`);
    }

    this.stream = stream;
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    const videoReady = new Promise<void>((resolve, reject) => {
      if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return resolve();
      const onReady = () => { cleanup(); resolve(); };
      const onError = () => { cleanup(); reject(new Error('The camera started, but the video feed could not be displayed.')); };
      const cleanup = () => {
        this.video.removeEventListener('loadeddata', onReady);
        this.video.removeEventListener('error', onError);
      };
      this.video.addEventListener('loadeddata', onReady, { once: true });
      this.video.addEventListener('error', onError, { once: true });
    });
    // Explicitly start playback before waiting for the first decoded frame.
    await this.video.play();
    await videoReady;
  }

  stop(): void {
    const stream = this.stream ?? (this.video.srcObject as MediaStream | null);
    stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
