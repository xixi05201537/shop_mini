const api = require('../../api/admin');
const detailUtil = require('../../utils/orderDetail');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');
const { assetUrl } = require('../../utils/request');

Page({
  data: {
    id: 0,
    loading: true,
    error: '',
    order: null,
    createdAtText: '',
    payerNameText: '',
    payerEmailText: '',
    summary: null,
    timeline: [],
    risk: [],

    canRefund: false,
    refundReason: '',

    // 备注编辑
    noteEditing: false,
    orderNote: '',
    payerNote: '',
    savingNote: false,

    // 退款弹层
    refundVisible: false,
    refundAmount: '',
    refundNote: '',

    // 关联订单
    relatedVisible: false,
    relatedLoading: false,
    relatedRows: [],
    relatedTotal: 0,
    relatedPage: 1,
    relatedSearch: '',
    linkedIds: [],

    sameIpVisible: false,
    sameIpRows: [],
    sameIp: '',

    actionsVisible: false,
  },

  /** 阻止弹层内部的点击冒泡到遮罩 */
  noop() {},

  onLoad(query) {
    const id = Number(query.id || 0);
    if (!id) {
      this.setData({ loading: false, error: '缺少订单 ID' });
      return;
    }
    this.setData({ id });
    this.load();
  },

  onPullDownRefresh() {
    this.load(true).then(() => wx.stopPullDownRefresh());
  },

  load(silent) {
    if (!silent) this.setData({ loading: true, error: '' });
    return api
      .getOrder(this.data.id)
      .then((order) => {
        this.setData({
          loading: false,
          error: '',
          order,
          createdAtText: fmt.fullTime(order.created_at),
          payerNameText: order.payer_name || 'PayPal 未返回姓名',
          payerEmailText: order.payer_email || 'PayPal 未返回邮箱',
          summary: detailUtil.buildSummary(order),
          timeline: detailUtil.buildTimeline(order),
          risk: detailUtil.buildRisk(order),
          canRefund: detailUtil.canRefund(order),
          refundReason: detailUtil.refundBlockReason(order),
          orderNote: order.order_note || '',
          payerNote: order.payer_note || '',
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  /* ---------- 复制 ---------- */
  copyPaypal() {
    ui.copy(this.data.order.paypal_order_id, '已复制 PayPal 订单号');
  },
  copyCapture() {
    ui.copy(this.data.order.paypal_capture_id, '已复制 Capture ID');
  },
  copyEmail() {
    const o = this.data.order;
    ui.copy(o.form_email || o.payer_email, '已复制邮箱');
  },

  /* ---------- 备注 ---------- */
  startEditNote() {
    this.setData({ noteEditing: true });
  },
  cancelEditNote() {
    if (this.data.savingNote) return;
    const o = this.data.order || {};
    this.setData({
      noteEditing: false,
      orderNote: o.order_note || '',
      payerNote: o.payer_note || '',
    });
  },
  onOrderNoteInput(e) {
    this.setData({ orderNote: e.detail.value });
  },
  onPayerNoteInput(e) {
    this.setData({ payerNote: e.detail.value });
  },
  saveNote() {
    if (this.data.savingNote) return;
    this.setData({ savingNote: true });
    api
      .updateOrderNotes(this.data.id, {
        order_note: this.data.orderNote,
        payer_note: this.data.payerNote,
      })
      .then(() => {
        ui.success('备注已保存');
        this.setData({ savingNote: false, noteEditing: false });
        return this.load(true);
      })
      .catch((err) => {
        this.setData({ savingNote: false });
        ui.error(err);
      });
  },

  /* ---------- 邮件 ---------- */
  resendEmail(e) {
    const type = e.currentTarget.dataset.type || 'buyer';
    ui.loading('发送中');
    api
      .resendOrderEmail(this.data.id, type)
      .then((res) => {
        ui.hideLoading();
        // 后端发送失败也返回 200，靠 ok 字段区分
        if (res && res.ok === false) {
          ui.toast('发送失败：' + (res.error || '未知错误'), 'error');
          return;
        }
        ui.success('已发送');
        this.load(true);
      })
      .catch((err) => {
        ui.hideLoading();
        ui.error(err);
      });
  },

  /* ---------- 退款 ---------- */
  openRefund() {
    if (!this.data.canRefund) {
      ui.toast(this.data.refundReason || '当前不可退款');
      return;
    }
    this.setData({ refundVisible: true, refundAmount: '', refundNote: '' });
  },
  closeRefund() {
    this.setData({ refundVisible: false });
  },
  onRefundAmountInput(e) {
    this.setData({ refundAmount: e.detail.value });
  },
  onRefundNoteInput(e) {
    this.setData({ refundNote: e.detail.value });
  },
  fillFullAmount() {
    this.setData({ refundAmount: String(detailUtil.refundable(this.data.order)) });
  },
  submitRefund() {
    const order = this.data.order;
    const problem = detailUtil.validateRefund(this.data.refundAmount, order);
    if (problem) {
      ui.toast(problem, 'error');
      return;
    }
    const amount = detailUtil.normalizeRefundAmount(this.data.refundAmount, order);
    const partial = detailUtil.isPartialRefund(this.data.refundAmount, order);
    const tip = partial
      ? '将向买家部分退款 ' + fmt.money(amount) + '，确定继续吗？'
      : '将向买家全额退款 ' + fmt.money(detailUtil.refundable(order)) + '，确定继续吗？';

    ui.confirm({ title: '确认退款', content: tip, confirmText: '继续', danger: true }).then((yes) => {
      if (!yes) return;
      // 资金操作需要管理员密码二次确认
      ui.promptPassword('输入管理员密码', '退款会真实扣款，需要密码确认。').then((password) => {
        if (!password) return;
        ui.loading('退款中');
        api
          .refundOrder(this.data.id, {
            amount,
            note: this.data.refundNote,
            password,
          })
          .then((res) => {
            ui.hideLoading();
            this.setData({ refundVisible: false });
            ui.success('已退款 ' + fmt.money(res.amount || amount));
            this.load(true);
          })
          .catch((err) => {
            ui.hideLoading();
            ui.error(err);
          });
      });
    });
  },

  /* ---------- 归档 ---------- */
  toggleArchive() {
    const order = this.data.order;
    const next = !order.archived;
    ui.confirm({
      title: next ? '归档订单' : '取消归档',
      content: next ? '归档后默认列表不再显示这笔订单，可随时取消。' : '取消归档后订单会重新出现在列表里。',
      confirmText: next ? '归档' : '取消归档',
    }).then((yes) => {
      if (!yes) return;
      api
        .archiveOrder(this.data.id, next)
        .then(() => {
          ui.success(next ? '已归档' : '已取消归档');
          this.setData({ actionsVisible: false });
          this.load(true);
        })
        .catch(ui.error);
    });
  },

  /* ---------- 同 IP ---------- */
  openSameIp() {
    ui.loading('查询中');
    api
      .getSameIpOrders(this.data.id)
      .then((res) => {
        ui.hideLoading();
        const rows = (res.orders || [])
          .filter((o) => o.id !== this.data.id)
          .map((o) => ({
            id: o.id,
            no: o.order_no,
            amount: fmt.money(o.total_amount),
            statusText: fmt.statusText(o.status),
            badgeClass: fmt.statusBadgeClass(o.status),
            buyer: o.form_nickname || o.payer_name || '未填写昵称',
            time: fmt.shortTime(o.created_at),
          }));
        this.setData({ sameIpVisible: true, sameIpRows: rows, sameIp: res.ip || '' });
      })
      .catch((err) => {
        ui.hideLoading();
        ui.error(err);
      });
  },
  closeSameIp() {
    this.setData({ sameIpVisible: false });
  },

  /* ---------- 关联订单 ---------- */
  openRelated() {
    this.setData({ relatedVisible: true, relatedPage: 1, relatedSearch: '' });
    this.loadRelated(1);
  },
  closeRelated() {
    this.setData({ relatedVisible: false });
  },
  onRelatedSearch(e) {
    this.setData({ relatedSearch: e.detail.value });
  },
  submitRelatedSearch() {
    this.loadRelated(1);
  },
  loadRelated(page) {
    this.setData({ relatedLoading: true });
    api
      .searchRelatedOrders(this.data.id, { search: this.data.relatedSearch, page })
      .then((res) => {
        const rows = (res.orders || []).map((o) => ({
          id: o.id,
          no: o.order_no,
          amount: fmt.money(o.total_amount),
          buyer: o.form_nickname || o.payer_name || '未填写昵称',
          statusText: fmt.statusText(o.status),
          time: fmt.shortTime(o.created_at),
          linked: !!(res.linked_ids || []).includes(o.id),
        }));
        this.setData({
          relatedLoading: false,
          relatedRows: rows,
          relatedTotal: res.total || 0,
          relatedPage: page,
          linkedIds: res.linked_ids || [],
        });
      })
      .catch((err) => {
        this.setData({ relatedLoading: false });
        ui.error(err);
      });
  },
  toggleRelated(e) {
    const id = Number(e.currentTarget.dataset.id);
    const row = this.data.relatedRows.find((r) => r.id === id);
    if (!row) return;
    const linked = !row.linked;
    const action = linked ? api.linkOrders(this.data.id, [id]) : api.unlinkOrder(this.data.id, id);
    action
      .then(() => {
        const rows = this.data.relatedRows.map((r) =>
          r.id === id ? Object.assign({}, r, { linked }) : r
        );
        this.setData({ relatedRows: rows });
        ui.success(linked ? '已关联' : '已取消关联');
      })
      .catch(ui.error);
  },
  goRelatedOrder(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/order-detail/index?id=' + id });
  },

  /* ---------- 更多菜单 ---------- */
  toggleActions() {
    this.setData({ actionsVisible: !this.data.actionsVisible });
  },
  openProfile() {
    this.setData({ actionsVisible: false });
    const order = this.data.order;
    const keyword = order.form_email || order.payer_email || '';
    wx.navigateTo({
      url: '/pages/profiles/index?search=' + encodeURIComponent(keyword),
    });
  },
});
