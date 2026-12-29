import { Fixed } from "./fixed";
import {
  Order,
  OrderSide,
  isStop,
  isImmediate,
  isExpired,
  openVolume,
} from "./order";

// ═══ 成交结果 ═══

export interface MatchResult {
  /** 吃单方（主动方） */
  taker: Order;
  /** 挂单方（被动方） */
  maker: Order;
  /** 成交量 */
  matchVolume: Fixed;
  /** 成交价（maker 的价格） */
  price: Fixed;
  /** 成交额 = price × volume */
  notional: Fixed;
}

// ═══ 订单执行结果 ═══

export interface Outcome {
  /** 分配的全局序号 */
  marketSeq: number;
  /** 成交列表（按执行顺序） */
  fills: MatchResult[];
  /** 挂到簿上的量（null = 没挂单） */
  resting: Fixed | null;
  /** 被取消的量（null = 没取消） */
  cancelled: Fixed | null;
  /** 被拒绝的原因（null = 没拒绝） */
  rejected: string | null;
}

// ═══ 排序键 ═══

interface BidKey {
  price: Fixed;
  sequence: number;
}

interface AskKey {
  price: Fixed;
  sequence: number;
}

/** 买盘排序：价格降序（高→低），同价按序号升序（先→后） */
function compareBid(a: BidKey, b: BidKey): number {
  if (a.price.gt(b.price)) return -1;
  if (a.price.lt(b.price)) return 1;
  return a.sequence - b.sequence;
}

/** 卖盘排序：价格升序（低→高），同价按序号升序 */
function compareAsk(a: AskKey, b: AskKey): number {
  if (a.price.lt(b.price)) return -1;
  if (a.price.gt(b.price)) return 1;
  return a.sequence - b.sequence;
}

export class OrderBook {
  private bids: Map<number, Order> = new Map();
  private asks: Map<number, Order> = new Map();
  private bidKeys: BidKey[] = [];
  private askKeys: AskKey[] = [];
  private stops: Map<number, Order> = new Map();
  private _sequence: number = 0;
  private _lastTradePrice: Fixed | null = null;

  // ─── 只读访问 ───
  get sequence(): number {
    return this._sequence;
  }
  get lastTradePrice(): Fixed | null {
    return this._lastTradePrice;
  }
  get bidCount(): number {
    return this.bids.size;
  }
  get askCount(): number {
    return this.asks.size;
  }
  get stopCount(): number {
    return this.stops.size;
  }

  // 查询
  bestBid(): Order | null {
    if (this.bidKeys.length === 0) return null;
    return this.bids.get(this.bidKeys[0].sequence) ?? null;
  }

  /** 最优卖价（最低的 ask） */
  bestAsk(): Order | null {
    if (this.askKeys.length === 0) return null;
    return this.asks.get(this.askKeys[0].sequence) ?? null;
  }

  /** 获取买盘前 N 档（聚合） */
  depthBids(
    levels: number,
  ): Array<{ price: Fixed; volume: Fixed; orders: number }> {
    return this.aggregateDepth(this.bidKeys, this.bids, levels);
  }

  /** 获取卖盘前 N 档（聚合） */
  depthAsks(
    levels: number,
  ): Array<{ price: Fixed; volume: Fixed; orders: number }> {
    return this.aggregateDepth(this.askKeys, this.asks, levels);
  }

  private aggregateDepth(
    keys: Array<{ price: Fixed; sequence: number }>,
    map: Map<number, Order>,
    levels: number,
  ): Array<{ price: Fixed; volume: Fixed; orders: number }> {
    const result: Array<{ price: Fixed; volume: Fixed; orders: number }> = [];
    let currentPrice: Fixed | null = null;
    let currentVolume = Fixed.ZERO;
    let currentOrders = 0;

    for (const key of keys) {
      const order = map.get(key.sequence)!;
      if (currentPrice === null || !key.price.eq(currentPrice)) {
        if (currentPrice !== null) {
          result.push({
            price: currentPrice,
            volume: currentVolume,
            orders: currentOrders,
          });
          if (result.length >= levels) return result;
        }
        currentPrice = key.price;
        currentVolume = order.volume;
        currentOrders = 1;
      } else {
        currentVolume = currentVolume.add(order.volume);
        currentOrders++;
      }
    }
    if (currentPrice !== null && result.length < levels) {
      result.push({
        price: currentPrice,
        volume: currentVolume,
        orders: currentOrders,
      });
    }
    return result;
  }

  // ═══════════════════════════════════
  // 内部：插入/删除
  // ═══════════════════════════════════

  private nextSeq(): number {
    return this._sequence++;
  }

  private insertBid(order: Order): void {
    this.bids.set(order.sequence, { ...order });
    const key: BidKey = { price: order.price, sequence: order.sequence };
    this.insertSorted(this.bidKeys, key, compareBid);
  }

  private insertAsk(order: Order): void {
    this.asks.set(order.sequence, { ...order });
    const key: AskKey = { price: order.price, sequence: order.sequence };
    this.insertSorted(this.askKeys, key, compareAsk);
  }

  private removeBid(sequence: number): Order | undefined {
    const order = this.bids.get(sequence);
    if (order) {
      this.bids.delete(sequence);
      this.bidKeys = this.bidKeys.filter((k) => k.sequence !== sequence);
    }
    return order;
  }

  private removeAsk(sequence: number): Order | undefined {
    const order = this.asks.get(sequence);
    if (order) {
      this.asks.delete(sequence);
      this.askKeys = this.askKeys.filter((k) => k.sequence !== sequence);
    }
    return order;
  }

  /** 二分插入保持有序 */
  private insertSorted<T>(
    arr: T[],
    item: T,
    cmp: (a: T, b: T) => number,
  ): void {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cmp(arr[mid], item) <= 0) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    arr.splice(lo, 0, item);
  }

  // ═══════════════════════════════════
  // ★ 核心入口：执行订单
  // ═══════════════════════════════════
  executeOrder(order: Order): Outcome {
    order.sequence = this.nextSeq();

    const outcome: Outcome = {
      marketSeq: order.sequence,
      fills: [],
      resting: null,
      cancelled: null,
      rejected: null,
    };

    if (order.volume.isNegative() || order.volume.isZero()) {
      throw new Error("invalid_order");
    }

    if (
      order.live === "Limit" &&
      (order.price.isNegative() || order.price.isZero())
    ) {
      outcome.rejected = "invalid_order";
      return outcome;
    }

    // Step 3: 止损单 → 停在簿外等待触发
    if (isStop(order)) {
      // 检查是否已经被最新成交价触发
      if (
        this._lastTradePrice !== null &&
        this.stopIsElected(order, this._lastTradePrice)
      ) {
        outcome.rejected = "stop_would_trigger";
        return outcome;
      }
      this.stops.set(order.sequence, { ...order });
      return outcome;
    }

    // Step 4: Post-only → 只挂单不成交
    if (order.postOnly) {
      if (this.wouldCross(order)) {
        outcome.rejected = "post_only_would_cross";
        return outcome;
      }
      this.restOrder(order, outcome);
      return outcome;
    }

    // Step 5: FOK → 预检：能不能全部成交
    if (order.tif.type === "FOK") {
      const available = this.fillableVolume(order);
      if (available.lt(order.volume)) {
        outcome.rejected = "fok_unfillable";
        return outcome;
      }
    }

    // Step 6: 撮合！
    this.sweep(order, outcome);

    return outcome;
  }

  // ═══════════════════════════════════
  // ★ 核心中的核心：sweep（逐层吃单）
  // ═══════════════════════════════════

  private sweep(taker: Order, outcome: Outcome): void { 
    let remaining = taker.volume;

    while(remaining.isPositive()){
        const makerOrder = taker.side === 'Buy' ? this.bestAsk() : this.bestBid();
        // 对手盘空了
        if(!makerOrder)
            break;

    }
  }
}
