import { describe, expect, it } from 'vitest';
import {
  DEVICE_ONLINE_WINDOW_MS,
  DEVICE_TYPE_LABELS,
  DEVICE_TYPES,
  devicePresence,
  formatBranchLimit,
  formatLastSeen,
  isDeviceOnline,
} from '../config/branches';

describe('branch and device config helpers', () => {
  const now = Date.UTC(2026, 11, 30, 10, 0, 0);

  it('defines device type labels', () => {
    expect(DEVICE_TYPES).toHaveLength(5);
    expect(DEVICE_TYPE_LABELS.pos_terminal).toBe('POS terminal');
    expect(DEVICE_TYPE_LABELS.tablet).toBe('Tablet');
  });

  it('determines device presence with a five minute online window', () => {
    expect(DEVICE_ONLINE_WINDOW_MS).toBe(5 * 60 * 1000);
    const onlineDevice = { isActive: true, lastSeenAt: new Date(now - DEVICE_ONLINE_WINDOW_MS).toISOString() };
    const staleDevice = { isActive: true, lastSeenAt: new Date(now - DEVICE_ONLINE_WINDOW_MS - 1).toISOString() };

    expect(isDeviceOnline(onlineDevice, now)).toBe(true);
    expect(isDeviceOnline(staleDevice, now)).toBe(false);
    expect(isDeviceOnline({ isActive: false, lastSeenAt: new Date(now).toISOString() }, now)).toBe(false);
    expect(isDeviceOnline({ isActive: true, lastSeenAt: null }, now)).toBe(false);
    expect(devicePresence(onlineDevice, now)).toBe('online');
    expect(devicePresence(staleDevice, now)).toBe('offline');
    expect(devicePresence({ isActive: false, lastSeenAt: new Date(now).toISOString() }, now)).toBe('disabled');
  });

  it('formats last seen timestamps and branch limits', () => {
    expect(formatLastSeen(null, now)).toBe('Never seen');
    expect(formatLastSeen('not-a-date', now)).toBe('Never seen');
    expect(formatLastSeen(new Date(now - 30 * 1000).toISOString(), now)).toBe('Just now');
    expect(formatLastSeen(new Date(now - 5 * 60 * 1000).toISOString(), now)).toBe('5 min ago');
    expect(formatLastSeen(new Date(now - 2 * 60 * 60 * 1000).toISOString(), now)).toBe('2 hrs ago');
    expect(formatLastSeen(new Date(now - 60 * 60 * 1000).toISOString(), now)).toBe('1 hr ago');
    expect(formatLastSeen('2026-12-20T10:00:00.000Z', now)).toMatch(/2026/);
    expect(formatBranchLimit(null)).toBe('Unlimited');
    expect(formatBranchLimit(undefined)).toBe('Unlimited');
    expect(formatBranchLimit(3)).toBe('3');
  });
});
