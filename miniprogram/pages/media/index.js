const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');
const { assetUrl, uploadFile, downloadFile } = require('../../utils/request');
const { uploadedMedia } = require('../../utils/admin-forms');
const TYPES = ['', 'image', 'pdf', 'word', 'ppt', 'excel', 'text', 'zip'];

Page({
  data: {
    loading: true, error: '', items: [], total: 0, page: 1, hasMore: false, uploading: false,
    search: '', typeIndex: 0, typeLabels: ['全部类型', '图片', 'PDF', 'Word', 'PPT', 'Excel', '文本', '压缩包'],
  },
  onShow() { this.load(1, true); },
  onPullDownRefresh() { this.load(1, true).then(() => wx.stopPullDownRefresh()); },
  onReachBottom() { if (this.data.hasMore && !this._loading) this.load(this.data.page + 1, false); },
  onSearch(e) { this.setData({ search: e.detail.value }); },
  onType(e) { this.setData({ typeIndex: Number(e.detail.value) }); this.load(1, true); },
  search() { this.load(1, true); },
  reset() { this.setData({ search: '', typeIndex: 0 }); this.load(1, true); },
  load(page, replace) {
    // 页内并发加载只采用最新一次响应，避免搜索或刷新被旧列表覆盖。
    const generation = (this._generation || 0) + 1;
    this._generation = generation;
    this._loading = true;
    if (replace) this.setData({ loading: true, error: '' });
    return api.listMedia({ page, type: TYPES[this.data.typeIndex], search: this.data.search.trim() }).then((res) => {
      if (generation !== this._generation) return;
      const incoming = (res.media || []).map((m) => ({
        id: m.id, name: m.original_name || m.filename, filename: m.filename, format: m.format,
        url: assetUrl(m.url), rawUrl: m.url,
        isImage: /^(png|jpe?g|gif|webp)$/i.test(m.format || ''), local: (m.url || '').indexOf('/uploads/') === 0,
        size: formatSize(m.size), ratio: m.width && m.height ? m.width + '×' + m.height : '', time: fmt.shortTime(m.created_at),
      }));
      const items = replace ? incoming : this.data.items.concat(incoming);
      this.setData({ loading: false, error: '', items, total: res.total || 0, page, hasMore: items.length < (res.total || 0) });
    }).catch((err) => {
      if (generation === this._generation) this.setData({ loading: false, error: err.message || '加载失败' });
    }).finally(() => { if (generation === this._generation) this._loading = false; });
  },
  preview(e) {
    const item = this.data.items.find((m) => m.id === Number(e.currentTarget.dataset.id));
    if (!item) return;
    if (item.isImage) wx.previewImage({ current: item.url, urls: this.data.items.filter((m) => m.isImage).map((m) => m.url) });
    else if (/^(pdf|docx?|pptx?|xlsx?)$/i.test(item.format)) {
      ui.loading('下载文件');
      downloadFile({ url: item.rawUrl }).then((filePath) => wx.openDocument({ filePath, showMenu: true, fail: () => ui.toast('此文件暂不支持预览，可复制链接打开') }))
        .catch(ui.error).finally(ui.hideLoading);
    } else ui.copy(item.url, '文件链接已复制');
  },
  copyUrl(e) {
    const item = this.data.items.find((m) => m.id === Number(e.currentTarget.dataset.id));
    if (!item) return;
    wx.showActionSheet({ itemList: item.isImage ? ['完整链接', 'Markdown', '压缩图片链接'] : ['完整链接', 'Markdown'], success: (res) => {
      let value = item.url;
      if (res.tapIndex === 1) value = (item.isImage ? '!' : '') + '[' + item.name + '](' + item.url + ')';
      if (res.tapIndex === 2) value = assetUrl('/api/media/compressed/' + encodeURIComponent(item.filename));
      ui.copy(value, '已复制');
    } });
  },
  syncR2(e) {
    const id = Number(e.currentTarget.dataset.id);
    ui.confirm({ title: '同步至 R2', content: '使用后台已配置的 R2 存储创建一份资源副本，保留本地文件。', confirmText: '同步' }).then((yes) => {
      if (yes) api.syncMediaToR2(id).then(() => { ui.success('已同步'); this.load(1, true); }).catch(ui.error);
    });
  },
  remove(e) {
    const id = e.currentTarget.dataset.id;
    ui.confirm({ title: '删除资源', content: '正在引用此资源的商品或文章可能无法再显示它。', confirmText: '删除', danger: true }).then((yes) => {
      if (yes) api.deleteMedia(id).then(() => { ui.success('已删除'); this.load(1, true); }).catch(ui.error);
    });
  },
  pickAndUpload() {
    if (this.data.uploading) return;
    wx.chooseMedia({ count: 9, mediaType: ['image'], sourceType: ['album', 'camera'], success: (res) => this.uploadFiles((res.tempFiles || []).map((f) => f.tempFilePath)) });
  },
  pickDocument() {
    if (this.data.uploading) return;
    wx.chooseMessageFile({ count: 9, type: 'file', success: (res) => this.uploadFiles((res.tempFiles || []).map((f) => f.path)), fail: (err) => {
      if (!/cancel/i.test(err.errMsg || '')) ui.error(new Error('无法选择文件，请从微信会话选择受支持的文件'));
    } });
  },
  async uploadFiles(paths) {
    if (this.data.uploading || !paths.length) return;
    this.setData({ uploading: true });
    let done = 0;
    try {
      for (const path of paths) {
        uploadedMedia(await uploadFile({ url: '/api/admin/media', filePath: path, name: 'file' }));
        done += 1;
      }
      ui.toast('已上传 ' + done + ' 个文件');
    } catch (err) { ui.error(new Error('已完成 ' + done + ' 个。' + err.message)); }
    finally { this.setData({ uploading: false }); this.load(1, true); }
  },
});

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  return n < 1024 ? n + ' B' : n < 1024 * 1024 ? (n / 1024).toFixed(0) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';
}
