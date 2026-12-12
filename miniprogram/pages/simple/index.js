const tabbar = require('../../utils/tabbar');
const api = require('../../api/admin');
const ui = require('../../utils/ui');
const ledger = require('../../utils/simple');

Page({
  data: {
    report: {}, filterLabel: '',
    openId: 0, editId: 0,
    keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '清空'],
    display: 'CNY', currency: 'CNY', symbol: '¥',
    month: '', loading: true, error: '', stats: false, showIncome: false,
    editing: false, saving: false, kind: 0, categories: [[], []],
  },

  setBarHidden(hidden) {
    const bar = this.getTabBar && this.getTabBar();
    if (bar) bar.setData({ hidden });
  },

  onShow() {
    tabbar.sync(this.route, tabbar.getBadges());
    this.setBarHidden(this.data.editing);
    if (!this.data.editing) this.load(this.data.month || ledger.today().slice(0, 7));
  },

  onPullDownRefresh() {
    if (this.data.editing) return wx.stopPullDownRefresh();
    return this.load(this.data.month).finally(() => wx.stopPullDownRefresh());
  },

  async load(month) {
    const requestId = this.requestId = (this.requestId || 0) + 1;
    this.setData({ month, loading: true, openId: 0, error: '' });
    try {
      const data = await api.listSimpleEntries(month);
      if (this.requestId !== requestId) return;
      this.records = data;
      this.renderCurrency(this.data.display);
    } catch (err) {
      if (this.requestId === requestId) this.setData({ loading: false, error: err.message || '加载失败，请下拉重试' });
    }
  },

  renderCurrency(display) {
    const { entries, tags, exchange_rate: rate } = this.records;
    const rows = entries.map(row => ({ ...row, original: row.value, value: display === 'USD' ? row.usd : row.cny }));
    this.monthRows = rows;
    this.setData({ ...ledger.summarize(rows, tags, display), filterLabel: '', openId: 0,
      report: ledger.report(rows, this.data.showIncome), display, symbol: display === 'USD' ? '$' : '¥',
      rateText: '1 美元 = ' + rate.usd_to_cny + ' 人民币' + (rate.stale ? '（沿用上次）' : ''), loading: false });
  },

  switchCurrency(event) {
    const currency = event.currentTarget.dataset.currency;
    if (this.data.editing) this.setData({ currency });
    else this.renderCurrency(currency);
  },

  pickMonth(event) {
    this.load(event.detail.value);
  },

  toggleView(event) {
    if (this.data.filterLabel) this.renderCurrency(this.data.display);
    this.setData({ stats: event.currentTarget.dataset.view === 'stats', openId: 0 });
  },

  toggleStats(event) {
    const showIncome = event.currentTarget.dataset.mode === 'income';
    this.setData({ showIncome, report: ledger.report(this.monthRows, showIncome) });
  },

  drillDown(event) {
    const filter = event.currentTarget.dataset;
    const rows = ledger.matching(this.monthRows, this.data.showIncome, filter);
    const view = ledger.summarize(rows, this.records.tags, this.data.display);
    const label = (this.data.showIncome ? '收入' : '支出') + ' · ' + (filter.date || filter.tag);
    this.setData({ stats: false, openId: 0, days: view.days, filterLabel: label,
      filterCount: view.count, filterAmount: this.data.showIncome ? view.income : view.expense });
    wx.pageScrollTo({ scrollTop: 0, duration: 180 });
  },

  clearFilter() {
    this.renderCurrency(this.data.display);
  },

  swipeStart(event) {
    this.startPoint = event.touches[0];
  },

  swipeEnd(event) {
    const start = this.startPoint;
    const end = event.changedTouches[0];
    this.startPoint = null;
    if (!start || !end) return;
    const dx = end.clientX - start.clientX;
    if (Math.abs(dx) < 32 || Math.abs(dx) <= Math.abs(end.clientY - start.clientY)) return;
    this.setData({ openId: dx < 0 ? Number(event.currentTarget.dataset.id) : 0 });
  },

  editEntry(event) {
    if (this.data.saving) return;
    const row = this.records.entries.find(entry => entry.id === Number(event.currentTarget.dataset.id));
    if (!row) return;
    this.setBarHidden(true);
    this.setData({ editing: true, editId: row.id, openId: 0, currency: row.currency,
      date: row.date, amount: (Math.abs(row.value) / 100).toFixed(2), note: row.note,
      custom: '', kind: row.value > 0 ? 1 : 0, tag: row.tag });
  },

  removeEntry(event) {
    if (this.data.saving) return;
    const row = this.records.entries.find(entry => entry.id === Number(event.currentTarget.dataset.id));
    if (!row) return;
    this.setData({ saving: true });
    return ui.confirm({ title: '删除这笔记录？', danger: true, confirmText: '删除',
      content: row.date + ' · ' + row.tag + ' · ' + row.currency + ' ' + (row.value / 100).toFixed(2) + '，删除后无法恢复。',
    }).then(confirmed => {
      if (!confirmed) return;
      return api.deleteSimpleEntry(row.id).then(() => {
        ui.success('已删除');
        return this.load(this.data.month);
      });
    }).catch(ui.error).finally(() => this.setData({ saving: false, openId: 0 }));
  },

  openEntry() {
    this.setBarHidden(true);
    this.setData({ editing: true, editId: 0, openId: 0, currency: 'CNY', date: ledger.today(), amount: '', note: '', custom: '', kind: 0, tag: this.data.categories[0][0] });
  },

  closeEntry() {
    if (this.data.saving) return;
    this.setBarHidden(false);
    this.setData({ editing: false });
  },

  chooseKind(event) {
    const kind = Number(event.currentTarget.dataset.kind);
    this.setData({ kind, tag: this.data.categories[kind][0], custom: '' });
  },

  chooseTag(event) {
    this.setData({ tag: event.currentTarget.dataset.tag || '' });
  },

  updateField(event) {
    this.setData({ [event.currentTarget.dataset.field]: event.detail.value });
  },

  pressKey(event) {
    if (this.data.saving) return;
    const amount = ledger.pressAmount(this.data.amount, event.currentTarget.dataset.key);
    this.setData({ amount });
  },

  save() {
    if (this.data.saving) return;
    const { amount, date, note, kind, custom } = this.data;
    const tag = this.data.tag || custom.trim();
    const value = ledger.cents(amount.replace(/[.]$/, '')) * (kind ? 1 : -1);
    if (!value) return ui.toast('请输入正数，最多两位小数');
    if (!tag) return ui.toast('请输入分类名称');
    this.setData({ saving: true });
    const payload = { currency: this.data.currency, date, tag, value, note: note.trim() };
    const id = this.data.editId;
    return (id ? api.updateSimpleEntry(id, payload) : api.createSimpleEntry(payload))
      .then(() => {
        this.setBarHidden(false);
        this.setData({ editing: false, stats: false });
        ui.success(id ? '已修改' : '已记下');
        return this.load(date.slice(0, 7));
      })
      .catch(ui.error)
      .finally(() => this.setData({ saving: false }));
  },
});
