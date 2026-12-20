// Where vn-player's `layout::placed_rect` puts an element (#ct5qqije): the
// element's `anchor` point sits on the same point of the reference `area`,
// moved by `offset` theme units (times `scale`), clamped inside the area.
// A classic script for the mock player; src/api/mockPlacedRect.test.ts checks
// it against the player's own test numbers.
(function (root) {
  function anchorFractions(anchor) {
    const name = String(anchor || "center");
    const [row, col] = name === "center" ? ["center", "center"] : name.split("_");
    return {
      x: col === "left" ? 0 : col === "right" ? 1 : 0.5,
      y: row === "top" ? 0 : row === "bottom" ? 1 : 0.5,
    };
  }
  root.vnMockPlacedRect = function (area, scale, positioning, w, h) {
    const f = anchorFractions(positioning && positioning.anchor);
    const offset = (positioning && positioning.offset) || {};
    const px = area.x + area.w * f.x + scale.x * (Number(offset.x) || 0);
    const py = area.y + area.h * f.y + scale.y * (Number(offset.y) || 0);
    const x = w >= area.w ? area.x : Math.min(Math.max(px - w * f.x, area.x), area.x + area.w - w);
    const y = h >= area.h ? area.y : Math.min(Math.max(py - h * f.y, area.y), area.y + area.h - h);
    return { x, y, w, h };
  };
})(typeof self !== "undefined" ? self : globalThis);
