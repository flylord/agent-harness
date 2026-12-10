import { CronExpressionParser } from 'cron-parser';

export function cronDue(expr: string, now: Date, lastFired: string | null, windowMs: number): Date | null {
  const slot = CronExpressionParser.parse(expr, { currentDate: new Date(now.getTime() + 1) }).prev().toDate();
  if (now.getTime() - slot.getTime() > windowMs) {
    return null;
  }
  if (lastFired !== null && slot.getTime() <= new Date(lastFired).getTime()) {
    return null;
  }
  return slot;
}

export function isValidCron(expr: string): boolean {
  try {
    CronExpressionParser.parse(expr);
    return true;
  } catch {
    return false;
  }
}
