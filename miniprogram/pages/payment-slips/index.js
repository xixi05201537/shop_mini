const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

/**
 * 付款单总额：明细模式下 amount 不是总额，必须按 items 逐行累加，
 * 与后端 model.PaymentSlip.PaymentSlipTotal() 保持一致。
 */
function slipTotal(s) {
  if (s.mode === 'single') return Number(s.amount) || 0;
  let items = [];
  try {
    items = typeof s.items === 'string' ? JSON.parse(s.items || '[]') : s.items || [];
  } catch (e) {
    items = [];
  }
  if (!Array.isArray(items)) return 0;
  return items.reduce((sum, it) => {
    const qty = Number(it.qty) || 0;
    const price = Number(it.price) || 0;
    if (!it.name || qty <= 0) return sum;
    return sum + qty * price;
  }, 0);
}

const TABS = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待支付' },
  { key: 'confirmed', label: '已确认' },
  { key: 'paid', label: '已支付' },
  { key: 'expired', label: '已过期' },
  { key: 'cancelled', label: '已取消' },
];

Page({
  data: {
    loading: true,
    error: '',
    tabs: TABS,
    tab: '',
    rows: [],
    counts: {},
    total: 0,
  },

  onShow() {
    this.load();
  },
  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    return api
      .listPaymentSlips(this.data.tab)
      .then((res) => {
        const rows = (res.slips || []).map((entry) => {
          const s = entry.slip || {};
          const display = entry.display_status || s.status;
          return {
            id: s.id,
            no: s.no,
            title: s.title || '未命名付款单',
            status: display,
            statusText: fmt.statusText(display),
            badgeClass: fmt.statusBadgeClass(display),
            amount: fmt.money(slipTotal(s)),
            token: s.token || '',
            mode: s.mode || 'single',
            buyer: s.buyer_nickname || s.buyer_email || '还没有客户认领',
            created: fmt.shortTime(s.created_at),
            orderNo: s.order_no || '',
          };
        });
        this.setData({
          loading: false,
          error: '',
          rows,
          counts: Object.assign({ all: 0, pending: 0, confirmed: 0, paid: 0, cancelled: 0, expired: 0 }, res.counts),
          total: res.total || 0,
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  switchTab(e) {
    const key = e.currentTarget.dataset.key;
    if (key === this.data.tab) return;
    this.setData({ tab: key, loading: true }, () => this.load());
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/payment-slip-detail/index?id=' + e.currentTarget.dataset.id });
  },

  copyLink(e) {
    const token = e.currentTarget.dataset.token;
    if (!token) {
      ui.toast('这张付款单没有链接');
      return;
    }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/pay/' + token, '付款链接已复制');
  },

  goNew() {
    wx.navigateTo({ url: '/pages/payment-slip-detail/index' });
  },
});
