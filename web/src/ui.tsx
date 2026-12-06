import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { useEffect, useState, type PointerEvent, type ReactNode } from 'react';

/** One listener lights the edge of every glass surface under the pointer. */
export function useEdgeLight() {
  useEffect(() => {
    let frame = 0;
    const move = (e: globalThis.PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let el = (e.target as Element | null)?.closest?.<HTMLElement>('.glass');
        while (el) {
          const b = el.getBoundingClientRect();
          el.style.setProperty('--mx', `${e.clientX - b.left}px`);
          el.style.setProperty('--my', `${e.clientY - b.top}px`);
          el = el.parentElement?.closest<HTMLElement>('.glass');
        }
      });
    };
    addEventListener('pointermove', move, { passive: true });
    return () => { removeEventListener('pointermove', move); cancelAnimationFrame(frame); };
  }, []);
}

/** Leans toward a mouse pointer. Touch input and reduced motion leave it flat. */
export function Tilt({ children, className = '', max = 9 }: { children: ReactNode; className?: string; max?: number }) {
  const still = useReducedMotion();
  const x = useMotionValue(0), y = useMotionValue(0);
  const spring = { stiffness: 220, damping: 22, mass: 0.6 };
  const rotateX = useSpring(x, spring), rotateY = useSpring(y, spring);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (still || e.pointerType !== 'mouse') return;
    const b = e.currentTarget.getBoundingClientRect();
    x.set(-((e.clientY - b.top) / b.height - 0.5) * max);
    y.set(((e.clientX - b.left) / b.width - 0.5) * max);
  };
  return <motion.div className={className} style={{ rotateX, rotateY, transformPerspective: 900 }} onPointerMove={move} onPointerLeave={() => { x.set(0); y.set(0); }}>{children}</motion.div>;
}

export interface TableRow { key: string | number; className?: string; selected?: boolean; cells: { v: ReactNode; className?: string; title?: string; sort?: number | null }[] }

/** A table when there is room, a stack of cards when there is not. It never scrolls sideways. Columns whose cells carry a sort value can be sorted. */
export function Table({ head, rows }: { head: string[]; rows: TableRow[] }) {
  const [by, setBy] = useState<{ col: number; dir: 1 | -1 }>();
  const can = head.map((_, i) => rows.length > 1 && rows.some((r) => r.cells[i]?.sort !== undefined));
  const shown = !by ? rows : [...rows].sort((a, b) => {
    const x = a.cells[by.col]?.sort ?? null, y = b.cells[by.col]?.sort ?? null;
    return x === null ? (y === null ? 0 : 1) : y === null ? -1 : (x - y) * by.dir;
  });
  const flip = (col: number) => setBy((s) => (s?.col !== col ? { col, dir: -1 } : s.dir === -1 ? { col, dir: 1 } : undefined));
  return (
    <div className={`tablebox glass${can.some(Boolean) ? ' sortable' : ''}`}>
      <table role="table">
        <thead role="rowgroup"><tr role="row">{head.map((h, i) => <th role="columnheader" key={i} className={can[i] ? 'can' : ''} aria-sort={by?.col === i ? (by.dir === 1 ? 'ascending' : 'descending') : undefined}>
          {can[i] ? <button type="button" onClick={() => flip(i)}>{h}<span aria-hidden="true">{by?.col === i ? (by.dir === 1 ? ' ▲' : ' ▼') : ' ↕'}</span></button> : h || <span className="sr">Actions</span>}</th>)}</tr></thead>
        <tbody role="rowgroup">{shown.map((r, i) => (
          <motion.tr layout="position" role="row" key={r.key} className={r.className} aria-selected={r.selected} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }}>
            {r.cells.map((c, j) => <td role="cell" key={j} data-label={head[j]} className={c.className} title={c.title}>{c.v}</td>)}
          </motion.tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** Placeholder shaped like the content on its way. The words are for screen readers and for slow quotes. */
export function Loading({ label, rows = 5 }: { label: string; rows?: number }) {
  return <div className="loading glass" role="status"><p className="note">{label}</p>{Array.from({ length: rows }, (_, i) => <i key={i} style={{ width: `${96 - ((i * 17) % 34)}%` }} />)}</div>;
}

/** A share of value that survives, as a number with a bar under it. */
export function Meter({ ratio, text }: { ratio: number | null; text: string }) {
  return <span className="meter">{text}{ratio !== null && <i aria-hidden="true"><motion.b initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} /></i>}</span>;
}
