/**
 * 纯格式化工具。不依赖 wx.*，可以直接在 Node 里单测。
 */

const STATUS_TEXT = {
  paid: '已支付',
  pending: '待支付',
  failed: '失败',
  refunded: '已退款',
  draft: '草稿',
  published: '已发布',
  active: '进行中',
  paused: '已暂停',
  confirmed: '已确认',
  cancelled: '已取消',
  expired: '已过期',
  settled: '已兑现',
  drawn: '兑现中',
};

function statusText(status) {
  return STATUS_TEXT[status] || status || '-';
}

function statusBadgeClass(status) {
  const map = {
    paid: 'badge-paid',
    pending: 'badge-pending',
    failed: 'badge-failed',
    refunded: 'badge-refunded',
    draft: 'badge-draft',
    published: 'badge-published',
    active: 'badge-active',
    paused: 'badge-neutral',
    confirmed: 'badge-paid',
    cancelled: 'badge-neutral',
    expired: 'badge-neutral',
    settled: 'badge-paid',
    drawn: 'badge-pending',
  };
  return map[status] || 'badge-neutral';
}

/** 金额：后端全部以 number 返回，统一两位小数 + 千分位 */
function money(value, currency) {
  const n = typeof value === 'number' ? value : parseFloat(value);
  const safe = isFinite(n) ? n : 0;
  const parts = safe.toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (currency ? currency === 'USD' ? '$' : '' : '$') + parts.join('.');
}

/** 只要千分位，不带货币符号 */
function thousands(value) {
  const n = typeof value === 'number' ? value : parseFloat(value);
  const safe = isFinite(n) ? n : 0;
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function percent(value, digits) {
  const n = typeof value === 'number' ? value : parseFloat(value);
  const safe = isFinite(n) ? n : 0;
  return safe.toFixed(digits === undefined ? 1 : digits) + '%';
}

/**
 * 后端时间形如 "2026-08-29T13:08:51Z" 或 "2026-08-29 13:08:51"。
 * iOS 的 Date 不认空格分隔，统一换成 ISO 形式再解析。
 */
function parseTime(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  let s = String(value).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) s = s.replace(' ', 'T');
  if (!/[Zz]|[+-]\d{2}:?\d{2}$/.test(s) && /T\d{2}:\d{2}/.test(s)) s += 'Z';
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function pad(n) {
  return n < 10 ? '0' + n : String(n);
}

function formatTime(value, pattern) {
  const d = parseTime(value);
  if (!d) return '-';
  const p = pattern || 'MM-DD HH:mm';
  const Y = d.getFullYear();
  const M = pad(d.getMonth() + 1);
  const D = pad(d.getDate());
  const h = pad(d.getHours());
  const m = pad(d.getMinutes());
  const s = pad(d.getSeconds());
  return p
    .replace('YYYY', Y)
    .replace('MM', M)
    .replace('DD', D)
    .replace('HH', h)
    .replace('mm', m)
    .replace('ss', s);
}

/** "08-29 21:09" */
function shortTime(value) {
  return formatTime(value, 'MM-DD HH:mm');
}

/** "2026-08-29 21:08:51" */
function fullTime(value) {
  return formatTime(value, 'YYYY-MM-DD HH:mm:ss');
}

/** 相对时间：刚刚 / 3 分钟前 / 2 天前 / 具体日期 */
function relativeTime(value, now) {
  const d = parseTime(value);
  if (!d) return '-';
  const base = now ? (now instanceof Date ? now : parseTime(now)) : new Date();
  const diff = base.getTime() - d.getTime();
  if (diff < 0) return shortTime(value);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return min + ' 分钟前';
  const hour = Math.floor(min / 60);
  if (hour < 24) return hour + ' 小时前';
  const day = Math.floor(hour / 24);
  if (day < 30) return day + ' 天前';
  return formatTime(value, 'YYYY-MM-DD');
}

/** 距今多少天（用于「最久等了 47 天」） */
function daysSince(value, now) {
  const d = parseTime(value);
  if (!d) return null;
  const base = now ? (now instanceof Date ? now : parseTime(now)) : new Date();
  return Math.max(0, Math.floor((base.getTime() - d.getTime()) / 86400000));
}

/** 商品名过长时截断，保留可读前缀 */
function truncate(text, max) {
  const s = String(text || '');
  const limit = max || 24;
  return s.length > limit ? s.slice(0, limit - 1) + '…' : s;
}

/**
 * 折扣展示：把 0~1 的比例渲染成百分比文案，用于分段条图例。
 */
function ratioWidth(part, total) {
  if (!total || total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

module.exports = {
  STATUS_TEXT,
  statusText,
  statusBadgeClass,
  money,
  thousands,
  percent,
  parseTime,
  formatTime,
  shortTime,
  fullTime,
  relativeTime,
  daysSince,
  truncate,
  ratioWidth,
};
