export function isManagementReportDateIncluded(value: string | null | undefined, from: string, to: string) {
  if (!value) return !from && !to;
  const date = value.slice(0, 10);
  return (!from || date >= from) && (!to || date <= to);
}

export function averageElapsedHours(records: { startedAt?: string | null; endedAt?: string | null }[]) {
  const durations = records.flatMap(({ startedAt, endedAt }) => startedAt && endedAt ? [Math.max(0, (Date.parse(endedAt) - Date.parse(startedAt)) / 3600000)] : []);
  return durations.length ? durations.reduce((sum, duration) => sum + duration, 0) / durations.length : null;
}

export function countOrdersWithParallelStageWork(stages: { orderId: string; startedAt?: string | null; completedAt?: string | null }[], now = Date.now()) {
  const byOrder = new Map<string, { start: number; end: number }[]>();
  for (const stage of stages) {
    if (!stage.startedAt) continue;
    const start = Date.parse(stage.startedAt);
    const end = stage.completedAt ? Date.parse(stage.completedAt) : now;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const intervals = byOrder.get(stage.orderId) ?? [];
    intervals.push({ start, end }); byOrder.set(stage.orderId, intervals);
  }
  let count = 0;
  for (const intervals of byOrder.values()) {
    const points = intervals.flatMap(({ start, end }) => [{ time: start, delta: 1 }, { time: end, delta: -1 }]).sort((a, b) => a.time - b.time || a.delta - b.delta);
    let active = 0; let peak = 0;
    for (const point of points) { active += point.delta; peak = Math.max(peak, active); }
    if (peak > 1) count++;
  }
  return count;
}
