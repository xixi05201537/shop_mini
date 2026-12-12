/**
 * 账单凭证的存取与数据整形。
 *
 * 现状：shop_go 还没有凭证接口，所以凭证暂时存在本机 storage 里，
 * 按账单 id 分开存。所有读写都收在这一层，将来后端加了接口，
 * 只需要把这里的 read/write 换成请求，页面代码不用动。
 *
 * 数据结构：
 *   { categories: [ { id, name, items: [ { id, url, addedAt } ] } ] }
 * 同一张账单下的分类可以无限加，每个分类里的图片也可以无限传。
 */

const KEY_PREFIX = 'misaki_bill_vouchers_';

/** 生成一个足够唯一的本地 id */
function makeId(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function keyOf(billId) {
  return KEY_PREFIX + String(billId);
}

/** 读一张账单的全部凭证；没有记录时返回空结构 */
function read(billId) {
  if (!billId) return { categories: [] };
  let raw = null;
  try {
    raw = wx.getStorageSync(keyOf(billId));
  } catch (e) {
    raw = null;
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.categories)) {
    return { categories: [] };
  }
  // 防御脏数据：缺字段的分类直接跳过，不整份丢掉
  const categories = raw.categories
    .filter((c) => c && typeof c === 'object')
    .map((c) => ({
      id: String(c.id || makeId('cat')),
      name: String(c.name || '').trim() || '未命名分类',
      items: Array.isArray(c.items)
        ? c.items.filter((it) => it && it.url).map((it) => ({
          id: String(it.id || makeId('img')),
          url: String(it.url),
          addedAt: Number(it.addedAt) || 0,
        }))
        : [],
    }));
  return { categories };
}

function write(billId, data) {
  if (!billId) return;
  try {
    wx.setStorageSync(keyOf(billId), data);
  } catch (e) {
    // 存储写满等异常不应打断用户，交给上层提示
    throw new Error('凭证保存失败，本机存储可能已满');
  }
}

/** 凭证总数 */
function countAll(data) {
  return ((data && data.categories) || []).reduce((n, c) => n + (c.items ? c.items.length : 0), 0);
}

/** 分类 id → 分类 */
function findCategory(data, id) {
  return ((data && data.categories) || []).find((c) => c.id === id) || null;
}

/** 新建分类，重名时返回 null 让上层提示 */
function addCategory(billId, name) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('请填写分类名称');
  if (clean.length > 20) throw new Error('分类名称最多 20 个字');
  const data = read(billId);
  if (data.categories.some((c) => c.name === clean)) {
    throw new Error('已经有同名分类了');
  }
  const category = { id: makeId('cat'), name: clean, items: [] };
  data.categories = data.categories.concat(category);
  write(billId, data);
  return category;
}

function renameCategory(billId, categoryId, name) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('请填写分类名称');
  if (clean.length > 20) throw new Error('分类名称最多 20 个字');
  const data = read(billId);
  if (data.categories.some((c) => c.name === clean && c.id !== categoryId)) {
    throw new Error('已经有同名分类了');
  }
  const target = data.categories.find((c) => c.id === categoryId);
  if (!target) throw new Error('分类不存在');
  target.name = clean;
  write(billId, data);
  return data;
}

/** 删分类会连同里面的图片一起删，上层必须二次确认 */
function removeCategory(billId, categoryId) {
  const data = read(billId);
  const before = data.categories.length;
  data.categories = data.categories.filter((c) => c.id !== categoryId);
  if (data.categories.length === before) throw new Error('分类不存在');
  write(billId, data);
  return data;
}

/** 往分类里追加图片，同一张图不会重复加 */
function addImages(billId, categoryId, urls) {
  const data = read(billId);
  const category = data.categories.find((c) => c.id === categoryId);
  if (!category) throw new Error('分类不存在');
  const exists = {};
  category.items.forEach((it) => { exists[it.url] = true; });
  let added = 0;
  (urls || []).forEach((url) => {
    if (!url || exists[url]) return;
    exists[url] = true;
    category.items.push({ id: makeId('img'), url, addedAt: Date.now() });
    added += 1;
  });
  if (added > 0) write(billId, data);
  return { data, added };
}

function removeImage(billId, categoryId, imageId) {
  const data = read(billId);
  const category = data.categories.find((c) => c.id === categoryId);
  if (!category) throw new Error('分类不存在');
  category.items = category.items.filter((it) => it.id !== imageId);
  write(billId, data);
  return data;
}

module.exports = {
  makeId,
  read,
  write,
  countAll,
  findCategory,
  addCategory,
  renameCategory,
  removeCategory,
  addImages,
  removeImage,
};
