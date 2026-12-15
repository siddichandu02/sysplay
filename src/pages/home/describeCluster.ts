/**
 * Plain-language description of the home page cluster, read out by screen
 * readers whenever the system changes in a way that matters.
 */

/** One sentence describing the cluster: how many servers carry the traffic, and whether it is too much. */
export function describeCluster(up: readonly boolean[], traffic: number, dropping: boolean) {
  const running = up.filter(Boolean).length;
  if (running === 0) return 'Every server is down, so the load balancer drops all requests.';
  const spread = `${traffic} requests per second spread across ${running} of ${up.length} servers.`;
  return dropping ? `${spread} They can't keep up and requests are being dropped.` : spread;
}
