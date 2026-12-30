import { describe, expect, it } from 'vitest';

import { calendarDay } from '../../common/utils/calendar-day.js';
import { Prisma } from '../../generated/prisma/client.js';
import { taxInPayment } from './post-payment.js';

describe('taxInPayment', () => {
  it('takes the same share of tax as the invoice has', () => {
    const invoice = {
      taxAmount: 18,
      totalAmount: 118,
      paidBefore: 0,
      taxBefore: 0,
    };
    expect(taxInPayment(invoice, 59).toNumber()).toBe(9);
    expect(taxInPayment(invoice, 118).toNumber()).toBe(18);
  });

  it.each([
    { tax: '18.00', total: '118.00', parts: ['33.33', '33.33', '51.34'] },
    { tax: '0.01', total: '0.07', parts: Array(7).fill('0.01') },
    { tax: '1234.57', total: '9999.99', parts: ['0.01', '9999.97', '0.01'] },
  ])('adds up exactly over instalments of $total', ({ tax, total, parts }) => {
    let paidBefore = new Prisma.Decimal(0);
    let sum = new Prisma.Decimal(0);
    for (const part of parts) {
      const share = taxInPayment(
        { taxAmount: tax, totalAmount: total, paidBefore, taxBefore: sum },
        part,
      );
      expect(share.gte(0) && share.lte(part)).toBe(true);
      sum = sum.add(share);
      paidBefore = paidBefore.add(part);
    }
    expect(sum.toFixed(2)).toBe(tax);
  });
});

describe('calendarDay', () => {
  it('depends on the time zone', () => {
    const moment = new Date('2026-12-31T20:00:00Z');
    expect(calendarDay(moment, 'UTC')).toBe('2026-12-31');
    expect(calendarDay(moment, 'Asia/Kolkata')).toBe('2027-01-01');
  });
});
