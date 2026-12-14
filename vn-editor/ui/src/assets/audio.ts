// Lazy audio preview for the editor.
//
// WebKitGTK without an audio sink (autoaudiosink/pulsesink/alsasink) can hang or
// crash inside GStreamer as soon as a media element is created. The editor must
// therefore never create an <audio>/Audio object just to read metadata: only an
// explicit Play click does, and failures/timeouts become a plain warning.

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
  play(): Promise<void>;
  pause(): void;
}

export const AUDIO_UNAVAILABLE =
  "Audio preview is unavailable. Install the GStreamer base and good plugins " +
  "(Arch: gst-plugins-base gst-plugins-good gst-plugin-pipewire; " +
  "Debian/Ubuntu: gstreamer1.0-plugins-base gstreamer1.0-plugins-good).";

export interface StartAudioPreviewOptions {
  onStatus: (status: AudioPreviewStatus) => void;
  onDuration?: (seconds: number) => void;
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
  const create = options.create ?? (() => new Audio() as unknown as AudioLike);
  const timeoutMs = options.timeoutMs ?? 2000;
  const audio = create();
  audio.preload = "none";
  audio.src = url;

  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = (state: AudioPreviewState, message?: string) => {
    if (finished) return;
    finished = true;
    if (timer !== undefined) clearTimeout(timer);
    options.onStatus({ state, message });
  };

  audio.onplaying = () => finish("playing");
  audio.onerror = () => finish("unavailable", AUDIO_UNAVAILABLE);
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
    finish("unavailable", AUDIO_UNAVAILABLE);
  }, Math.max(1, timeoutMs));

  void audio.play().catch(() => finish("unavailable", AUDIO_UNAVAILABLE));

  return () => {
    finished = true;
    if (timer !== undefined) clearTimeout(timer);
    try {
      audio.pause();
    } catch {
      // ignore
    }
  };
}
