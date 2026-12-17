/**
 * Plain-language description of the cache sandbox, read out politely to
 * screen readers as the system changes.
 */
import { POLICY_LABELS } from '../../render/scenes/cacheScene';
import type { CacheReport } from './tracker';

/** Two or three sentences: the setup, how well the cache is doing, and anything going wrong. */
export function describeCache(report: CacheReport): string {
  const { metrics: m } = report;
  const ttl = m.ttlMs > 0 ? `, entries expire after ${m.ttlMs / 1000} seconds` : '';
  const setup = `A ${m.capacity}-slot cache using ${POLICY_LABELS[m.policy]} eviction${ttl} serves ${m.traffic} requests per second.`;
  const hits = ` ${Math.round(m.hitRate * 100)}% of reads are hits; the database is doing ${report.dbPerSecond.toFixed(1)} of ${report.dbCapacity} jobs a second.`;
  const scan = m.scanPhase === 'running' ? ' A batch scan is running.' : '';
  const drops = report.dropping ? ' The database is full and requests are being dropped.' : '';
  const lost = report.lostWrites > 0 ? ` ${report.lostWrites} unsaved writes have been lost.` : '';
  return setup + hits + scan + drops + lost;
}
