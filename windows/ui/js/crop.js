// Crop rectangle maths. Pure functions over normalised rectangles
// ({x, y, width, height}, origin top-left, all in 0..1 of the source).
//
// The crop is always locked to the display's aspect ratio. Two invariants hold for
// every function here: the rectangle stays inside the source, and moving it never
// changes its size.

export const MIN_CROP = 0.05;

/// Width/height ratio (in normalised units) a crop must have so that its pixels
/// match the display's aspect.
export function normalisedAspect(sourceW, sourceH, displayAspect) {
  const sourceAspect = sourceW / sourceH;
  return displayAspect / sourceAspect; // = cropWidth / cropHeight
}

/// The largest crop with ratio `k` (= width / height in normalised units).
export function maxCrop(k) {
  if (!(k > 0) || !Number.isFinite(k)) return { width: 1, height: 1 };
  return k >= 1 ? { width: 1, height: 1 / k } : { width: k, height: 1 };
}

export function centeredCrop(k, fraction = 0.88) {
  const max = maxCrop(k);
  const width = max.width * fraction;
  const height = max.height * fraction;
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

/// Translate without resizing: at an edge the rectangle stops.
export function moveCrop(rect, dx, dy) {
  return {
    ...rect,
    x: Math.min(Math.max(0, rect.x + dx), 1 - rect.width),
    y: Math.min(Math.max(0, rect.y + dy), 1 - rect.height),
  };
}

/// Resize by dragging one corner to (px, py). The opposite corner stays fixed, the
/// ratio `k` is kept, and the result is limited to what fits between the fixed
/// corner and the source edges.
/// `corner` is 'nw' | 'ne' | 'sw' | 'se'.
export function resizeCrop(rect, corner, px, py, k) {
  const west = corner.includes('w');
  const north = corner.includes('n');
  const anchorX = west ? rect.x + rect.width : rect.x;
  const anchorY = north ? rect.y + rect.height : rect.y;

  // Room available from the fixed corner towards the dragged one.
  const roomX = west ? anchorX : 1 - anchorX;
  const roomY = north ? anchorY : 1 - anchorY;
  const maxWidth = Math.min(roomX, roomY * k);

  // Take the larger of the two drag distances so the handle tracks the pointer.
  const wantX = west ? anchorX - px : px - anchorX;
  const wantY = north ? anchorY - py : py - anchorY;
  let width = Math.max(wantX, wantY * k);

  const minWidth = Math.max(MIN_CROP, MIN_CROP * k);
  width = Math.min(Math.max(width, Math.min(minWidth, maxWidth)), maxWidth);
  const height = width / k;
  return {
    x: west ? anchorX - width : anchorX,
    y: north ? anchorY - height : anchorY,
    width,
    height,
  };
}

/// Makes any rectangle valid for ratio `k`: correct ratio, inside the source,
/// not smaller than the minimum. Used when a saved crop meets a different display.
export function fitCropToAspect(rect, k) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return centeredCrop(k);
  const max = maxCrop(k);
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  // Keep the area roughly the same while fixing the ratio.
  let width = Math.sqrt(rect.width * rect.height * k);
  width = Math.min(Math.max(width, Math.max(MIN_CROP, MIN_CROP * k)), max.width);
  const height = width / k;
  return moveCrop({ x: cx - width / 2, y: cy - height / 2, width, height }, 0, 0);
}
