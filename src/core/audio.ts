// Background music per place and short sound effects (files in public/bgm and public/sfx).
// Browsers start audio only after a user gesture, so everything waits for unlock().
export type Sfx =
  | "jump" | "door" | "sit" | "emote" | "laugh" | "sad" | "party" | "fart" | "cheer" | "grow"
  | "shutter" | "levelup" | "timer_done" | "break_end" | "notice" | "wish_hang";

const SFX_GAIN: Record<Sfx, number> = {
  jump: 0.45, door: 0.6, sit: 0.6, emote: 0.5, laugh: 0.55, sad: 0.5, party: 0.55, fart: 0.6,
  cheer: 0.55, grow: 0.6, shutter: 0.6, levelup: 0.55, timer_done: 0.6, break_end: 0.55, notice: 0.5, wish_hang: 0.55,
};

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: HTMLAudioElement | null = null;
  private playlist: string[] = [];
  private buffers = new Map<Sfx, AudioBuffer>();
  private loading = new Set<Sfx>();
  volume = 0.8;
  musicVolume = 0.7;
  muted = false;

  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.apply();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    if (this.music && this.music.paused && !this.muted) void this.music.play().catch(() => {});
  }

  apply(): void {
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    if (this.music) {
      this.music.volume = Math.min(1, this.volume * this.musicVolume * 0.6);
      this.music.muted = this.muted;
      // turning sound back on in settings should start the music that was held back
      if (this.ctx && !this.muted && this.music.paused) void this.music.play().catch(() => {});
    }
  }

  private async load(name: Sfx): Promise<void> {
    if (!this.ctx || this.loading.has(name)) return;
    this.loading.add(name);
    try {
      const r = await fetch(`/sfx/${name}.mp3`);
      if (!r.ok) return;
      this.buffers.set(name, await this.ctx.decodeAudioData(await r.arrayBuffer()));
    } catch {}
  }

  play(name: Sfx, gain = 1): void {
    if (!this.ctx || !this.master || this.muted) return;
    const buf = this.buffers.get(name);
    if (!buf) {
      void this.load(name).then(() => this.buffers.has(name) && this.play(name, gain));
      return;
    }
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    src.buffer = buf;
    g.gain.value = SFX_GAIN[name] * gain;
    src.connect(g).connect(this.master);
    src.onended = () => g.disconnect();
    src.start();
  }

  /** Loop a playlist; the starting track and offset follow the clock so people in one place hear the same part. */
  setMusic(tracks: string[]): void {
    if (tracks.join() === this.playlist.join()) return;
    this.playlist = tracks;
    // Only one music player may exist in the page, whoever made it: an earlier Audio object
    // (after a hot reload in development, or a re-created game) must not keep playing underneath.
    const w = window as unknown as { __bgm?: HTMLAudioElement };
    for (const old of [this.music, w.__bgm]) {
      if (!old) continue;
      old.pause();
      old.removeAttribute("src");
      old.load(); // drops the download and any pending play()
    }
    this.music = null;
    w.__bgm = undefined;
    if (!tracks.length) return;
    const el = new window.Audio();
    w.__bgm = el;
    el.preload = "auto";
    let idx = Math.floor(Date.now() / 180_000) % tracks.length;
    const next = () => {
      if (this.music !== el) return; // replaced meanwhile
      idx = (idx + 1) % tracks.length;
      el.src = tracks[idx];
      void el.play().catch(() => {});
    };
    el.addEventListener("ended", next);
    el.addEventListener(
      "loadedmetadata",
      () => {
        if (Number.isFinite(el.duration) && el.duration > 0) el.currentTime = (Date.now() / 1000) % el.duration;
      },
      { once: true },
    );
    el.src = tracks[idx];
    this.music = el;
    this.apply();
    if (this.ctx && !this.muted) void el.play().catch(() => {});
  }
}
