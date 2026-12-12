/**
 * 后台接口封装。所有路径与 shop_go/docs/API.md 一一对应，
 * 标注 NEW 的是为小程序补齐的只读接口（见 shop_go/internal/handler/admin_read_apis.go）。
 */
const { request, fetchAllPages } = require('../utils/request');

/* ---------------- 统计 ---------------- */

/** 窗口内统计。注意 total_revenue 只统计窗口内的已支付订单。 */
function getStats(days) {
  return request({ url: '/api/admin/stats', query: { days: days || 30 } });
}

function getPageViewDetails(params) {
  return request({ url: '/api/admin/pageview-details', query: params });
}

/* ---------------- 订单 ---------------- */

/** 后端固定每页 20 条 */
const ORDERS_PER_PAGE = 20;

function listOrders(params) {
  return request({
    url: '/api/admin/orders',
    query: {
      status: params.status,
      search: params.search,
      archived: params.archived ? '1' : '',
      page: params.page || 1,
    },
  });
}

function getOrder(id) {
  return request({ url: '/api/admin/orders/' + id });
}

function updateOrderNotes(id, payload) {
  return request({ url: '/api/admin/orders/' + id + '/notes', method: 'PUT', data: payload });
}

function archiveOrder(id, archived) {
  return request({
    url: '/api/admin/orders/' + id + '/archive',
    method: 'PUT',
    data: { archived: !!archived },
  });
}

function archivePendingOrders() {
  return request({ url: '/api/admin/orders/archive-pending', method: 'POST' });
}

function refundOrder(id, payload) {
  return request({ url: '/api/admin/orders/' + id + '/refund', method: 'POST', data: payload });
}

function resendOrderEmail(id, type) {
  return request({
    url: '/api/admin/orders/' + id + '/resend-email',
    method: 'POST',
    data: { type: type || 'buyer' },
  });
}

function getSameIpOrders(id) {
  return request({ url: '/api/admin/orders/' + id + '/same-ip' });
}

function searchRelatedOrders(id, params) {
  return request({
    url: '/api/admin/orders/' + id + '/related',
    query: { search: params.search, page: params.page || 1 },
  });
}

function linkOrders(id, orderIds) {
  return request({
    url: '/api/admin/orders/' + id + '/related',
    method: 'POST',
    data: { order_ids: orderIds },
  });
}

function unlinkOrder(id, otherId) {
  return request({
    url: '/api/admin/orders/' + id + '/related/' + otherId,
    method: 'DELETE',
  });
}

/**
 * 拉取全部订单（用于本地汇总：待支付总额、最久等待等）。
 * 后端没有聚合接口，只能分页取全量；订单量大时限制页数避免超时。
 */
function listAllOrders(maxPages) {
  return fetchAllPages(
    (page) => listOrders({ page }).then((res) => ({ items: res.orders || [], total: res.total })),
    { maxPages: maxPages || 20 }
  );
}

/* ---------------- 商品 ---------------- */

function listProducts() {
  return request({ url: '/api/admin/products' });
}

/** 完整编辑数据，含金额选项；旧版列表接口不包含 price_options。 */
function getProduct(id) {
  return request({ url: '/api/admin/products/' + id });
}

function createProduct(data) {
  return request({ url: '/api/admin/products', method: 'POST', data });
}

function updateProduct(id, data) {
  return request({ url: '/api/admin/products/' + id, method: 'PUT', data });
}

function deleteProduct(id) {
  return request({ url: '/api/admin/products/' + id, method: 'DELETE' });
}

function setHomeProduct(id) {
  return request({ url: '/api/admin/products/' + id + '/set-home', method: 'PUT' });
}

/* ---------------- 文章 ---------------- */

function listArticles() {
  return request({ url: '/api/admin/articles' });
}

function createArticle(data) {
  return request({ url: '/api/admin/articles', method: 'POST', data });
}

function updateArticle(id, data) {
  return request({ url: '/api/admin/articles/' + id, method: 'PUT', data });
}

function deleteArticle(id) {
  return request({ url: '/api/admin/articles/' + id, method: 'DELETE' });
}

function pinArticle(id, pinned) {
  return request({
    url: '/api/admin/articles/' + id + '/pin',
    method: 'PUT',
    data: { pinned: !!pinned },
  });
}

function previewMarkdown(text) {
  return request({ url: '/api/admin/markdown/preview', method: 'POST', data: { markdown: text } });
}

/* ---------------- 通知 ---------------- */

function listNotifications() {
  return request({ url: '/api/admin/notifications' });
}

function saveNotification(data) {
  if (data.id) {
    return request({ url: '/api/admin/notifications/' + data.id, method: 'PUT', data });
  }
  return request({ url: '/api/admin/notifications', method: 'POST', data });
}

/* ---------------- 媒体 ---------------- */

function listMedia(params) {
  return request({
    url: '/api/admin/media',
    query: { page: params.page || 1, type: params.type, search: params.search },
  });
}

function deleteMedia(id) {
  return request({ url: '/api/admin/media/' + id, method: 'DELETE' });
}

function syncMediaToR2(id) {
  return request({ url: '/api/admin/media/' + id + '/sync-r2', method: 'POST' });
}

/* ---------------- 选品 ---------------- */

function listSelectionLists() {
  return request({ url: '/api/admin/selection/lists' }); // NEW
}

function getSelectionList(id) {
  return request({ url: '/api/admin/selection/lists/' + id });
}

function createSelectionList(data) {
  return request({ url: '/api/admin/selection/lists', method: 'POST', data });
}

function updateSelectionList(id, data) {
  return request({ url: '/api/admin/selection/lists/' + id, method: 'PUT', data });
}

function setSelectionListStatus(id, status) {
  return request({
    url: '/api/admin/selection/lists/' + id + '/status',
    method: 'PUT',
    data: { status },
  });
}

function listSelectionItems(categoryId) {
  return request({ url: '/api/admin/selection/items', query: { category_id: categoryId } }); // NEW
}

function listSelectionCategories() {
  return request({ url: '/api/admin/selection/categories' }); // NEW
}

function listSelectionSubmissions(listId) {
  return request({ url: '/api/admin/selection/submissions', query: { list_id: listId } }); // NEW
}

function getSelectionSubmission(id, listId) {
  if (!(Number(listId) > 0)) return Promise.reject(new Error('缺少所属选品单，请从选品列表重新打开提交'));
  return listSelectionSubmissions(listId).then((res) => {
    const found = (res.submissions || []).find((s) => Number(s.id) === Number(id));
    if (!found) throw new Error('这份提交不存在或已移除');
    return found;
  });
}

function setSubmissionStatus(id, status) {
  return request({
    url: '/api/admin/selection/submissions/' + id + '/status',
    method: 'PUT',
    data: { status },
  });
}

function updateSubmissionNote(id, note) {
  return request({
    url: '/api/admin/selection/submissions/' + id + '/note',
    method: 'PUT',
    data: { note },
  });
}

function updateSubmissionLine(subId, itemId, payload) {
  return request({
    url: '/api/admin/selection/submissions/' + subId + '/lines',
    method: 'PUT',
    data: Object.assign({ item_id: itemId }, payload),
  });
}

/* ---------------- 资料夹 ---------------- */

function listProfiles(params = {}) {
  return request({
    url: '/api/admin/profiles', // NEW
    query: { page: params.page || 1, per_page: params.perPage || 20, search: params.search },
  });
}

function getProfileOrders(id) {
  // 该接口是「可关联订单搜索」，混有未关联订单，且每页 10 条。
  return fetchAllPages((page) => request({ url: '/api/admin/profiles/' + id + '/orders', query: { page } })
    .then((res) => {
      if (page === 50 && res.total > 500) throw new Error('订单超过读取范围，暂无法完整显示资料夹订单，请使用网页后台');
      return { items: res.orders || [], total: res.total };
    }))
    .then((orders) => ({ orders: orders.filter((o) => o.linked === true) }));
}

function listProfileFiles(id, category) {
  return request({
    url: '/api/admin/profiles/' + id + '/files',
    query: { category },
  });
}

/* ---------------- 付款单 ---------------- */

function listPaymentSlips(status) {
  return request({ url: '/api/admin/payment-slips', query: { status } }); // NEW
}

function createPaymentSlip(data) {
  return request({ url: '/api/admin/payment-slips', method: 'POST', data });
}

function updatePaymentSlip(id, data) {
  return request({ url: '/api/admin/payment-slips/' + id, method: 'PUT', data });
}

function deletePaymentSlip(id) {
  return request({ url: '/api/admin/payment-slips/' + id, method: 'DELETE' });
}

function cancelPaymentSlip(id) {
  return request({ url: '/api/admin/payment-slips/' + id + '/cancel', method: 'PUT' });
}

/* ---------------- 浮窗 ---------------- */

function listFloatingWidgets() {
  return request({ url: '/api/admin/floating-widget' }); // NEW
}

function createFloatingWidget(data) {
  return request({ url: '/api/admin/floating-widget', method: 'POST', data });
}

function updateFloatingWidget(id, data) {
  return request({ url: '/api/admin/floating-widget/' + id, method: 'PUT', data });
}

function deleteFloatingWidget(id) {
  return request({ url: '/api/admin/floating-widget/' + id, method: 'DELETE' });
}

/* ---------------- 抽奖 ---------------- */

function listLotteryCampaigns(includeDetail) {
  return request({
    url: '/api/admin/lottery/campaigns', // NEW
    query: includeDetail ? { include: 'detail' } : undefined,
  });
}

function createLotteryCampaign(data) {
  return request({ url: '/api/admin/lottery/campaigns', method: 'POST', data });
}

function updateLotteryCampaign(id, data) {
  return request({ url: '/api/admin/lottery/campaigns/' + id, method: 'PUT', data });
}

function retryLotteryDraw(id) {
  return request({ url: '/api/admin/lottery/draws/' + id + '/retry', method: 'POST' });
}

/* ---------------- 账单 ---------------- */

function listSimpleEntries(month) {
  return request({ url: '/api/admin/simple-entries', query: { month } });
}

function createSimpleEntry(data) {
  return request({ url: '/api/admin/simple-entries', method: 'POST', data });
}

/** 账单列表（含汇总与当日汇率）。 */
function listBills() {
  return request({ url: '/api/admin/bills' });
}

function getBill(id) {
  return request({ url: '/api/admin/bills/' + id });
}

function createBill(data) {
  return request({ url: '/api/admin/bills', method: 'POST', data });
}

function updateBill(id, data) {
  return request({ url: '/api/admin/bills/' + id, method: 'PUT', data });
}

function deleteBill(id) {
  return request({ url: '/api/admin/bills/' + id, method: 'DELETE' });
}

/** 可关联订单：只返回已支付订单，q 同时匹配订单号/商品/昵称/买家名/邮箱。 */
function searchBillableOrders(params = {}) {
  return request({
    url: '/api/admin/bills/orders',
    query: { q: params.q, limit: params.limit || 50 },
  });
}

/** 当前生效的 USD→CNY 汇率（后端按自然日缓存）。 */
function getExchangeRate() {
  return request({ url: '/api/admin/exchange-rate' });
}

/* ---------------- 设置 ---------------- */

function getSettingsSection(section) {
  return request({ url: '/api/admin/settings/' + section });
}

function updateSettingsSection(section, data) {
  return request({ url: '/api/admin/settings/' + section, method: 'PUT', data });
}

function testEmail(to) {
  return request({ url: '/api/admin/settings/email/test', method: 'POST', data: { to } });
}

/* ---------------- 账号 ---------------- */

function updateAccount(data) {
  return request({ url: '/api/admin/account', method: 'PUT', data });
}

function getTwoFactorStatus() {
  return request({ url: '/api/admin/2fa' });
}

function setupTwoFactor(token) {
  return request({ url: '/api/admin/2fa/setup', method: 'POST', data: {}, token });
}

function enableTwoFactor(code, token) {
  return request({ url: '/api/admin/2fa/enable', method: 'POST', data: { code }, token });
}

function disableTwoFactor(password, code) {
  return request({ url: '/api/admin/2fa/disable', method: 'POST', data: { password, code } });
}

module.exports = {
  ORDERS_PER_PAGE,
  getStats,
  getPageViewDetails,
  listOrders,
  listAllOrders,
  getOrder,
  updateOrderNotes,
  archiveOrder,
  archivePendingOrders,
  refundOrder,
  resendOrderEmail,
  getSameIpOrders,
  searchRelatedOrders,
  linkOrders,
  unlinkOrder,
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  setHomeProduct,
  listArticles,
  createArticle,
  updateArticle,
  deleteArticle,
  pinArticle,
  previewMarkdown,
  listNotifications,
  saveNotification,
  listMedia,
  deleteMedia,
  syncMediaToR2,
  listSelectionLists,
  getSelectionList,
  createSelectionList,
  updateSelectionList,
  setSelectionListStatus,
  listSelectionItems,
  listSelectionCategories,
  listSelectionSubmissions,
  getSelectionSubmission,
  setSubmissionStatus,
  updateSubmissionNote,
  updateSubmissionLine,
  listProfiles,
  getProfileOrders,
  listProfileFiles,
  listPaymentSlips,
  createPaymentSlip,
  updatePaymentSlip,
  deletePaymentSlip,
  cancelPaymentSlip,
  listFloatingWidgets,
  createFloatingWidget,
  updateFloatingWidget,
  deleteFloatingWidget,
  listLotteryCampaigns,
  createLotteryCampaign,
  updateLotteryCampaign,
  retryLotteryDraw,
  listSimpleEntries,
  createSimpleEntry,
  updateSimpleEntry(id, data) {
    return request({ url: '/api/admin/simple-entries/' + id, method: 'PUT', data });
  },
  deleteSimpleEntry(id) {
    return request({ url: '/api/admin/simple-entries/' + id, method: 'DELETE' });
  },
  listBills,
  getBill,
  createBill,
  updateBill,
  deleteBill,
  searchBillableOrders,
  getExchangeRate,
  getSettingsSection,
  updateSettingsSection,
  testEmail,
  updateAccount,
  getTwoFactorStatus,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
};
