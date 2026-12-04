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

  say(text: string, interrupt = false, onSpeechError?: (reason: string) => void, onSpeechStart?: () => void): boolean {
    if (!this.enabled || !('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return false;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = .88;
    utterance.pitch = 1.12;
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(v => /female|samantha|zira|heera|google.*english/i.test(v.name))
      ?? voices.find(v => v.lang.toLowerCase().startsWith('en'));
    if (preferredVoice) {
      utterance.voice = preferredVoice;
      utterance.lang = preferredVoice.lang;
    }
    utterance.onerror = event => onSpeechError?.(event.error);
    utterance.onstart = () => onSpeechStart?.();
    // Avoid cancel()+speak() back-to-back. Safari and embedded webviews may
    // discard the new utterance while the old speech queue is being cleared.
    if (interrupt && window.speechSynthesis.speaking) return false;
    try {
      window.speechSynthesis.speak(utterance);
      return true;
    } catch (error) {
      console.warn('Speech could not be started.', error);
      return false;
    }
  }

}
