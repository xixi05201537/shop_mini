const api = require('../../api/admin');
const vouchers = require('../../utils/vouchers');
const ui = require('../../utils/ui');
const { assetUrl, uploadFile, compressImage } = require('../../utils/request');
const { uploadedMedia } = require('../../utils/admin-forms');

/** 上传失败时的单张重试上限，避免网络抖动时一直卡住 */
const UPLOAD_CONCURRENCY = 3;

Page({
  data: {
    billId: 0,
    billName: '',
    loading: true,
    error: '',

    categories: [],
    activeId: '',
    activeName: '',
    items: [],
    previews: [],

    /** 当前分类的图片张数 / 全部张数 */
    activeCount: 0,
    totalCount: 0,

    /** 上传进度：0 表示没有在传 */
    uploading: false,
    uploadDone: 0,
    uploadTotal: 0,
    /** 整体百分比 0-100 */
    uploadPercent: 0,
    /** 每张的状态，用于进度条下的细条 */
    uploadItems: [],
    /** 失败的临时路径，可重试 */
    uploadFailed: [],
    /** 第一条失败原因，直接显示给用户看 */
    uploadError: '',

    /** 底部弹层：newCategory / renameCategory */
    sheet: '',
    sheetValue: '',
    sheetError: '',

    /** 大图查看 */
    viewerOpen: false,
    viewerIndex: 0,
    viewerSrc: '',
    viewerUrls: [],

    /** 资源库选择 */
    libraryOpen: false,
    libraryBusy: false,
    library: [],
    libraryTotal: 0,
    libraryPage: 0,
    librarySearch: '',
    libraryError: '',
  },

  onLoad(query) {
    const billId = Number(query && query.id);
    if (!billId) {
      this.setData({ loading: false, error: '缺少账单信息' });
      return;
    }
    this.setData({ billId });
    this.loadBillName();
    this.loadVouchers();
  },

  onShow() {
    // 从资源库/相册回来时数据可能已变，重新读一次
    if (this.data.billId && !this.data.loading) this.loadVouchers();
  },

  onPullDownRefresh() {
    this.loadVouchers();
    wx.stopPullDownRefresh();
  },

  /** 账单名只用来在页头交代归属，取不到不影响使用 */
  loadBillName() {
    api.getBill(this.data.billId)
      .then((b) => this.setData({ billName: b && b.name ? b.name : '账单' }))
      .catch(() => this.setData({ billName: '账单' }));
  },

  loadVouchers() {
    let data;
    try {
      data = vouchers.read(this.data.billId);
    } catch (e) {
      this.setData({ loading: false, error: '读取凭证失败' });
      return;
    }
    const totalCount = vouchers.countAll(data);
    // 当前分类被删掉时，退回第一个
    let activeId = this.data.activeId;
    if (activeId && !vouchers.findCategory(data, activeId)) activeId = '';
    if (!activeId && data.categories.length) activeId = data.categories[0].id;

    this.applyData(data, activeId, totalCount, { loading: false, error: '' });
  },

  applyData(data, activeId, totalCount, extra) {
    const active = activeId ? vouchers.findCategory(data, activeId) : null;
    // 存储里只有相对地址，渲染前补出完整 src；模板直接用 item.src
    const items = (active ? active.items : []).map((it) => ({
      id: it.id,
      url: it.url,
      src: assetUrl(it.url),
    }));
    this.setData(Object.assign({
      categories: data.categories,
      activeId: activeId || '',
      activeName: active ? active.name : '',
      items,
      previews: items.map((it) => it.src),
      activeCount: items.length,
      totalCount: typeof totalCount === 'number' ? totalCount : vouchers.countAll(data),
    }, extra || {}));
  },

  /* ---------------- 分类 ---------------- */

  switchCategory(e) {
    const id = e.currentTarget.dataset.id;
    if (!id || id === this.data.activeId) return;
    const data = vouchers.read(this.data.billId);
    this.applyData(data, id, vouchers.countAll(data));
  },

  openNewCategory() {
    this.setData({ sheet: 'new', sheetValue: '', sheetError: '' });
  },

  openRenameCategory() {
    if (!this.data.activeId) return;
    this.setData({ sheet: 'rename', sheetValue: this.data.activeName, sheetError: '' });
  },

  closeSheet() {
    this.setData({ sheet: '', sheetValue: '', sheetError: '' });
  },

  onSheetInput(e) {
    this.setData({ sheetValue: e.detail.value, sheetError: '' });
  },

  submitSheet() {
    const name = this.data.sheetValue;
    try {
      if (this.data.sheet === 'new') {
        const category = vouchers.addCategory(this.data.billId, name);
        const data = vouchers.read(this.data.billId);
        this.setData({ sheet: '', sheetValue: '' });
        this.applyData(data, category.id, vouchers.countAll(data));
        ui.success('分类已创建');
      } else if (this.data.sheet === 'rename') {
        const data = vouchers.renameCategory(this.data.billId, this.data.activeId, name);
        this.setData({ sheet: '', sheetValue: '' });
        this.applyData(data, this.data.activeId, vouchers.countAll(data));
        ui.success('已改名');
      }
    } catch (err) {
      this.setData({ sheetError: err.message || '操作失败' });
    }
  },

  /** 删分类会连图片一起删，必须说清楚再执行 */
  removeCategory() {
    if (!this.data.activeId) return;
    const count = this.data.activeCount;
    ui.confirm({
      title: '删除分类',
      content: count > 0
        ? '「' + this.data.activeName + '」里的 ' + count + ' 张图片会一起删掉，无法恢复。'
        : '确定删除「' + this.data.activeName + '」？',
      confirmText: '删除',
      danger: true,
    }).then((yes) => {
      if (!yes) return;
      try {
        const data = vouchers.removeCategory(this.data.billId, this.data.activeId);
        const next = data.categories.length ? data.categories[0].id : '';
        this.applyData(data, next, vouchers.countAll(data));
        ui.success('已删除');
      } catch (err) {
        ui.error(err);
      }
    });
  },

  /* ---------------- 上传 ---------------- */

  /**
   * 三选一：拍照 / 相册 / 资源库。
   * 拍照和相册都走 wx.chooseMedia，只是 sourceType 不同，
   * 这样「拍照」是一个明确的入口，不用在系统弹窗里再找一次。
   */
  pickSource() {
    if (this.data.uploading) return;
    if (!this.data.activeId) {
      ui.toast('先新建一个分类');
      return;
    }
    wx.showActionSheet({
      itemList: ['拍照', '从相册选', '从资源库选'],
      success: (res) => {
        if (res.tapIndex === 0) this.chooseImages(['camera']);
        else if (res.tapIndex === 1) this.chooseImages(['album']);
        else this.openLibrary();
      },
    });
  },

  chooseImages(sourceType) {
    wx.chooseMedia({
      count: 9,
      mediaType: ['image'],
      sourceType,
      camera: 'back',
      success: (res) => this.uploadFiles((res.tempFiles || []).map((f) => f.tempFilePath)),
    });
  },

  /**
   * 逐张上传并实时写入分类，中途失败已成功的不会丢。
   *
   * 每张流程：压缩 → 上传（带字节进度）→ 写入分类 → 刷新网格。
   * 并发 3 张，既快又不会把弱网打爆。
   */
  uploadFiles(paths) {
    const list = (paths || []).filter(Boolean);
    if (!list.length) return;
    if (this._uploadingBatch) return;

    this._uploadingBatch = true;
    const categoryId = this.data.activeId;
    // 按序号记录每张的状态：pending / compressing / uploading / done / failed
    const states = list.map(() => ({ status: 'pending', progress: 0 }));
    this.setData({
      uploading: true,
      uploadDone: 0,
      uploadTotal: list.length,
      uploadPercent: 0,
      uploadItems: states.map((s, i) => ({ index: i, status: s.status, progress: 0 })),
      uploadFailed: [],
    });

    let cursor = 0;
    let done = 0;
    const failedPaths = [];
    let uploadError = '';

    const patchItem = (index, status, progress) => {
      this.setData({
        ['uploadItems[' + index + '].status']: status,
        ['uploadItems[' + index + '].progress']: progress || 0,
      });
    };

    /** 整体进度：已完成张数 + 正在传那几张的平均字节进度 */
    const refreshPercent = () => {
      const total = list.length;
      let acc = done;
      states.forEach((s) => {
        if (s.status === 'uploading') acc += (s.progress || 0) / 100;
      });
      this.setData({ uploadPercent: Math.min(100, Math.round((acc / total) * 100)) });
    };

    const runOne = () => {
      if (cursor >= list.length) return Promise.resolve();
      const index = cursor;
      const path = list[index];
      cursor += 1;

      patchItem(index, 'compressing', 0);
      // 先压缩再上传，收据照片不需要原图分辨率
      return compressImage(path, { quality: 80, width: 1600 })
        .then((compressed) => {
          patchItem(index, 'uploading', 0);
          return uploadFile({
            url: '/api/admin/media',
            filePath: compressed,
            name: 'file',
            onProgress: (p) => {
              states[index].progress = p;
              this.setData({ ['uploadItems[' + index + '].progress']: p });
              refreshPercent();
            },
          });
        })
        .then((res) => {
          const media = uploadedMedia(res);
          vouchers.addImages(this.data.billId, categoryId, [media.url]);
          states[index].status = 'done';
          done += 1;
          patchItem(index, 'done', 100);
          // 每传完一张就刷新，用户能立刻看到
          const data = vouchers.read(this.data.billId);
          this.applyData(data, this.data.activeId, vouchers.countAll(data));
          this.setData({ uploadDone: done });
        })
        .catch((err) => {
          states[index].status = 'failed';
          failedPaths.push(path);
          patchItem(index, 'failed', 0);
          // 留住第一条失败原因：上传失败最常见的是域名/证书/权限，得让人看见
          if (!uploadError) {
            uploadError = (err && (err.message || err.errMsg)) || '上传失败';
          }
        })
        .then(() => {
          refreshPercent();
          return runOne();
        });
    };

    const workers = [];
    for (let i = 0; i < Math.min(UPLOAD_CONCURRENCY, list.length); i += 1) {
      workers.push(runOne());
    }

    Promise.all(workers).then(() => {
      this._uploadingBatch = false;
      const failed = failedPaths.length;
      this.setData({ uploading: false, uploadDone: 0, uploadTotal: 0, uploadPercent: 0 });
      if (failed === 0) {
        ui.success('已上传 ' + done + ' 张');
        this.setData({ uploadItems: [], uploadFailed: [] });
        return;
      }
      // 有失败的就留在页面上让用户点重试，同时把原因写出来
      this.setData({ uploadFailed: failedPaths.slice(), uploadError });
      if (done === 0) ui.toast('全部上传失败，可点重试');
      else ui.toast('已上传 ' + done + ' 张，' + failed + ' 张失败');
    });
  },

  /** 只重传失败的那几张 */
  retryFailed() {
    const list = (this.data.uploadFailed || []).slice();
    if (!list.length) return;
    this.setData({ uploadFailed: [] });
    this.uploadFiles(list);
  },

  dismissFailed() {
    this.setData({ uploadFailed: [], uploadItems: [] });
  },

  /* ---------------- 大图 ---------------- */

  previewImage(e) {
    const index = Number(e.currentTarget.dataset.index);
    const item = this.data.items[index];
    if (!item) return;
    this.setData({
      viewerOpen: true,
      viewerIndex: index,
      viewerSrc: item.src || assetUrl(item.url),
      viewerUrls: this.data.previews,
    });
  },

  closeViewer() {
    this.setData({ viewerOpen: false });
  },

  viewerPrev() {
    const i = this.data.viewerIndex;
    if (i <= 0) return;
    const item = this.data.items[i - 1];
    if (!item) return;
    this.setData({ viewerIndex: i - 1, viewerSrc: item.src || assetUrl(item.url) });
  },

  viewerNext() {
    const i = this.data.viewerIndex;
    if (i >= this.data.items.length - 1) return;
    const item = this.data.items[i + 1];
    if (!item) return;
    this.setData({ viewerIndex: i + 1, viewerSrc: item.src || assetUrl(item.url) });
  },

  removeCurrentImage() {
    const item = this.data.items[this.data.viewerIndex];
    if (!item) return;
    ui.confirm({
      title: '删除图片',
      content: '只删这张图片，分类和其他图片不受影响。',
      confirmText: '删除',
      danger: true,
    }).then((yes) => {
      if (!yes) return;
      try {
        // 记住删的是第几张，删完停在相邻那张，不要跳回第一张
        const removedAt = this.data.viewerIndex;
        const data = vouchers.removeImage(this.data.billId, this.data.activeId, item.id);
        const remaining = vouchers.findCategory(data, this.data.activeId);
        const left = remaining ? remaining.items.length : 0;
        this.applyData(data, this.data.activeId, vouchers.countAll(data));
        if (left > 0) {
          const nextIndex = Math.min(removedAt, left - 1);
          const next = this.data.items[nextIndex];
          this.setData({
            viewerIndex: nextIndex,
            viewerSrc: next ? (next.src || assetUrl(next.url)) : '',
          });
        } else {
          this.setData({ viewerOpen: false, viewerIndex: 0, viewerSrc: '' });
        }
        ui.success('已删除');
      } catch (err) {
        ui.error(err);
      }
    });
  },

  /* ---------------- 资源库 ---------------- */

  openLibrary() {
    if (!this.data.activeId) {
      ui.toast('先新建一个分类');
      return;
    }
    this.setData({ libraryOpen: true, library: [], libraryTotal: 0, libraryPage: 0, libraryError: '' });
    this.loadLibrary(true);
  },

  closeLibrary() {
    this.setData({ libraryOpen: false });
  },

  onLibrarySearch(e) {
    this.setData({ librarySearch: e.detail.value });
  },

  searchLibrary() {
    this.loadLibrary(true);
  },

  moreLibrary() {
    if (this.data.library.length < this.data.libraryTotal) this.loadLibrary(false);
  },

  loadLibrary(reset) {
    if (this.data.libraryBusy) return;
    const page = reset ? 1 : this.data.libraryPage + 1;
    this.setData({ libraryBusy: true, libraryError: '' });
    api.listMedia({ page, type: 'image', search: this.data.librarySearch.trim() })
      .then((res) => {
        const incoming = (res.media || []).map((m) => ({
          id: m.id,
          url: m.url,
          src: assetUrl(m.url),
          name: m.original_name || m.filename || '',
        }));
        this.setData({
          libraryBusy: false,
          libraryPage: page,
          libraryTotal: res.total || 0,
          library: reset ? incoming : this.data.library.concat(incoming),
        });
      })
      .catch((err) => this.setData({ libraryBusy: false, libraryError: err.message || '加载失败' }));
  },

  /** 从资源库选：选中即加入当前分类，可以连续选多张 */
  pickFromLibrary(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    try {
      const res = vouchers.addImages(this.data.billId, this.data.activeId, [url]);
      if (res.added === 0) {
        ui.toast('这张已经在分类里了');
        return;
      }
      this.applyData(res.data, this.data.activeId, vouchers.countAll(res.data));
      ui.toast('已加入');
    } catch (err) {
      ui.error(err);
    }
  },

  noop() {},
});
