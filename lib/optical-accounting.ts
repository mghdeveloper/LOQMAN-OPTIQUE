export type OpticalSessionDuration = { sessionType: string; durationSeconds: number | null; startedAt?: Date; endedAt?: Date | null };

export function completedSessionSeconds(session: OpticalSessionDuration): number {
  if (session.durationSeconds !== null) return Math.max(0, Math.floor(session.durationSeconds));
  if (!session.endedAt || !session.startedAt) return 0;
  return Math.max(0, Math.floor((session.endedAt.getTime() - session.startedAt.getTime()) / 1000));
}

export function summarizeOpticalSessionHours(sessions: OpticalSessionDuration[]) {
  const result: Record<string, number> = {};
  for (const session of sessions) result[session.sessionType] = (result[session.sessionType] ?? 0) + completedSessionSeconds(session);
  return Object.fromEntries(Object.entries(result).map(([type, seconds]) => [type, seconds / 3600]));
}

export function convertToBaseCurrency(amount: number, exchangeRate: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(exchangeRate) || amount < 0 || exchangeRate <= 0) throw new RangeError("Amount must be nonnegative and exchange rate must be positive.");
  return Math.round((amount * exchangeRate + Number.EPSILON) * 100) / 100;
}
