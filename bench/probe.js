/**
 * Server Liveness Prober
 * Verifies that the target HTTP server is alive and responding before starting k6 tests.
 */
export const isLive = async (baseUrl, timeoutMs = 1200) => {
  for (const route of ['/health', '/api/health', '/api/products?limit=1']) {
    const sep = route.includes('?') ? '&' : '?';
    const url = `${baseUrl}${route}${sep}_=${Date.now()}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return true;
    } catch {
      // route not reachable, continue probing
    }
  }
  return false;
};
