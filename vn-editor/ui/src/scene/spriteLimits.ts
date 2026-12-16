// Synced to vn-core/src/model.rs (SPRITE_X_MIN/MAX, DEFAULT_SPRITE_Y, SPRITE_Y_MIN/MAX,
// DEFAULT_SPRITE_SCALE, SPRITE_SCALE_MIN/MAX); model.test.ts guards the values.
export const SPRITE_X_MIN = -0.5;
export const SPRITE_X_MAX = 1.5;
export const SPRITE_DEFAULT_Y = 0.92;
export const SPRITE_Y_MIN = 0;
export const SPRITE_Y_MAX = 3;
export const SPRITE_DEFAULT_SCALE = 1;
export const SPRITE_SCALE_MIN = 0.1;
export const SPRITE_SCALE_MAX = 4;

export function clampSpriteY(value: number): number {
  return Math.min(SPRITE_Y_MAX, Math.max(SPRITE_Y_MIN, value));
}

export function spriteScaleToPercent(scale: number | undefined): number {
  const value = scale ?? SPRITE_DEFAULT_SCALE;
  return Math.round(value * 100);
}

export function spritePercentToScale(percent: number): number {
  const scale = percent / 100;
  return Math.min(SPRITE_SCALE_MAX, Math.max(SPRITE_SCALE_MIN, scale));
}
