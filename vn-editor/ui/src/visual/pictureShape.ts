/** Reads a picture's shape in the browser: size and see-through edges. */
import { previewFor } from "../assets/preview";
import { shapeOfPixels, type PictureShape } from "./pictureUse";

const shapes = new Map<string, Promise<PictureShape | null>>();

export function forgetPictureShapes() {
  shapes.clear();
}

export function shapeOfImage(image: HTMLImageElement): PictureShape | null {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) return null;
  // A small copy is enough for the edges.
  const scale = Math.min(1, 256 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return { width, height, clearEdge: 0 };
  context.drawImage(image, 0, 0, w, h);
  let data: Uint8ClampedArray;
  try {
    data = context.getImageData(0, 0, w, h).data;
  } catch {
    return { width, height, clearEdge: 0 };
  }
  const small = shapeOfPixels(w, h, (x, y) => data[(y * w + x) * 4 + 3]);
  return { width, height, clearEdge: small.clearEdge };
}

function load(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

export function shapeOfPicture(asset: string): Promise<PictureShape | null> {
  if (asset.endsWith(".anim.json")) return Promise.resolve(null);
  let shape = shapes.get(asset);
  if (!shape) {
    shape = previewFor(asset)
      .then((url) => (url ? load(url) : null))
      .then((image) => (image ? shapeOfImage(image) : null))
      .catch(() => null);
    shapes.set(asset, shape);
  }
  return shape;
}

/** The shape of a file the author is dropping from the computer. */
export async function shapeOfFile(file: File): Promise<PictureShape | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = await load(url);
    return image ? shapeOfImage(image) : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
