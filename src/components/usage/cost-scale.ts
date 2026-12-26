/** Round axis values from zero to just above the highest amount, in at most four steps. */
export function costTicks(highest: number): number[] {
  if (highest <= 0) return [0, 0.01];
  const wanted = highest / 4;
  const power = 10 ** Math.floor(Math.log10(wanted));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((size) => size >= wanted - 1e-12)!;
  const count = Math.ceil(highest / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(6)));
}
