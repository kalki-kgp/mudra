export class Silent extends Error {}

/** Saaras takes at most 30 seconds. */
const LONGEST = 28_000;
const QUIET_TO_STOP = 1_500;
const PATIENCE = 7_000;
/** A second press this soon is a double press, not someone who has finished talking. */
const DOUBLE_PRESS = 700;
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

export interface Recording {
  /** The speaker pressed to say they are done. */
  finish(): void;
  /** Throws away what was heard. */
  cancel(): void;
  /** null when it was cancelled. Rejects with Silent if nobody spoke. */
  audio: Promise<Blob | null>;
}

/** Records one sentence and stops by itself when the speaker goes quiet. Call it from a press. */
export function record(onLevel: (level: number) => void): Recording {
  let end: "finished" | "cancelled" | null = null;
  const cancelled = () => end === "cancelled";
  let begun = 0;
  // Safari only lets a press start sound, so this can't wait for the microphone.
  const context = new AudioContext();

  const run = async (): Promise<Blob | null> => {
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (cancelled()) return null;
      await context.resume();
      const meter = context.createAnalyser();
      meter.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(meter);
      const samples = new Float32Array(meter.fftSize);

      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 32_000 });
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => parts.push(e.data);
      const stopped = new Promise<void>((done) => { recorder.onstop = () => done(); });
      recorder.start();

      begun = performance.now();
      // The room's own noise sets the bar, so a fan or traffic doesn't count as speech.
      let room = -50;
      let lastLoud = 0;
      while (!end) {
        await new Promise((next) => setTimeout(next, 50));
        const now = performance.now() - begun;
        meter.getFloatTimeDomainData(samples);
        const power = 10 * Math.log10(samples.reduce((sum, s) => sum + s * s, 0) / samples.length + 1e-9);
        onLevel(Math.max(0, Math.min(1, (power + 50) / 40)));
        if (power > Math.max(room + 10, -42)) lastLoud = now;
        else room += (Math.max(power, -70) - room) * 0.05;
        if (now > LONGEST || (lastLoud && now - lastLoud > QUIET_TO_STOP)) end = "finished";
        else if (!lastLoud && now > PATIENCE) throw new Silent();
      }
      recorder.stop();
      await stopped;
      if (cancelled()) return null;
      // Sarvam wants the plain type, without the codec.
      return new Blob(parts, { type: (recorder.mimeType || "audio/webm").split(";")[0] });
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      void context.close();
      onLevel(0);
    }
  };
  return {
    finish: () => { if (begun && performance.now() - begun > DOUBLE_PRESS) end ??= "finished"; },
    cancel: () => { end = "cancelled"; },
    audio: run(),
  };
}

/** Half a tick of silence. Safari lets an element play later only if a press played it once. */
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

/** Plays the spoken answers through one element, so one press allows them all. */
export class Speaker {
  private readonly element = new Audio();
  private allowed = false;
  private url: string | null = null;

  constructor(onChange: (playing: boolean) => void) {
    this.element.addEventListener("playing", () => onChange(this.url !== null));
    for (const event of ["pause", "ended"]) this.element.addEventListener(event, () => onChange(false));
  }

  /** Call from a press. */
  allow(): void {
    if (this.allowed) return;
    this.allowed = true;
    this.element.src = SILENCE;
    this.element.play().catch(() => { this.allowed = false; });
  }

  async play(audio: Blob): Promise<void> {
    this.forget();
    this.url = URL.createObjectURL(audio);
    this.element.src = this.url;
    await this.again();
  }

  /** The answer is on screen too, so a browser that refuses to play is not an error. */
  async again(): Promise<void> {
    this.element.currentTime = 0;
    await this.element.play().catch(() => {});
  }

  stop(): void {
    this.element.pause();
  }

  forget(): void {
    this.stop();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}
