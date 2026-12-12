const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

Page({
  data: {
    id: 0,
    loading: true,
    error: '',
    tab: 'orders',
    orders: [],
    files: [],
    filesLoading: false,
    profileTitle: '',
  },

  onLoad(query) {
    this.setData({ id: Number(query.id || 0), profileTitle: query.title ? decodeURIComponent(query.title) : '资料夹' });
    this.loadOrders();
  },

  loadOrders() {
    this.setData({ loading: true, error: '' });
    api.getProfileOrders(this.data.id)
      .then((res) => {
        const list = Array.isArray(res) ? res : res.orders || [];
        const orders = list.map((o) => ({
          id: o.id,
          no: o.order_no,
          amount: fmt.money(o.total_amount),
          statusText: fmt.statusText(o.status),
          badgeClass: fmt.statusBadgeClass(o.status),
          buyer: o.form_nickname || o.payer_name || '未填写昵称',
          time: fmt.shortTime(o.created_at),
          product: fmt.truncate(o.product_name, 22),
        }));
        this.setData({ loading: false, orders });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  loadFiles() {
    if (this.data.filesLoading) return;
    this.setData({ filesLoading: true });
    api
      .listProfileFiles(this.data.id)
      .then((res) => {
        const files = (res.files || []).map((f) => ({
          id: f.id,
          name: f.original_name || f.filename,
          category: f.category,
          size: formatSize(f.size),
          note: f.note || '',
          orderNo: f.order_no || '',
          time: fmt.shortTime(f.created_at),
          url: f.url || '',
        }));
        this.setData({ files, filesLoading: false });
      })
      .catch((err) => {
        this.setData({ filesLoading: false });
        ui.error(err);
      });
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({ tab });
    if (tab === 'files' && !this.data.files.length) this.loadFiles();
  },

  goOrder(e) {
    wx.navigateTo({ url: '/pages/order-detail/index?id=' + e.currentTarget.dataset.id });
  },

  copyFileUrl(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) {
      ui.toast('这个文件没有直链');
      return;
    }
    const { assetUrl } = require('../../utils/request');
    ui.copy(assetUrl(url), '文件地址已复制');
  },
});

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
