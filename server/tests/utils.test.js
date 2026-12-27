const { round2, expectedStkAmount } = require('../utils/money');
const { tenantFilter, businessFilter, businessIdOf } = require('../utils/tenant');
const { eatDateString, addDays, dayBoundsEAT, monthBoundsEAT, lastMonthBoundsEAT, TZ } = require('../utils/dates');

describe('money helpers', () => {
  it('rounds half-cent values correctly', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(10.004)).toBe(10);
    expect(round2(null)).toBe(0);
    expect(round2('abc')).toBe(0);
  });

  it('computes the STK push amount as a whole shilling ceiling with minimum 1', () => {
    expect(expectedStkAmount(0)).toBe(1);
    expect(expectedStkAmount(0.4)).toBe(1);
    expect(expectedStkAmount(1)).toBe(1);
    expect(expectedStkAmount(1.01)).toBe(2);
    expect(expectedStkAmount(116.004)).toBe(116);
    expect(expectedStkAmount(116.01)).toBe(117);
  });
});

describe('tenant helpers', () => {
  const user = { businessId: 'biz1', branch: 'Westlands' };

  it('derives business id and filter', () => {
    expect(businessIdOf(user)).toBe('biz1');
    expect(businessIdOf({})).toBeNull();
    expect(businessFilter(user, { isActive: true })).toEqual({ businessId: 'biz1', isActive: true });
  });

  it('adds branch to tenant filter only when the user has one', () => {
    expect(tenantFilter(user)).toEqual({ businessId: 'biz1', branch: 'Westlands' });
    expect(tenantFilter({ businessId: 'biz1' })).toEqual({ businessId: 'biz1' });
    expect(tenantFilter({})).toEqual({ businessId: null });
  });
});

describe('Africa/Nairobi date helpers', () => {
  it('uses the Nairobi timezone constant', () => {
    expect(TZ).toBe('Africa/Nairobi');
  });

  it('formats the EAT calendar date', () => {
    // 2025-01-31T22:30:00Z is 2025-02-01 01:30 in Nairobi (UTC+3)
    expect(eatDateString(new Date('2025-01-31T22:30:00Z'))).toBe('2025-02-01');
    expect(eatDateString(new Date('2025-01-31T20:59:59Z'))).toBe('2025-01-31');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2025-02-01', -1)).toBe('2025-01-31');
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
    expect(addDays('2025-03-01', -6)).toBe('2025-02-23');
  });

  it('builds inclusive EAT day bounds', () => {
    const { date, start, end } = dayBoundsEAT('2025-06-15');
    expect(date).toBe('2025-06-15');
    expect(start.toISOString()).toBe('2025-06-14T21:00:00.000Z');
    expect(end.toISOString()).toBe('2025-06-15T20:59:59.999Z');
  });

  it('builds current and previous month bounds in EAT', () => {
    // 2025-03-01 00:30 EAT is still February in UTC
    const now = new Date('2025-02-28T21:30:00Z');
    const { start: monthStart, end: monthEnd } = monthBoundsEAT(now);
    expect(monthStart.toISOString()).toBe('2025-02-28T21:00:00.000Z');
    expect(monthEnd.toISOString()).toBe('2025-03-31T20:59:59.999Z');

    const last = lastMonthBoundsEAT(now);
    expect(last.start.toISOString()).toBe('2025-01-31T21:00:00.000Z');
    expect(last.end.toISOString()).toBe('2025-02-28T20:59:59.999Z');
  });
});
