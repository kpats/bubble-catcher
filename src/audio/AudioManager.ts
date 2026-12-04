export class AudioManager {
  private enabled = true;
  private context: AudioContext | null = null;
  private currentClip: HTMLAudioElement | null = null;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.currentClip?.pause();
      this.currentClip = null;
    }
    if (!enabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  get isEnabled(): boolean { return this.enabled; }

  async unlock(): Promise<void> {
    try {
      this.context ??= new AudioContext();
      if (this.context.state === 'suspended') await this.context.resume();
    } catch (error) {
      console.warn('Pop sound is unavailable; continuing without it.', error);
    }
  }

  playClips(names: string[], onError?: () => void): boolean {
    if (!this.enabled || names.length === 0) return false;
    let index = 0;
    const playNext = (): void => {
      if (!this.enabled || index >= names.length) return;
      const clip = new Audio(`/audio/${names[index++]}.mp3`);
      this.currentClip = clip;
      clip.addEventListener('ended', playNext, { once: true });
      clip.addEventListener('error', () => onError?.(), { once: true });
      void clip.play().catch(() => onError?.());
    };
    this.currentClip?.pause();
    playNext();
    return true;
  }

  pop(): void {
    if (!this.enabled || !this.context) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(720, this.context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(240, this.context.currentTime + .12);
    gain.gain.setValueAtTime(.16, this.context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, this.context.currentTime + .14);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start();
    oscillator.stop(this.context.currentTime + .15);
  }

}
