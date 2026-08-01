import { checkReachability } from '../../services/server-reachability-service';

let originalFetch: typeof fetch;

beforeEach(() => {
  originalFetch = global.fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

describe('checkReachability', () => {
  it('resolves true when GET /ping responds ok', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true }) as unknown as typeof fetch;
    await expect(checkReachability(17007)).resolves.toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:17007/ping',
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('resolves false when /ping responds non-ok', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch;
    await expect(checkReachability(17007)).resolves.toBe(false);
  });

  it('resolves false when fetch rejects (daemon down)', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) as unknown as typeof fetch;
    await expect(checkReachability(17007)).resolves.toBe(false);
  });
});
