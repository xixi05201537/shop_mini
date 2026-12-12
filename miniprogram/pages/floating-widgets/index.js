const api = require('../../api/admin');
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
      .listFloatingWidgets()
      .then((res) => {
        const rows = (res.widgets || []).map((w) => ({
          id: w.id,
          name: w.name || '未命名浮窗',
          text: w.text || '',
          enabled: !!w.enabled,
          position: POSITION_TEXT[w.position] || w.position || '未设置',
          shape: SHAPE_TEXT[w.shape] || w.shape || '',
          image: assetUrl(w.image || ''),
          link: w.link || '',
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
    wx.navigateTo({ url: '/pages/floating-widget-edit/index?id=' + e.currentTarget.dataset.id });
  },

  goNew() {
    wx.navigateTo({ url: '/pages/floating-widget-edit/index' });
  },

  remove(e) {
    const id = e.currentTarget.dataset.id;
    ui.confirm({
      title: '删除浮窗',
      content: '删除后前台不再显示这个浮窗。',
      confirmText: '删除',
      danger: true,
    }).then((yes) => {
      if (!yes) return;
      api
        .deleteFloatingWidget(id)
        .then(() => {
          ui.success('已删除');
          this.load();
        })
        .catch(ui.error);
    });
  },
});

const POSITION_TEXT = {
  'right-bottom': '右下角',
  'left-bottom': '左下角',
  'right-middle': '右侧居中',
  'left-middle': '左侧居中',
};

const SHAPE_TEXT = {
  rounded: '圆角',
  circle: '圆形',
  square: '方形',
  pill: '胶囊',
};
