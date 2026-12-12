const api = require('../../api/admin');
const ui = require('../../utils/ui');
const { assetUrl, uploadFile } = require('../../utils/request');
const { uploadedMedia } = require('../../utils/admin-forms');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    value: { type: Array, value: [], observer(value) {
      this.setData({ previews: (value || []).map((url) => ({ url, src: assetUrl(url) })) });
    } },
    compact: { type: Boolean, value: false },
    disabled: { type: Boolean, value: false },
  },
  data: { previews: [], urlDraft: '', uploading: false, open: false, busy: false, library: [], total: 0, page: 0, search: '', error: '' },
  methods: {
    emit(value) { this.triggerEvent('change', { value }); },
    onUrl(e) { this.setData({ urlDraft: e.detail.value }); },
    append(url) {
      const value = this.properties.value || [];
      if (value.indexOf(url) >= 0) { ui.toast('这张图片已添加'); return; }
      this.emit(this.properties.compact ? [url] : value.concat(url));
    },
    addUrl() {
      if (this.properties.disabled || this.data.uploading) return;
      const url = this.data.urlDraft.trim();
      if (!url) return;
      if (!/^https?:\/\//i.test(url) && !/^\/(?!\/)/.test(url)) { ui.toast('请输入 HTTPS 图片地址或站内路径'); return; }
      this.append(url);
      this.setData({ urlDraft: '' });
    },
    pasteUrl() {
      wx.getClipboardData({ success: (res) => { this.setData({ urlDraft: res.data || '' }); this.addUrl(); } });
    },
    remove(e) {
      if (this.properties.disabled || this.data.uploading) return;
      const value = this.properties.value.slice();
      value.splice(Number(e.currentTarget.dataset.index), 1);
      this.emit(value);
    },
    move(e) {
      if (this.properties.disabled || this.data.uploading) return;
      const value = this.properties.value.slice();
      const i = Number(e.currentTarget.dataset.index);
      const target = e.currentTarget.dataset.cover ? 0 : i - 1;
      if (i <= 0) return;
      value.splice(target, 0, value.splice(i, 1)[0]);
      this.emit(value);
    },
    preview(e) {
      wx.previewImage({ current: e.currentTarget.dataset.src, urls: this.data.previews.map((v) => v.src) });
    },
    chooseUpload() {
      if (this.data.uploading || this.properties.disabled) return;
      wx.chooseMedia({ count: 9, mediaType: ['image'], sourceType: ['album', 'camera'], success: async (res) => {
        this.setData({ uploading: true });
        this.triggerEvent('busy', { value: true });
        let added = this.properties.value.slice();
        try {
          for (const f of res.tempFiles || []) {
            const m = uploadedMedia(await uploadFile({ url: '/api/admin/media', filePath: f.tempFilePath, name: 'file' }));
            if (added.indexOf(m.url) < 0) added = added.concat(m.url);
            this.emit(added);
          }
        } catch (err) { ui.error(err); }
        finally { this.setData({ uploading: false }); this.triggerEvent('busy', { value: false }); }
      } });
    },
    openLibrary() {
      if (this.properties.disabled || this.data.uploading) return;
      this.setData({ open: true, library: [], total: 0, page: 0, error: '' });
      this.loadLibrary(true);
    },
    closeLibrary() { this.setData({ open: false }); },
    onSearch(e) { this.setData({ search: e.detail.value }); },
    searchLibrary() { this.loadLibrary(true); },
    moreLibrary() { if (this.data.library.length < this.data.total) this.loadLibrary(false); },
    loadLibrary(reset) {
      if (this.data.busy) return;
      const page = reset ? 1 : this.data.page + 1;
      this.setData({ busy: true, error: '' });
      api.listMedia({ page, type: 'image', search: this.data.search.trim() }).then((res) => {
        const incoming = (res.media || []).map((m) => ({ id: m.id, url: m.url, src: assetUrl(m.url), name: m.original_name || m.filename }));
        this.setData({ busy: false, page, total: res.total || 0, library: reset ? incoming : this.data.library.concat(incoming) });
      }).catch((err) => this.setData({ busy: false, error: err.message || '加载图片失败' }));
    },
    select(e) {
      if (this.properties.disabled) return;
      this.append(e.currentTarget.dataset.url);
      this.closeLibrary();
    },
    noop() {},
  },
});
