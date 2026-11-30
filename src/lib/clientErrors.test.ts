import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_ERROR_ENDPOINT,
  MAX_REPORTS_PER_PAGE,
  installClientErrorHandlers,
  reportClientError,
  resetClientErrorState,
} from './clientErrors';

const sentBodies = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));

describe('reportClientError', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetClientErrorState();
    fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.history.pushState({}, '', '/reset-password?token=secret');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.pushState({}, '', '/');
  });

  it('logs locally and POSTs a report with the pathname only', () => {
    const err = Object.assign(new Error('Boom'), { digest: 'd1' });
    reportClientError(err, 'boundary');

    expect(console.error).toHaveBeenCalledWith('[client] Boom', expect.objectContaining({ source: 'boundary' }));
    expect(fetchMock).toHaveBeenCalledWith(CLIENT_ERROR_ENDPOINT, expect.objectContaining({ method: 'POST', keepalive: true }));
    const [body] = sentBodies(fetchMock);
    expect(body).toMatchObject({ message: 'Boom', source: 'boundary', digest: 'd1', path: '/reset-password' });
    expect(body.stack).toContain('Boom');
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('reports non-Error values', () => {
    reportClientError('plain string', 'unhandledrejection');
    expect(sentBodies(fetchMock)[0]).toMatchObject({ message: 'plain string', source: 'unhandledrejection' });
  });

  it('sends each distinct error once and caps reports per page', () => {
    reportClientError(new Error('same'), 'window');
    reportClientError(new Error('same'), 'window');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (let i = 0; i < MAX_REPORTS_PER_PAGE + 5; i++) reportClientError(new Error(`e${i}`), 'window');
    expect(fetchMock).toHaveBeenCalledTimes(MAX_REPORTS_PER_PAGE);
  });

  it('swallows a failing report request', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    expect(() => reportClientError(new Error('x'), 'window')).not.toThrow();
    await Promise.resolve();
  });

  it('truncates oversized messages', () => {
    reportClientError(new Error('m'.repeat(5000)), 'window');
    expect(sentBodies(fetchMock)[0].message).toHaveLength(1000);
  });
});

describe('installClientErrorHandlers', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let uninstall = () => {};

  beforeEach(() => {
    resetClientErrorState();
    fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    uninstall = installClientErrorHandlers();
  });

  afterEach(() => {
    uninstall();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reports window errors and unhandled rejections until uninstalled', () => {
    // Message-only ErrorEvents: one carrying an `error` object is treated as uncaught by Vitest.
    window.dispatchEvent(new ErrorEvent('error', { message: 'uncaught' }));
    const rejection = Object.assign(new Event('unhandledrejection'), { reason: new Error('rejected') });
    window.dispatchEvent(rejection);
    expect(sentBodies(fetchMock).map((b) => [b.source, b.message])).toEqual([
      ['window', 'uncaught'],
      ['unhandledrejection', 'rejected'],
    ]);

    uninstall();
    window.dispatchEvent(new ErrorEvent('error', { message: 'after' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
