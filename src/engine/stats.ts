export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
/** Robust z score. Returns null when the baseline has no spread. */
export function robustZ(x: number, baseline: number[]): number | null {
  const med = median(baseline);
  const mad = median(baseline.map((b) => Math.abs(b - med)));
  if (!(mad > 0)) return null;
  return (x - med) / (1.4826 * mad);
}
/** P(X >= k) for X ~ Binomial(n, p). */
export function binomialTail(k: number, n: number, p: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let logC = 0;
  let total = 0;
  for (let i = 0; i <= n; i++) {
    if (i > 0) logC += Math.log(n - i + 1) - Math.log(i);
    if (i >= k) total += Math.exp(logC + i * Math.log(p) + (n - i) * Math.log1p(-p));
  }
  return Math.min(1, total);
}
/** Benjamini-Hochberg: number of discoveries at false-discovery rate q. */
export function bhDiscoveries(pValues: number[], q = 0.05): number {
  const s = [...pValues].sort((a, b) => a - b);
  let k = 0;
  s.forEach((p, i) => { if (p <= (q * (i + 1)) / s.length) k = i + 1; });
  return k;
}
