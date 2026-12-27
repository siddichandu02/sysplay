/**
 * Plain-language description of the load balancer sandbox, read out
 * politely to screen readers as the system changes.
 */
import { formatLatency, STRATEGY_LABELS } from '../../render/scenes/balancerScene';
import { P99_TARGET_MS, type LoadBalancingMetrics } from './challenges';

/** One or two sentences: who is routing what to how many servers, and how latency is doing. */
export function describeBalancer(metrics: LoadBalancingMetrics, dropping: boolean): string {
  const { strategy, traffic, serversUp, serverCount, slowCount, p99Ms } = metrics;
  if (serversUp === 0) return 'Every server is down, so every request is dropped.';
  const name = STRATEGY_LABELS[strategy];
  const slow = slowCount > 0 ? `, ${slowCount} of them slowed down` : '';
  const routing = `${name[0]?.toUpperCase()}${name.slice(1)} is spreading ${traffic} requests per second over ${serversUp} of ${serverCount} servers${slow}.`;
  if (p99Ms === 0) return routing;
  const verdict = p99Ms > P99_TARGET_MS ? 'over' : 'under';
  const latency = ` The p99 latency is ${formatLatency(p99Ms)}, ${verdict} the ${formatLatency(P99_TARGET_MS)} target.`;
  return routing + latency + (dropping ? ' Requests are being dropped.' : '');
}
