/**
 * 订单列表的数据装配（纯函数，可单测）。
 */

const fmt = require('./format');

/** 后端 /api/admin/orders 固定每页 20 条 */
const PER_PAGE = 20;

/** 把一条 Order 转成列表行视图模型 */
function toRow(o) {
  const refunded = Number(o.refunded_amount) || 0;
  const buyerEmail = o.form_email || o.payer_email || '';
  const buyerName = o.form_nickname || o.payer_name || '未填写昵称';
  return {
    id: o.id,
    no: o.order_no,
    status: o.status,
    statusText: fmt.statusText(o.status),
    badgeClass: fmt.statusBadgeClass(o.status),
    amount: fmt.money(o.total_amount),
    refundedAmount: refunded > 0.005 ? fmt.money(refunded) : '',
    hasRefund: refunded > 0.005 && o.status === 'paid',
    buyerName,
    buyerEmail,
    buyerLine: buyerEmail ? buyerName + ' · ' + buyerEmail : buyerName,
    payerNote: o.payer_note || '',
    orderNote: o.order_note || '',
    product: fmt.truncate(o.product_name, 26),
    quantity: o.quantity || 1,
    time: fmt.shortTime(o.paid_at || o.created_at),
    archived: !!o.archived,
    // 列表左侧色条：一眼分清状态，比徽章更快扫
    tone: o.status === 'paid' ? 'paid' : o.status === 'pending' ? 'pending' : o.status === 'failed' ? 'failed' : 'refunded',
  };
}

/**
 * 合并分页结果，按 id 去重，保持后端顺序。
 * 首页下拉刷新 + 上拉加载会把两批数据拼起来，中间可能因为新订单产生重叠。
 */
function mergePages(existing, incoming) {
  const seen = {};
  const out = [];
  (existing || []).concat(incoming || []).forEach((item) => {
    const key = String(item.id);
    if (seen[key]) return;
    seen[key] = true;
    out.push(item);
  });
  return out;
}

/** 是否还有下一页 */
function hasMore(loadedCount, total) {
  if (typeof total !== 'number') return false;
  return loadedCount < total;
}

/** 页码文案 */
function pageText(loadedCount, total, perPage) {
  const size = perPage || PER_PAGE;
  const pages = Math.max(1, Math.ceil((total || 0) / size));
  const current = Math.min(pages, Math.max(1, Math.ceil((loadedCount || 0) / size)));
  return '第 ' + current + ' / ' + pages + ' 页';
}

const FILTERS = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待支付' },
  { key: 'paid', label: '已支付' },
  { key: 'refunded', label: '已退款' },
];

/** 从全量订单统计每个筛选的数量，用于 chip 上的数字 */
function countByStatus(orders) {
  const counts = { '': 0, pending: 0, paid: 0, failed: 0, refunded: 0 };
  (orders || []).forEach((o) => {
    counts[''] += 1;
    if (counts[o.status] !== undefined) counts[o.status] += 1;
  });
  return counts;
}

function buildFilters(counts) {
  return FILTERS.map((f) => ({
    key: f.key,
    label: f.label,
    count: counts && counts[f.key] !== undefined ? counts[f.key] : 0,
  }));
}

/**
 * 待支付订单批量归档的提示：只在确实有长期挂单时才出现，
 * 避免「有 60 笔待支付」这种噪音常驻列表底部。
 */
function buildArchiveHint(orderList, now) {
  const base = now instanceof Date ? now : new Date();
  const stale = (orderList || []).filter((o) => {
    if (o.status !== 'pending' || o.archived) return false;
    const days = fmt.daysSince(o.created_at, base);
    return days !== null && days >= 30;
  });
  if (stale.length < 2) return null;
  return {
    count: stale.length,
    text: stale.length + ' 笔待支付超过 30 天，可批量归档',
  };
}

module.exports = {
  PER_PAGE,
  FILTERS,
  toRow,
  mergePages,
  hasMore,
  pageText,
  countByStatus,
  buildFilters,
  buildArchiveHint,
};
