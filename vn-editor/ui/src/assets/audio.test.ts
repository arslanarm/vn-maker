import { describe, expect, it, vi } from "vitest";
import {
  AUDIO_UNAVAILABLE,
  fallbackAudioSupport,
  loadAudioSupport,
  resetAudioSupportCache,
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
  error: { code?: number; message?: string } | null = null;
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

    audio.error = { code: 3, message: "gst decode failed" };
    audio.onerror?.();
    expect(statuses).toHaveLength(1);
    expect(statuses[0].state).toBe("unavailable");
    expect(statuses[0].message).toContain("decoder failed");
    expect(statuses[0].message).not.toBe(AUDIO_UNAVAILABLE);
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
      expect(statuses).toHaveLength(1);
      expect(statuses[0].state).toBe("unavailable");
      expect(statuses[0].message).toContain("timed out");
      expect(statuses[0].message).toContain("PipeWire/PulseAudio");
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


describe("audio support probe", () => {
  it("fails closed on Linux Tauri when the command fails", async () => {
    resetAudioSupportCache();
    const support = await loadAudioSupport(
      {
        audioPreviewSupport: () => Promise.reject(new Error("missing command")),
      },
      { isTauri: true, isLinux: true },
    );
    expect(support.available).toBe(false);
    expect(support.reason).toBe(AUDIO_UNAVAILABLE);
  });

  it("keeps audio available in the browser mock and on other OSes", () => {
    expect(fallbackAudioSupport({ isTauri: true, isLinux: false }).available).toBe(true);
    expect(fallbackAudioSupport({ isTauri: false, isLinux: true }).available).toBe(true);
  });

  it("caches the probe for the session", async () => {
    resetAudioSupportCache();
    let calls = 0;
    const api = {
      audioPreviewSupport: async () => {
        calls += 1;
        return { available: false, reason: "no sink" };
      },
    };
    await loadAudioSupport(api, { isTauri: true, isLinux: true });
    await loadAudioSupport(api, { isTauri: true, isLinux: true });
    expect(calls).toBe(1);
  });
});
