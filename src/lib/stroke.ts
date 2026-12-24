import type { StrokeAnnotation, StrokePoint } from '../types';

/**
 * Generates an open SVG centerline path from normalized points using midpoint
 * quadratic Bezier smoothing. Always follows the real hand trajectory without
 * polygon self-intersections or "lasso" artifacts.
 */
export function getCenterlineSvgPath(
  points: StrokePoint[],
  width: number,
  height: number,
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = points[0].x * width;
    const y = points[0].y * height;
    return `M ${x.toFixed(2)} ${y.toFixed(2)} L ${(x + 0.1).toFixed(2)} ${y.toFixed(2)}`;
  }
  if (points.length === 2) {
    const x0 = points[0].x * width;
    const y0 = points[0].y * height;
    const x1 = points[1].x * width;
    const y1 = points[1].y * height;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  let d = `M ${(points[0].x * width).toFixed(2)} ${(points[0].y * height).toFixed(2)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const xc = ((points[i].x + points[i + 1].x) * 0.5) * width;
    const yc = ((points[i].y + points[i + 1].y) * 0.5) * height;
    const px = points[i].x * width;
    const py = points[i].y * height;
    d += ` Q ${px.toFixed(2)} ${py.toFixed(2)} ${xc.toFixed(2)} ${yc.toFixed(2)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${(last.x * width).toFixed(2)} ${(last.y * height).toFixed(2)}`;
  return d;
}

/** Detect genuine stylus pressure variation (not constant 0.5 mouse/touch fallback) */
function hasRealPressure(points: StrokePoint[]): boolean {
  if (points.length < 4) return false;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i].pressure;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return max - min > 0.08;
}

/** Hit-test whether normalized point (nx, ny) is close to a stroke */
export function isPointNearStroke(
  stroke: StrokeAnnotation,
  nx: number,
  ny: number,
  pageWidth: number,
  pageHeight: number,
  tolerancePx = 14,
): boolean {
  const px = nx * pageWidth;
  const py = ny * pageHeight;
  const strokeRadius = (stroke.width * pageWidth) / 2;
  const threshold = tolerancePx + strokeRadius;
  const thrSq = threshold * threshold;

  const pts = stroke.points;
  if (pts.length === 1) {
    const dx = px - pts[0].x * pageWidth;
    const dy = py - pts[0].y * pageHeight;
    return dx * dx + dy * dy <= thrSq;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const x1 = pts[i].x * pageWidth;
    const y1 = pts[i].y * pageHeight;
    const x2 = pts[i + 1].x * pageWidth;
    const y2 = pts[i + 1].y * pageHeight;
    const vx = x2 - x1;
    const vy = y2 - y1;
    const lenSq = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
    const cx = x1 + t * vx;
    const cy = y1 + t * vy;
    const dx = px - cx;
    const dy = py - cy;
    if (dx * dx + dy * dy <= thrSq) return true;
  }
  return false;
}

/**
 * Draw a smooth, natural ink stroke onto a 2D canvas context.
 * Uses true centerline quadratic Bezier stroking so handwriting always tracks
 * the exact pen/finger path with zero polygon folding or artificial wobble.
 */
export function drawStrokeOnCanvas(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeAnnotation,
  width: number,
  height: number,
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  const baseSize = Math.max(1.2, stroke.width * width);
  const isHighlighter = stroke.tool === 'highlighter';

  ctx.save();
  ctx.globalCompositeOperation = isHighlighter ? 'multiply' : 'source-over';
  ctx.globalAlpha = stroke.opacity;
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = isHighlighter ? 'square' : 'round';
  ctx.lineJoin = 'round';

  // Single tap dot
  if (pts.length === 1) {
    const x = pts[0].x * width;
    const y = pts[0].y * height;
    const r = baseSize * 0.5;
    if (isHighlighter) {
      ctx.fillRect(x - r, y - r, baseSize, baseSize);
    } else {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Genuine pressure-sensitive stylus stroke (subtle smooth width variation)
  if (!isHighlighter && hasRealPressure(pts)) {
    let prevMidX = pts[0].x * width;
    let prevMidY = pts[0].y * height;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const x1 = p0.x * width;
      const y1 = p0.y * height;
      const midX = i === pts.length - 1 ? p1.x * width : ((p0.x + p1.x) * 0.5) * width;
      const midY = i === pts.length - 1 ? p1.y * height : ((p0.y + p1.y) * 0.5) * height;
      const pressure = Math.max(0.25, Math.min(1.35, 0.4 + p1.pressure * 1.1));
      ctx.lineWidth = Math.max(1, baseSize * pressure);
      ctx.beginPath();
      ctx.moveTo(prevMidX, prevMidY);
      ctx.quadraticCurveTo(x1, y1, midX, midY);
      ctx.stroke();
      prevMidX = midX;
      prevMidY = midY;
    }
    ctx.restore();
    return;
  }

  // Crisp uniform centerline stroke (exact path following for finger, mouse, uniform stylus)
  ctx.lineWidth = baseSize;
  ctx.beginPath();
  ctx.moveTo(pts[0].x * width, pts[0].y * height);

  if (pts.length === 2) {
    ctx.lineTo(pts[1].x * width, pts[1].y * height);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const next = pts[i + 1];
      const midX = ((p.x + next.x) * 0.5) * width;
      const midY = ((p.y + next.y) * 0.5) * height;
      ctx.quadraticCurveTo(p.x * width, p.y * height, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * width, last.y * height);
  }

  ctx.stroke();
  ctx.restore();
}

/** Bounding box of a stroke in normalized coordinates */
export function getStrokeBounds(stroke: StrokeAnnotation): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stroke.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}
