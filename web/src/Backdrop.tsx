import { useAnimationFrame, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useRef } from 'react';

const ROWS = 30;
const MOTES = Array.from({ length: 46 }, (_, i) => ({ x: (i * 0.618034) % 1, y: (i * 0.381966 + 0.13) % 1, s: 0.6 + ((i * 7) % 5) * 0.35, v: 0.006 + ((i * 11) % 7) * 0.0018 }));

/** A slow tide of depth lines behind the page, swelling a little under the pointer. */
export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  const still = useReducedMotion();
  const pointer = useRef({ x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 });
  const last = useRef(0);

  const draw = useCallback((t: number) => {
    const c = ref.current, g = c?.getContext('2d');
    if (!c || !g) return;
    const w = c.clientWidth, h = c.clientHeight, p = pointer.current;
    p.x += (p.tx - p.x) * 0.06; p.y += (p.ty - p.y) * 0.06;
    g.clearRect(0, 0, w, h);
    const ink = g.createLinearGradient(0, 0, w, 0);
    ink.addColorStop(0, '#7ce8ff'); ink.addColorStop(0.55, '#c9f31d'); ink.addColorStop(1, '#7ce8ff');
    g.strokeStyle = ink;
    const horizon = h * 0.34 + (p.y - 0.5) * 30;
    const step = Math.max(14, w / 90);
    for (let r = 0; r < ROWS; r++) {
      const d = r / (ROWS - 1), near = d * d;
      const base = horizon + near * (h - horizon) * 1.08;
      const amp = 6 + near * 46;
      g.beginPath();
      for (let x = -step; x <= w + step; x += step) {
        const u = (x / w - 0.5) * (2.6 - d * 1.5) + (p.x - 0.5) * 0.25 * d;
        const swell = Math.exp(-(((x / w - p.x) * 5) ** 2) - ((base / h - p.y) * 6) ** 2) * 38;
        const y = base - Math.sin(u * 4.2 + t * 0.55 + r * 0.33) * amp * 0.55 - Math.sin(u * 9.1 - t * 0.38 + r * 0.71) * amp * 0.28 - swell;
        if (x < 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.globalAlpha = 0.1 + near * 0.36;
      g.lineWidth = 0.6 + near * 1.1;
      g.stroke();
    }
    g.fillStyle = '#dfff8a';
    for (const m of MOTES) {
      const y = (((m.y - t * m.v) % 1) + 1) % 1;
      g.globalAlpha = 0.12 + 0.3 * Math.abs(Math.sin(t * 0.7 + m.x * 20));
      g.beginPath(); g.arc(m.x * w + Math.sin(t * 0.25 + m.y * 30) * 14 + (p.x - 0.5) * -22 * m.s, y * h, m.s, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }, []);

  useEffect(() => {
    const c = ref.current!;
    const fit = () => { const k = Math.min(devicePixelRatio || 1, 1.5); c.width = c.clientWidth * k; c.height = c.clientHeight * k; c.getContext('2d')?.setTransform(k, 0, 0, k, 0, 0); draw(last.current / 1000); };
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') { pointer.current.tx = e.clientX / innerWidth; pointer.current.ty = e.clientY / innerHeight; } };
    fit(); addEventListener('resize', fit); addEventListener('pointermove', move, { passive: true });
    return () => { removeEventListener('resize', fit); removeEventListener('pointermove', move); };
  }, [draw]);

  // About 30 frames a second is plenty for something this slow. Browsers pause it in hidden tabs.
  useAnimationFrame((t) => { if (!still && t - last.current > 32) { last.current = t; draw(t / 1000); } });

  return (
    <div className="aurora" aria-hidden="true"><i /><i /><i /><canvas ref={ref} /></div>
  );
}
