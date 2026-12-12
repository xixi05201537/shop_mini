/**
 * 工作台数据装配（纯函数，可在 Node 中直接测试）。
 *
 * 口径说明（重要）：
 * - /api/admin/stats 的 total_revenue / paid_orders 只统计「窗口内」的已支付订单，
 *   不能直接当作"累计销售额"展示。
 * - 工作台需要全量累计销售额，因此由调用方额外传入全量订单列表，
 *   用 summarizeOrders 计算；两者不混用。
 */

const { money, thousands, percent, daysSince, shortTime } = require('./format');

const PAID = 'paid';
const PENDING = 'pending';
const REFUNDED = 'refunded';
const FAILED = 'failed';

/**
 * 从全量订单计算累计口径。
 * @param {Array} orders 后端 Order 数组（含归档订单）
 */
function summarizeOrders(orders) {
  const list = orders || [];
  let revenue = 0;      // 已支付订单的商品金额合计
  let refunded = 0;     // 累计退款
  let paidCount = 0;
  let pendingCount = 0;
  let pendingAmount = 0;
  let refundedCount = 0;
  let oldestPending = null;

  list.forEach((o) => {
    const amount = Number(o.total_amount) || 0;
    if (o.status === PAID) {
      paidCount += 1;
      revenue += amount;
      refunded += Number(o.refunded_amount) || 0;
    } else if (o.status === PENDING) {
      pendingCount += 1;
      pendingAmount += amount;
      if (!oldestPending || String(o.created_at) < String(oldestPending.created_at)) {
        oldestPending = o;
      }
    } else if (o.status === REFUNDED) {
      refundedCount += 1;
    }
  });

  const total = list.length;
  // 净收入 = 已收 - 已退，避免把退掉的钱算成营业额
  const netRevenue = Math.max(0, revenue - refunded);

  return {
    total,
    revenue: netRevenue,
    grossRevenue: revenue,
    refunded,
    paidCount,
    pendingCount,
    pendingAmount,
    refundedCount,
    oldestPending,
    paidRatio: total ? (paidCount / total) * 100 : 0,
    pendingRatio: total ? (pendingCount / total) * 100 : 0,
    refundedRatio: total ? (refundedCount / total) * 100 : 0,
    avgOrderValue: paidCount ? revenue / paidCount : 0,
    // 支付转化率 = 已支付 / 全部订单，与后台统计页口径一致
    conversionRate: total ? (paidCount / total) * 100 : 0,
  };
}

/**
 * 把订单状态汇总成可渲染的分段条。
 * 宽度用百分比，最小 1.5% 保证极少量的退款色块也能被看见。
 */
function buildStatusSegments(summary) {
  const segments = [
    { key: 'paid', label: '已支付', count: summary.paidCount, width: summary.paidRatio, tone: 'a' },
    { key: 'pending', label: '待支付', count: summary.pendingCount, width: summary.pendingRatio, tone: 'b' },
    { key: 'refunded', label: '已退款', count: summary.refundedCount, width: summary.refundedRatio, tone: 'c' },
  ].filter((s) => s.count > 0);

  return segments.map((s) => ({
    key: s.key,
    label: s.label,
    count: s.count,
    width: Math.max(s.count > 0 ? 1.5 : 0, Math.round(s.width * 10) / 10),
    tone: s.tone,
  }));
}

/**
 * 待办队列。数字来自各列表接口，文案要说清「等谁 / 等了多久」。
 */
function buildQueues(input) {
  const queues = [];

  if (input.pendingSubmissions > 0) {
    const days = input.oldestSubmissionAt ? daysSince(input.oldestSubmissionAt) : null;
    queues.push({
      key: 'submissions',
      title: '选品提交待确认',
      detail: days === null
        ? '客户在等回复'
        : '最久等了 ' + days + ' 天 · ' + shortTime(input.oldestSubmissionAt),
      count: input.pendingSubmissions,
      unit: '单',
      tone: 'hot',
      url: '/pages/selection/index',
    });
  }

  if (input.pendingOrders > 0) {
    const days = input.oldestPendingAt ? daysSince(input.oldestPendingAt) : null;
    queues.push({
      key: 'pending-orders',
      title: '待支付订单',
      detail: money(input.pendingAmount) + (days !== null ? ' · 最早 ' + days + ' 天前' : ''),
      count: input.pendingOrders,
      unit: '笔',
      tone: 'warm',
      url: '/pages/orders/index?status=pending',
    });
  }

  if (input.unpaidSlips > 0) {
    queues.push({
      key: 'slips',
      title: '付款单等客户付款',
      detail: input.slipHint || '已发出，等客户完成支付',
      count: input.unpaidSlips,
      unit: '张',
      tone: 'calm',
      url: '/pages/payment-slips/index',
    });
  }

  return queues;
}

/** 头部一句话概览，语气克制，不堆形容词 */
function buildHeadline(summary, queueCount) {
  if (!summary.total) return '还没有订单，先把商品发出去吧。';
  if (queueCount === 0) return '全部处理完了，' + summary.paidCount + ' 笔已到账。';
  return summary.paidCount + ' 笔已结清，' + summary.pendingCount + ' 笔还挂着，' +
    queueCount + ' 项等着处理。';
}

/** 汇总成页面直接可用的视图模型 */
function buildDashboardView(input) {
  const summary = summarizeOrders(input.orders);
  const queues = buildQueues({
    pendingSubmissions: input.pendingSubmissions,
    oldestSubmissionAt: input.oldestSubmissionAt,
    pendingOrders: summary.pendingCount,
    pendingAmount: summary.pendingAmount,
    oldestPendingAt: summary.oldestPending && summary.oldestPending.created_at,
    unpaidSlips: input.unpaidSlips,
    slipHint: input.slipHint,
  });
  const queueTotal = queues.reduce((sum, q) => sum + q.count, 0);

  return {
    hero: {
      revenue: money(summary.revenue),
      refunded: money(summary.refunded),
      paidCount: summary.paidCount,
      avgOrderValue: money(summary.avgOrderValue),
      segments: buildStatusSegments(summary),
    },
    metrics: [
      { label: '支付转化', value: percent(summary.conversionRate), key: 'conversion' },
      { label: '待支付订单', value: thousands(summary.pendingCount), key: 'pending' },
      { label: '访客 UV · 近一年', value: thousands(input.uv || 0), key: 'uv' },
    ],
    queues,
    queueTotal,
    headline: buildHeadline(summary, queues.length),
    summary,
  };
}

module.exports = {
  summarizeOrders,
  buildStatusSegments,
  buildQueues,
  buildHeadline,
  buildDashboardView,
};
