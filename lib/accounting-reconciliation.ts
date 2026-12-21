import { Prisma } from "@prisma/client";
import { calculateCashSessionBalance } from "@/lib/finance-metrics";

type CashRegisterSession = {
  id: string;
  branchId: string;
  registerName: string;
  status: string;
  openingBalance: Prisma.Decimal;
  expectedBalance: Prisma.Decimal | null;
  countedBalance: Prisma.Decimal | null;
  openedAt: Date;
  movements: { type: string; amount: Prisma.Decimal }[];
};

export function calculateLatestCashBalances(sessions: CashRegisterSession[]) {
  const seenRegisters = new Set<string>();
  return [...sessions].sort((left, right) =>
    right.openedAt.getTime() - left.openedAt.getTime() || right.id.localeCompare(left.id),
  ).reduce((result, session) => {
    const registerKey = `${session.branchId}:${session.registerName}`;
    if (seenRegisters.has(registerKey)) return result;
    seenRegisters.add(registerKey);
    const balance = session.status === "OPEN"
      ? calculateCashSessionBalance(session.movements)
      : session.countedBalance ?? session.expectedBalance ?? session.openingBalance;
    return { balance: result.balance.plus(balance), registers: result.registers + 1 };
  }, { balance: new Prisma.Decimal(0), registers: 0 });
}

export function reconcileControlBalance(actual: Prisma.Decimal, ledger: Prisma.Decimal) {
  const variance = actual.minus(ledger).toDecimalPlaces(2);
  return { actual, ledger, variance, isReconciled: variance.isZero() };
}
