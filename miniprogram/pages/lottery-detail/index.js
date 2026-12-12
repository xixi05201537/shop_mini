const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

Page({
  data: {
    id: 0,
    loading: true,
    error: '',
    campaign: null,
    prizes: [],
    links: [],
    draws: [],
    tab: 'prizes',
  },

  onLoad(query) {
    this.setData({ id: Number(query.id || 0) });
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    return api
      .listLotteryCampaigns(true)
      .then((res) => {
        const found = (res.campaigns || []).find((c) => (c.campaign || {}).id === this.data.id);
        if (!found) {
          this.setData({ loading: false, error: '活动不存在' });
          return;
        }
        const prizes = (found.prizes || []).map((p) => {
          const total = p.stock_total || 0;
          const used = p.stock_used || 0;
          return {
            id: p.id,
            name: p.name || '未命名奖品',
            type: p.type,
            typeText: p.type === 'gift' ? '实物/权益' : '谢谢参与',
            weight: p.weight,
            stockText: total === 0 ? '不限量' : used + ' / ' + total,
            percent: total === 0 ? '' : Math.round((used / total) * 100) + '%',
            enabled: !!p.enabled,
            valueText: p.value_text || '',
          };
        });
        const links = (found.links || []).map((l) => ({
          id: l.id,
          label: l.label || '未命名链接',
          status: l.draw_status || 'unused',
          statusText: l.draw_status === 'drawn' ? '已抽' : l.draw_status === 'settled' ? '已兑现' : '未使用',
          prizeName: l.prize_name || '',
          token: l.token || '',
        }));
        const draws = (found.draws || []).map((d) => ({
          id: d.id,
          prizeName: d.prize_name || '谢谢参与',
          orderNo: d.order_no || (d.link_id ? '独立链接' : ''),
          status: d.status,
          statusText: fmt.statusText(d.status),
          badgeClass: fmt.statusBadgeClass(d.status),
          time: fmt.shortTime(d.drawn_at || d.created_at),
          canRetry: d.status === 'failed',
        }));
        this.setData({
          loading: false,
          error: '',
          campaign: found.campaign,
          prizes,
          links,
          draws,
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

  copyLink(e) {
    const token = e.currentTarget.dataset.token;
    if (!token) {
      ui.toast('没有可用链接');
      return;
    }
    const base = (getApp().globalData.baseUrl || '').replace(/\/+$/, '');
    ui.copy(base + '/lottery?t=' + token, '抽奖链接已复制');
  },

  retry(e) {
    const id = e.currentTarget.dataset.id;
    ui.loading('重试中');
    api
      .retryLotteryDraw(id)
      .then(() => {
        ui.hideLoading();
        ui.success('已重试');
        this.load();
      })
      .catch((err) => {
        ui.hideLoading();
        ui.error(err);
      });
  },
});
