export interface HandPoint {
  id: number;
  x: number; // normalized 0..1, mirrored to match the preview
  y: number;
  confidence: number;
  timestamp: number;
}

export type BubbleState = 'floating' | 'following' | 'bursting';

export interface Bubble {
  id: number;
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  state: BubbleState;
  targetHandId?: number;
  followStartedAt?: number;
  followDuration: number;
  opacity: number;
  scale: number;
  hue: number;
  label: string;
}
