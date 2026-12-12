const api = require('../../api/admin');
const sel = require('../../utils/selection');
const ui = require('../../utils/ui');
const { assetUrl } = require('../../utils/request');

Page({
  data: {
    mode: 'list', // list | submission
    id: 0,
    listId: 0,
    loading: true,
    error: '',

    list: null,
    submissions: [],
    subFilter: 'pending',
    filteredSubs: [],

    submission: null,
    submissionToken: '',
    lines: [],
    noteDraft: '',
    savingNote: false,
    lineBusy: false,
    editLine: null,
  },

  onLoad(query) {
    if (query.submissionId) {
      this.setData({ mode: 'submission', id: Number(query.submissionId), listId: Number(query.listId || 0) });
      this.loadSubmission();
    } else {
      this.setData({ mode: 'list', id: Number(query.id || 0) });
      this.loadList();
    }
  },

  onPullDownRefresh() {
    const task = this.data.mode === 'list' ? this.loadList() : this.loadSubmission();
    task.then(() => wx.stopPullDownRefresh());
  },

  loadList() {
    return api
      .getSelectionList(this.data.id)
      .then((list) => {
        return api.listSelectionSubmissions(this.data.id).then((res) => {
          const rows = sel.buildSubmissionRows((res.submissions || []).map((s) =>
            Object.assign({}, s, { list_id: list.id, listTitle: list.title || '未命名选品单' })
          ));
          this.setData({
            loading: false,
            error: '',
            list,
            submissions: rows,
          });
          this.applyFilter();
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  loadSubmission() {
    return Promise.all([
      api.getSelectionSubmission(this.data.id, this.data.listId),
      api.getSelectionList(this.data.listId),
    ])
      .then(([raw, list]) => {
        const rows = sel.buildSubmissionRows([Object.assign({}, raw, { list_id: list.id, listTitle: list.title || '未命名选品单' })]);
        const submission = rows[0] || null;
        this.setData({
          loading: false,
          error: '',
          list,
          submission,
          submissionToken: raw.token || '',
          lines: sel.buildSubmissionLines(raw).map((l) =>
            Object.assign({}, l, { image: assetUrl(l.image) })
          ),
          noteDraft: raw.internal_note || '',
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  switchSubFilter(e) {
    this.setData({ subFilter: e.currentTarget.dataset.key }, () => this.applyFilter());
  },

  applyFilter() {
    const filter = this.data.subFilter;
    const rows = this.data.submissions.filter((s) =>
      filter === 'all' ? true : s.status === filter
    );
    this.setData({ filteredSubs: rows });
  },

  goSubmission(e) {
    wx.navigateTo({ url: '/pages/selection-detail/index?submissionId=' + e.currentTarget.dataset.id + '&listId=' + this.data.id });
  },

  goLinkedList() {
    wx.navigateTo({ url: '/pages/selection-detail/index?id=' + this.data.list.id });
  },

  copyLink() {
    const slug = this.data.list && this.data.list.slug;
    if (!slug) {
      ui.toast('这张选品单还没有链接');
      return;
    }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/s/' + slug, '客户链接已复制');
  },

  copyCustomerLink() {
    const token = this.data.submissionToken;
    if (!token) {
      ui.toast('这份提交没有客户链接');
      return;
    }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/sub/' + token, '客户查看链接已复制');
  },

  /** 切换提交的确认状态 */
  toggleStatus() {
    const sub = this.data.submission;
    const next = sub.status === 'confirmed' ? 'pending' : 'confirmed';
    const label = next === 'confirmed' ? '标记为已确认' : '改回待确认';
    ui.confirm({
      title: label,
      content: next === 'confirmed' ? '确认这份提交是客户最终选择？' : '改回待确认后客户可以继续修改。',
      confirmText: '确定',
    }).then((yes) => {
      if (!yes) return;
      api
        .setSubmissionStatus(this.data.id, next)
        .then(() => {
          ui.success('已更新');
          this.loadSubmission();
        })
        .catch(ui.error);
    });
  },

  onNoteInput(e) {
    this.setData({ noteDraft: e.detail.value });
  },

  saveNote() {
    if (this.data.savingNote) return;
    this.setData({ savingNote: true });
    api
      .updateSubmissionNote(this.data.id, this.data.noteDraft)
      .then(() => {
        ui.success('备注已保存');
        this.setData({ savingNote: false });
        this.loadSubmission();
      })
      .catch((err) => {
        this.setData({ savingNote: false });
        ui.error(err);
      });
  },

  togglePurchased(e) {
    if (this.data.lineBusy) return;
    const itemId = Number(e.currentTarget.dataset.id);
    const line = this.data.lines.find((l) => l.itemId === itemId);
    if (!line) return;
    this.setData({ lineBusy: true });
    api
      .updateSubmissionLine(this.data.id, itemId, {
        note: line.note, soldout_qty: line.soldoutQty, sync_item: false, purchased: !line.purchased,
      })
      .then(() => {
        const lines = this.data.lines.map((l) =>
          l.itemId === itemId ? Object.assign({}, l, { purchased: !l.purchased }) : l
        );
        this.setData({ lines });
        ui.toast(!line.purchased ? '已标记进货' : '已取消进货标记');
      })
      .catch(ui.error)
      .finally(() => this.setData({ lineBusy: false }));
  },

  openLine(e) {
    if (this.data.lineBusy) return;
    const line = this.data.lines.find((l) => l.itemId === Number(e.currentTarget.dataset.id));
    if (line) this.setData({ editLine: Object.assign({}, line, { syncItem: false }) });
  },
  closeLine() { if (!this.data.lineBusy) this.setData({ editLine: null }); },
  onLineField(e) { this.setData({ ['editLine.' + e.currentTarget.dataset.key]: e.detail.value }); },
  saveLine() {
    if (this.data.lineBusy || !this.data.editLine) return;
    const line = this.data.editLine;
    const qty = Number(line.soldoutQty);
    if (!Number.isInteger(qty) || qty < 0 || qty > line.qty) { ui.toast('缺货数量需为 0 到提交数量之间的整数'); return; }
    this.setData({ lineBusy: true });
    api.updateSubmissionLine(this.data.id, line.itemId, { note: line.note, soldout_qty: qty, sync_item: !!line.syncItem, purchased: !!line.purchased })
      .then(() => { this.setData({ editLine: null }); ui.success('明细已保存'); return this.loadSubmission(); })
      .catch(ui.error).finally(() => this.setData({ lineBusy: false }));
  },
  noop() {},

  previewImage(e) {
    const src = e.currentTarget.dataset.src;
    if (!src) return;
    wx.previewImage({ urls: this.data.lines.map((l) => l.image).filter(Boolean), current: src });
  },
});
