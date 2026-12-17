import { UserAccount, TrialStatus } from '../types';

export const TRIAL_DURATION_DAYS = 14;
export const PAID_CYCLE_DAYS = 30;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface TrialCountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  remainingMs: number;
  daysLeftCeil: number;
  progressPercent: number;
  isExpired: boolean;
}

export interface TrialInfo {
  trialStartDate: number;
  trialEndDate: number;
  trialStartFormatted: string;
  trialEndFormatted: string;
  trialEndOrdinalFormatted: string;
  paidUntilDate: number;
  paidUntilFormatted: string;
  daysLeft: number;
  remainingMs: number;
  status: TrialStatus;
  isPaid: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function getOrdinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return 'th';
  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

export function formatTrialDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return formatTrialDate(Date.now());
  }
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Formats a timestamp as "16th Dec 2026" (exact ordinal format for the Profile Trial card).
 */
export function formatOrdinalDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return formatOrdinalDate(Date.now());
  }
  const day = date.getDate();
  const month = SHORT_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${day}${getOrdinalSuffix(day)} ${month} ${year}`;
}

export function createInitialTrialDates(startMs: number = Date.now()): {
  trialStartDate: number;
  trialEndDate: number;
} {
  return {
    trialStartDate: startMs,
    trialEndDate: startMs + TRIAL_DURATION_DAYS * MS_PER_DAY,
  };
}

/**
 * Computes exact live countdown breakdown from a saved immutable trialEndDate minus nowMs.
 * Never adds +14 days to nowMs.
 */
export function getTrialCountdownParts(
  trialEndDate: number,
  nowMs: number = Date.now(),
  totalDurationMs: number = TRIAL_DURATION_DAYS * MS_PER_DAY
): TrialCountdownParts {
  const remainingMs = Math.max(0, trialEndDate - nowMs);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const daysLeftCeil = remainingMs <= 0 ? 0 : Math.ceil(remainingMs / MS_PER_DAY);
  const safeTotal = totalDurationMs > 0 ? totalDurationMs : TRIAL_DURATION_DAYS * MS_PER_DAY;
  const progressPercent = Math.max(0, Math.min(100, (remainingMs / safeTotal) * 100));

  return {
    days,
    hours,
    minutes,
    seconds,
    remainingMs,
    daysLeftCeil,
    progressPercent,
    isExpired: remainingMs <= 0,
  };
}

export function getUserTrialInfo(user: UserAccount, nowMs: number = Date.now()): TrialInfo {
  let startMs =
    typeof user.trialStartDate === 'number' && user.trialStartDate > 0
      ? user.trialStartDate
      : 0;

  if (!startMs && typeof user.createdAt === 'number' && user.createdAt > 0) {
    startMs = user.createdAt;
  }

  if (!startMs && user.joinedDate) {
    const parsed = Date.parse(user.joinedDate);
    if (!Number.isNaN(parsed) && parsed > 0) {
      startMs = parsed;
    }
  }

  if (!startMs) {
    startMs = nowMs;
  }

  // Strictly honor the saved trialEndDate whenever present (NEVER shift to today + 14 days)
  const endMs =
    typeof user.trialEndDate === 'number' && user.trialEndDate > 0
      ? user.trialEndDate
      : startMs + TRIAL_DURATION_DAYS * MS_PER_DAY;

  const paidUntilDate =
    typeof user.paidUntil === 'number' && user.paidUntil > 0
      ? user.paidUntil
      : typeof user.paidAt === 'number' && user.paidAt > 0
        ? user.paidAt + PAID_CYCLE_DAYS * MS_PER_DAY
        : endMs;
  const isPaidActive =
    (user.isPaid === true || user.trialStatus === 'Paid') &&
    (typeof user.paidUntil === 'number' && user.paidUntil > 0 ? user.paidUntil > nowMs : true);
  const isPaid = isPaidActive;

  const remainingMs = Math.max(0, endMs - nowMs);
  const rawDaysLeft = remainingMs <= 0 ? 0 : Math.ceil(remainingMs / MS_PER_DAY);

  let status: TrialStatus;
  if (isPaid) {
    status = 'Paid';
  } else if (user.trialStatus === 'Expired' || remainingMs <= 0) {
    status = 'Expired';
  } else {
    status = 'Free Trial';
  }

  const isExpired = status === 'Expired';
  const isExpiringSoon = status === 'Free Trial' && rawDaysLeft > 0 && rawDaysLeft <= 2;

  return {
    trialStartDate: startMs,
    trialEndDate: endMs,
    trialStartFormatted: formatTrialDate(startMs),
    trialEndFormatted: formatTrialDate(endMs),
    trialEndOrdinalFormatted: formatOrdinalDate(endMs),
    paidUntilDate,
    paidUntilFormatted: formatOrdinalDate(paidUntilDate),
    daysLeft: status === 'Expired' ? 0 : rawDaysLeft,
    remainingMs: status === 'Expired' ? 0 : remainingMs,
    status,
    isPaid,
    isExpired,
    isExpiringSoon,
  };
}
