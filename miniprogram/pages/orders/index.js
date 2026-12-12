const api = require('../../api/admin');
const orderUtil = require('../../utils/orders');
const ui = require('../../utils/ui');
const tabbar = require('../../utils/tabbar');

Page({
  data: {
    loading: true,
    loadingMore: false,
    error: '',

    filters: orderUtil.buildFilters(null),
    activeFilter: '',
    searchInput: '',
    search: '',
    archived: false,
    archiving: false,

    rows: [],
    total: 0,
    pageText: '第 1 / 1 页',
    searched: false,
  },

  _page: 1,
  _hasMore: true,
  _searchTimer: null,

  onLoad(query) {
    if (query && query.status) {
      this.setData({ activeFilter: query.status });
    }
  },

  onShow() {
    tabbar.sync(this.route, tabbar.getBadges());
    this.reload();
  },

  onPullDownRefresh() {
    this.reload(true).then(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    this.loadMore();
  },

  /** 工作台点「待支付」跳过来时，从外部切换筛选 */
  applyExternalFilter(status) {
    this.setData({ activeFilter: status || '' }, () => this.reload());
  },

  reload(silent) {
    this._page = 1;
    this._hasMore = true;
    if (!silent) this.setData({ loading: true, error: '' });
    return Promise.all([this.fetchPage(1, true), this.fetchCounts()])
      .then(() => {
        this.setData({ loading: false });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  fetchPage(page, replace) {
    return api
      .listOrders({
        status: this.data.activeFilter,
        search: this.data.search,
        archived: this.data.archived,
        page,
      })
      .then((res) => {
        const incoming = (res.orders || []).map(orderUtil.toRow);
        const rows = replace ? incoming : orderUtil.mergePages(this.data.rows, incoming);
        this._hasMore = orderUtil.hasMore(rows.length, res.total);
        this.setData({
          rows,
          total: res.total || 0,
          pageText: orderUtil.pageText(rows.length, res.total),
          searched: !!this.data.search,
        });
        return rows;
      });
  },

  /**
   * 筛选 chip 上的数字需要全量统计，但后端不提供聚合。
   * 取全部订单（最多 20 页 = 400 条）在本地统计，失败就退回当前筛选的 total。
   */
  fetchCounts() {
    return api
      .listOrders({ page: 1 })
      .then((res) => {
        const total = res.total || 0;
        if (total <= orderUtil.PER_PAGE) {
          const all = res.orders || [];
          this.setData({
            filters: orderUtil.buildFilters(orderUtil.countByStatus(all)),
          });
          return;
        }
        return api.listAllOrders(20).then((all) => {
          this.setData({
            filters: orderUtil.buildFilters(orderUtil.countByStatus(all)),
          });
        });
      })
      .catch(() => {
        // 统计失败不影响列表本身
      });
  },

  loadMore() {
    if (this.data.loadingMore || !this._hasMore || this.data.loading) return;
    this.setData({ loadingMore: true });
    this._page += 1;
    this.fetchPage(this._page, false)
      .catch((err) => {
        this._page -= 1;
        this._hasMore = true;
        ui.error(err);
      })
      .then(() => this.setData({ loadingMore: false }));
  },

  switchFilter(e) {
    const key = e.currentTarget.dataset.key;
    if (key === this.data.activeFilter) return;
    this.setData({ activeFilter: key }, () => this.reload());
  },

  onSearchInput(e) {
    const value = e.detail.value;
    this.setData({ searchInput: value });
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this.setData({ search: value.trim() }, () => this.reload());
    }, 420);
  },

  applySearch() {
    clearTimeout(this._searchTimer);
    this.setData({ search: (this.data.searchInput || '').trim() }, () => this.reload());
  },

  clearSearch() {
    clearTimeout(this._searchTimer);
    this.setData({ searchInput: '', search: '' }, () => this.reload());
  },

  toggleArchived() {
    this.setData({ archived: !this.data.archived }, () => this.reload());
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/order-detail/index?id=' + e.currentTarget.dataset.id });
  },

  archiveStale() {
    if (this.data.archiving) return;
    this.setData({ archiving: true });
    return ui.confirm({
      title: '归档未支付订单',
      content: '确定归档所有未归档的待支付订单吗？范围不受当前搜索、筛选或订单时间限制。归档后默认列表不再显示，可通过“显示归档”查看并取消归档。',
      confirmText: '归档',
    }).then((yes) => {
      if (!yes) return;
      ui.loading('归档中');
      return api
        .archivePendingOrders()
        .then((res) => {
          ui.hideLoading();
          ui.success('已归档 ' + (res.archived || 0) + ' 笔');
          return this.reload(true);
        })
        .catch((err) => {
          ui.hideLoading();
          ui.error(err);
        });
    }).then(() => this.setData({ archiving: false }));
  },

  goStats() {
    wx.navigateTo({ url: '/pages/stats/index' });
  },
});
