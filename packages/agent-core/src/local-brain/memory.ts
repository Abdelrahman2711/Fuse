import os from 'node:os';
import { runCommand } from '../cli.ts';

/** Reads macOS `vm_stat`. Exported for tests. */
export function parseVmStat(output: string): number | null {
  const pageSize = Number(/page size of (\d+) bytes/.exec(output)?.[1]);
  const pages = ['free', 'inactive', 'speculative', 'purgeable'].map((kind) =>
    Number(new RegExp(`Pages ${kind}:\\s+(\\d+)`).exec(output)?.[1]),
  );
  const bytes = pages.reduce((sum, count) => sum + count, 0) * pageSize;
  return Number.isFinite(bytes) ? bytes : null;
}

/** RAM that programs can still use. */
export async function availableMemory(): Promise<number> {
  // On macOS, os.freemem() leaves out reclaimable pages and reports almost nothing.
  if (process.platform === 'darwin') {
    const available = parseVmStat((await runCommand('/usr/bin/vm_stat', [], 2000)) ?? '');
    if (available !== null) return Math.min(available, os.totalmem());
  }
  return os.freemem();
}
