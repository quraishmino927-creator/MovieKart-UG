import { Premiere, PremiereStatus } from '../types';

export function resolvePremiereStatus(premiere: Premiere, nowMs: number = Date.now()): PremiereStatus {
  const durationMinutes = Math.max(15, Number(premiere.durationMinutes) || 120);
  const durationMs = durationMinutes * 60 * 1000;
  const startMs = Number(premiere.startTime) || 0;

  if (premiere.statusOverride === 'live') return 'live';
  if (premiere.statusOverride === 'past') return 'past';
  if (premiere.statusOverride === 'upcoming') {
    return startMs > nowMs ? 'upcoming' : 'live';
  }

  if (nowMs < startMs) return 'upcoming';
  if (nowMs < startMs + durationMs) return 'live';
  return 'past';
}

export function formatStartsInCountdown(startTimeMs: number, nowMs: number = Date.now()): string {
  const remainingSec = Math.max(0, Math.floor((startTimeMs - nowMs) / 1000));
  const hours = Math.floor(remainingSec / 3600);
  const minutes = Math.floor((remainingSec % 3600) / 60);
  const seconds = remainingSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `STARTS IN ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

export function formatPremiereDateTime(startTimeMs: number): string {
  if (!startTimeMs || !Number.isFinite(startTimeMs)) return 'Schedule TBA';
  try {
    return new Intl.DateTimeFormat('en-UG', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(startTimeMs));
  } catch {
    return new Date(startTimeMs).toLocaleString();
  }
}

export function toDateTimeLocalValue(timestampMs: number): string {
  const d = new Date(timestampMs || Date.now() + 2 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
