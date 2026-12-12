/**
 * 订单详情的派生数据（纯函数，可单测）。
 * 退款金额的边界处理全部集中在这里，页面只负责渲染。
 */

const fmt = require('./format');

/** 后端用 0.005 作为「有没有退款」的判定阈值，与后台订单详情页一致 */
const EPS = 0.005;

function refundable(order) {
  const total = Number(order && order.total_amount) || 0;
  const refunded = Number(order && order.refunded_amount) || 0;
  return Math.max(0, Math.round((total - refunded) * 100) / 100);
}

function canRefund(order) {
  if (!order) return false;
  return (
    order.status === 'paid' &&
    !!order.paypal_capture_id &&
    refundable(order) > EPS
  );
}

/**
 * 退款校验。返回 null 表示通过，否则返回给用户看的中文原因。
 * @param {number|string} rawAmount 用户输入的金额，空字符串表示全额
 */
function validateRefund(rawAmount, order) {
  const available = refundable(order);
  if (available <= EPS) return '这笔订单已经全额退款了';

  const raw = String(rawAmount === undefined || rawAmount === null ? '' : rawAmount).trim();
  if (raw === '') return null;

  const amount = Number(raw);
  if (!isFinite(amount) || amount <= 0) return '请输入有效的退款金额';
  if (amount > available + EPS) return '退款金额不能超过可退余额 ' + fmt.money(available);
  return null;
}

/** 把输入金额规整成实际提交值：空 = 全额（后端用 0 表示） */
function normalizeRefundAmount(rawAmount, order) {
  const raw = String(rawAmount === undefined || rawAmount === null ? '' : rawAmount).trim();
  if (raw === '') return 0;
  const amount = Number(raw);
  if (!isFinite(amount) || amount <= 0) return 0;
  const available = refundable(order);
  // 与可退余额只差 1 分钱时按全额处理，避免「退 399.99 剩 0.01 退不掉」。
  // 必须按分比较：用 EPS(0.005) 做阈值恰好漏掉 0.01 这一档。
  const amountCents = Math.round(amount * 100);
  const availableCents = Math.round(available * 100);
  if (amountCents >= availableCents - 1) return available;
  return amountCents / 100;
}

/** 是否构成部分退款（用于文案区分） */
function isPartialRefund(rawAmount, order) {
  const amount = normalizeRefundAmount(rawAmount, order);
  return amount > EPS && amount < refundable(order) - EPS;
}

/** 顶部摘要 */
function buildSummary(order) {
  const refunded = Number(order.refunded_amount) || 0;
  return {
    amount: fmt.money(order.total_amount),
    currency: order.currency || 'USD',
    productLine: (order.product_name || '商品') + ' × ' + (order.quantity || 1),
    refunded: fmt.money(refunded),
    refundable: fmt.money(refundable(order)),
    paidTime: order.paid_at ? fmt.formatTime(order.paid_at, 'HH:mm:ss') : '-',
    statusText: fmt.statusText(order.status),
    hasRefund: refunded > EPS,
  };
}

/**
 * 时间线：把订单的真实字段串成一条可读的流转记录。
 * 不编造事件——没有的字段就不出现。
 */
function buildTimeline(order) {
  const events = [];

  if (order.created_at) {
    events.push({ key: 'created', title: '订单创建', time: fmt.fullTime(order.created_at), done: true });
  }
  if (order.paid_at) {
    const seconds = secondsBetween(order.created_at, order.paid_at);
    events.push({
      key: 'paid',
      title: 'PayPal 扣款成功',
      time: fmt.fullTime(order.paid_at) + (seconds !== null && seconds >= 0 ? ' · ' + seconds + ' 秒' : ''),
      done: true,
    });
  } else if (order.status === 'pending') {
    events.push({ key: 'unpaid', title: '等待付款', time: '客户还没完成支付', done: false });
  } else if (order.status === 'failed') {
    events.push({ key: 'failed', title: '支付失败', time: 'PayPal 未完成扣款', done: false });
  }

  if (order.status === 'paid' || order.status === 'refunded') {
    events.push({
      key: 'mail-buyer',
      title: '买家感谢邮件',
      time: order.mail_buyer_status === 'sent'
        ? '已送达 ' + (order.form_email || order.payer_email || '')
        : order.mail_buyer_status === 'failed'
          ? '发送失败：' + (order.mail_last_error || 'SMTP 错误')
          : '未发送',
      done: order.mail_buyer_status === 'sent',
      warn: order.mail_buyer_status === 'failed',
    });
    events.push({
      key: 'mail-admin',
      title: '管理员通知',
      time: order.mail_admin_status === 'sent'
        ? '已送达管理员邮箱'
        : order.mail_admin_status === 'failed' ? '发送失败' : '未发送',
      done: order.mail_admin_status === 'sent',
      warn: order.mail_admin_status === 'failed',
    });
  }

  const refunded = Number(order.refunded_amount) || 0;
  if (refunded > EPS) {
    events.push({
      key: 'refund',
      title: '已退款 ' + fmt.money(refunded),
      time: '剩余可退 ' + fmt.money(refundable(order)),
      done: true,
    });
  } else if (order.status === 'paid') {
    events.push({
      key: 'no-refund',
      title: '未发起退款',
      time: '可退 ' + fmt.money(refundable(order)),
      done: false,
    });
  }

  return events;
}

function secondsBetween(start, end) {
  const a = fmt.parseTime(start);
  const b = fmt.parseTime(end);
  if (!a || !b) return null;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 1000));
}

/** 设备与风险信息：全部为空时整块隐藏，不占屏幕 */
function buildRisk(order) {
  const rows = [];
  if (order.client_ip) rows.push({ label: 'IP 地址', value: order.client_ip, mono: true });
  if (order.country) rows.push({ label: '地区', value: order.country + (order.city ? ' · ' + order.city : '') });
  if (order.device_type) rows.push({ label: '设备', value: order.device_type });
  if (order.browser_name) {
    rows.push({ label: '浏览器', value: order.browser_name + (order.browser_version ? ' ' + order.browser_version : '') });
  }
  if (order.os_name) {
    rows.push({ label: '系统', value: order.os_name + (order.os_version ? ' ' + order.os_version : '') });
  }
  return rows;
}

/** 判断这一步是「可以退」还是「不能退」，给按钮态用 */
function refundBlockReason(order) {
  if (!order) return '订单未加载';
  if (order.status === 'refunded') return '已全额退款';
  if (order.status !== 'paid') return '只有已支付订单能退款';
  if (!order.paypal_capture_id) return '缺少 PayPal 捕获 ID，需到 PayPal 后台退款';
  if (refundable(order) <= EPS) return '已无可退余额';
  return '';
}

module.exports = {
  EPS,
  refundable,
  canRefund,
  validateRefund,
  normalizeRefundAmount,
  isPartialRefund,
  buildSummary,
  buildTimeline,
  buildRisk,
  refundBlockReason,
  secondsBetween,
};
