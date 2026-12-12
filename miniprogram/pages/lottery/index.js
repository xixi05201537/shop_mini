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
      .listLotteryCampaigns()
      .then((res) => {
        const rows = (res.campaigns || []).map((c) => ({
          id: c.id,
          name: c.name || '未命名活动',
          status: c.status,
          statusText: fmt.statusText(c.status),
          badgeClass: fmt.statusBadgeClass(c.status),
          trigger: c.trigger_type === 'order' ? '绑定订单付款' : '独立链接',
          minAmount: fmt.money(c.order_min_amount || 0),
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

  goDetail(e) {
    wx.navigateTo({ url: '/pages/lottery-detail/index?id=' + e.currentTarget.dataset.id });
  },

  goNew() {
    ui.confirm({
      title: '新建活动',
      content: '在手机上只支持查看和管理现有活动。新建活动需要配置奖品和中奖概率，建议在电脑后台操作。',
      confirmText: '知道了',
      cancelText: '关闭',
    });
  },
});
