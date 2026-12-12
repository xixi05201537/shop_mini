const api = require('../../api/admin');
const bills = require('../../utils/bills');
const ui = require('../../utils/ui');

/**
 * 账单列表。金额原始值统一保留美元（与后端口径一致），
 * 切换币种只是重新渲染展示文案，不需要重新请求。
 */
Page({
  data: {
    loading: true,
    error: '',
    rows: [],
    summary: null,
    displayCur: 'USD',
    rate: 0,
    rateMeta: '',
    rateStale: false,
    hasBills: false,
  },

  /** 原始数据（美元口径），只在这里存一份，渲染文案由 render 生成 */
  raw: { bills: [], summary: { revenueUSD: 0, costUSD: 0, profitUSD: 0, billCount: 0, orderCount: 0 } },

  onShow() {
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    return api
      .listBills()
      .then((res) => {
        const rate = res.exchange_rate || {};
        const rateValue = bills.num(rate.usd_to_cny);
        const s = res.summary || {};
        this.raw = {
          bills: res.bills || [],
          summary: {
            revenueUSD: bills.num(s.revenue_usd),
            costUSD: bills.num(s.cost_usd),
            profitUSD: bills.num(s.profit_usd),
            billCount: bills.num(s.bill_count),
            orderCount: bills.num(s.order_count),
          },
        };
        this.setData({
          loading: false,
          error: '',
          rate: rateValue,
          rateStale: !!rate.stale,
          rateMeta: this.buildRateMeta(rate),
        });
        this.render();
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  buildRateMeta(rate) {
    const parts = [rate.source, rate.date].filter(Boolean);
    if (rate.stale) parts.push('沿用上次');
    return parts.join(' · ') || 'USD → CNY';
  },

  render() {
    const cur = this.data.displayCur;
    const rate = this.data.rate;
    const rows = this.raw.bills.map((b) => {
      const revenueUSD = bills.num(b.revenue_usd);
      const profitUSD = bills.num(b.profit_usd);
      const margin = revenueUSD > 0 ? (profitUSD / revenueUSD) * 100 : 0;
      return {
        id: b.id,
        name: b.name || '未命名账单',
        note: b.note || '',
        period: bills.periodText(b.period_start, b.period_end),
        orderCount: bills.num(b.order_count),
        revenue: bills.show(revenueUSD, cur, rate),
        cost: bills.show(bills.num(b.cost_usd), cur, rate),
        profit: bills.show(profitUSD, cur, rate),
        profitTone: profitUSD < 0 ? 'neg' : 'pos',
        margin: revenueUSD > 0 ? margin.toFixed(1) + '%' : '—',
        updated: String(b.updated_at || '').slice(0, 10),
      };
    });
    this.setData({
      rows,
      hasBills: rows.length > 0,
      summary: bills.summaryView(Object.assign({ rate, displayCur: cur }, this.raw.summary)),
    });
  },

  /** 美元 / 人民币切换：只改展示，不动数据 */
  switchCurrency(e) {
    const cur = e.currentTarget.dataset.cur === 'CNY' ? 'CNY' : 'USD';
    if (cur === this.data.displayCur) return;
    this.setData({ displayCur: cur });
    this.render();
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/bill-edit/index?id=' + e.currentTarget.dataset.id });
  },

  goNew() {
    wx.navigateTo({ url: '/pages/bill-edit/index' });
  },

  removeBill(e) {
    const id = Number(e.currentTarget.dataset.id);
    const name = e.currentTarget.dataset.name || '这张账单';
    ui.confirm({
      title: '删除账单',
      content: '删除「' + name + '」？成本明细与订单关联会一并删除，订单本身不受影响。',
      confirmText: '删除',
      danger: true,
    }).then((yes) => {
      if (!yes) return;
      api.deleteBill(id)
        .then(() => {
          ui.success('已删除');
          this.load();
        })
        .catch(ui.error);
    });
  },
});
