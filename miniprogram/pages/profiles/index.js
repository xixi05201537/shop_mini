const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

Page({
  data: {
    loading: true,
    error: '',
    rows: [],
    total: 0,
    page: 1,
    hasMore: false,
    search: '',
    searchInput: '',
  },

  _timer: null,

  onLoad(query) {
    if (query && query.search) {
      this.setData({ search: query.search, searchInput: query.search });
    }
  },

  onShow() {
    this.load(1, true);
  },

  onPullDownRefresh() {
    this.load(1, true).then(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      this.load(this.data.page + 1, false);
    }
  },

  load(page, replace) {
    this.setData({ loading: true, error: '' });
    return api
      .listProfiles({ page, search: this.data.search })
      .then((res) => {
        const incoming = (res.profiles || []).map((p) => ({
          id: p.id,
          title: p.title || '未命名资料夹',
          intro: p.intro || '',
          note: p.note || '',
          orderCount: p.order_count || 0,
          fileCount: p.file_count || 0,
          updated: fmt.shortTime(p.updated_at),
        }));
        const rows = replace ? incoming : this.data.rows.concat(incoming);
        this.setData({
          loading: false,
          error: '',
          rows,
          total: res.total || 0,
          page: res.page,
          hasMore: res.page < res.total_pages,
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  onSearchInput(e) {
    const value = e.detail.value;
    this.setData({ searchInput: value });
    clearTimeout(this._timer);
    this._timer = setTimeout(() => {
      this.setData({ search: value.trim() }, () => this.load(1, true));
    }, 420);
  },

  submitSearch() {
    clearTimeout(this._timer);
    this.setData({ search: (this.data.searchInput || '').trim() }, () => this.load(1, true));
  },

  goDetail(e) {
    const row = this.data.rows.find((r) => Number(r.id) === Number(e.currentTarget.dataset.id));
    wx.navigateTo({ url: '/pages/profile-detail/index?id=' + e.currentTarget.dataset.id + '&title=' + encodeURIComponent(row ? row.title : '') });
  },
});
