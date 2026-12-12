const test = require('node:test');
const assert = require('node:assert');
const bills = require('../miniprogram/utils/bills');

test('币种归一：只有 CNY/RMB/¥ 算人民币', () => {
  assert.strictEqual(bills.normalizeCurrency('CNY'), 'CNY');
  assert.strictEqual(bills.normalizeCurrency('cny'), 'CNY');
  assert.strictEqual(bills.normalizeCurrency('RMB'), 'CNY');
  assert.strictEqual(bills.normalizeCurrency('¥'), 'CNY');
  assert.strictEqual(bills.normalizeCurrency(' USD '), 'USD');
  assert.strictEqual(bills.normalizeCurrency('JPY'), 'USD');
  assert.strictEqual(bills.normalizeCurrency(''), 'USD');
  assert.strictEqual(bills.normalizeCurrency(null), 'USD');
});

test('toUSD / fromUSD 互为反算', () => {
  const rate = 7.2;
  assert.strictEqual(bills.toUSD(72, 'CNY', rate), 10);
  assert.strictEqual(bills.toUSD(10, 'USD', rate), 10);
  assert.strictEqual(bills.fromUSD(10, 'CNY', rate), 72);
  assert.strictEqual(bills.fromUSD(10, 'USD', rate), 10);
  // 汇率为 0 时不做除法，避免 Infinity
  assert.strictEqual(bills.toUSD(72, 'CNY', 0), 72);
});

test('money 两位小数、千分位、负号用 −', () => {
  assert.strictEqual(bills.money(1023, 'USD'), '$1,023.00');
  assert.strictEqual(bills.money(-12.5, 'USD'), '−$12.50');
  assert.strictEqual(bills.money(6680.97, 'CNY'), '¥6,680.97');
  assert.strictEqual(bills.money('abc', 'USD'), '$0.00');
  assert.strictEqual(bills.money(null, 'USD'), '$0.00');
});

test('show 按展示币种渲染，美元口径不变', () => {
  assert.strictEqual(bills.show(10, 'USD', 7), '$10.00');
  assert.strictEqual(bills.show(10, 'CNY', 7), '¥70.00');
  assert.strictEqual(bills.show(-10, 'CNY', 7), '−¥70.00');
});

test('orderNetUSD 只算已支付，且扣掉退款', () => {
  const rate = 7;
  assert.strictEqual(bills.orderNetUSD({ status: 'paid', total_amount: 100, refunded_amount: 20 }, rate), 80);
  // 退款超过实收按 0，不出现负收入
  assert.strictEqual(bills.orderNetUSD({ status: 'paid', total_amount: 50, refunded_amount: 80 }, rate), 0);
  // 未支付订单不计收入
  assert.strictEqual(bills.orderNetUSD({ status: 'pending', total_amount: 100 }, rate), 0);
  assert.strictEqual(bills.orderNetUSD({ status: 'failed', total_amount: 100 }, rate), 0);
  // 人民币订单折算
  assert.strictEqual(bills.orderNetUSD({ status: 'paid', total_amount: 700, currency: 'CNY' }, rate), 100);
  assert.strictEqual(bills.orderNetUSD(null, rate), 0);
});

test('cleanCosts 丢弃空行、补默认名、钳掉负数', () => {
  const out = bills.cleanCosts([
    { name: ' 运费 ', amount: '12.5', currency: 'cny' },
    { name: '', amount: 0 },                 // 空行丢弃
    { name: '', amount: 30 },                // 有金额无名称 → 未命名成本
    { name: '广告', amount: -5, currency: 'USD' },
  ]);
  assert.strictEqual(out.length, 3);
  assert.deepStrictEqual(out[0], { name: '运费', amount: 12.5, currency: 'CNY', note: '' });
  assert.strictEqual(out[1].name, '未命名成本');
  assert.strictEqual(out[2].amount, 0);
});

test('computeView 与后台结算口径一致', () => {
  const view = bills.computeView({
    rate: 7,
    displayCur: 'USD',
    orders: [
      { status: 'paid', total_amount: 100, refunded_amount: 0, currency: 'USD' },
      { status: 'paid', total_amount: 700, refunded_amount: 0, currency: 'CNY' },
      { status: 'pending', total_amount: 999, currency: 'USD' },
    ],
    costs: [
      { name: '运费', amount: 20, currency: 'USD' },
      { name: '包装', amount: 70, currency: 'CNY' },
    ],
    otherIncome: 30,
    otherIncomeCurrency: 'USD',
  });
  // 收入 = 100 + 100 + 30 = 230；成本 = 20 + 10 = 30；净利 200
  assert.strictEqual(view.raw.orderRevenueUSD, 200);
  assert.strictEqual(view.raw.otherIncomeUSD, 30);
  assert.strictEqual(view.raw.revenueUSD, 230);
  assert.strictEqual(view.raw.costUSD, 30);
  assert.strictEqual(view.raw.profitUSD, 200);
  assert.strictEqual(view.orderRevenue, '$200.00');
  assert.strictEqual(view.otherIncome, '$30.00');
  assert.strictEqual(view.cost, '$30.00');
  assert.strictEqual(view.profit, '$200.00');
  assert.strictEqual(view.profitTone, 'pos');
  assert.strictEqual(view.orderCount, 3);
  assert.strictEqual(view.margin, '87.0%');
  assert.strictEqual(view.avgPerOrder, '$66.67');
});

test('computeView 亏损时为负并标记 neg', () => {
  const view = bills.computeView({
    rate: 7,
    displayCur: 'USD',
    orders: [{ status: 'paid', total_amount: 10, currency: 'USD' }],
    costs: [{ name: '投放', amount: 50, currency: 'USD' }],
  });
  assert.strictEqual(view.profit, '−$40.00');
  assert.strictEqual(view.profitTone, 'neg');
  assert.strictEqual(view.marginBar, 0);
});

test('computeView 空账单不会除零', () => {
  const view = bills.computeView({ rate: 7, displayCur: 'USD' });
  assert.strictEqual(view.profit, '$0.00');
  assert.strictEqual(view.margin, '0.0%');
  assert.strictEqual(view.avgPerOrder, '—');
  assert.strictEqual(view.hasBreakdown, false);
});

test('computeView 的人民币折算值按输入行对齐', () => {
  const view = bills.computeView({
    rate: 7,
    displayCur: 'USD',
    costs: [
      { name: 'a', amount: 70, currency: 'CNY' },
      { name: 'b', amount: 10, currency: 'USD' },
    ],
  });
  // 第一行是人民币，第二行不是；空行不能错位
  assert.strictEqual(view.costConvert[0], '$10.00');
  assert.strictEqual(view.costConvert[1], '');
});

test('periodText 只显示月日', () => {
  assert.strictEqual(bills.periodText('2026-12-01', '2026-12-15'), '12-01 ~ 12-15');
  assert.strictEqual(bills.periodText('2026-12-01', ''), '12-01 起');
  assert.strictEqual(bills.periodText('', '2026-12-15'), '截至 12-15');
  assert.strictEqual(bills.periodText('', ''), '');
});

test('validateBill 拦住空名称与逆序日期', () => {
  assert.strictEqual(bills.validateBill({ name: '  ' }), '请填写账单名称');
  assert.strictEqual(
    bills.validateBill({ name: 'A', period_start: '2026-12-20', period_end: '2026-12-01' }),
    '结束日期不能早于开始日期'
  );
  assert.strictEqual(bills.validateBill({ name: 'A' }), '');
  assert.strictEqual(bills.validateBill({ name: 'A', other_income: '-3' }), '其他收入需为不小于 0 的数字');
  assert.strictEqual(bills.validateBill({ name: 'A' }, [{ amount: 'abc' }]), '成本金额需为不小于 0 的数字');
});

test('buildPayload 输出后台 billRequest 字段', () => {
  const payload = bills.buildPayload(
    { name: ' 十二月 ', note: ' 备注 ', period_start: '', period_end: '2026-12-31', other_income: '30', other_income_currency: 'cny' },
    [{ name: '运费', amount: '12', currency: 'USD', note: '' }, { name: '', amount: '' }],
    [{ order_id: 7 }, { order_id: 7 }, { order_id: 9 }]
  );
  assert.strictEqual(payload.name, '十二月');
  assert.strictEqual(payload.note, '备注');
  assert.strictEqual(payload.period_start, '');
  assert.strictEqual(payload.period_end, '2026-12-31');
  assert.deepStrictEqual(payload.order_ids, [7, 9]);
  assert.strictEqual(payload.costs.length, 1);
  assert.strictEqual(payload.other_income, 30);
  assert.strictEqual(payload.other_income_currency, 'CNY');
});

test('computeView 收入合计 = 订单实收 + 其他收入', () => {
  const view = bills.computeView({
    rate: 7,
    displayCur: 'USD',
    orders: [{ status: 'paid', total_amount: 100, currency: 'USD' }],
    costs: [],
    otherIncome: 30,
    otherIncomeCurrency: 'USD',
  });
  assert.strictEqual(view.orderRevenue, '$100.00');
  assert.strictEqual(view.otherIncome, '$30.00');
  assert.strictEqual(view.revenue, '$130.00');
  assert.strictEqual(view.profit, '$130.00');
});

test('不关联订单也能记一笔：只有其他收入', () => {
  const view = bills.computeView({
    rate: 7,
    displayCur: 'USD',
    orders: [],
    costs: [{ name: '运费', amount: 20, currency: 'USD' }],
    otherIncome: 500,
    otherIncomeCurrency: 'USD',
  });
  // 收入 $500 - 成本 $120 → 净利 $380
  assert.strictEqual(view.orderRevenue, '$0.00');
  assert.strictEqual(view.revenue, '$500.00');
  assert.strictEqual(view.cost, '$20.00');
  assert.strictEqual(view.profit, '$480.00');
  assert.strictEqual(view.orderCount, 0);
  assert.strictEqual(view.avgPerOrder, '—');
});

test('其他收入用人民币时补一句折算美元', () => {
  const cny = bills.computeView({
    rate: 7, displayCur: 'USD', otherIncome: 70, otherIncomeCurrency: 'CNY',
  });
  assert.strictEqual(cny.otherIncomeConvert, '$10.00');
  assert.strictEqual(cny.revenue, '$10.00');

  const usd = bills.computeView({
    rate: 7, displayCur: 'USD', otherIncome: 70, otherIncomeCurrency: 'USD',
  });
  assert.strictEqual(usd.otherIncomeConvert, '', '美元录入不显示折算');

  const zero = bills.computeView({
    rate: 7, displayCur: 'USD', otherIncome: 0, otherIncomeCurrency: 'CNY',
  });
  assert.strictEqual(zero.otherIncomeConvert, '', '金额为 0 不显示折算');
});

test('summaryView 汇总口径', () => {
  const s = bills.summaryView({
    revenueUSD: 1000, costUSD: 400, profitUSD: 600, billCount: 2, orderCount: 5, rate: 7, displayCur: 'CNY',
  });
  assert.strictEqual(s.revenue, '¥7,000.00');
  assert.strictEqual(s.cost, '¥2,800.00');
  assert.strictEqual(s.profit, '¥4,200.00');
  assert.strictEqual(s.margin, '60.0%');
  assert.strictEqual(s.tone, 'pos');
});
