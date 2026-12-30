// Reads the lines aloud with a voice that is installed on this computer.
import type { Spoken } from '../check/speak';

/** A voice for a language that works without the internet. Browsers also list voices that send every word to a server: those are never used. */
export function localVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/_/g, '-');
  const own = voices.filter((v) => v.localService === true && !/\bonline\b|\bnetwork\b/i.test(`${v.name} ${v.voiceURI}`));
  const want = norm(lang);
  const base = want.split('-')[0];
  return (
    own.find((v) => norm(v.lang) === want && v.default) ??
    own.find((v) => norm(v.lang) === want) ??
    own.find((v) => norm(v.lang).split('-')[0] === base)
  );
}

export class Voice {
  private token = 0;
  rate = 1;
  playing = false;
  constructor(
    private at: (i: number) => void,
    private end: () => void,
  ) {}

  static get can() {
    return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  }
  /** Waits for the list of voices, which some browsers fill only a moment after they are asked. */
  static async voices(ms = 1500): Promise<SpeechSynthesisVoice[]> {
    if (!Voice.can) return [];
    const now = speechSynthesis.getVoices();
    if (now.length) return now;
    return new Promise((done) => {
      const end = Date.now() + ms;
      const look = () => {
        const v = speechSynthesis.getVoices();
        if (v.length || Date.now() > end) done(v);
        else setTimeout(look, 100);
      };
      look();
    });
  }
  play(lines: Spoken[], from: number, voice: SpeechSynthesisVoice) {
    this.stop();
    const mine = ++this.token;
    this.playing = true;
    let failed = 0;
    const next = (i: number) => {
      if (mine !== this.token) return;
      if (i >= lines.length) {
        this.playing = false;
        this.end();
        return;
      }
      this.at(i);
      const u = new SpeechSynthesisUtterance(lines[i].say || 'blank');
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = this.rate;
      // each line starts the next one; a line that fails is passed over, a voice that keeps failing is given up
      u.onend = () => {
        failed = 0;
        next(i + 1);
      };
      u.onerror = () => next(++failed > 3 ? lines.length : i + 1);
      speechSynthesis.speak(u);
    };
    next(from);
  }
  stop() {
    this.token++;
    this.playing = false;
    if (Voice.can) speechSynthesis.cancel();
  }
}
