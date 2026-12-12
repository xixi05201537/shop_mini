const api = require('../../api/admin');
const dash = require('../../utils/dashboard');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');
const tabbar = require('../../utils/tabbar');

Page({
  data: {
    loaded: false,
    loading: true,
    error: '',

    greeting: '',
    today: '',
    headline: '',
    username: '',

    hero: { revenue: '$0.00', refunded: '$0.00', paidCount: 0, avgOrderValue: '$0.00', segments: [] },
    metrics: [],
    queues: [],
    recent: [],
    recentTotal: 0,
    billsHint: '收入、成本与净利润',
  },

  onLoad() {
    this.setGreeting();
  },

  onShow() {
    tabbar.sync(this.route, tabbar.getBadges());
    if (!this.data.loaded) this.refresh();
  },

  onPullDownRefresh() {
    this.refresh(true).then(() => wx.stopPullDownRefresh());
  },

  setGreeting() {
    const now = new Date();
    const hour = now.getHours();
    let greeting = '晚上好';
    if (hour < 6) greeting = '夜深了';
    else if (hour < 12) greeting = '早上好';
    else if (hour < 18) greeting = '下午好';
    const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
    this.setData({
      greeting,
      today: (now.getMonth() + 1) + ' 月 ' + now.getDate() + ' 日 ' + week,
      username: getApp().globalData.username || '',
    });
  },

  refresh(silent) {
    if (!silent) this.setData({ loading: true, error: '' });

    return Promise.all([
      api.listAllOrders(),
      // 统计接口的 PV/UV 也按窗口聚合。近 30 天可能一笔访问都没有，
      // 工作台的访客数用近一年窗口才有参考价值，标签上会写清楚。
      api.getStats(365),
      api.listSelectionLists(),
      api.listPaymentSlips(),
    ])
      .then(([orders, stats, listsRes, slipsRes]) => {
        // 选品待确认：汇总各选品单的待确认提交
        const lists = (listsRes && listsRes.lists) || [];
        return this.loadPendingSubmissions(lists).then((pending) => {
          const slips = (slipsRes && slipsRes.slips) || [];
          const unpaid = slips.filter((s) => {
            const display = s.display_status || (s.slip && s.slip.status);
            return display === 'pending' || display === 'confirmed';
          });
          const view = dash.buildDashboardView({
            orders,
            pendingSubmissions: pending.count,
            oldestSubmissionAt: pending.oldest,
            unpaidSlips: unpaid.length,
            slipHint: unpaid[0] && unpaid[0].slip ? unpaid[0].slip.no : '',
            uv: stats ? stats.total_uv : 0,
          });

          tabbar.setBadges({ orders: view.summary.pendingCount, selection: pending.count });
          tabbar.sync(this.route, tabbar.getBadges());

          this.setData({
            loading: false,
            loaded: true,
            error: '',
            headline: view.headline,
            hero: view.hero,
            metrics: view.metrics,
            queues: view.queues,
            recent: orders
              .slice()
              .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
              .slice(0, 3)
              .map((o) => this.toRecentRow(o)),
            recentTotal: view.summary.total,
          });
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  /**
   * 待确认提交没有聚合接口，只能按选品单逐个查。
   * 选品单不多（通常个位数），并发查询可接受；超过 6 个就只查前 6 个最新的。
   */
  loadPendingSubmissions(lists) {
    if (!lists.length) return Promise.resolve({ count: 0, oldest: '' });
    const targets = lists.slice(0, 6);
    return Promise.all(
      targets.map((l) => api.listSelectionSubmissions(l.id))
    ).then((results) => {
      let count = 0;
      let oldest = '';
      results.forEach((res) => {
        (res.submissions || []).forEach((s) => {
          if (s.status === 'pending') {
            count += 1;
            if (!oldest || String(s.created_at) < String(oldest)) oldest = s.created_at;
          }
        });
      });
      return { count, oldest };
    });
  },

  toRecentRow(o) {
    return {
      id: o.id,
      no: o.order_no,
      buyer: o.form_nickname || o.payer_name || '未填写昵称',
      product: fmt.truncate(o.product_name, 22),
      amount: fmt.money(o.total_amount),
      status: o.status,
      statusText: fmt.statusText(o.status),
      badgeClass: fmt.statusBadgeClass(o.status),
      time: fmt.shortTime(o.paid_at || o.created_at),
    };
  },

  goOrders(e) {
    const status = e.currentTarget.dataset.status;
    wx.switchTab({
      url: '/pages/orders/index',
      success: () => {
        const pages = getCurrentPages();
        const page = pages[pages.length - 1];
        if (page && page.applyExternalFilter) page.applyExternalFilter(status);
      },
    });
  },

  goOrder(e) {
    wx.navigateTo({ url: '/pages/order-detail/index?id=' + e.currentTarget.dataset.id });
  },

  goQueue(e) {
    const { url } = e.currentTarget.dataset;
    if (!url) return;
    const path = url.split('?')[0];
    const TABS = ['/pages/home/index', '/pages/orders/index', '/pages/selection/index', '/pages/more/index'];

    // tabBar 页面只能用 switchTab；navigateTo 跳 tab 页在真机上会直接失败
    if (TABS.indexOf(path) >= 0) {
      wx.switchTab({
        url: path,
        success: () => {
          const pages = getCurrentPages();
          const page = pages[pages.length - 1];
          if (!page || !page.applyExternalFilter) return;
          const status = /status=([\w]+)/.exec(url);
          if (status) page.applyExternalFilter(status[1]);
        },
      });
      return;
    }
    wx.navigateTo({ url });
  },

  /** 指标卡：只有访客 UV 那张可以点进统计页 */
  onMetricTap(e) {
    if (e.currentTarget.dataset.key === 'uv') {
      this.goStats();
    }
  },

  goStats() {
    wx.navigateTo({ url: '/pages/stats/index' });
  },

  goBills() {
    wx.navigateTo({ url: '/pages/bills/index' });
  },

  goMore() {
    wx.switchTab({ url: '/pages/more/index' });
  },

  fixServer() {
    wx.switchTab({ url: '/pages/more/index' });
  },
});
