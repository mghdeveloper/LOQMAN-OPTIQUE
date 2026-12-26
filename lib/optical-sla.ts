export type SlaPauseInterval = { startedAt: Date; endedAt: Date | null; sessionType: string };

export function calculateSlaElapsedSeconds(startedAt: Date, now: Date, pauseSessionTypes: string[], intervals: SlaPauseInterval[]) {
  const start = startedAt.getTime();
  const end = Math.max(start, now.getTime());
  const paused = intervals
    .filter((interval) => pauseSessionTypes.includes(interval.sessionType))
    .map((interval) => ({ start: Math.max(start, interval.startedAt.getTime()), end: Math.min(end, interval.endedAt?.getTime() ?? end) }))
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start);
  let pausedMilliseconds = 0;
  let current: { start: number; end: number } | null = null;
  for (const interval of paused) {
    if (!current) current = interval;
    else if (interval.start <= current.end) current.end = Math.max(current.end, interval.end);
    else { pausedMilliseconds += current.end - current.start; current = interval; }
  }
  if (current) pausedMilliseconds += current.end - current.start;
  return Math.max(0, Math.floor((end - start - pausedMilliseconds) / 1000));
}

export function escalationLevelForElapsedMinutes(activeElapsedMinutes: number, targetMinutes: number, escalationMinutes: number[]) {
  let level = 0;
  for (const threshold of escalationMinutes) {
    if (activeElapsedMinutes >= targetMinutes + threshold) level += 1;
    else break;
  }
  return level;
}
