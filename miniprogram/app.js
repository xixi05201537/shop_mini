const auth = require('./utils/auth');
const { clearSession, clearPendingToken } = require('./utils/request');

App({
  globalData: {
    /** 后端站点地址，可在「更多 → 服务器设置」里改 */
    baseUrl: wx.getStorageSync('misaki_base_url') || '',
    /** 用户名显示缓存；正式会话由登录入口请求后端确认 */
    username: wx.getStorageSync('misaki_username') || '',
  },

  onLaunch() {
    clearPendingToken();
    auth.onUnauthorized(() => {
      wx.reLaunch({ url: '/pages/login/index' });
    });
  },

  /** 切换服务器时清理会话，避免向新服务器发送旧 token */
  setBaseUrl(url) {
    if (url !== this.globalData.baseUrl) clearSession();
    this.globalData.baseUrl = url;
    wx.setStorageSync('misaki_base_url', url);
  },
});
