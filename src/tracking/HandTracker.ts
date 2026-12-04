import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandPoint } from '../types';

export class HandTracker {
  private landmarker: HandLandmarker | null = null;
  private lastInferenceTime = 0;
  private cachedHands: HandPoint[] = [];

  async initialize(): Promise<void> {
    this.close();
    const vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm',
    );

    const options = {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      },
      runningMode: 'VIDEO' as const,
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    };

    // GPU delegates are unavailable or unstable in some mobile browsers/devices.
    // Retry with CPU rather than treating a tracking setup failure as camera denial.
    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'GPU' },
      });
    } catch (gpuError) {
      console.warn('MediaPipe GPU delegate unavailable; falling back to CPU.', gpuError);
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'CPU' },
      });
    }
    this.lastInferenceTime = 0;
    this.cachedHands = [];
  }

  detect(video: HTMLVideoElement, now: number): HandPoint[] {
    if (!this.landmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return this.cachedHands;
    // Keep the last result between inference frames; do not interpret skipped frames as lost hands.
    if (now - this.lastInferenceTime < 41) return this.cachedHands;
    this.lastInferenceTime = now;

    try {
      const result = this.landmarker.detectForVideo(video, now);
      this.cachedHands = result.landmarks.map((landmarks, id) => {
        const palm = [0, 5, 9, 13, 17];
        const x = palm.reduce((sum, index) => sum + landmarks[index].x, 0) / palm.length;
        const y = palm.reduce((sum, index) => sum + landmarks[index].y, 0) / palm.length;
        return { id, x: 1 - x, y, confidence: 1, timestamp: now };
      });
      return this.cachedHands;
    } catch (error) {
      console.error('Hand tracking frame failed:', error);
      this.cachedHands = [];
      return this.cachedHands;
    }
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.cachedHands = [];
    this.lastInferenceTime = 0;
  }
}
