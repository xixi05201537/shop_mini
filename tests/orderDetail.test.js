const test = require('node:test');
const assert = require('node:assert');
const detail = require('../miniprogram/utils/orderDetail');

function order(overrides) {
  return Object.assign(
    {
      id: 1,
      order_no: '#0059',
      status: 'paid',
      total_amount: 430,
      refunded_amount: 0,
      currency: 'USD',
      product_name: 'Live Stream Depoist',
      quantity: 1,
      paypal_capture_id: '8GB41072WT997592R',
      paypal_order_id: '27U27711985411006',
      created_at: '2026-08-29T13:08:51Z',
      paid_at: '2026-08-29T13:09:09Z',
      mail_buyer_status: 'sent',
      mail_admin_status: 'sent',
      form_email: 'k@x.com',
    },
    overrides
  );
}

test('refundable 是总额减已退，且不为负', () => {
  assert.strictEqual(detail.refundable(order()), 430);
  assert.strictEqual(detail.refundable(order({ refunded_amount: 24.94 })), 405.06);
  assert.strictEqual(detail.refundable(order({ refunded_amount: 500 })), 0);
});

test('refundable 消除浮点误差', () => {
  // 0.1 + 0.2 类浮点问题不应让可退余额变成 0.29999999
  const r = detail.refundable(order({ total_amount: 0.3, refunded_amount: 0.1 }));
  assert.strictEqual(r, 0.2);
});

test('canRefund 只在已支付、有 capture id、还有余额时为真', () => {
  assert.strictEqual(detail.canRefund(order()), true);
  assert.strictEqual(detail.canRefund(order({ status: 'pending' })), false);
  assert.strictEqual(detail.canRefund(order({ status: 'refunded' })), false);
  assert.strictEqual(detail.canRefund(order({ paypal_capture_id: '' })), false);
  assert.strictEqual(detail.canRefund(order({ refunded_amount: 430 })), false);
  assert.strictEqual(detail.canRefund(null), false);
});

test('validateRefund 允许空金额表示全额', () => {
  assert.strictEqual(detail.validateRefund('', order()), null);
  assert.strictEqual(detail.validateRefund(null, order()), null);
});

test('validateRefund 拦截非法与超额金额', () => {
  const o = order({ refunded_amount: 30 }); // 可退 400
  assert.strictEqual(detail.validateRefund('abc', o), '请输入有效的退款金额');
  assert.strictEqual(detail.validateRefund('0', o), '请输入有效的退款金额');
  assert.strictEqual(detail.validateRefund('-5', o), '请输入有效的退款金额');
  assert.match(detail.validateRefund('400.01', o), /不能超过可退余额 \$400\.00/);
  assert.strictEqual(detail.validateRefund('400', o), null);
  assert.strictEqual(detail.validateRefund('12.5', o), null);
});

test('validateRefund 对已全额退款的订单直接拒绝', () => {
  assert.strictEqual(
    detail.validateRefund('', order({ refunded_amount: 430 })),
    '这笔订单已经全额退款了'
  );
});

test('normalizeRefundAmount 空值走全额（后端用 0 表示）', () => {
  assert.strictEqual(detail.normalizeRefundAmount('', order()), 0);
  assert.strictEqual(detail.normalizeRefundAmount(null, order()), 0);
});

test('normalizeRefundAmount 把「接近余额」归并为全额', () => {
  const o = order({ refunded_amount: 30 }); // 可退 400
  assert.strictEqual(detail.normalizeRefundAmount('399.99', o), 400);
  assert.strictEqual(detail.normalizeRefundAmount('400', o), 400);
  assert.strictEqual(detail.normalizeRefundAmount('100', o), 100);
});

test('normalizeRefundAmount 四舍五入到两位小数', () => {
  assert.strictEqual(detail.normalizeRefundAmount('12.345', order()), 12.35);
});

test('isPartialRefund 区分全额与部分退款', () => {
  const o = order({ refunded_amount: 30 });
  assert.strictEqual(detail.isPartialRefund('100', o), true);
  assert.strictEqual(detail.isPartialRefund('400', o), false);
  assert.strictEqual(detail.isPartialRefund('', o), false);
});

test('buildSummary 汇总顶部金额信息', () => {
  const s = detail.buildSummary(order({ refunded_amount: 24.94 }));
  assert.strictEqual(s.amount, '$430.00');
  assert.strictEqual(s.refunded, '$24.94');
  assert.strictEqual(s.refundable, '$405.06');
  assert.strictEqual(s.productLine, 'Live Stream Depoist × 1');
  assert.strictEqual(s.hasRefund, true);
});

test('buildSummary 在金额为 0 时也显示 $0.00 而不是空', () => {
  const s = detail.buildSummary(order({ refunded_amount: 0 }));
  assert.strictEqual(s.refunded, '$0.00');
  assert.strictEqual(s.hasRefund, false);
});

test('buildTimeline 只输出真实存在的事件', () => {
  const events = detail.buildTimeline(order());
  const keys = events.map((e) => e.key);
  assert.ok(keys.includes('created'));
  assert.ok(keys.includes('paid'));
  assert.ok(keys.includes('mail-buyer'));
  assert.ok(keys.includes('no-refund'));
  assert.ok(!keys.includes('unpaid'), '已支付订单不应出现等待付款');
});

test('buildTimeline 计算支付耗时', () => {
  const events = detail.buildTimeline(order());
  const paid = events.find((e) => e.key === 'paid');
  assert.match(paid.time, /· 18 秒$/);
});

test('buildTimeline 对待支付订单给等待提示而不是假的扣款', () => {
  const events = detail.buildTimeline(
    order({ status: 'pending', paid_at: null, mail_buyer_status: 'none', mail_admin_status: 'none' })
  );
  const keys = events.map((e) => e.key);
  assert.ok(keys.includes('unpaid'));
  assert.ok(!keys.includes('paid'));
  assert.ok(!keys.includes('mail-buyer'), '未支付不应出现感谢邮件');
});

test('buildTimeline 标出邮件发送失败', () => {
  const events = detail.buildTimeline(
    order({ mail_buyer_status: 'failed', mail_last_error: 'SMTP timeout' })
  );
  const mail = events.find((e) => e.key === 'mail-buyer');
  assert.strictEqual(mail.done, false);
  assert.strictEqual(mail.warn, true);
  assert.match(mail.time, /SMTP timeout/);
});

test('buildTimeline 有退款时展示退款事件而非「未发起退款」', () => {
  const events = detail.buildTimeline(order({ refunded_amount: 24.94 }));
  const keys = events.map((e) => e.key);
  assert.ok(keys.includes('refund'));
  assert.ok(!keys.includes('no-refund'));
  assert.match(events.find((e) => e.key === 'refund').title, /\$24\.94/);
});

test('buildRisk 过滤空字段，全空时返回空数组', () => {
  assert.deepStrictEqual(detail.buildRisk(order()), []);
  const rows = detail.buildRisk(order({ client_ip: '1.2.3.4', browser_name: 'Safari', os_name: 'iOS' }));
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[0].value, '1.2.3.4');
});

test('refundBlockReason 给出可操作的原因', () => {
  assert.match(detail.refundBlockReason(order({ status: 'pending' })), /只有已支付/);
  assert.match(detail.refundBlockReason(order({ paypal_capture_id: '' })), /缺少 PayPal 捕获 ID/);
  assert.match(detail.refundBlockReason(order({ refunded_amount: 430 })), /已无/);
  assert.strictEqual(detail.refundBlockReason(order()), '');
});

test('secondsBetween 对缺失或倒序时间安全', () => {
  assert.strictEqual(detail.secondsBetween(null, '2026-08-29T13:09:09Z'), null);
  assert.strictEqual(
    detail.secondsBetween('2026-08-29T13:08:51Z', '2026-08-29T13:09:09Z'),
    18
  );
  assert.strictEqual(
    detail.secondsBetween('2026-08-29T13:09:09Z', '2026-08-29T13:08:51Z'),
    0,
    '倒序时间不应产生负数'
  );
});
