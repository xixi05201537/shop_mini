const test = require('node:test');
const assert = require('node:assert');
const fmt = require('../miniprogram/utils/format');

test('money 保留两位小数并加千分位', () => {
  assert.strictEqual(fmt.money(1111.94), '$1,111.94');
  assert.strictEqual(fmt.money(430), '$430.00');
  assert.strictEqual(fmt.money(0), '$0.00');
  assert.strictEqual(fmt.money(1234567.891), '$1,234,567.89');
});

test('money 对脏数据兜底为 0 而不是 NaN', () => {
  assert.strictEqual(fmt.money(null), '$0.00');
  assert.strictEqual(fmt.money(undefined), '$0.00');
  assert.strictEqual(fmt.money('abc'), '$0.00');
  assert.strictEqual(fmt.money('12.5'), '$12.50');
  assert.strictEqual(fmt.money(NaN), '$0.00');
});

test('thousands 只加分隔符', () => {
  assert.strictEqual(fmt.thousands(1349), '1,349');
  assert.strictEqual(fmt.thousands(74), '74');
  assert.strictEqual(fmt.thousands(0), '0');
});

test('percent 保留一位小数', () => {
  assert.strictEqual(fmt.percent(25.3), '25.3%');
  assert.strictEqual(fmt.percent(25.349), '25.3%');
  assert.strictEqual(fmt.percent(0), '0.0%');
  assert.strictEqual(fmt.percent('x'), '0.0%');
});

test('parseTime 兼容 Go 的两种时间格式', () => {
  // 带 Z 的 RFC3339
  assert.ok(fmt.parseTime('2026-08-29T13:08:51Z'));
  // 空格分隔（SQLite 直出），iOS 需要能解析
  assert.ok(fmt.parseTime('2026-08-29 13:08:51'));
  // 带时区偏移
  assert.ok(fmt.parseTime('2026-08-29T21:08:51+08:00'));
  // 脏值
  assert.strictEqual(fmt.parseTime(''), null);
  assert.strictEqual(fmt.parseTime(null), null);
  assert.strictEqual(fmt.parseTime('not-a-date'), null);
});

test('formatTime 按本地时区渲染', () => {
  const d = new Date(2026, 7, 29, 21, 8, 51);
  assert.strictEqual(fmt.formatTime(d, 'MM-DD HH:mm'), '08-29 21:08');
  assert.strictEqual(fmt.formatTime(d, 'YYYY-MM-DD HH:mm:ss'), '2026-08-29 21:08:51');
  assert.strictEqual(fmt.formatTime(null), '-');
});

test('relativeTime 分档正确', () => {
  const now = new Date(2026, 11, 6, 12, 0, 0);
  assert.strictEqual(fmt.relativeTime(new Date(2026, 11, 6, 11, 59, 30), now), '刚刚');
  assert.strictEqual(fmt.relativeTime(new Date(2026, 11, 6, 11, 30, 0), now), '30 分钟前');
  assert.strictEqual(fmt.relativeTime(new Date(2026, 11, 6, 8, 0, 0), now), '4 小时前');
  assert.strictEqual(fmt.relativeTime(new Date(2026, 11, 4, 12, 0, 0), now), '2 天前');
  assert.strictEqual(fmt.relativeTime(new Date(2026, 0, 1, 0, 0, 0), now), '2026-01-01');
});

test('daysSince 对边界与未来时间安全', () => {
  const now = new Date(2026, 11, 6, 12, 0, 0);
  assert.strictEqual(fmt.daysSince(new Date(2026, 11, 6, 0, 0, 0), now), 0);
  assert.strictEqual(fmt.daysSince(new Date(2026, 11, 4, 0, 0, 0), now), 2);
  // 未来时间不应得到负数
  assert.strictEqual(fmt.daysSince(new Date(2026, 11, 8, 0, 0, 0), now), 0);
  assert.strictEqual(fmt.daysSince(null, now), null);
});

test('statusText / statusBadgeClass 覆盖后端全部状态', () => {
  const pairs = {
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
  };
  Object.keys(pairs).forEach((key) => {
    assert.strictEqual(fmt.statusText(key), pairs[key], key);
    assert.ok(fmt.statusBadgeClass(key).startsWith('badge-'), key);
  });
  // 未知状态原样返回，不显示 undefined
  assert.strictEqual(fmt.statusText('weird'), 'weird');
  assert.strictEqual(fmt.statusText(null), '-');
});

test('truncate 不会把短字符串截断', () => {
  assert.strictEqual(fmt.truncate('短', 24), '短');
  const long = 'Original Anime Girl Mini Art Cards Kawaii Deco';
  const out = fmt.truncate(long, 20);
  assert.strictEqual(out.length, 20);
  assert.ok(out.endsWith('…'));
});

test('ratioWidth 对 0 总量不产生 Infinity', () => {
  assert.strictEqual(fmt.ratioWidth(1, 0), 0);
  assert.strictEqual(fmt.ratioWidth(1, 0), 0);
  assert.strictEqual(fmt.ratioWidth(21, 83), 25.3);
});
