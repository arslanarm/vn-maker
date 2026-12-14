// Lazy audio preview for the editor.
//
// WebKitGTK without an audio sink (autoaudiosink/pulsesink/alsasink) can hang or
// crash inside GStreamer as soon as a media element is created. The editor must
// therefore never create an <audio>/Audio object just to read metadata: only an
// explicit Play click does, and failures/timeouts become a plain warning.

import type { AudioSupport } from "../api/types";

export type AudioPreviewState = "playing" | "unavailable";

export interface AudioPreviewStatus {
  state: AudioPreviewState;
  message?: string;
}

export interface AudioLike {
  preload: string;
  src: string;
  duration: number;
  onerror: (() => void) | null;
  onplaying: (() => void) | null;
  onloadedmetadata: (() => void) | null;
  error?: { code?: number; message?: string } | null;
  play(): Promise<void>;
  pause(): void;
  removeAttribute?(name: string): void;
  load?(): void;
}

export const AUDIO_UNAVAILABLE =
  "Audio preview is unavailable. Install the GStreamer base and good plugins " +
  "(Arch: gst-plugins-base gst-plugins-good gst-plugin-pipewire; " +
  "Debian/Ubuntu: gstreamer1.0-plugins-base gstreamer1.0-plugins-good).";

export interface StartAudioPreviewOptions {
  onStatus: (status: AudioPreviewStatus) => void;
  onDuration?: (seconds: number) => void;
  /// Result of the host probe; false means no media element is created at all.
  available?: boolean;
  unavailableMessage?: string;
  timeoutMs?: number;
  /** Test seam; production uses the browser Audio constructor. */
  create?: () => AudioLike;
}

/// Start one preview. Returns a cleanup function; call it on unmount or before
/// starting another preview. The element is created inside this function, so
/// selecting an asset (without pressing Play) never touches the media stack.
export function startAudioPreview(
  url: string,
  options: StartAudioPreviewOptions,
): () => void {
  const unavailable = options.unavailableMessage ?? AUDIO_UNAVAILABLE;
  if (options.available === false) {
    options.onStatus({ state: "unavailable", message: unavailable });
    return () => undefined;
  }
  const create = options.create ?? (() => new Audio() as unknown as AudioLike);
  const timeoutMs = options.timeoutMs ?? 5000;
  const audio = create();
  audio.preload = "none";
  audio.src = url;

  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const mediaFailure = () => {
    const code = audio.error?.code;
    const detail = audio.error?.message?.trim();
    const reason =
      code === 1
        ? "playback was aborted"
        : code === 2
          ? "the asset could not be read from disk"
          : code === 3
            ? "the audio decoder failed (GStreamer decoder missing or file corrupt)"
            : code === 4
              ? "this audio format is not supported (GStreamer decoder missing)"
              : detail
                ? detail
                : "the system audio output or decoder is unavailable";
    return `Audio preview failed: ${reason}.`;
  };
  const timeoutFailure = () =>
    "Audio preview timed out waiting for the system audio output (GStreamer). " +
    "Check that PipeWire/PulseAudio is running and that the AppImage/system " +
    "GStreamer audio plugins are installed.";

  const finish = (state: AudioPreviewState, message?: string) => {
    if (finished) return;
    finished = true;
    if (timer !== undefined) clearTimeout(timer);
    options.onStatus({ state, message });
  };

  audio.onplaying = () => finish("playing");
  audio.onerror = () => finish("unavailable", mediaFailure());
  audio.onloadedmetadata = () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      options.onDuration?.(audio.duration);
    }
  };

  timer = setTimeout(() => {
    // A stalled decoder can leave play() unresolved; stop it and tell the
    // artist instead of hanging the preview.
    try {
      audio.pause();
    } catch {
      // ignore
    }
    finish("unavailable", timeoutFailure());
  }, Math.max(1, timeoutMs));

  void audio.play().catch(() => finish("unavailable", mediaFailure()));

  return () => {
    finished = true;
    if (timer !== undefined) clearTimeout(timer);
    try {
      audio.pause();
      audio.removeAttribute?.("src");
      audio.load?.();
    } catch {
      // ignore
    }
  };
}


let supportPromise: Promise<AudioSupport> | null = null;

export interface AudioSupportEnvironment {
  isTauri: boolean;
  isLinux: boolean;
}

/// Probe errors fail closed on Linux Tauri: creating a media element there can
/// kill the web process, so it is safer to tell the artist to install plugins.
/// Browsers and other OSes keep audio available.
export function fallbackAudioSupport(
  environment: AudioSupportEnvironment,
): AudioSupport {
  if (environment.isTauri && environment.isLinux) {
    return { available: false, reason: AUDIO_UNAVAILABLE };
  }
  return { available: true, reason: null };
}

function detectedEnvironment(): AudioSupportEnvironment {
  return {
    isTauri:
      typeof window !== "undefined" && "__TAURI_INTERNALS__" in window,
    isLinux:
      typeof navigator !== "undefined" && /Linux/i.test(navigator.userAgent),
  };
}

/// Probe once per editor session.
export function loadAudioSupport(
  api: { audioPreviewSupport(): Promise<AudioSupport> },
  environment: AudioSupportEnvironment = detectedEnvironment(),
): Promise<AudioSupport> {
  if (!supportPromise) {
    supportPromise = api
      .audioPreviewSupport()
      .catch(() => fallbackAudioSupport(environment));
  }
  return supportPromise;
}

export function resetAudioSupportCache(): void {
  supportPromise = null;
}
