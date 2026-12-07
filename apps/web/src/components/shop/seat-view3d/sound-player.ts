import { pickSoundIndex } from '@tix/shared';

const MAX_CACHED_SECONDS = 30;

/** One triggered sound of an object. */
export interface SoundHandle {
  /** Still loading or audible; the animation keeps running meanwhile. */
  playing(): boolean;
  /** Current loudness 0..1 (0 while loading, after the end or on any failure). */
  loudness(): number;
  stop(): void;
}

/**
 * Web Audio playback of the object sounds (no <audio> elements: CSP). The bytes can be loaded
 * ahead, the AudioContext only appears with the first user gesture. Every failure is silent.
 */
export class SoundPlayer {
  /** Downloads that failed: not repeated ahead of time (hovering), only by a click. */
  private failed = new Set<string>();
  private ctx: AudioContext | null = null;
  private bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private active = new Map<string, SoundHandle>();
  private last = new Map<string, number>();
  private abort = new AbortController();

  prefetch(assetIds: Iterable<string>) {
    for (const id of assetIds) {
      if (!this.buffers.has(id) && !this.failed.has(id)) void this.fetchBytes(id);
    }
  }

  /** Plays a random sound of an object. Must be called synchronously inside a user gesture. */
  play(key: string, assetIds: readonly string[]): SoundHandle | null {
    this.active.get(key)?.stop();
    const index = pickSoundIndex(assetIds.length, this.last.get(key) ?? null);
    const id = assetIds[index];
    const ctx = this.unlock();
    if (!id || !ctx) return null;
    this.last.set(key, index);

    let stopped = false;
    let pending = true;
    let until = 0;
    // A download that hangs must not keep the animation loop alive.
    const giveUp = performance.now() + 10_000;
    let source: AudioBufferSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let samples: Float32Array<ArrayBuffer> | null = null;
    const release = () => {
      source?.disconnect();
      analyser?.disconnect();
      source = null;
      analyser = null;
    };
    const handle: SoundHandle = {
      // The time limit covers a context that never starts (`onended` would not fire).
      playing: () => {
        if (stopped) return false;
        const now = performance.now();
        return pending ? now < giveUp : source !== null && now < until;
      },
      loudness: () => {
        if (!analyser || !samples || !handle.playing()) return 0;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) sum += v * v;
        return Math.min(1, Math.sqrt(sum / samples.length) * 3.5);
      },
      stop: () => {
        stopped = true;
        try {
          source?.stop();
        } catch {
          // Never started.
        }
        release();
      },
    };
    this.active.set(key, handle);

    void this.buffer(ctx, id).then((buffer) => {
      pending = false;
      if (stopped || !buffer || ctx.state === 'closed') return;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      samples = new Float32Array(analyser.fftSize);
      source.connect(analyser).connect(ctx.destination);
      source.onended = release;
      until = performance.now() + buffer.duration * 1000 + 200;
      source.start();
    });
    return handle;
  }

  /** Silences everything; the decoded sounds stay cached. */
  stopAll() {
    for (const h of this.active.values()) h.stop();
    this.active.clear();
  }

  dispose() {
    this.stopAll();
    this.abort.abort();
    this.bytes.clear();
    this.buffers.clear();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private unlock(): AudioContext | null {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        // Older iOS only unlocks once something was started inside the gesture.
        const silent = this.ctx.createBufferSource();
        silent.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        silent.connect(this.ctx.destination);
        silent.start();
      }
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    } catch {
      return null;
    }
    return this.ctx;
  }

  private fetchBytes(id: string): Promise<ArrayBuffer | null> {
    let p = this.bytes.get(id);
    if (!p) {
      p = fetch(`/api/media/${id}`, { signal: this.abort.signal })
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null)
        .then((data) => {
          // A failed download may be retried by the next click.
          if (!data) {
            this.bytes.delete(id);
            this.failed.add(id);
          }
          return data;
        });
      this.bytes.set(id, p);
    }
    return p;
  }

  private buffer(ctx: AudioContext, id: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(id);
    if (!p) {
      p = this.fetchBytes(id).then(async (data) => {
        if (!data) {
          this.buffers.delete(id);
          return null;
        }
        try {
          // A copy: decoding detaches its input.
          const decoded = await ctx.decodeAudioData(data.slice(0));
          // Long sounds are not kept decoded (memory), only their small compressed bytes.
          if (decoded.duration > MAX_CACHED_SECONDS) this.buffers.delete(id);
          else this.bytes.delete(id);
          return decoded;
        } catch {
          // Stays cached as "no sound": the same bytes would fail again.
          this.bytes.delete(id);
          return null;
        }
      });
      this.buffers.set(id, p);
    }
    return p;
  }
}
