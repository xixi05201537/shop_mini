const test = require('node:test');
const assert = require('node:assert/strict');
const ledger = require('../miniprogram/utils/simple');

test('简单记按北京时间跨月', () => {
  assert.equal(ledger.today(Date.parse('2026-07-31T15:59:59Z')), '2026-07-31');
  assert.equal(ledger.today(Date.parse('2026-07-31T16:00:00Z')), '2026-08-01');
});

test('双币按后端换算金额汇总，保留原币', () => {
  const view = ledger.summarize([{ date: '2026-12-12', currency: 'USD', original: -100, value: -720 }], [[], []], 'CNY');
  assert.equal(view.expense, '7.20');
  assert.match(view.days[0].rows[0].note, /USD 1.00/);
});

test('金额键盘支持小数、退格和清空，限制九位整数和两位小数', () => {
  const type = keys => Array.from(keys).reduce(ledger.pressAmount, '');
  assert.equal(type('.5.68'), '0.56');
  assert.equal(type('0001234567890'), '123456789');
  assert.equal(ledger.pressAmount('12.30', '退格'), '12.3');
  assert.equal(ledger.pressAmount('12', '清空'), '');
});
test('简单记按整数分保存，拒绝零、负数和超过两位小数', () => {
  assert.equal(ledger.cents('18.50'), 1850);
  for (const amount of ['0', '-1', '1.001', '1e3', '']) assert.equal(ledger.cents(amount), 0);
});

test('简单记分日汇总，月度收支相抵，分类跨月去重', () => {
  const result = ledger.summarize([
    { date: '2026-12-12', value: -1850 }, { date: '2026-12-12', value: 2000 },
    { date: '2026-12-11', value: -925 },
  ], [['运费', '寄件'], []]);
  assert.equal(result.balance, '-7.75');
  assert.equal(result.days[0].income, '20.00');
  assert.equal(result.days[1].outWidth, 50);
  assert.equal(result.categories[0].filter(tag => tag === '运费').length, 1);
  assert.ok(result.categories[0].includes('寄件'));
});

test('月度分析按原币正负分组，按显示币种统计，支持分类和日期查明细', () => {
  const rows = [
    { original: -10, value: -100, tag: '运费', date: '2026-12-10' },
    { original: -20, value: -200, tag: '礼物费', date: '2026-12-11' },
    { original: -30, value: -300, tag: '运费', date: '2026-12-11' },
    { original: 50, value: 500, tag: '运费', date: '2026-12-11' },
  ];
  const stats = ledger.report(rows, false);
  assert.deepEqual(stats.ranking[0], { tag: '运费', amount: '4.00', percent: '66.7' });
  assert.equal(stats.average, '2.00');
  assert.equal(stats.largest, '3.00');
  assert.equal(stats.peak, '5.00');
  assert.equal(stats.peakDay, '12-11');
  assert.equal(stats.daily[1].width, 20);
  assert.equal(ledger.matching(rows, false, { tag: '运费' }).length, 2);
  assert.equal(ledger.matching(rows, true, { date: '2026-12-11' }).length, 1);
  assert.equal(ledger.report([], true).count, 0);
  assert.equal(ledger.report([{ ...rows[0], value: 0 }], false).ranking[0].percent, '0.0');
});
