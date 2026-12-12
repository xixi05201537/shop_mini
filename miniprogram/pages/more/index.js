const auth = require('../../utils/auth');
const ui = require('../../utils/ui');
const tabbar = require('../../utils/tabbar');
const { baseUrl } = require('../../utils/request');

const GROUPS = [
  {
    title: '内容',
    items: [
      { key: 'products', label: '商品', desc: '价格、图片、上下架', url: '/pages/products/index' },
      { key: 'media', label: '资源库', desc: '上传图片、统一管理', url: '/pages/media/index' },
      { key: 'articles', label: '文章', desc: '博客与公告', url: '/pages/articles/index' },
      { key: 'notifications', label: '通知', desc: '站点公告推送', url: '/pages/notifications/index' },
    ],
  },
  {
    title: '经营',
    items: [
      { key: 'bills', label: '记账', desc: '简单记、收支统计与账单', url: '/pages/simple/index' },
      { key: 'payment-slips', label: '付款单', desc: '专属付款链接', url: '/pages/payment-slips/index' },
      { key: 'profiles', label: '资料夹', desc: '按买家归档资料', url: '/pages/profiles/index' },
      { key: 'lottery', label: '抽奖', desc: '活动、奖品与记录', url: '/pages/lottery/index' },
    ],
  },
  {
    title: '站点',
    items: [
      { key: 'home-config', label: '首页配置', desc: '首屏文案与展示', url: '/pages/home-config/index' },
      { key: 'floating-widgets', label: '浮窗', desc: '悬浮按钮与链接', url: '/pages/floating-widgets/index' },
      { key: 'stats', label: '数据统计', desc: '销售、访客与来源', url: '/pages/stats/index' },
    ],
  },
  {
    title: '系统',
    items: [
      { key: 'settings', label: '系统设置', desc: 'PayPal、站点、账号', url: '/pages/settings/index' },
    ],
  },
];

Page({
  data: {
    groups: GROUPS,
    username: '',
    server: '',
    showServer: false,
    serverInput: '',
  },

  onShow() {
    tabbar.sync(this.route, tabbar.getBadges());
    this.setData({
      username: getApp().globalData.username || wx.getStorageSync('misaki_username') || '',
      server: baseUrl(),
      serverInput: baseUrl(),
    });
  },

  go(e) {
    const url = e.currentTarget.dataset.url;
    if (tabbar.TAB_INDEX[url] !== undefined) return wx.switchTab({ url });
    if (url) wx.navigateTo({ url });
  },

  toggleServer() {
    this.setData({ showServer: !this.data.showServer, serverInput: baseUrl() });
  },

  onServerInput(e) {
    this.setData({ serverInput: e.detail.value });
  },

  saveServer() {
    let url = (this.data.serverInput || '').trim();
    if (!url) {
      ui.toast('请填写服务器地址');
      return;
    }
    if (!/^https?:\/\//.test(url)) url = 'https://' + url;
    url = url.replace(/\/+$/, '');
    getApp().setBaseUrl(url);
    this.setData({ server: url, showServer: false });
    ui.success('已保存');
    auth.probeSession().then((state) => {
      if (!state.ok) {
        ui.toast('还没登录，请重新登录');
        wx.reLaunch({ url: '/pages/login/index' });
      }
    });
  },

  logout() {
    ui.confirm({
      title: '退出登录',
      content: '退出后需要重新输入账号密码。',
      confirmText: '退出',
      danger: true,
    }).then((yes) => {
      if (!yes) return;
      auth.logout().catch(ui.error).then(() => {
        wx.reLaunch({ url: '/pages/login/index' });
      });
    });
  },
});
