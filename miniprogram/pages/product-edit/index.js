const api = require('../../api/admin');
const ui = require('../../utils/ui');
const forms = require('../../utils/admin-forms');

Page({
  data: {
    id: 0, isNew: true, loading: false, saving: false, uploading: false, error: '', ready: true,
    form: forms.newProduct(), images: [], prices: [], priceDraft: '',
    badgeSlots: [{ key: 'badge1', label: '左上' }, { key: 'badge2', label: '左下' }, { key: 'badge3', label: '右上' }],
    previewHtml: '', previewing: false,
  },
  onLoad(query) {
    if (query.id) {
      this.setData({ id: Number(query.id), isNew: false, loading: true, ready: false });
      this.load();
    }
  },
  load() {
    this.setData({ loading: true, ready: false, error: '' });
    return api.getProduct(this.data.id).then((raw) => {
      const state = forms.readProduct(raw);
      this.setData({ loading: false, ready: true, form: state.form, images: state.images, prices: raw.price_options });
    }).catch((err) => {
      this.setData({ loading: false, ready: false, error: err.statusCode === 404 || err.status === 404
        ? '商品详情不可用或商品不存在。请部署 Shopgo 商品详情读取接口后重试；已阻止保存以保护原金额选项。'
        : err.message || '读取完整商品数据失败' });
    });
  },
  onField(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value, previewHtml: '' }); },
  toggleFlag(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: !!e.detail.value }); },
  toggleEnabled(e) { this.setData({ 'form.status': e.detail.value ? 'published' : 'draft' }); },
  onImages(e) { this.setData({ images: e.detail.value }); },
  onUploadBusy(e) { this.setData({ uploading: e.detail.value }); },
  onBadgeImage(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value[0] || '' }); },
  onPriceDraft(e) { this.setData({ priceDraft: e.detail.value }); },
  addPrice() {
    const amount = Number(this.data.priceDraft);
    if (!Number.isFinite(amount) || amount <= 0) { ui.toast('请输入正数金额'); return; }
    if (this.data.prices.some((p) => Number(p.amount) === amount)) { ui.toast('该金额已存在'); return; }
    const prices = this.data.prices.concat({ amount, is_default: !this.data.prices.length }).sort((a, b) => a.amount - b.amount);
    this.setData({ prices, priceDraft: '' });
  },
  defaultPrice(e) {
    const index = Number(e.currentTarget.dataset.index);
    const prices = this.data.prices.map((p, i) => Object.assign({}, p, { is_default: i === index }));
    this.setData({ prices, 'form.default_amount': prices[index].amount });
  },
  removePrice(e) {
    const prices = this.data.prices.filter((_, i) => i !== Number(e.currentTarget.dataset.index));
    if (prices.length && !prices.some((p) => p.is_default)) prices[0].is_default = true;
    const def = prices.find((p) => p.is_default);
    this.setData({ prices, 'form.default_amount': def ? def.amount : this.data.form.default_amount });
  },
  insertMarkdown(e) {
    const snippets = { heading: '\n## 标题\n', bold: '**粗体文字**', list: '\n- 列表项目\n', link: '[链接文字](https://)', image: '\n![图片说明](图片地址)\n' };
    this.setData({ 'form.details_markdown': this.data.form.details_markdown + snippets[e.currentTarget.dataset.kind], previewHtml: '' });
  },
  previewMarkdown() {
    if (this.data.previewing) return;
    this.setData({ previewing: true });
    api.previewMarkdown(this.data.form.details_markdown).then((res) => this.setData({ previewHtml: res.html || '<p>暂无内容</p>' }))
      .catch(ui.error).finally(() => this.setData({ previewing: false }));
  },
  save() {
    if (this.data.saving || this.data.uploading || !this.data.ready) return;
    let payload;
    try { payload = forms.productPayload(this.data.form, this.data.images, this.data.prices); }
    catch (err) { ui.error(err); return; }
    this.setData({ saving: true });
    const task = this.data.isNew ? api.createProduct(payload) : api.updateProduct(this.data.id, payload);
    task.then(() => { ui.success('已保存'); setTimeout(() => wx.navigateBack(), 500); })
      .catch(ui.error).finally(() => this.setData({ saving: false }));
  },
});
