const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');
const { assetUrl } = require('../../utils/request');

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
      .listProducts()
      .then((list) => {
        const rows = (list || []).map((p) => ({
          id: p.id,
          title: p.product_name || '未命名商品',
          slug: p.slug,
          status: p.status,
          statusText: p.status === 'published' ? '已发布' : '草稿',
          badgeClass: p.status === 'published' ? 'badge-published' : 'badge-draft',
          image: assetUrl(p.image_url || (p.images && JSON.parse(p.images || '[]')[0]) || ''),
          amount: fmt.money(p.default_amount || 0) + ' 起',
          isHome: !!p.is_home_default,
          hidden: !!p.hide_from_home,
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
    wx.navigateTo({ url: '/pages/product-edit/index?id=' + e.currentTarget.dataset.id });
  },

  goNew() {
    wx.navigateTo({ url: '/pages/product-edit/index' });
  },

  copyLink(e) {
    const slug = e.currentTarget.dataset.slug;
    if (!slug) {
      ui.toast('还没有链接');
      return;
    }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/' + slug, '商品链接已复制');
  },

  setHome(e) {
    const id = e.currentTarget.dataset.id;
    api
      .setHomeProduct(id)
      .then(() => {
        ui.success('已设为主页商品');
        this.load();
      })
      .catch(ui.error);
  },

  remove(e) {
    const id = e.currentTarget.dataset.id;
    ui.confirm({
      title: '删除商品',
      content: '删除后前台链接会失效，已产生的订单不受影响。',
      confirmText: '删除',
      danger: true,
    }).then((yes) => {
      if (!yes) return;
      api
        .deleteProduct(id)
        .then(() => {
          ui.success('已删除');
          this.load();
        })
        .catch(ui.error);
    });
  },
});
