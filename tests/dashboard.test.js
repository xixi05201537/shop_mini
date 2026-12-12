const test = require('node:test');
const assert = require('node:assert');
const dash = require('../miniprogram/utils/dashboard');

/** 与 shop_go 真实返回结构一致的订单样本 */
function order(overrides) {
  return Object.assign(
    {
      id: 1,
      order_no: '#0001',
      status: 'paid',
      total_amount: 1,
      refunded_amount: 0,
      created_at: '2026-08-29 13:08:51',
    },
    overrides
  );
}

test('summarizeOrders 用净额：已收减去已退', () => {
  const summary = dash.summarizeOrders([
    order({ id: 1, status: 'paid', total_amount: 430, refunded_amount: 0 }),
    order({ id: 2, status: 'paid', total_amount: 100, refunded_amount: 24.94 }),
    order({ id: 3, status: 'pending', total_amount: 111 }),
    order({ id: 4, status: 'refunded', total_amount: 50 }),
  ]);

  assert.strictEqual(summary.total, 4);
  assert.strictEqual(summary.paidCount, 2);
  assert.strictEqual(summary.pendingCount, 1);
  assert.strictEqual(summary.refundedCount, 1);
  assert.strictEqual(summary.grossRevenue, 530);
  assert.strictEqual(summary.refunded, 24.94);
  assert.ok(Math.abs(summary.revenue - 505.06) < 0.001, 'revenue 应为 505.06');
  assert.strictEqual(summary.pendingAmount, 111);
});

test('summarizeOrders 不会把退款算成负数营收', () => {
  const summary = dash.summarizeOrders([
    order({ status: 'paid', total_amount: 10, refunded_amount: 10 }),
  ]);
  assert.strictEqual(summary.revenue, 0);
});

test('summarizeOrders 在空列表上不产生 NaN', () => {
  const summary = dash.summarizeOrders([]);
  assert.strictEqual(summary.total, 0);
  assert.strictEqual(summary.revenue, 0);
  assert.strictEqual(summary.avgOrderValue, 0);
  assert.strictEqual(summary.conversionRate, 0);
  assert.strictEqual(summary.oldestPending, null);
});

test('summarizeOrders 处理 null / undefined 输入', () => {
  assert.strictEqual(dash.summarizeOrders(null).total, 0);
  assert.strictEqual(dash.summarizeOrders(undefined).total, 0);
});

test('oldestPending 取创建时间最早的一条待支付订单', () => {
  const summary = dash.summarizeOrders([
    order({ status: 'pending', created_at: '2026-10-01 10:00:00' }),
    order({ status: 'pending', created_at: '2026-07-23 15:23:43' }),
    order({ status: 'paid', created_at: '2026-06-01 10:00:00' }),
  ]);
  assert.strictEqual(summary.oldestPending.created_at, '2026-07-23 15:23:43');
});

test('转化率口径与后台统计页一致：已支付 / 全部', () => {
  const orders = [
    order({ status: 'paid' }),
    order({ status: 'paid' }),
    order({ status: 'pending' }),
    order({ status: 'pending' }),
  ];
  assert.strictEqual(dash.summarizeOrders(orders).conversionRate, 50);
});

test('客单价只除以已支付订单数', () => {
  const summary = dash.summarizeOrders([
    order({ status: 'paid', total_amount: 100 }),
    order({ status: 'paid', total_amount: 200 }),
    order({ status: 'pending', total_amount: 999 }),
  ]);
  assert.strictEqual(summary.avgOrderValue, 150);
});

test('buildStatusSegments 过滤掉数量为 0 的状态', () => {
  const summary = dash.summarizeOrders([
    order({ status: 'paid' }),
    order({ status: 'pending' }),
  ]);
  const segments = dash.buildStatusSegments(summary);
  assert.strictEqual(segments.length, 2);
  assert.deepStrictEqual(segments.map((s) => s.key), ['paid', 'pending']);
});

test('buildStatusSegments 给极少量色块最小宽度，避免看不见', () => {
  const orders = [];
  for (let i = 0; i < 99; i += 1) orders.push(order({ status: 'paid' }));
  orders.push(order({ status: 'refunded' }));
  const segments = dash.buildStatusSegments(dash.summarizeOrders(orders));
  const refunded = segments.find((s) => s.key === 'refunded');
  assert.ok(refunded.width >= 1.5, '退款色块宽度应 >= 1.5%，实际 ' + refunded.width);
});

test('buildQueues 在没有待办时返回空数组', () => {
  const queues = dash.buildQueues({
    pendingSubmissions: 0,
    pendingOrders: 0,
    unpaidSlips: 0,
  });
  assert.strictEqual(queues.length, 0);
});

test('buildQueues 文案带上「等了多久」，避免只报数字', () => {
  const queues = dash.buildQueues({
    pendingSubmissions: 12,
    oldestSubmissionAt: '2026-10-20 13:10:00',
    pendingOrders: 60,
    pendingAmount: 626.32,
    oldestPendingAt: '2026-07-23 15:23:43',
    unpaidSlips: 1,
    slipHint: 'PS-20261031-4510',
  });
  assert.strictEqual(queues.length, 3);
  assert.match(queues[0].detail, /等了 \d+ 天/);
  assert.match(queues[1].detail, /\$626\.32/);
  assert.match(queues[2].detail, /PS-20261031-4510/);
});

test('buildHeadline 在无订单时给可执行提示，而不是 0', () => {
  const summary = dash.summarizeOrders([]);
  assert.match(dash.buildHeadline(summary, 0), /还没有订单/);
});

test('buildHeadline 在全部处理完时说明已到账笔数', () => {
  const summary = dash.summarizeOrders([order({ status: 'paid' })]);
  assert.match(dash.buildHeadline(summary, 0), /1 笔已到账/);
});

test('buildDashboardView 产出页面直接可用的视图模型', () => {
  const view = dash.buildDashboardView({
    orders: [
      order({ status: 'paid', total_amount: 430 }),
      order({ status: 'paid', total_amount: 177, refunded_amount: 24.94 }),
      order({ status: 'pending', total_amount: 111, created_at: '2026-10-01 09:30:00' }),
    ],
    pendingSubmissions: 12,
    oldestSubmissionAt: '2026-10-20 13:10:00',
    unpaidSlips: 1,
    slipHint: 'PS-20261031-4510',
    uv: 74,
  });

  assert.strictEqual(view.hero.revenue, '$582.06');
  assert.strictEqual(view.hero.refunded, '$24.94');
  assert.strictEqual(view.hero.paidCount, 2);
  assert.ok(Array.isArray(view.hero.segments));
  assert.strictEqual(view.metrics.length, 3);
  assert.strictEqual(view.metrics[2].value, '74');
  assert.strictEqual(view.queueTotal, 12 + 1 + 1);
  assert.match(view.headline, /2 笔已结清/);
});
