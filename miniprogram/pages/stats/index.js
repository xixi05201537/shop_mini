const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

const RANGES = [
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
  { days: 90, label: '近 90 天' },
  { days: 365, label: '近一年' },
];

Page({
  data: {
    loading: true,
    error: '',
    days: 30,
    ranges: RANGES,
    overview: null,
    pv: { total: 0, uv: 0, todayPv: 0, todayUv: 0 },
    topProducts: [],
    countries: [],
    maxRevenue: 1,
    salesBars: [],
    mailStats: null,
  },

  onLoad() {
    this.load();
  },
  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  switchRange(e) {
    const days = Number(e.currentTarget.dataset.days);
    if (days === this.data.days) return;
    this.setData({ days, loading: true }, () => this.load());
  },

  load() {
    return api
      .getStats(this.data.days)
      .then((res) => {
        const o = res.overview || {};
        const daily = res.daily_sales || [];
        const maxRevenue = daily.reduce((m, d) => Math.max(m, d.revenue || 0), 0) || 1;
        // 只画最近 14 个有数据的点，手机上更多就挤成一团了
        const recent = daily.slice(-14);
        this.setData({
          loading: false,
          error: '',
          overview: {
            revenue: fmt.money(o.total_revenue || 0),
            orders: o.total_orders || 0,
            paid: o.paid_orders || 0,
            pending: o.pending_orders || 0,
            avg: fmt.money(o.avg_order_value || 0),
            conversion: fmt.percent(o.conversion_rate || 0),
          },
          pv: {
            total: fmt.thousands(res.total_pv || 0),
            uv: fmt.thousands(res.total_uv || 0),
            todayPv: fmt.thousands(res.today_pv || 0),
            todayUv: fmt.thousands(res.today_uv || 0),
          },
          maxRevenue,
          salesBars: recent.map((d) => ({
            date: d.date,
            short: d.date ? d.date.slice(5) : '',
            revenue: fmt.money(d.revenue || 0),
            height: Math.max(2, Math.round(((d.revenue || 0) / maxRevenue) * 100)),
            orders: d.orders || 0,
          })),
          topProducts: (res.top_products || []).slice(0, 5).map((p) => ({
            name: fmt.truncate(p.product_name, 20),
            qty: p.total_qty,
            amount: fmt.money(p.total_amount || 0),
            orders: p.order_count,
          })),
          countries: (res.country_stats || []).slice(0, 5).map((c) => ({
            name: c.country || '未知',
            orders: c.order_count,
            amount: fmt.money(c.total_amount || 0),
          })),
          mailStats: res.mail_stats || null,
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },
});
