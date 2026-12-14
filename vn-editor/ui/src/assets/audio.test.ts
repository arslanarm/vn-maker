import { describe, expect, it, vi } from "vitest";
import {
  AUDIO_UNAVAILABLE,
  startAudioPreview,
  type AudioLike,
  type AudioPreviewStatus,
} from "./audio";

class FakeAudio implements AudioLike {
  preload = "";
  src = "";
  duration = 0;
  onerror: (() => void) | null = null;
  onplaying: (() => void) | null = null;
  onloadedmetadata: (() => void) | null = null;
  played = 0;
  paused = 0;
  removed = 0;
  loads = 0;
  readonly playPromise: Promise<void>;

  constructor(pending = false) {
    this.playPromise = pending ? new Promise<void>(() => undefined) : Promise.resolve();
  }

  play(): Promise<void> {
    this.played += 1;
    return this.playPromise;
  }

  pause(): void {
    this.paused += 1;
  }

  removeAttribute(): void {
    this.removed += 1;
  }

  load(): void {
    this.loads += 1;
  }
}

describe("audio preview", () => {
  it("does not create a media element until Play is requested", () => {
    let created = 0;
    const factory = () => {
      created += 1;
      return new FakeAudio();
    };
    const statuses: AudioPreviewStatus[] = [];
    expect(created).toBe(0);
    const stop = startAudioPreview("blob:audio", {
      create: factory,
      onStatus: (status) => statuses.push(status),
    });
    expect(created).toBe(1);
    stop();
  });

  it("creates no element when the host probe says audio is unavailable", () => {
    let created = 0;
    const statuses: AudioPreviewStatus[] = [];
    const stop = startAudioPreview("blob:audio", {
      available: false,
      unavailableMessage: "install GStreamer",
      create: () => {
        created += 1;
        return new FakeAudio();
      },
      onStatus: (status) => statuses.push(status),
    });
    expect(created).toBe(0);
    expect(statuses).toEqual([
      { state: "unavailable", message: "install GStreamer" },
    ]);
    stop();
  });

  it("sets preload=none and reports a decoder/sink failure", () => {
    const audio = new FakeAudio();
    const statuses: AudioPreviewStatus[] = [];
    const stop = startAudioPreview("blob:audio", {
      create: () => audio,
      onStatus: (status) => statuses.push(status),
    });
    expect(audio.preload).toBe("none");
    expect(audio.src).toBe("blob:audio");
    expect(audio.played).toBe(1);

    audio.onerror?.();
    expect(statuses).toEqual([
      { state: "unavailable", message: AUDIO_UNAVAILABLE },
    ]);
    stop();
  });

  it("times out a stalled playback and pauses it", () => {
    vi.useFakeTimers();
    try {
      const audio = new FakeAudio(true);
      const statuses: AudioPreviewStatus[] = [];
      const stop = startAudioPreview("blob:audio", {
        create: () => audio,
        onStatus: (status) => statuses.push(status),
        timeoutMs: 50,
      });
      expect(statuses).toEqual([]);
      vi.advanceTimersByTime(60);
      expect(audio.paused).toBeGreaterThan(0);
      expect(statuses).toEqual([
        { state: "unavailable", message: AUDIO_UNAVAILABLE },
      ]);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports playing when the sink starts", () => {
    const audio = new FakeAudio();
    const statuses: AudioPreviewStatus[] = [];
    const stop = startAudioPreview("blob:audio", {
      create: () => audio,
      onStatus: (status) => statuses.push(status),
    });
    audio.onplaying?.();
    expect(statuses).toEqual([{ state: "playing" }]);
    expect(audio.paused).toBe(0);
    stop();
    expect(audio.paused).toBe(1);
    expect(audio.removed).toBe(1);
    expect(audio.loads).toBe(1);
  });
});
