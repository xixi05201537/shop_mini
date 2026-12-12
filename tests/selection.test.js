const test = require('node:test');
const assert = require('node:assert');
const sel = require('../miniprogram/utils/selection');

test('buildListCards 用真实提交数覆盖 item_count 的语义混淆', () => {
  const cards = sel.buildListCards(
    [
      {
        id: 2,
        title: '11',
        slug: '11',
        status: 'published',
        item_count: 5,
        sub_count: 3,
        updated_at: '2026-10-24T10:45:46Z',
      },
    ],
    { 2: [{ status: 'pending' }, { status: 'pending' }, { status: 'confirmed' }] }
  );
  assert.strictEqual(cards[0].itemCount, 5);
  assert.strictEqual(cards[0].pendingCount, 2);
  assert.strictEqual(cards[0].confirmedCount, 1);
  assert.strictEqual(cards[0].sharePath, '/s/11');
});

test('buildListCards 在没有提交数据时不报错', () => {
  const cards = sel.buildListCards([{ id: 1, title: 'A', status: 'draft' }], null);
  assert.strictEqual(cards.length, 1);
  assert.strictEqual(cards[0].pendingCount, 0);
  assert.strictEqual(cards[0].badgeClass, 'badge-draft');
});

test('buildListCards 处理空 title 与空 slug', () => {
  const cards = sel.buildListCards([{ id: 9, title: '', slug: '' }], {});
  assert.strictEqual(cards[0].title, '未命名选品单');
  assert.strictEqual(cards[0].sharePath, '');
});

test('buildListCards 对 null 输入返回空数组', () => {
  assert.deepStrictEqual(sel.buildListCards(null, null), []);
});

test('buildSubmissionRows 解析 items JSON 字符串', () => {
  const rows = sel.buildSubmissionRows([
    {
      id: 13,
      no: 'SUB0013',
      email: '11',
      nickname: '222',
      items: '[{"item_id":1,"qty":2,"price":3}]',
      total_qty: 5,
      total_amount: 12,
      status: 'pending',
      created_at: '2026-10-24T10:45:46Z',
    },
  ]);
  assert.strictEqual(rows[0].itemKinds, 1);
  assert.strictEqual(rows[0].contact, '222 · 11');
  assert.strictEqual(rows[0].badgeClass, 'badge-pending');
});

test('buildSubmissionRows 在 items 是坏 JSON 时降级而不是崩溃', () => {
  const rows = sel.buildSubmissionRows([
    { id: 1, items: '{not json', status: 'pending', total_amount: 0 },
  ]);
  assert.strictEqual(rows[0].itemKinds, 0);
});

test('buildSubmissionRows 兼容 items 已经是数组的情况', () => {
  const rows = sel.buildSubmissionRows([
    { id: 1, items: [{ item_id: 1 }, { item_id: 2 }], status: 'confirmed' },
  ]);
  assert.strictEqual(rows[0].itemKinds, 2);
  assert.strictEqual(rows[0].badgeClass, 'badge-paid');
});

test('buildSubmissionRows 没有联系方式时给出可读占位', () => {
  const rows = sel.buildSubmissionRows([{ id: 12, email: '', nickname: '', status: 'pending' }]);
  assert.strictEqual(rows[0].contact, '无联系方式');
});

test('buildSubmissionLines 展开商品明细并格式化价格', () => {
  const lines = sel.buildSubmissionLines({
    id: 1,
    status: 'pending',
    items: JSON.stringify([
      { item_id: 1, name: '贴纸', category: 'Sticker', price: 3, qty: 2, note: '要粉色' },
      { item_id: 2, name: '', category: 'Card', price: 1.5, qty: 1, soldout: true, soldout_qty: 1 },
    ]),
  });
  assert.strictEqual(lines.length, 2);
  assert.strictEqual(lines[0].price, '$3.00');
  assert.strictEqual(lines[1].name, 'Card');
  assert.strictEqual(lines[1].soldout, true);
});

test('buildItemRows 缺 name 时回退到品类名', () => {
  const rows = sel.buildItemRows([
    { id: 1, name: '', category: 'Sticker', price: 3, image: '/uploads/a.png' },
    { id: 2, name: '', category: '', price: 0, images: ['/uploads/b.png'] },
  ]);
  assert.strictEqual(rows[0].name, 'Sticker');
  assert.strictEqual(rows[1].name, '未命名');
  assert.strictEqual(rows[1].image, '/uploads/b.png', '应回退到 images 第一张');
});

test('summarize 汇总各状态数量', () => {
  const summary = sel.summarize(
    [
      { id: 1, status: 'published' },
      { id: 2, status: 'draft' },
    ],
    {
      1: [{ status: 'pending' }, { status: 'confirmed' }],
      2: [{ status: 'pending' }],
    }
  );
  assert.strictEqual(summary.listCount, 2);
  assert.strictEqual(summary.publishedCount, 1);
  assert.strictEqual(summary.pendingCount, 2);
  assert.strictEqual(summary.confirmedCount, 1);
});

test('summarize 对空数据返回全 0', () => {
  assert.deepStrictEqual(sel.summarize([], {}), {
    listCount: 0,
    publishedCount: 0,
    pendingCount: 0,
    confirmedCount: 0,
  });
});
