/**
 * Fixed — 18 位定点数
 *
 * 底层使用 bigint (i128 等价)，所有价格、数量、手续费都用这个类型。
 * 核心价值：精确算术，无浮点误差。
 *
 * 存储方式：实际值 × 10^18
 * 例如：1.5 → 存储为 1_500_000_000_000_000_000n
 *
 * ═══ SCALE 位数速查 ═══
 *
 * 10^0  =                              1
 * 10^1  =                             10
 * 10^2  =                            100
 * 10^3  =                          1_000
 * 10^6  =                      1_000_000
 * 10^9  =                  1_000_000_000
 * 10^12 =              1_000_000_000_000
 * 10^15 =          1_000_000_000_000_000
 * 10^18 =      1_000_000_000_000_000_000  ← SCALE
 *
 *
 * ═══ 常见值的 raw 速查 ═══
 *
 * 值         → raw
 * ─────────────────────────────────────────
 * 1          → 1_000_000_000_000_000_000n      (10^18)
 * 0.1        →   100_000_000_000_000_000n      (10^17)
 * 0.01       →    10_000_000_000_000_000n      (10^16)
 * 0.001      →     1_000_000_000_000_000n      (10^15)
 * 0.0001     →       100_000_000_000_000n      (10^14)
 * 0.00001    →        10_000_000_000_000n      (10^13)
 * 0.000001   →         1_000_000_000_000n      (10^12)
 *
 * 规律: 小数点每右移一位，raw 少一个零
 */

const SCALE = 1_000_000_000_000_000_000n; // 10^18
const DECIMALS = 18;

export class Fixed {
  readonly raw: bigint;

  private constructor(raw: bigint) {
    this.raw = raw;
  }

  static readonly ZERO = new Fixed(0n);
  static readonly ONE = new Fixed(SCALE);
  static readonly SCALE_VALUE = SCALE;

  static fromUnits(n: number | bigint): Fixed {
    return new Fixed(BigInt(n) * SCALE);
  }

  static parse(s: string): Fixed {
    if (s === "" || s === undefined || s === null) {
      throw new Error("Fixed.parse: empty string");
    }

    const negative = s.startsWith("-");
    const abs = negative ? s.slice(1) : s;
    const parts = abs.split(".");
    const integer = BigInt(parts[0]) * SCALE;

    if (parts.length === 1) {
      return new Fixed(negative ? -integer : integer);
    }
    // 小数部分：右对齐到 18 位
    let fracStr = parts[1];
    if (fracStr.length > DECIMALS) {
      fracStr = fracStr.slice(0, DECIMALS); // 截断（不四舍五入）
    }
    fracStr = fracStr.padEnd(DECIMALS, "0");
    const fraction = BigInt(fracStr);

    return new Fixed(negative ? -(integer + fraction) : integer + fraction);
  }

  static fromRaw(raw: bigint): Fixed {
    return new Fixed(raw);
  }
  // ═══ 算术运算 ═══

  /** 加法：整数加法，零开销 */
  add(other: Fixed): Fixed {
    return new Fixed(this.raw + other.raw);
  }

  /** 减法 */
  sub(other: Fixed): Fixed {
    return new Fixed(this.raw - other.raw);
  }

  /**
   * 乘法：先乘再除 SCALE。
   * 使用 bigint 的 256 位天然支持（bigint 无上限）。
   */
  mul(other: Fixed): Fixed {
    return new Fixed((this.raw * other.raw) / SCALE);
  }

  /**
   * 除法：先乘 SCALE 再除。
   * 除零返回 null。
   */
  div(other: Fixed): Fixed | null {
    if (other.raw === 0n) return null;
    return new Fixed((this.raw * SCALE) / other.raw);
  }

  /**
   * 安全乘法：溢出返回 null。
   * bigint 实际上不会溢出，但保持 API 一致性。
   */
  checkedMul(other: Fixed): Fixed | null {
    try {
      return new Fixed((this.raw * other.raw) / SCALE);
    } catch {
      return null;
    }
  }

  /** 取反 */
  neg(): Fixed {
    return new Fixed(-this.raw);
  }

  /** 绝对值 */
  abs(): Fixed {
    return new Fixed(this.raw < 0n ? -this.raw : this.raw);
  }

  /** 取两者中较大的 */
  max(other: Fixed): Fixed {
    return this.raw >= other.raw ? this : other;
  }

  /** 取两者中较小的 */
  min(other: Fixed): Fixed {
    return this.raw <= other.raw ? this : other;
  }

  // ═══ 比较 ═══

  gt(other: Fixed): boolean {
    return this.raw > other.raw;
  }
  gte(other: Fixed): boolean {
    return this.raw >= other.raw;
  }
  lt(other: Fixed): boolean {
    return this.raw < other.raw;
  }
  lte(other: Fixed): boolean {
    return this.raw <= other.raw;
  }
  eq(other: Fixed): boolean {
    return this.raw === other.raw;
  }
  isZero(): boolean {
    return this.raw === 0n;
  }
  isPositive(): boolean {
    return this.raw > 0n;
  }
  isNegative(): boolean {
    return this.raw < 0n;
  }

  // ═══ 工具方法 ═══

  /** 取最小值 */
  static min(a: Fixed, b: Fixed): Fixed {
    return a.raw <= b.raw ? a : b;
  }

  /** 取最大值 */
  static max(a: Fixed, b: Fixed): Fixed {
    return a.raw >= b.raw ? a : b;
  }

  /**
   * 转为 f64（仅用于显示和非关键路径）。
   */
  toFloat(): number {
    return Number(this.raw) / Number(SCALE);
  }

  /**
   * 显示为字符串，保留完整精度，去掉尾部零。
   * Fixed.parse("50000") → "50000"
   * Fixed.parse("1.5")   → "1.5"
   * Fixed.parse("0.100") → "0.1"
   */
  toString(): string {
    const sign = this.raw < 0n ? "-" : "";
    const abs = this.raw < 0n ? -this.raw : this.raw;
    const integer = abs / SCALE;
    const fraction = abs % SCALE;

    if (fraction === 0n) {
      return `${sign}${integer}`;
    }

    let fracStr = fraction.toString().padStart(DECIMALS, "0");
    // 去掉尾部零
    fracStr = fracStr.replace(/0+$/, "");
    return `${sign}${integer}.${fracStr}`;
  }

  toJSON(): string {
    return this.toString();
  }
}
