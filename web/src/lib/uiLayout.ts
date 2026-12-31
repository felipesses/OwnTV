import type { EpgProgramme } from '../types/iptv';

export function progressPercent(position: number, duration: number): number {
  return Number.isFinite(position) && Number.isFinite(duration) && duration > 0 ? Math.min(100, Math.max(0, position / duration * 100)) : 0;
}

export function programmeProgress(programme: EpgProgramme | undefined, now: number): number {
  return programme ? progressPercent(now - programme.start, programme.stop - programme.start) : 0;
}

export function formatMinutes(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min';
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60} min` : `${minutes} min`;
}

export function floorHalfHour(now: number): number {
  return Math.floor(now / (30 * 60_000)) * 30 * 60_000;
}

export function guideWindow(programmes: EpgProgramme[], start: number, end: number) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const span = end - start;
  const result = [];
  for (const programme of programmes) {
    if (!Number.isFinite(programme.start) || !Number.isFinite(programme.stop) || programme.stop <= programme.start) continue;
    const a = Math.max(start, programme.start), b = Math.min(end, programme.stop);
    if (a >= b) continue;
    result.push({ programme, left: (a - start) / span * 100, width: (b - a) / span * 100 });
  }
  return result;
}

export function scopedProfile<T extends { profileId: string }>(items: T[], profileId: string): T[] {
  return items.filter(item => item.profileId === profileId || !profileId);
}
