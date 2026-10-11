import { useEffect, useRef } from "react";

import { drawChamberTexture } from "@/lib/addon/textures";

interface BlockPreviewProps {
  hue: number;
  /** Rendered pixel size of the source texture; CSS scales it up. */
  className?: string;
}

/**
 * Live, animated render of the 16×16 chamber texture — the portal swirl
 * shimmers in real time as you tune the color.
 */
export function BlockPreview({ hue, className }: BlockPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hueRef = useRef(hue);
  hueRef.current = hue;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last > 50) {
        drawChamberTexture(ctx, hueRef.current, t / 1000);
        last = t;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={16}
      height={16}
      className={`pixelated ${className ?? ""}`}
      style={{
        boxShadow: `0 0 30px hsla(${hue}, 90%, 60%, 0.45), 0 0 90px hsla(${hue}, 90%, 55%, 0.2)`,
      }}
    />
  );
}
