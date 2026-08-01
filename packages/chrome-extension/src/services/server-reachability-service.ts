export type ReachabilityState = 'checking' | 'reachable' | 'unreachable';

export const DEFAULT_TIMEOUT_MS = 2000;

// 探活走 daemon 的 HTTP GET /ping（对 chrome-extension:// 放行 CORS），
// 比建 WS 更轻，也能在连 WS 前静默判断 daemon 是否在跑。
export async function checkReachability(
  port: number,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://localhost:${port}/ping`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
