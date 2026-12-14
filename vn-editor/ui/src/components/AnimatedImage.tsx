import { useEffect, useRef, useState } from "react";
import type { AnimationInfo } from "../api/types";
import { useEditor } from "../store";
import { initialFrame, nextFrameIndex, restFrame } from "../assets/animation";
import { previewFor } from "../assets/preview";

const animationFrameCache = new Map<string, Promise<{ info: AnimationInfo; urls: (string | null)[] }>>();

export function invalidateAnimationCache() {
  animationFrameCache.clear();
}

export async function loadAnimationFrames(asset: string): Promise<{ info: AnimationInfo; urls: (string | null)[] }> {
  const state = useEditor.getState();
  const modified = state.snapshot?.assets.find((item) => item.path === asset)?.modified_ms ?? "";
  const key = `${asset}:${modified}`;
  const cached = animationFrameCache.get(key);
  if (cached) return cached;
  const promise = (async () => {
    const api = state.api;
    const info = await api.animationInfo(asset);
    const urls = await Promise.all(info.frames.map((frame) => previewFor(frame)));
    return { info, urls };
  })();
  animationFrameCache.set(key, promise);
  promise.catch(() => animationFrameCache.delete(key));
  return promise;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

export function useAnimationPlayback(asset: string, active = true) {
  const reduced = useReducedMotion();
  const [info, setInfo] = useState<AnimationInfo | null>(null);
  const [urls, setUrls] = useState<(string | null)[]>([]);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    let alive = true;
    setInfo(null);
    setUrls([]);
    setIndex(0);
    if (!asset) return;
    void loadAnimationFrames(asset)
      .then(({ info: nextInfo, urls: nextUrls }) => {
        if (!alive) return;
        setInfo(nextInfo);
        setUrls(nextUrls);
        setIndex(initialFrame(nextInfo, reduced));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [asset, reduced]);
  useEffect(() => {
    if (!info || urls.length === 0 || !active || reduced) return;
    if (info.mode === "once" && index >= restFrame(info)) return;
    const delay = info.delays_ms?.[index] ?? Math.max(10, Math.round(1000 / Math.max(1, info.fps ?? 12)));
    const timer = window.setTimeout(() => {
      setIndex((current) => {
        const next = nextFrameIndex(info, current, 1);
        return next.index;
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [info, urls, index, active, reduced]);
  return { info, urls, index, reduced };
}

function FileReducedFrame({
  src,
  asset,
  restFrame,
  className,
  alt,
  width,
  height,
}: {
  src: string;
  asset: string;
  restFrame: number | null;
  className?: string;
  alt: string;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let alive = true;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const api = useEditor.getState().api;
    const draw = (url: string) => {
      const image = new Image();
      image.onload = () => {
        if (!alive) return;
        canvas.width = image.naturalWidth || width;
        canvas.height = image.naturalHeight || height;
        ctx.drawImage(image, 0, 0);
      };
      image.src = url;
    };
    void (async () => {
      let url: string | null = null;
      try {
        url = typeof api.animationFrame === "function" ? await api.animationFrame(asset, restFrame) : null;
      } catch {
        url = null;
      }
      if (!alive) return;
      draw(url ?? src);
    })();
    return () => {
      alive = false;
    };
  }, [src, asset, restFrame, width, height]);
  return (
    <canvas
      ref={ref}
      className={className}
      role="img"
      aria-label={alt}
      width={width}
      height={height}
      data-animation-thumb={asset}
      data-reduced-static="true"
    />
  );
}

export function AnimatedImage({
  asset,
  className,
  alt = "",
  active = true,
  onInfo,
}: {
  asset: string;
  className?: string;
  alt?: string;
  active?: boolean;
  onInfo?: (info: AnimationInfo | null) => void;
}) {
  const { info, urls, index, reduced } = useAnimationPlayback(asset, active);
  const reported = useRef<AnimationInfo | null>(null);
  useEffect(() => {
    if (reported.current !== info) {
      reported.current = info;
      onInfo?.(info);
    }
  }, [info, onInfo]);
  const src = urls[index] ?? undefined;
  if (reduced && info?.source.kind === "file" && src) {
    return (
      <FileReducedFrame
        src={src}
        asset={asset}
        restFrame={info.rest_frame ?? 0}
        className={className}
        alt={alt}
        width={info.width}
        height={info.height}
      />
    );
  }
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      data-animation-thumb={asset}
      data-frame-index={index}
      data-animation-mode={info?.mode}
    />
  );
}
