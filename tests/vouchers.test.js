const test = require('node:test');
const assert = require('node:assert');

/**
 * vouchers.js 依赖 wx 存储，这里垫一个内存实现。
 * 注意：模块在 require 时就读取 wx，所以必须先设全局再 require。
 */
const storage = {};
global.wx = {
  getStorageSync: (k) => (k in storage ? storage[k] : ''),
  setStorageSync: (k, v) => { storage[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete storage[k]; },
};

const vouchers = require('../miniprogram/utils/vouchers');

const BILL = 42;

function reset() {
  Object.keys(storage).forEach((k) => delete storage[k]);
}

test('没有记录时返回空结构，不是 null', () => {
  reset();
  const data = vouchers.read(BILL);
  assert.deepStrictEqual(data, { categories: [] });
  assert.strictEqual(vouchers.countAll(data), 0);
});

test('新建分类后能读回来', () => {
  reset();
  const cat = vouchers.addCategory(BILL, '  运费  ');
  assert.strictEqual(cat.name, '运费');
  const data = vouchers.read(BILL);
  assert.strictEqual(data.categories.length, 1);
  assert.strictEqual(data.categories[0].name, '运费');
  assert.deepStrictEqual(data.categories[0].items, []);
});

test('分类重名会被拒绝', () => {
  reset();
  vouchers.addCategory(BILL, '运费');
  assert.throws(() => vouchers.addCategory(BILL, '运费'), /同名/);
});

test('分类名不能为空或超长', () => {
  reset();
  assert.throws(() => vouchers.addCategory(BILL, '   '), /请填写分类名称/);
  assert.throws(() => vouchers.addCategory(BILL, 'x'.repeat(21)), /最多 20 个字/);
});

test('同一个分类可以加很多张图', () => {
  reset();
  const cat = vouchers.addCategory(BILL, '采购');
  const urls = Array.from({ length: 30 }, (_, i) => '/uploads/p' + i + '.jpg');
  const res = vouchers.addImages(BILL, cat.id, urls);
  assert.strictEqual(res.added, 30);
  const data = vouchers.read(BILL);
  assert.strictEqual(data.categories[0].items.length, 30);
  assert.strictEqual(vouchers.countAll(data), 30);
});

test('同一张图不会重复加入', () => {
  reset();
  const cat = vouchers.addCategory(BILL, '采购');
  vouchers.addImages(BILL, cat.id, ['/uploads/a.jpg']);
  const res = vouchers.addImages(BILL, cat.id, ['/uploads/a.jpg', '/uploads/b.jpg']);
  assert.strictEqual(res.added, 1);
  assert.strictEqual(vouchers.countAll(vouchers.read(BILL)), 2);
});

test('不同账单的凭证互不干扰', () => {
  reset();
  const a = vouchers.addCategory(1, '运费');
  vouchers.addCategory(2, '采购');
  vouchers.addImages(1, a.id, ['/uploads/x.jpg']);
  assert.strictEqual(vouchers.countAll(vouchers.read(1)), 1);
  assert.strictEqual(vouchers.countAll(vouchers.read(2)), 0);
});

test('改名生效，但不能和其他分类撞名', () => {
  reset();
  const a = vouchers.addCategory(BILL, '运费');
  vouchers.addCategory(BILL, '采购');
  vouchers.renameCategory(BILL, a.id, '物流');
  assert.strictEqual(vouchers.findCategory(vouchers.read(BILL), a.id).name, '物流');
  assert.throws(() => vouchers.renameCategory(BILL, a.id, '采购'), /同名/);
});

test('删分类连同图片一起删', () => {
  reset();
  const a = vouchers.addCategory(BILL, '运费');
  vouchers.addImages(BILL, a.id, ['/uploads/1.jpg', '/uploads/2.jpg']);
  const data = vouchers.removeCategory(BILL, a.id);
  assert.strictEqual(data.categories.length, 0);
  assert.strictEqual(vouchers.countAll(data), 0);
});

test('删单张图不影响同分类其他图', () => {
  reset();
  const a = vouchers.addCategory(BILL, '运费');
  vouchers.addImages(BILL, a.id, ['/uploads/1.jpg', '/uploads/2.jpg']);
  const items = vouchers.findCategory(vouchers.read(BILL), a.id).items;
  const data = vouchers.removeImage(BILL, a.id, items[0].id);
  const left = vouchers.findCategory(data, a.id).items;
  assert.strictEqual(left.length, 1);
  assert.strictEqual(left[0].url, '/uploads/2.jpg');
});

test('脏数据不会让整份凭证崩掉', () => {
  reset();
  storage['misaki_bill_vouchers_' + BILL] = {
    categories: [
      { id: 'c1', name: '正常', items: [{ id: 'i1', url: '/a.jpg', addedAt: 1 }] },
      null,
      { id: 'c2', name: '', items: 'not-an-array' },
      { id: 'c3', name: '有坏项', items: [{ url: '' }, { id: 'i2', url: '/b.jpg' }] },
    ],
  };
  const data = vouchers.read(BILL);
  // null 被丢弃，空名补默认，坏 item 被过滤
  assert.strictEqual(data.categories.length, 3);
  assert.strictEqual(data.categories[1].name, '未命名分类');
  assert.deepStrictEqual(data.categories[1].items, []);
  assert.strictEqual(data.categories[2].items.length, 1);
  assert.strictEqual(vouchers.countAll(data), 2);
});

test('存储里是完全无关的形状时返回空结构', () => {
  reset();
  storage['misaki_bill_vouchers_' + BILL] = 'garbage';
  assert.deepStrictEqual(vouchers.read(BILL), { categories: [] });
});

test('缺少账单 id 时安全返回', () => {
  reset();
  assert.deepStrictEqual(vouchers.read(0), { categories: [] });
  assert.strictEqual(vouchers.countAll(null), 0);
});
