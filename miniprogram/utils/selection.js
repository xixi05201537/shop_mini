/**
 * 选品模块的派生数据（纯函数，可单测）。
 *
 * 后端结构：选品单(list) 引用选品项(item)，客户对选品单提交(submission)。
 * 列表接口只给 item_count / sub_count，提交状态需要单独按选品单查。
 */

const fmt = require('./format');

/**
 * 把选品单聚合成列表卡片。
 * @param {Array} lists  后端 /selection/lists
 * @param {Object} subsByList  { [listId]: Array<submission> }
 */
function buildListCards(lists, subsByList) {
  return (lists || []).map((l) => {
    const subs = (subsByList && subsByList[l.id]) || [];
    const pending = subs.filter((s) => s.status === 'pending');
    const confirmed = subs.filter((s) => s.status === 'confirmed');
    return {
      id: l.id,
      title: l.title || '未命名选品单',
      intro: l.intro || '',
      slug: l.slug,
      status: l.status,
      statusText: fmt.statusText(l.status),
      badgeClass: fmt.statusBadgeClass(l.status),
      itemCount: l.item_count || 0,
      subCount: l.sub_count || 0,
      pendingCount: pending.length,
      confirmedCount: confirmed.length,
      updatedAt: fmt.shortTime(l.updated_at),
      sharePath: l.slug ? '/s/' + l.slug : '',
    };
  });
}

/**
 * 提交列表行。
 * items 字段后端是 JSON 字符串，解析失败时退回 0 种商品，不让页面崩。
 */
function buildSubmissionRows(submissions) {
  return (submissions || []).map((s) => {
    let items = [];
    try {
      const parsed = typeof s.items === 'string' ? JSON.parse(s.items) : s.items;
      items = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      items = [];
    }
    return {
      id: s.id,
      listId: s.list_id,
      listTitle: s.listTitle || (s.list_id ? '选品单 #' + s.list_id : '未关联选品单'),
      no: s.no || 'SUB' + s.id,
      email: s.email || '',
      nickname: s.nickname || '未填写昵称',
      contact: s.email ? (s.nickname ? s.nickname + ' · ' + s.email : s.email) : (s.nickname || '无联系方式'),
      totalQty: s.total_qty || 0,
      totalAmount: fmt.money(s.total_amount || 0),
      status: s.status,
      statusText: s.status === 'confirmed' ? '已确认' : '待确认',
      badgeClass: s.status === 'confirmed' ? 'badge-paid' : 'badge-pending',
      revisions: s.revision_count || 0,
      itemKinds: items.length,
      time: fmt.shortTime(s.created_at),
      items,
    };
  });
}

/** 提交详情里的明细行 */
function buildSubmissionLines(submission) {
  const rows = buildSubmissionRows([submission]);
  const s = rows[0];
  if (!s) return [];
  return s.items.map((it) => ({
    itemId: it.item_id,
    name: it.name || it.category || '未命名',
    category: it.category || '',
    image: it.image || '',
    price: fmt.money(it.price || 0),
    qty: it.qty || 0,
    note: it.note || '',
    soldout: !!it.soldout,
    soldoutQty: it.soldout_qty || 0,
    purchased: !!it.purchased,
  }));
}

/** 选品项卡片 */
function buildItemRows(items) {
  return (items || []).map((it) => ({
    id: it.id,
    name: it.name || (it.category || '未命名'),
    category: it.category || '未分类',
    price: fmt.money(it.price || 0),
    image: it.image || (it.images && it.images[0]) || '',
    note: it.note || '',
    publicNote: it.public_note || '',
    isHot: !!it.is_hot,
    isSoldout: !!it.is_soldout,
    refCount: it.ref_count || 0,
  }));
}

/** 顶部汇总 */
function summarize(lists, subsByList) {
  let pending = 0;
  let confirmed = 0;
  let published = 0;
  (lists || []).forEach((l) => {
    if (l.status === 'published') published += 1;
    const subs = (subsByList && subsByList[l.id]) || [];
    subs.forEach((s) => {
      if (s.status === 'pending') pending += 1;
      else if (s.status === 'confirmed') confirmed += 1;
    });
  });
  return {
    listCount: (lists || []).length,
    publishedCount: published,
    pendingCount: pending,
    confirmedCount: confirmed,
  };
}

module.exports = {
  buildListCards,
  buildSubmissionRows,
  buildSubmissionLines,
  buildItemRows,
  summarize,
};
