const auth = require('../../utils/auth');
const ui = require('../../utils/ui');
const { baseUrl, clearPendingToken } = require('../../utils/request');

Page({
  /** 阻止设置面板内部的点击冒泡到遮罩 */
  noop() {},

  data: {
    username: '',
    password: '',
    submitting: false,
    error: '',
    need2FA: false,
    code: '',
    server: '',
    showServer: false,
    serverInput: '',
    checking: true,
  },

  onLoad() {
    this.setData({
      server: baseUrl(),
      serverInput: baseUrl(),
      username: wx.getStorageSync('misaki_username') || '',
    });
    // 已有有效会话就直接进工作台
    auth.probeSession().then((state) => {
      if (state.ok) {
        this.enterApp();
        return;
      }
      this.setData({
        checking: false,
        need2FA: state.state === 'twoFactor',
        error: state.message || (baseUrl() ? '' : '请先设置已部署的 HTTPS 服务器地址'),
      });
    });
  },

  onUsername(e) {
    this.setData({ username: e.detail.value, error: '' });
  },
  onPassword(e) {
    this.setData({ password: e.detail.value, error: '' });
  },
  onCode(e) {
    this.setData({ code: e.detail.value, error: '' });
  },

  submit() {
    if (this.data.submitting || this.data.checking) return;
    if (!baseUrl()) { this.setData({ error: '请先设置服务器地址' }); return; }
    const username = this.data.username.trim();
    const password = this.data.password;
    if (!username || !password) {
      this.setData({ error: '请填写账号和密码' });
      return;
    }
    this.setData({ submitting: true, error: '' });
    auth
      .login(username, password)
      .then((state) => {
        this.setData({ submitting: false });
        if (state.state === 'twoFactor') {
          this.setData({ need2FA: true, password: '', code: '' });
          return;
        }
        this.enterApp();
      })
      .catch((err) => {
        this.setData({
          submitting: false,
          error: (err && err.message) || '账号或密码不正确',
        });
      });
  },

  submit2FA() {
    if (this.data.submitting) return;
    const code = this.data.code.trim();
    if (!code) {
      this.setData({ error: '请输入动态码或恢复码' });
      return;
    }
    this.setData({ submitting: true, error: '' });
    auth
      .verifyTwoFactor(code)
      .then(() => {
        this.setData({ submitting: false });
        this.enterApp();
      })
      .catch((err) => {
        this.setData({ submitting: false, code: '', need2FA: err.state !== 'anonymous', error: err.message || '验证码不正确，或已过期' });
      });
  },

  backToPassword() {
    if (this.data.submitting) return;
    clearPendingToken();
    this.setData({ need2FA: false, password: '', code: '', error: '' });
  },

  enterApp() {
    wx.reLaunch({ url: '/pages/home/index' });
  },

  toggleServer() {
    this.setData({ showServer: !this.data.showServer, serverInput: baseUrl() });
  },

  onServerInput(e) {
    this.setData({ serverInput: e.detail.value });
  },

  saveServer() {
    if (this.data.submitting || this.data.checking) return;
    let url = (this.data.serverInput || '').trim();
    if (!url) {
      ui.toast('请填写服务器地址');
      return;
    }
    if (!/^https?:\/\//.test(url)) url = 'https://' + url;
    url = url.replace(/\/+$/, '');
    getApp().setBaseUrl(url);
    this.setData({ server: url, showServer: false, need2FA: false, password: '', code: '' });
    ui.toast('服务器地址已保存');
    auth.probeSession().then((state) => {
      if (state.ok) this.enterApp();
      else this.setData({ error: state.message || '', checking: false });
    });
  },
});
