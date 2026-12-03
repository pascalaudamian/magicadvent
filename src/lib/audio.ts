// Gentle Web Audio API music-box lullaby synthesizer (no external MP3 dependencies)
// Plays softly only on explicit user interaction, respecting browser autoplay policies.

const MELODY_NOTES: Array<{ freq: number; duration: number }> = [
  // Gentle 3/4 Christmas lullaby motif (G4 - A4 - G4 - E4 ...)
  { freq: 392.0, duration: 0.9 },
  { freq: 440.0, duration: 0.45 },
  { freq: 392.0, duration: 0.45 },
  { freq: 329.63, duration: 1.4 },

  { freq: 392.0, duration: 0.9 },
  { freq: 440.0, duration: 0.45 },
  { freq: 392.0, duration: 0.45 },
  { freq: 329.63, duration: 1.4 },

  { freq: 587.33, duration: 0.9 },
  { freq: 587.33, duration: 0.45 },
  { freq: 493.88, duration: 1.35 },

  { freq: 523.25, duration: 0.9 },
  { freq: 523.25, duration: 0.45 },
  { freq: 392.0, duration: 1.4 },

  { freq: 440.0, duration: 0.9 },
  { freq: 440.0, duration: 0.45 },
  { freq: 523.25, duration: 0.9 },
  { freq: 493.88, duration: 0.45 },
  { freq: 440.0, duration: 0.45 },
  { freq: 392.0, duration: 1.4 },
];

class MusicBoxController {
  private ctx: AudioContext | null = null;
  private isPlaying = false;
  private timerId: number | null = null;
  private noteIndex = 0;

  private playChime(freq: number, duration: number): void {
    if (!this.ctx || !this.isPlaying) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, now);

    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.06, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.001, now + duration * 0.7);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 1.15);

    osc.connect(gain);
    overtone.connect(overtoneGain);
    overtoneGain.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + duration * 1.2);
    overtone.stop(now + duration * 1.2);
  }

  private scheduleNext(): void {
    if (!this.isPlaying) return;
    const note = MELODY_NOTES[this.noteIndex % MELODY_NOTES.length];
    this.playChime(note.freq, note.duration);
    this.noteIndex = (this.noteIndex + 1) % MELODY_NOTES.length;
    this.timerId = window.setTimeout(() => this.scheduleNext(), note.duration * 1000);
  }

  public start(): void {
    if (this.isPlaying) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.isPlaying = true;
    this.scheduleNext();
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  public toggle(): boolean {
    if (this.isPlaying) {
      this.stop();
      return false;
    }
    this.start();
    return true;
  }
}

export const musicBox = new MusicBoxController();
