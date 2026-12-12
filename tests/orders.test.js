const test = require('node:test');
const assert = require('node:assert');
const orders = require('../miniprogram/utils/orders');

function raw(overrides) {
  return Object.assign(
    {
      id: 1,
      order_no: '#0001',
      status: 'paid',
      total_amount: 1,
      refunded_amount: 0,
      product_name: 'Live Stream Depoist',
      quantity: 1,
      form_email: '',
      payer_email: '',
      form_nickname: '',
      payer_name: '',
      created_at: '2026-08-29 13:08:51',
      paid_at: '2026-08-29 13:09:09',
    },
    overrides
  );
}

test('toRow 优先用表单信息，缺失时回退到 PayPal 付款人', () => {
  const row = orders.toRow(
    raw({ form_nickname: '小美', form_email: 'mei@x.com', payer_name: 'Pay Pal' })
  );
  assert.strictEqual(row.buyerName, '小美');
  assert.strictEqual(row.buyerLine, '小美 · mei@x.com');

  const fallback = orders.toRow(raw({ payer_name: 'Kirsten Andrade', payer_email: 'k@x.com' }));
  assert.strictEqual(fallback.buyerName, 'Kirsten Andrade');
  assert.strictEqual(fallback.buyerLine, 'Kirsten Andrade · k@x.com');
});

test('toRow 完全没有买家信息时给出可读占位，而不是 undefined', () => {
  const row = orders.toRow(raw({}));
  assert.strictEqual(row.buyerName, '未填写昵称');
  assert.strictEqual(row.buyerLine, '未填写昵称');
});

test('toRow 只在已支付且确实有退款时标记退款金额', () => {
  const partial = orders.toRow(raw({ status: 'paid', refunded_amount: 24.94 }));
  assert.strictEqual(partial.hasRefund, true);
  assert.strictEqual(partial.refundedAmount, '$24.94');

  const full = orders.toRow(raw({ status: 'refunded', refunded_amount: 50 }));
  assert.strictEqual(full.hasRefund, false, '已退款订单不再叠「部分退款」标记');

  const none = orders.toRow(raw({ refunded_amount: 0 }));
  assert.strictEqual(none.refundedAmount, '');

  // 浮点噪声不应触发退款标记
  const noise = orders.toRow(raw({ refunded_amount: 0.001 }));
  assert.strictEqual(noise.hasRefund, false);
});

test('toRow 用支付时间而不是创建时间展示，并按本地时区换算', () => {
  // 后端把时间以 UTC 存库（不带时区后缀），必须按 UTC 解析后再转本地。
  // 这里用带 Z 的写法把语义固定下来，避免断言随运行机器的时区漂移。
  const row = orders.toRow(
    raw({ created_at: '2026-08-29T13:08:51Z', paid_at: '2026-08-29T21:09:09Z' })
  );
  assert.strictEqual(row.time, fmtShort(row, '2026-08-29T21:09:09Z'));

  const pending = orders.toRow(
    raw({ status: 'pending', paid_at: null, created_at: '2026-11-01T01:30:13Z' })
  );
  assert.strictEqual(pending.time, fmtShort(pending, '2026-11-01T01:30:13Z'));
});

/** 用同一套格式化逻辑算出期望值，确保断言只校验「取值来源」而不是时区 */
function fmtShort(row, iso) {
  const d = new Date(iso);
  const p = (n) => (n < 10 ? '0' + n : String(n));
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

test('toRow 给每种状态分配独立的色条 tone', () => {
  const tones = ['paid', 'pending', 'failed', 'refunded'].map(
    (status) => orders.toRow(raw({ status })).tone
  );
  assert.deepStrictEqual(tones, ['paid', 'pending', 'failed', 'refunded']);
});

test('mergePages 按 id 去重，保留首次出现的顺序', () => {
  const merged = orders.mergePages(
    [{ id: 3 }, { id: 2 }, { id: 1 }],
    [{ id: 2 }, { id: 1 }, { id: 0 }]
  );
  assert.deepStrictEqual(merged.map((x) => x.id), [3, 2, 1, 0]);
});

test('mergePages 处理空输入', () => {
  assert.deepStrictEqual(orders.mergePages([], []), []);
  assert.deepStrictEqual(orders.mergePages(null, null), []);
  assert.deepStrictEqual(orders.mergePages(undefined, [{ id: 1 }]).length, 1);
});

test('hasMore 依赖后端 total', () => {
  assert.strictEqual(orders.hasMore(20, 83), true);
  assert.strictEqual(orders.hasMore(83, 83), false);
  assert.strictEqual(orders.hasMore(20, undefined), false, '拿不到 total 时停止翻页，避免无限请求');
});

test('pageText 按 20 条一页换算百个页码', () => {
  assert.strictEqual(orders.pageText(20, 83), '第 1 / 5 页');
  assert.strictEqual(orders.pageText(40, 83), '第 2 / 5 页');
  assert.strictEqual(orders.pageText(0, 0), '第 1 / 1 页');
});

test('countByStatus 与 buildFilters 对齐', () => {
  const counts = orders.countByStatus([
    raw({ status: 'paid' }),
    raw({ status: 'paid' }),
    raw({ status: 'pending' }),
    raw({ status: 'refunded' }),
  ]);
  assert.strictEqual(counts[''], 4);
  assert.strictEqual(counts.paid, 2);

  const filters = orders.buildFilters(counts);
  assert.deepStrictEqual(filters.map((f) => f.key), ['', 'pending', 'paid', 'refunded']);
  assert.strictEqual(filters[0].count, 4);
  assert.strictEqual(filters[2].count, 2);
});

test('buildFilters 在没有统计时全部为 0，不显示 undefined', () => {
  const filters = orders.buildFilters(null);
  filters.forEach((f) => assert.strictEqual(f.count, 0));
});

test('buildArchiveHint 只在有 2 笔以上陈旧待支付订单时出现', () => {
  const now = new Date(2026, 11, 6);
  const stale = (id) => raw({ id, status: 'pending', created_at: '2026-07-30 10:00:00' });

  assert.strictEqual(orders.buildArchiveHint([stale(1)], now), null, '只有 1 笔时不打扰');
  assert.strictEqual(orders.buildArchiveHint([], now), null);

  const hint = orders.buildArchiveHint([stale(1), stale(2)], now);
  assert.strictEqual(hint.count, 2);
  assert.match(hint.text, /2 笔待支付超过 30 天/);
});

test('buildArchiveHint 忽略已归档和已支付订单', () => {
  const now = new Date(2026, 11, 6);
  const hint = orders.buildArchiveHint(
    [
      raw({ id: 1, status: 'pending', created_at: '2026-07-30 10:00:00', archived: true }),
      raw({ id: 2, status: 'paid', created_at: '2026-07-30 10:00:00' }),
      raw({ id: 3, status: 'pending', created_at: '2026-12-05 10:00:00' }),
    ],
    now
  );
  assert.strictEqual(hint, null);
});
