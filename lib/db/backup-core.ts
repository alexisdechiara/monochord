/** Pure naming and rotation rules for the database backups. */

/** `monochord-YYYY-MM-DD.db`, by UTC day. */
export function backupFileName(now: Date): string {
  return `monochord-${now.toISOString().slice(0, 10)}.db`;
}

export function isBackupDue(existing: string[], todayName: string): boolean {
  return !existing.includes(todayName);
}

/** The backups beyond the `keep` newest (names sort by date). */
export function backupsToDrop(names: string[], keep: number): string[] {
  const sorted = [...names].sort();
  return sorted.slice(0, Math.max(0, sorted.length - keep));
}
