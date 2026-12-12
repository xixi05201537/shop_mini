Component({
  options: { multipleSlots: true },
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    back: { type: Boolean, value: true },
    /** 不显示返回箭头时，左侧可放一段文字（如「取消」） */
    leftText: { type: String, value: '' },
    /** 是否为固定头部让出等高的占位高度 */
    placeholder: { type: Boolean, value: true },
  },
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
  },
  lifetimes: {
    attached() {
      const sys = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const statusBarHeight = sys.statusBarHeight || 20;
      let navBarHeight = 44;
      try {
        const menu = wx.getMenuButtonBoundingClientRect();
        if (menu && menu.height) {
          // 胶囊上下留白对称，得到与原生一致的导航高度
          navBarHeight = (menu.top - statusBarHeight) * 2 + menu.height;
        }
      } catch (e) {
        navBarHeight = 44;
      }
      this.setData({ statusBarHeight, navBarHeight });
    },
  },
  methods: {
    onBack() {
      const pages = getCurrentPages();
      if (pages.length > 1) {
        wx.navigateBack();
      } else {
        wx.reLaunch({ url: '/pages/home/index' });
      }
    },
    onLeftTap() {
      this.triggerEvent('lefttap');
    },
  },
});
