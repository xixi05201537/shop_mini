const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

Page({
  data: { loading: true, error: '', rows: [] },

  onShow() {
    this.load();
  },
  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    return api
      .listArticles()
      .then((list) => {
        const rows = (list || []).map((a) => ({
          id: a.id,
          title: a.title || '无标题',
          slug: a.slug,
          status: a.status,
          statusText: a.status === 'published' ? '已发布' : '草稿',
          badgeClass: a.status === 'published' ? 'badge-published' : 'badge-draft',
          pinned: !!a.pinned_at,
          inBlog: !!a.show_in_blog,
          publishedAt: a.published_at ? fmt.shortTime(a.published_at) : '未发布',
        }));
        this.setData({ loading: false, error: '', rows });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err && err.code === 'NETWORK' ? '连不上服务器' : (err.message || '加载失败'),
        });
      });
  },

  goEdit(e) {
    wx.navigateTo({ url: '/pages/article-edit/index?id=' + e.currentTarget.dataset.id });
  },

  goNew() {
    wx.navigateTo({ url: '/pages/article-edit/index' });
  },

  copyLink(e) {
    const slug = e.currentTarget.dataset.slug;
    if (!slug) {
      ui.toast('还没有链接');
      return;
    }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/articles/' + slug, '文章链接已复制');
  },

  togglePin(e) {
    const id = e.currentTarget.dataset.id;
    const pinned = e.currentTarget.dataset.pinned === 'true';
    api
      .pinArticle(id, !pinned)
      .then(() => {
        ui.success(!pinned ? '已置顶' : '已取消置顶');
        this.load();
      })
      .catch(ui.error);
  },

  remove(e) {
    const id = e.currentTarget.dataset.id;
    ui.confirm({ title: '删除文章', content: '删除后前台链接会失效。', confirmText: '删除', danger: true }).then(
      (yes) => {
        if (!yes) return;
        api
          .deleteArticle(id)
          .then(() => {
            ui.success('已删除');
            this.load();
          })
          .catch(ui.error);
      }
    );
  },
});
