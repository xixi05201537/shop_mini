const api = require('../../api/admin');
const ui = require('../../utils/ui');
const forms = require('../../utils/admin-forms');
const { assetUrl } = require('../../utils/request');

Page({
  data: {
    id: 0, loading: true, error: '', slip: null, display: '', isNew: false, editing: false,
    form: forms.newSlip(), images: [], items: [], previews: [], totalText: '0.00',
    currencies: forms.currencies, expiryLabels: ['7 天', '14 天', '30 天', '90 天', '永久有效', '自定义天数'],
    expiryIndex: 1, saving: false, uploading: false, created: false,
  },
  onLoad(query) {
    if (query.id) { this.setData({ id: Number(query.id) }); this.load(); }
    else { this.setData({ isNew: true, editing: true, loading: false }); }
  },
  load() {
    this.setData({ loading: true, error: '' });
    return api.listPaymentSlips().then((res) => {
      const found = (res.slips || []).find((e) => Number((e.slip || {}).id) === this.data.id);
      if (!found) throw new Error('付款单不存在');
      const slip = found.slip;
      const images = forms.arrayValue(slip.images, '付款单图片');
      const items = forms.arrayValue(slip.items, '付款明细');
      this.setData({ loading: false, slip, display: found.display_status || slip.status, images, items,
        previews: images.map(assetUrl), totalText: (slip.mode === 'items' ? items.reduce((s, it) => s + Number(it.qty) * Number(it.price), 0) : Number(slip.amount)).toFixed(2) });
    }).catch((err) => this.setData({ loading: false, error: err.message || '加载失败' }));
  },
  startEdit() {
    if (!this.data.slip || this.data.display === 'paid' || this.data.display === 'cancelled') return;
    const s = this.data.slip;
    const form = forms.newSlip();
    Object.keys(form).forEach((key) => { if (s[key] !== undefined) form[key] = s[key]; });
    form.expires_days = s.expires_at ? -1 : 0;
    this.setData({ editing: true, form, expiryIndex: 5 });
  },
  cancelEdit() { if (!this.data.saving) { this.setData({ editing: false }); this.load(); } },
  onField(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value }); this.recount(); },
  toggleFlag(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: !!e.detail.value }); },
  setMode(e) { this.setData({ 'form.mode': e.currentTarget.dataset.mode }); this.recount(); },
  setCurrency(e) { this.setData({ 'form.currency': this.data.currencies[Number(e.detail.value)] }); },
  setExpiry(e) {
    const i = Number(e.detail.value);
    this.setData({ expiryIndex: i, 'form.expires_days': [7, 14, 30, 90, 0, 14][i] });
  },
  keepExpiry(e) { this.setData({ 'form.expires_days': e.detail.value ? -1 : 14, expiryIndex: 1 }); },
  onImages(e) { this.setData({ images: e.detail.value }); },
  onUploadBusy(e) { this.setData({ uploading: e.detail.value }); },
  addItem() { this.setData({ items: this.data.items.concat({ name: '', qty: 1, price: '' }) }); },
  onItem(e) {
    const i = Number(e.currentTarget.dataset.index);
    const items = this.data.items.map((it, index) => index === i ? Object.assign({}, it, { [e.currentTarget.dataset.key]: e.detail.value }) : it);
    this.setData({ items }); this.recount();
  },
  removeItem(e) { this.setData({ items: this.data.items.filter((_, i) => i !== Number(e.currentTarget.dataset.index)) }); this.recount(); },
  recount() {
    const total = this.data.form.mode === 'items' ? this.data.items.reduce((s, it) => s + Number(it.qty || 0) * (Math.round(Number(it.price || 0) * 100) / 100), 0) : Number(this.data.form.amount || 0);
    this.setData({ totalText: Number.isFinite(total) ? total.toFixed(2) : '—' });
  },
  save() {
    if (this.data.saving || this.data.uploading) return;
    let payload;
    try { payload = forms.slipPayload(this.data.form, this.data.images, this.data.items, !this.data.isNew); }
    catch (err) { ui.error(err); return; }
    this.setData({ saving: true });
    const task = this.data.isNew ? api.createPaymentSlip(payload) : api.updatePaymentSlip(this.data.id, payload);
    task.then((res) => {
      if (this.data.isNew) this.setData({ id: Number(res.id), isNew: false, created: true });
      this.setData({ editing: false }); ui.success('已保存'); return this.load();
    }).catch(ui.error).finally(() => this.setData({ saving: false }));
  },
  copyLink() {
    const s = this.data.slip;
    if (!s || !s.token) { ui.toast('没有可用链接'); return; }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/pay/' + s.token, '付款链接已复制');
  },
  previewImage(e) { wx.previewImage({ current: e.currentTarget.dataset.src, urls: this.data.previews }); },
  cancelSlip() {
    ui.confirm({ title: '作废付款单', content: '作废后客户无法再通过这个链接付款。', confirmText: '作废', danger: true }).then((yes) => {
      if (yes) api.cancelPaymentSlip(this.data.id).then(() => { ui.success('已作废'); this.load(); }).catch(ui.error);
    });
  },
});
