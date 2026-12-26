import { useEffect, useRef } from 'react';

/** Lightweight FPS readout that updates the DOM directly (no React re-renders). */
export function FpsMeter() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      frames++;
      if (now - last >= 500) {
        const fps = Math.round((frames * 1000) / (now - last));
        if (ref.current) {
          ref.current.textContent = `${fps} FPS`;
          ref.current.dataset.level = fps >= 55 ? 'good' : fps >= 40 ? 'ok' : 'bad';
        }
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <span ref={ref} className="fps" data-level="good">
      -- FPS
    </span>
  );
}
