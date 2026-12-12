const api = require('../../api/admin');
const bills = require('../../utils/bills');
const vouchers = require('../../utils/vouchers');
const ui = require('../../utils/ui');

/** 新建时预填两行常用成本，和网页后台的默认行为一致 */
function defaultCosts() {
  return [
    { name: '运费', amount: '', currency: 'CNY', note: '' },
    { name: '礼物费', amount: '', currency: 'CNY', note: '' },
  ];
}

/**
 * 已勾选的订单排到最上面，其余保持后端返回的顺序。
 * 用稳定排序：取消勾选的单子会回到它原本的位置，不打乱列表。
 */
function sortByChecked(list) {
  return (list || []).slice().sort((a, b) => Number(!!b.checked) - Number(!!a.checked));
}

Page({
  data: {
    id: 0,
    isNew: true,
    loading: false,
    saving: false,
    error: '',

    /** 顶部结算条是否展开 */
    sumOpen: false,
    /** 订单抽屉是否打开 */
    sheetOpen: false,
    /** 这张账单已有的凭证张数，显示在文件夹角标上 */
    voucherCount: 0,
    /** 新增成本行后自动聚焦到金额框 */
    focusIndex: -1,
    /** 正在淡出移除的成本行下标（做删除动画用） */
    removingIndex: -1,

    form: {
      name: '',
      note: '',
      period_start: '',
      period_end: '',
      other_income: '',
      other_income_currency: 'CNY',
    },

    /** 成本行：amount 保留用户输入的字符串，避免输入 0. 被吃掉 */
    costs: [],
    presets: bills.COST_PRESETS,
    currencies: bills.CURRENCIES,

    /** 已选订单（详情对象）与可选订单（搜索候选） */
    selected: [],
    candidates: [],
    orderQuery: '',
    orderLoading: false,

    /** 汇率与展示币种 */
    rate: 0,
    rateMeta: '',
    rateStale: false,
    displayCur: 'USD',

    /**
     * 实时结算。初始就给一份完整的空结算结果，
     * 否则汇率异步返回前模板会渲染出空白金额（比 $0.00 更像出错）。
     */
    view: bills.computeView({ rate: 0, displayCur: 'USD' }),
  },

  onLoad(query) {
    if (query && query.id) {
      this.setData({ id: Number(query.id), isNew: false, loading: true });
      this.loadBill();
      this.refreshVoucherCount();
    } else {
      this.setData({ costs: defaultCosts() });
      this.loadRate();
    }
  },

  onShow() {
    // 从凭证页返回时角标要跟着更新
    if (!this.data.isNew && this.data.id) this.refreshVoucherCount();
  },

  /** 角标只是提示，读失败不影响页面 */
  refreshVoucherCount() {
    try {
      this.setData({ voucherCount: vouchers.countAll(vouchers.read(this.data.id)) });
    } catch (e) {
      this.setData({ voucherCount: 0 });
    }
  },

  openVouchers() {
    if (this.data.isNew || !this.data.id) return;
    wx.navigateTo({ url: '/pages/bill-vouchers/index?id=' + this.data.id });
  },

  /** 新建时取当前汇率；已有账单用账单保存时的汇率，保证历史口径不变 */
  loadRate() {
    return api.getExchangeRate()
      .then((res) => {
        this.applyRate(res.usd_to_cny, res.source, res.date, res.stale);
      })
      .catch(() => {
        // 汇率拿不到不阻断编辑，按默认口径提示用户
        this.applyRate(0, '', '', true);
      })
      .then(() => this.recalc());
  },

  applyRate(rate, source, date, stale) {
    const r = bills.num(rate);
    const parts = [source, date].filter(Boolean);
    if (stale) parts.push('沿用上次');
    this.setData({
      rate: r,
      rateStale: !!stale,
      rateMeta: parts.join(' · '),
    });
  },

  loadBill() {
    return api
      .getBill(this.data.id)
      .then((b) => {
        // 已有账单：汇率优先用账单自身的，历史金额不会因为今天汇率变了而失真
        const savedRate = bills.num(b.exchange_rate);
        if (savedRate > 0) {
          this.applyRate(savedRate, b.rate_source, b.rate_date, false);
          this.fillBill(b);
          return null;
        }
        return this.loadRate().then(() => this.fillBill(b));
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.status === 404 ? '账单不存在或已被删除' : (err.message || '读取账单失败'),
        });
      });
  },

  fillBill(b) {
    const costs = (b.costs || []).map((c) => ({
      name: c.name || '',
      amount: c.amount === null || c.amount === undefined ? '' : String(c.amount),
      currency: bills.normalizeCurrency(c.currency),
      note: c.note || '',
    }));
    const selected = (b.orders || []).map((o) => ({
      order_id: o.order_id,
      order_no: o.order_no,
      product_name: o.product_name || '',
      buyer: o.buyer || '',
      total_amount: bills.num(o.total_amount),
      refunded_amount: bills.num(o.refunded_amount),
      currency: o.currency || 'USD',
      status: o.status,
      paid_at: o.paid_at || '',
    }));
    this.setData({
      loading: false,
      error: '',
      form: {
        name: b.name || '',
        note: b.note || '',
        period_start: String(b.period_start || '').slice(0, 10),
        period_end: String(b.period_end || '').slice(0, 10),
        other_income: b.other_income === null || b.other_income === undefined ? '' : String(b.other_income),
        other_income_currency: bills.normalizeCurrency(b.other_income_currency),
      },
      costs,
      selected,
    });
    this.recalc();
    // 抽屉默认关闭，页面加载时不预拉候选订单，等用户点「查看订单」再拉
  },

  /* ---------------- 基本信息 ---------------- */

  onField(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value });
  },

  onDate(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value });
  },

  /** 周期行右侧的 ✕：两个日期一起清空 */
  clearDates() {
    this.setData({ 'form.period_start': '', 'form.period_end': '' });
  },

  /* ---------------- 结算条 / 抽屉 ---------------- */

  toggleSum() {
    this.setData({ sumOpen: !this.data.sumOpen });
  },

  /** 遮罩上只用来吃掉滑动，避免滑动穿透到下面的内容 */
  noop() {},

  openSheet() {
    this.setData({ sheetOpen: true });
    // 首次打开且还没有候选时自动拉一次
    if (!this.data.candidates.length && !this.data.orderLoading) this.searchOrders();
  },

  closeSheet() {
    this.setData({ sheetOpen: false });
  },

  /* ---------------- Tab 切换 ---------------- */

  /* ---------------- 成本行 ---------------- */

  /** 新增后自动聚焦到金额框，省一次点击 */
  addCost() {
    const costs = this.data.costs.concat([{ name: '', amount: '', currency: 'CNY', note: '' }]);
    this.setData({ costs, focusIndex: costs.length - 1 });
  },

  addPreset(e) {
    const name = e.currentTarget.dataset.name || '';
    const costs = this.data.costs.concat([{ name, amount: '', currency: 'CNY', note: '' }]);
    this.setData({ costs, focusIndex: costs.length - 1 });
  },

  onCost(e) {
    const index = Number(e.currentTarget.dataset.index);
    const key = e.currentTarget.dataset.key;
    const costs = this.data.costs.map((c, i) =>
      i === index ? Object.assign({}, c, { [key]: e.detail.value }) : c
    );
    // 这里不要碰 focusIndex：focus 是受控属性，输入过程中把它改成 -1
    // 会让微信立刻撤掉焦点、收起键盘（打一个数字就断）。
    // 改在 bindblur 里清（见 onAmountBlur），那时焦点本来就没了。
    this.setData({ costs });
    this.recalc();
  },

  /** 金额框失焦后再清掉聚焦标记，避免下次新增行时残留 */
  onAmountBlur() {
    if (this.data.focusIndex !== -1) this.setData({ focusIndex: -1 });
  },

  /** 币种胶囊点一下切换 USD ↔ CNY */
  setCostCurrency(e) {
    const index = Number(e.currentTarget.dataset.index);
    const costs = this.data.costs.map((c, i) => (
      i === index
        ? Object.assign({}, c, { currency: bills.normalizeCurrency(c.currency) === 'CNY' ? 'USD' : 'CNY' })
        : c
    ));
    this.setData({ costs });
    this.recalc();
  },

  /** 先做 150ms 淡出左移，再真正移除 */
  removeCost(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (this._removing) return;
    this._removing = true;
    this.setData({ removingIndex: index });
    setTimeout(() => {
      const costs = this.data.costs.filter((_, i) => i !== index);
      this.setData({ costs, removingIndex: -1, focusIndex: -1 });
      this.recalc();
      this._removing = false;
    }, 150);
  },

  /* ---------------- 其他收入 ---------------- */

  /** 其他收入要联动结算，不能只走通用的 onField */
  onIncomeInput(e) {
    this.setData({ 'form.other_income': e.detail.value });
    this.recalc();
  },

  /** 其他收入的币种胶囊：点一下切换 USD ↔ CNY */
  setOtherIncomeCurrency() {
    const current = bills.normalizeCurrency(this.data.form.other_income_currency);
    this.setData({ 'form.other_income_currency': current === 'CNY' ? 'USD' : 'CNY' });
    this.recalc();
  },

  /* ---------------- 订单选择 ---------------- */

  onOrderQuery(e) {
    this.setData({ orderQuery: e.detail.value });
  },

  /** 搜索已支付订单。后端按订单号/商品/昵称/买家名/邮箱匹配。 */
  searchOrders() {
    if (this.data.orderLoading) return Promise.resolve();
    this.setData({ orderLoading: true });
    return api
      .searchBillableOrders({ q: this.data.orderQuery, limit: 50 })
      .then((res) => {
        const chosen = {};
        this.data.selected.forEach((o) => { chosen[Number(o.order_id)] = true; });
        const candidates = (res.orders || []).map((o) => ({
          order_id: o.order_id,
          order_no: o.order_no,
          product_name: o.product_name || '',
          buyer: o.buyer || '',
          total_amount: bills.num(o.total_amount),
          refunded_amount: bills.num(o.refunded_amount),
          currency: o.currency || 'USD',
          status: o.status,
          paid_at: o.paid_at || '',
          netText: bills.money(bills.orderNetUSD(o, this.data.rate), 'USD'),
          checked: !!chosen[Number(o.order_id)],
        }));
        // 已勾选的排最前，打开抽屉就能看到自己选过哪几笔
        this.setData({ orderLoading: false, candidates: sortByChecked(candidates) });
      })
      .catch((err) => {
        this.setData({ orderLoading: false });
        ui.error(err);
      });
  },

  toggleOrder(e) {
    const id = Number(e.currentTarget.dataset.id);
    const selected = this.data.selected.slice();
    const at = selected.findIndex((o) => Number(o.order_id) === id);
    if (at >= 0) {
      selected.splice(at, 1);
    } else {
      const found = this.data.candidates.find((o) => Number(o.order_id) === id);
      if (!found) return;
      selected.push(found);
    }
    this.setData({
      selected,
      candidates: sortByChecked(this.data.candidates.map((o) =>
        Number(o.order_id) === id ? Object.assign({}, o, { checked: at < 0 }) : o
      )),
    });
    this.recalc();
  },

  removeSelected(e) {
    const id = Number(e.currentTarget.dataset.id);
    this.setData({
      selected: this.data.selected.filter((o) => Number(o.order_id) !== id),
      candidates: sortByChecked(this.data.candidates.map((o) =>
        Number(o.order_id) === id ? Object.assign({}, o, { checked: false }) : o
      )),
    });
    this.recalc();
  },

  /* ---------------- 结算 ---------------- */

  recalc() {
    const form = this.data.form;
    // 成本行用用户输入的原值参与计算，空字符串按 0
    const costs = (this.data.costs || []).map((c) => ({
      name: c.name,
      amount: c.amount,
      currency: c.currency,
    }));
    const view = bills.computeView({
      rate: this.data.rate,
      displayCur: this.data.displayCur,
      orders: this.data.selected,
      costs,
      otherIncome: form.other_income,
      otherIncomeCurrency: form.other_income_currency,
    });
    this.setData({ view });
  },

  switchCurrency(e) {
    const cur = e.currentTarget.dataset.cur === 'CNY' ? 'CNY' : 'USD';
    if (cur === this.data.displayCur) return;
    this.setData({ displayCur: cur });
    this.recalc();
  },

  /* ---------------- 保存 / 删除 ---------------- */

  save() {
    if (this.data.saving) return;
    const problem = bills.validateBill(this.data.form, this.data.costs);
    if (problem) {
      ui.toast(problem);
      return;
    }
    const payload = bills.buildPayload(this.data.form, this.data.costs, this.data.selected);
    this.setData({ saving: true });
    const task = this.data.isNew ? api.createBill(payload) : api.updateBill(this.data.id, payload);
    task
      .then((res) => {
        const newId = Number(res && res.id);
        if (this.data.isNew && newId > 0) {
          this.setData({ id: newId, isNew: false });
        }
        ui.success('已保存');
        setTimeout(() => wx.navigateBack(), 500);
      })
      .catch(ui.error)
      .finally(() => this.setData({ saving: false }));
  },

  removeBill() {
    if (this.data.isNew) return;
    ui.confirm({
      title: '删除账单',
      content: '删除后成本明细与订单关联会一并删除，订单本身不受影响。',
      confirmText: '删除',
      danger: true,
    }).then((yes) => {
      if (!yes) return;
      api.deleteBill(this.data.id)
        .then(() => {
          ui.success('已删除');
          setTimeout(() => wx.navigateBack(), 500);
        })
        .catch(ui.error);
    });
  },
});
