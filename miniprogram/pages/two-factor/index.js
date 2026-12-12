const api = require('../../api/admin');
const { getToken, baseUrl } = require('../../utils/request');
const ui = require('../../utils/ui');

Page({
  data: {
    loading: false, ready: false, busy: false, error: '', enabled: false,
    recoveryCount: 0, recoveryCodes: [], secret: '', code: '', password: '',
  },

  onShow() {
    this._hidden = false;
    if (this._setupToken && !this.setupValid()) this.cancelSetup();
    this.loadStatus();
  },

  onHide() {
    this._hidden = true;
    this.setData({ recoveryCodes: [], password: '', code: '' });
  },

  onUnload() {
    this._hidden = true;
    this.cancelSetup();
    this.setData({ recoveryCodes: [], password: '' });
  },

  loadStatus() {
    if (this.data.loading || this.data.busy) return Promise.resolve();
    this.setData({ loading: true, error: '' });
    return api.getTwoFactorStatus().then((res) => {
      if (!res || typeof res.enabled !== 'boolean' || !Number.isInteger(res.recovery_codes) || res.recovery_codes < 0) {
        throw new Error('两步验证状态响应无效，请重新读取');
      }
      this.setData({ ready: true, enabled: res.enabled, recoveryCount: res.recovery_codes });
      if (res.enabled) this.cancelSetup();
    }).catch((err) => {
      this.setData({ ready: false, error: err.message });
    }).finally(() => this.setData({ loading: false }));
  },

  onField(e) {
    this.setData({ [e.currentTarget.dataset.key]: e.detail.value });
  },

  setupValid() {
    return this._setupToken && this._setupToken === getToken()
      && this._setupBase === baseUrl() && Date.now() < this._setupExpires;
  },

  setup() {
    if (this.data.busy || this.data.loading || this.data.secret) return Promise.resolve();
    const token = getToken();
    if (!token) { this.setData({ error: '请先重新登录' }); return Promise.resolve(); }
    const server = baseUrl();
    const started = Date.now();
    return this.run(() => api.setupTwoFactor(token).then((res) => {
      if (token !== getToken() || server !== baseUrl()) throw new Error('会话已更换，请重新生成绑定密钥');
      if (!res || typeof res.secret !== 'string' || !res.secret) throw new Error('绑定响应缺少密钥，请手动重试');
      this._setupToken = token;
      this._setupBase = server;
      this._setupExpires = started + 600000;
      this.setData({ secret: res.secret, code: '' });
    }));
  },

  enable() {
    if (this.data.busy || this.data.loading) return Promise.resolve();
    if (!this.setupValid()) {
      this.cancelSetup();
      this.setData({ error: '绑定已过期或会话已更换，请重新生成密钥' });
      return Promise.resolve();
    }
    const code = this.data.code.trim();
    if (!/^\d{6}$/.test(code)) { this.setData({ error: '请输入 6 位动态码' }); return Promise.resolve(); }
    return this.run(() => api.enableTwoFactor(code, this._setupToken).then((res) => {
      if (!res || res.ok !== true || !Array.isArray(res.recovery_codes)) throw new Error('启用响应无效，请刷新状态确认');
      this.cancelSetup();
      this.setData({ enabled: true, recoveryCount: res.recovery_codes.length, recoveryCodes: this._hidden ? [] : res.recovery_codes });
    }));
  },

  disable() {
    if (this.data.busy || this.data.loading) return Promise.resolve();
    const password = this.data.password;
    const code = this.data.code.trim();
    if (!password || !code) { this.setData({ error: '请输入管理员密码和动态码或恢复码' }); return Promise.resolve(); }
    return this.run(() => api.disableTwoFactor(password, code).then((res) => {
      if (!res || res.ok !== true) throw new Error('关闭响应无效，请刷新状态确认');
      this.setData({ enabled: false, recoveryCount: 0, recoveryCodes: [] });
      ui.success('已关闭两步验证');
    }));
  },

  run(action) {
    this.setData({ busy: true, error: '' });
    return action().catch((err) => {
      if (err.status === 409) {
        this.cancelSetup();
        this._refreshStatus = true;
      }
      this.setData({ error: err.message });
    }).finally(() => {
      this.setData({ busy: false, code: '', password: '' });
      if (this._refreshStatus) {
        this._refreshStatus = false;
        const error = this.data.error;
        return this.loadStatus().then(() => this.setData({ error: error || this.data.error }));
      }
    });
  },

  cancelSetup() {
    this._setupToken = '';
    this._setupExpires = 0;
    this.setData({ secret: '', code: '' });
  },

  copySecret() {
    if (!this.setupValid()) { this.cancelSetup(); this.setData({ error: '绑定已过期，请重新生成密钥' }); return; }
    ui.copy(this.data.secret, '密钥已复制，请添加到验证器');
  },

  dismissRecovery() {
    this.setData({ recoveryCodes: [] });
  },
});
