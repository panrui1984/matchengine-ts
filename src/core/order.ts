import { Fixed } from "./fixed";

export type OrderSide = "Buy" | "Sell";
export type OrderType = "Limit" | "Market";

/**
 * 有效期策略（Time In Force）
 *
 * GTC: 挂到取消为止（默认）
 * IOC: 立即成交或取消（不挂单）
 * FOK: 全部成交或全部取消
 * GTD: 指定到期时间（毫秒时间戳）
 * Day: 当日有效
 */
export type TimeInForce =
  | { type: "GTC" }
  | { type: "IOC" }
  | { type: "FOK" }
  | { type: "GTD"; expiry: number }
  | { type: "Day" };

/**
 * 拒绝原因
 */
export type RejectReason =
  | "fok_unfillable"
  | "post_only_would_cross"
  | "stop_would_trigger"
  | "gtd_already_expired"
  | "order_not_found"
  | "unsupported_order"
  | "amend_would_cross"
  | "self_trade_prevented"
  | "invalid_order";

// ═══ 订单结构 ═══

/**
 * Order — 一笔订单的全部信息
 *
 * 设计原则：
 * - 所有订单类型（限价/市价/止损/冰山）共用同一个结构
 * - 通过字段组合表达不同类型
 * - 所有价格/数量使用 Fixed 定点数
 */
export interface Order {
  // ─── 身份层 ───
  /** 客户端给的订单 ID（不影响撮合优先级） */
  id: number;
  /** 全局序号（决定优先级！由 OrderBook 分配） */
  sequence: number;
  /** 交易对 ID */
  symbolId: number;

  // ─── 核心交易信息 ───
  /** 限价 or 市价 */
  live: OrderType;
  /** 买 or 卖 */
  side: OrderSide;
  /** 价格（市价单忽略，用 Fixed.ZERO） */
  price: Fixed;
  /** 可见数量 */
  volume: Fixed;

  // ─── 手续费 ───
  /** 挂单费率（如 0.001 = 10 基点） */
  makerFeeRate: Fixed;
  /** 吃单费率 */
  takerFeeRate: Fixed;
  /** 交易者 ID（用于自成交防护 STP，null 表示匿名） */
  ownerId: number | null;

  // ─── 有效期 ───
  /** 有效期策略 */
  tif: TimeInForce;
  /** Post-only: 只做 Maker，绝不主动吃单 */
  postOnly: boolean;

  // ─── 冰山单 ───
  /** 冰山每次显示的量（Fixed.ZERO = 不是冰山） */
  displayVolume: Fixed;
  /** 冰山隐藏储备 */
  hiddenVolume: Fixed;

  // ─── 止损 ───
  /** 止损触发价（Fixed.ZERO = 不是止损） */
  stopPrice: Fixed;

  // ─── 时间戳 ───
  /** Leader 收到请求的时间（毫秒），由引擎注入，客户端值会被覆盖 */
  timestamp: number;
}

// ═══ 辅助函数 ═══

/** 总挂单量 = 可见 + 隐藏 */
export function openVolume(order: Order): Fixed {
  return order.volume.add(order.hiddenVolume);
}

/** 是否是止损单 */
export function isStop(order: Order): boolean {
  return order.stopPrice.gt(Fixed.ZERO);
}

/** IOC 和 FOK 是"立即"类型：剩余不挂单 */
export function isImmediate(tif: TimeInForce): boolean {
  return tif.type === 'IOC' || tif.type === 'FOK';
}

/** 检查 GTD 是否已过期 */
export function isExpired(tif: TimeInForce, nowMs: number): boolean {
  if (tif.type === 'GTD') return nowMs >= tif.expiry;
  return false;
}

/**
 * 创建一个最简单的 GTC 限价单（方便测试）。
 */
export function makeLimitOrder(
  side: OrderSide,
  price: string,
  volume: string,
  id: number = 0,
): Order {
  return {
    id,
    sequence: 0,
    symbolId: 1,
    live: 'Limit',
    side,
    price: Fixed.parse(price),
    volume: Fixed.parse(volume),
    makerFeeRate: Fixed.ZERO,
    takerFeeRate: Fixed.ZERO,
    ownerId: null,
    tif: { type: 'GTC' },
    postOnly: false,
    displayVolume: Fixed.ZERO,
    hiddenVolume: Fixed.ZERO,
    stopPrice: Fixed.ZERO,
    timestamp: Date.now(),
  };
}

/**
 * 创建一个最简单的市价单（方便测试）。
 */
export function makeMarketOrder(
  side: OrderSide,
  volume: string,
  id: number = 0,
): Order {
  return {
    id,
    sequence: 0,
    symbolId: 1,
    live: 'Market',
    side,
    price: Fixed.ZERO,
    volume: Fixed.parse(volume),
    makerFeeRate: Fixed.ZERO,
    takerFeeRate: Fixed.ZERO,
    ownerId: null,
    tif: { type: 'GTC' },
    postOnly: false,
    displayVolume: Fixed.ZERO,
    hiddenVolume: Fixed.ZERO,
    stopPrice: Fixed.ZERO,
    timestamp: Date.now(),
  };
}