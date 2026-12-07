import { describe, expect, it } from 'vitest';
import { oidcSettings } from '@/lib/services';

describe('oidcSettings', () => {
  it('asks for a refresh token, so renewing the access token needs no iframe', () => {
    const settings = oidcSettings(window);

    expect(settings.scope?.split(' ')).toContain('offline_access');
    expect(settings.prompt).toBe('consent');
  });

  it('gives up on a renewal that keeps timing out', () => {
    expect(oidcSettings(window).maxSilentRenewTimeoutRetries).toBeGreaterThan(0);
    expect(oidcSettings(window).maxSilentRenewTimeoutRetries).toBeLessThan(10);
  });
});
