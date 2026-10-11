/**
 * Procedural pixel-art texture generation for the Teleport Chamber block.
 * The same drawing code powers the live animated preview and the PNGs
 * baked into the generated addon.
 */

/** Deterministic PRNG so exported textures are stable for a given hue. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draw the 16×16 chamber block texture into a context.
 * @param hue portal hue in degrees (0–360)
 * @param time animation phase for the preview shimmer (pass 0 for export)
 */
export function drawChamberTexture(
  ctx: CanvasRenderingContext2D,
  hue: number,
  time = 0,
): void {
  const rnd = mulberry32(1337 * 1000 + Math.round(hue));

  const px = (x: number, y: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, 1, 1);
  };

  // ── Dark stone-brick frame ─────────────────────────────────────────────
  for (let y = 0; y < 16; y++) {
    const band = Math.floor(y / 4);
    for (let x = 0; x < 16; x++) {
      const mortarH = y % 4 === 0;
      const joint = (x + band * 4) % 8 === 0;
      if (mortarH || joint) {
        px(x, y, `hsl(250 20% ${4 + rnd() * 3}%)`);
        continue;
      }
      const edge = y % 4 === 1 && rnd() > 0.25;
      const l = 9 + rnd() * 5 + (edge ? 4 : 0);
      const s = 12 + rnd() * 8;
      px(x, y, `hsl(${248 + rnd() * 12 - 6} ${s}% ${l}%)`);
    }
  }

  // Rivets in the brick joints
  for (const [rx, ry] of [
    [2, 2],
    [13, 2],
    [2, 13],
    [13, 13],
  ]) {
    px(rx, ry, `hsl(250 25% 26%)`);
    px(rx + (rx < 8 ? -1 : 1), ry, `hsl(250 25% 20%)`);
  }

  // ── Portal swirl in the centre ─────────────────────────────────────────
  const cx = 7.5;
  const cy = 7.5;
  for (let y = 3; y <= 12; y++) {
    for (let x = 3; x <= 12; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r > 4.6) continue;
      const ang = Math.atan2(dy, dx);
      const swirl = Math.sin(ang * 3 + time * 2.4 + r * 2.2) * 12;
      let l: number;
      let s = 85;
      if (r < 1.6) {
        l = 86 + Math.sin(time * 3 + ang * 2) * 8;
        s = 70;
      } else if (r < 3.2) {
        l = 60 + swirl;
      } else {
        l = 40 + swirl * 0.6;
        s = 78;
      }
      px(x, y, `hsl(${hue} ${s}% ${l}%)`);
    }
  }

  // Portal rim glow
  for (let y = 3; y <= 12; y++) {
    for (let x = 3; x <= 12; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r >= 4.4 && r <= 4.9 && rnd() > 0.45) {
        px(x, y, `hsl(${hue} 70% ${26 + rnd() * 14}%)`);
      }
    }
  }

  // Corner energy runes (cyan sparks that breathe with time)
  const spark = 55 + Math.sin(time * 2) * 18;
  for (const [rx, ry] of [
    [1, 5],
    [14, 5],
    [1, 10],
    [14, 10],
  ]) {
    px(rx, ry, `hsl(188 90% ${spark}%)`);
  }
}

/**
 * Render the chamber texture to a standalone 16×16 canvas.
 * Export flows (zip baking) use this + toBlob.
 */
export function renderTextureCanvas(hue: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d");
  if (ctx) drawChamberTexture(ctx, hue, 0);
  return canvas;
}

/** Draw the pack icon (dark backdrop + chamber + glow) into a square canvas. */
export function renderPackIcon(hue: number, size = 256): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const bg = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 1.5);
  bg.addColorStop(0, `hsl(250 30% 12%)`);
  bg.addColorStop(1, `hsl(250 30% 4%)`);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const inner = size * 0.72;
  const off = (size - inner) / 2;
  const src = renderTextureCanvas(hue);
  ctx.imageSmoothingEnabled = false;
  ctx.shadowColor = `hsla(${hue}, 90%, 60%, 0.9)`;
  ctx.shadowBlur = size * 0.09;
  ctx.drawImage(src, off, off, inner, inner);
  ctx.shadowBlur = 0;
  return canvas;
}

/** Canvas → PNG bytes, ready to drop into a zip. */
export async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png"),
  );
  if (!blob) throw new Error("PNG encoding failed");
  return new Uint8Array(await blob.arrayBuffer());
}
