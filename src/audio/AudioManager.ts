export class AudioManager {
  private enabled = true;
  private context: AudioContext | null = null;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  async unlock(): Promise<void> {
    this.context ??= new AudioContext();
    if (this.context.state === 'suspended') await this.context.resume();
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

  get isEnabled(): boolean { return this.enabled; }

  say(text: string, interrupt = false): boolean {
    if (!this.enabled || !('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return false;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    utterance.rate = .88;
    utterance.pitch = 1.12;
    const femaleVoice = speechSynthesis.getVoices().find(v =>
      /female|samantha|zira|heera|google.*english/i.test(v.name),
    );
    if (femaleVoice) utterance.voice = femaleVoice;
    if (interrupt) window.speechSynthesis.cancel();
    try {
      window.speechSynthesis.speak(utterance);
      return true;
    } catch (error) {
      console.warn('Speech could not be started.', error);
      return false;
    }
  }

  stopSpeaking(): void {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }
}
