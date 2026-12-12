Component({
  data: {
    selected: 0,
    list: [
      { pagePath: '/pages/home/index', text: '工作台', icon: '/assets/tab/home' },
      { pagePath: '/pages/orders/index', text: '订单', icon: '/assets/tab/orders', badge: 0 },
      { pagePath: '/pages/selection/index', text: '选品', icon: '/assets/tab/selection', badge: 0 },
      { pagePath: '/pages/more/index', text: '更多', icon: '/assets/tab/more' },
    ],
  },

  methods: {
    switchTab(e) {
      const { path } = e.currentTarget.dataset;
      wx.switchTab({ url: path });
    },

    /** 页面 onShow 时调用，同步高亮项与角标 */
    setState(selected, badges) {
      const list = this.data.list.map((item, i) => {
        const next = Object.assign({}, item, { selected: i === selected });
        if (badges && item.pagePath === '/pages/orders/index') next.badge = badges.orders || 0;
        if (badges && item.pagePath === '/pages/selection/index') next.badge = badges.selection || 0;
        return next;
      });
      this.setData({ selected, list });
    },
  },
});
