const api = require('../../api/admin');
const sel = require('../../utils/selection');
const ui = require('../../utils/ui');
const tabbar = require('../../utils/tabbar');

Page({
  data: {
    loading: true,
    error: '',
    cards: [],
    summary: { listCount: 0, publishedCount: 0, pendingCount: 0, confirmedCount: 0 },
    tab: 'lists',
    // 全部提交（跨选品单汇总）
    allSubs: [],
    subFilter: 'pending',
    filteredSubs: [],
  },

  onShow() {
    tabbar.sync(this.route, tabbar.getBadges());
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    return api
      .listSelectionLists()
      .then((res) => {
        const lists = res.lists || [];
        // 每个选品单的提交需要单独查，与工作台同样的策略
        return Promise.all(
          lists.map((l) => api.listSelectionSubmissions(l.id))
        ).then((results) => {
          const subsByList = {};
          const allSubs = [];
          lists.forEach((l, i) => {
            const subs = results[i].submissions || [];
            subsByList[l.id] = subs;
            subs.forEach((s) => allSubs.push(Object.assign({}, s, { listTitle: l.title || '未命名选品单', list_id: l.id })));
          });
          const cards = sel.buildListCards(lists, subsByList);
          const summary = sel.summarize(lists, subsByList);
          tabbar.setBadges({ selection: summary.pendingCount });
          tabbar.sync(this.route, tabbar.getBadges());
          this.setData({
            loading: false,
            error: '',
            cards,
            summary,
            allSubs,
          });
          this.applySubFilter();
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  switchSubFilter(e) {
    this.setData({ subFilter: e.currentTarget.dataset.key }, () => this.applySubFilter());
  },

  applySubFilter() {
    const filter = this.data.subFilter;
    const rows = sel.buildSubmissionRows(
      this.data.allSubs
        .filter((s) => (filter === 'all' ? true : s.status === filter))
        .sort((a, b) => b.id - a.id)
    );
    this.setData({ filteredSubs: rows });
  },

  goList(e) {
    wx.navigateTo({ url: '/pages/selection-detail/index?id=' + e.currentTarget.dataset.id });
  },

  goSubmission(e) {
    const sub = this.data.allSubs.find((s) => Number(s.id) === Number(e.currentTarget.dataset.id));
    if (!sub) return;
    wx.navigateTo({ url: '/pages/selection-detail/index?submissionId=' + sub.id + '&listId=' + sub.list_id });
  },

  copyShare(e) {
    const slug = e.currentTarget.dataset.slug;
    if (!slug) {
      ui.toast('这张选品单还没有链接，先在后台发布');
      return;
    }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/s/' + slug, '客户链接已复制');
  },
});
