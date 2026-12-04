import type { Bubble, HandPoint } from '../types';

export class BubbleEngine {
  private bubbles: Bubble[] = [];
  private nextId = 1;
  private lastSpawn = 0;
  private mode: LearningMode = 'letters';
  private target = 0;
  private caughtLabel: string | null = null;

  setMode(mode: LearningMode): void { this.mode = mode; this.target = 0; this.bubbles = []; }
  get targetLabel(): string { return lessons[this.mode][this.target % lessons[this.mode].length].label; }
  get targetPrompt(): string { return lessons[this.mode][this.target % lessons[this.mode].length].prompt; }
  get lastCorrectCatch(): string | null { return this.caughtLabel; }

  update(ctx: CanvasRenderingContext2D, hands: HandPoint[], now: number, dt: number): number {
    // Work in CSS pixels; the canvas backing store may be scaled for devicePixelRatio.
    const width = ctx.canvas.clientWidth;
    const height = ctx.canvas.clientHeight;
    let newlyBurst = 0;
    this.caughtLabel = null;
    this.ensureTargetBubble(width, height);

    if (this.bubbles.length < 7 && now - this.lastSpawn > 650) {
      this.spawn(width, height);
      this.lastSpawn = now;
    }

    for (const bubble of this.bubbles) {
      if (bubble.state === 'floating') {
        bubble.x += bubble.vx * dt;
        bubble.y += bubble.vy * dt;
        bubble.x += Math.sin(now / 850 + bubble.id) * 0.25;
        if (bubble.x < bubble.radius || bubble.x > width - bubble.radius) bubble.vx *= -1;
        if (bubble.y < bubble.radius || bubble.y > height - bubble.radius) bubble.vy *= -1;

        const hand = hands.find(point => {
          const hx = point.x * width;
          const hy = point.y * height;
          return Math.hypot(hx - bubble.x, hy - bubble.y) < bubble.radius + 58;
        });
        if (hand) {
          bubble.state = 'following';
          bubble.targetHandId = hand.id;
          bubble.followStartedAt = now;
        }
      } else if (bubble.state === 'following') {
        const hand = hands.find(point => point.id === bubble.targetHandId);
        if (hand) {
          const tx = hand.x * width;
          const ty = hand.y * height;
          bubble.x += (tx - bubble.x) * 0.085;
          bubble.y += (ty - bubble.y) * 0.085;
        }
        if (now - (bubble.followStartedAt ?? now) > bubble.followDuration) {
          bubble.state = 'bursting';
          if (bubble.label === this.targetLabel) {
            this.caughtLabel = bubble.label;
            this.target++;
          }
          newlyBurst++;
        }
      } else {
        bubble.scale += 0.12;
        bubble.opacity -= 0.075;
      }
    }
    this.bubbles = this.bubbles.filter(b => b.opacity > 0);
    return newlyBurst;
  }

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    for (const b of this.bubbles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, b.opacity);
      ctx.translate(b.x, b.y);
      ctx.scale(b.scale, b.scale);
      const gradient = ctx.createRadialGradient(-b.radius * .35, -b.radius * .4, 2, 0, 0, b.radius);
      gradient.addColorStop(0, 'rgba(255,255,255,.65)');
      gradient.addColorStop(.55, `hsla(${b.hue}, 90%, 80%, .20)`);
      gradient.addColorStop(1, `hsla(${b.hue + 35}, 95%, 75%, .72)`);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `hsla(${b.hue}, 100%, 96%, .95)`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.fillStyle = '#24445c';
      ctx.font = `800 ${Math.max(22, b.radius * .72)}px ui-rounded, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, 0, 1);
      ctx.beginPath();
      ctx.ellipse(-b.radius * .32, -b.radius * .42, b.radius * .17, b.radius * .09, -.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private spawn(width: number, height: number, label = this.nextLabel()): void {
    const radius = 28 + Math.random() * 38;
    this.bubbles.push({
      id: this.nextId++,
      x: radius + Math.random() * Math.max(1, width - radius * 2),
      y: radius + Math.random() * Math.max(1, height - radius * 2),
      radius,
      vx: (Math.random() - .5) * 42,
      vy: (Math.random() - .5) * 35,
      state: 'floating',
      followDuration: 750 + Math.random() * 450,
      opacity: 1,
      scale: 1,
      hue: Math.floor(Math.random() * 360),
      label,
    });
  }

  private ensureTargetBubble(width: number, height: number): void {
    const target = this.targetLabel;
    if (this.bubbles.some(bubble => bubble.label === target && bubble.state !== 'bursting')) return;
    if (this.bubbles.length >= 7) {
      const replaceIndex = this.bubbles.findIndex(bubble => bubble.state === 'floating');
      if (replaceIndex < 0) return;
      this.bubbles.splice(replaceIndex, 1);
    }
    this.spawn(width, height, target);
  }

  private nextLabel(): string {
    const lesson = lessons[this.mode];
    const target = lesson[this.target % lesson.length].label;
    return Math.random() < .42 ? target : lesson[Math.floor(Math.random() * lesson.length)].label;
  }
}

export type LearningMode = 'letters' | 'numbers' | 'colours' | 'shapes' | 'animals' | 'everyday';
const lessons: Record<LearningMode, {label:string;prompt:string}[]> = {
  letters: [...'ABCDEF'].map(label=>({label,prompt:`the letter ${label}`})),
  numbers: [...'123456'].map(label=>({label,prompt:`the number ${label}`})),
  colours: ['Red','Blue','Green','Yellow','Purple','Orange'].map(label=>({label,prompt:`the colour ${label}`})),
  shapes: ['Circle','Star','Heart','Square','Moon','Diamond'].map(label=>({label,prompt:`the ${label.toLowerCase()} shape`})),
  animals: ['Cat','Dog','Fish','Bird','Bear','Duck'].map(label=>({label,prompt:`the ${label.toLowerCase()}`})),
  everyday: ['Cup','Ball','Book','Shoe','Hat','Key'].map(label=>({label,prompt:`the ${label.toLowerCase()}`})),
};
