import { describe, it, expect } from 'vitest';
import { Fixed } from '../fixed';

describe('Fixed', () => {
  it('fromUnits 创建整数', () => {
    expect(Fixed.fromUnits(100).toString()).toBe('100');
    expect(Fixed.fromUnits(0).toString()).toBe('0');
    expect(Fixed.fromUnits(-5).toString()).toBe('-5');
  });

  it('parse 精确解析小数', () => {
    expect(Fixed.parse('50000').toString()).toBe('50000');
    expect(Fixed.parse('1.5').toString()).toBe('1.5');
    expect(Fixed.parse('0.000000000000000001').toString()).toBe('0.000000000000000001');
  });

  it('加法精确（浮点数做不到的事）', () => {
    const a = Fixed.parse('0.1');
    const b = Fixed.parse('0.2');
    const c = Fixed.parse('0.3');
    expect(a.add(b).eq(c)).toBe(true);
  });

  it('乘法', () => {
    const price = Fixed.parse('50000');
    const volume = Fixed.parse('1.5');
    expect(price.mul(volume).toString()).toBe('75000');
  });

  it('除法', () => {
    const a = Fixed.parse('10');
    const b = Fixed.parse('3');
    const result = a.div(b)!;
    // 10/3 = 3.333... 截断到 18 位
    expect(result.toFloat()).toBeCloseTo(3.333333333333333, 15);
  });

  it('除以零返回 null', () => {
    expect(Fixed.parse('10').div(Fixed.ZERO)).toBeNull();
  });

  it('比较', () => {
    expect(Fixed.parse('100').gt(Fixed.parse('99'))).toBe(true);
    expect(Fixed.parse('100').lt(Fixed.parse('101'))).toBe(true);
    expect(Fixed.parse('100').eq(Fixed.fromUnits(100))).toBe(true);
  });

  it('min/max', () => {
    const a = Fixed.parse('100');
    const b = Fixed.parse('200');
    expect(Fixed.min(a, b).eq(a)).toBe(true);
    expect(Fixed.max(a, b).eq(b)).toBe(true);
  });

  it('负数', () => {
    const a = Fixed.parse('-50.5');
    expect(a.isNegative()).toBe(true);
    expect(a.abs().toString()).toBe('50.5');
    expect(a.neg().toString()).toBe('50.5');
  });

  it('手续费计算', () => {
    const price = Fixed.parse('50000');
    const volume = Fixed.parse('2');
    const feeRate = Fixed.parse('0.001'); // 0.1%
    const notional = price.mul(volume);   // 100000
    const fee = notional.mul(feeRate);    // 100
    expect(fee.toString()).toBe('100');
  });
});