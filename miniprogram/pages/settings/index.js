const api = require('../../api/admin');
const auth = require('../../utils/auth');
const ui = require('../../utils/ui');

const SECTIONS = [
  { key: 'site', label: '站点' },
  { key: 'paypal', label: 'PayPal' },
  { key: 'email', label: '邮件' },
];

Page({
  data: {
    loading: true,
    error: '',
    sections: SECTIONS,
    tab: 'site',
    site: { site_title: '', global_timezone: '', support_email: '', admin_notify_email: '' },
    paypal: { paypal_env: 'sandbox', paypal_sandbox_client_id: '', paypal_live_client_id: '' },
    email: {
      smtp_host: '',
      smtp_port: '',
      smtp_user: '',
      smtp_from_name: '',
      admin_notify_email: '',
      mail_buyer_enabled: '1',
      mail_admin_enabled: '1',
    },
    emailPassword: '',
    saving: false,
    has2FA: false,
  },

  onShow() {
    this.load();
  },

  goTwoFactor() {
    wx.navigateTo({ url: '/pages/two-factor/index' });
  },

  load() {
    return Promise.all([
      api.getSettingsSection('site'),
      api.getSettingsSection('paypal'),
      api.getSettingsSection('email'),
    ])
      .then(([site, paypal, email]) => {
        this._siteReadKeys = Object.keys(site);
        this._siteEditedKeys = {};
        this.setData({
          loading: false,
          error: '',
          site: {
            site_title: site.site_title || '',
            global_timezone: site.global_timezone || '',
            support_email: site.support_email || '',
            admin_notify_email: site.admin_notify_email || '',
          },
          paypal: {
            paypal_env: paypal.paypal_env || 'sandbox',
            paypal_sandbox_client_id: paypal.paypal_sandbox_client_id || '',
            paypal_live_client_id: paypal.paypal_live_client_id || '',
          },
          email: Object.assign({}, this.data.email, {
            smtp_host: email.smtp_host || '',
            smtp_port: email.smtp_port || '',
            smtp_user: email.smtp_user || '',
            smtp_from_name: email.smtp_from_name || '',
            admin_notify_email: email.admin_notify_email || '',
            mail_buyer_enabled: email.mail_buyer_enabled === '0' ? '0' : '1',
            mail_admin_enabled: email.mail_admin_enabled === '0' ? '0' : '1',
          }),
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

  onField(e) {
    const group = e.currentTarget.dataset.group;
    const key = e.currentTarget.dataset.key;
    if (group === 'site') {
      this._siteEditedKeys = this._siteEditedKeys || {};
      this._siteEditedKeys[key] = true;
    }
    const patch = {};
    patch[group + '.' + key] = e.detail.value;
    this.setData(patch);
  },

  setPaypalEnv(e) {
    this.setData({ 'paypal.paypal_env': e.currentTarget.dataset.env });
  },

  save() {
    if (this.data.saving || this.data.loading || this.data.error) return;
    const tab = this.data.tab;
    let payload;
    if (tab === 'site') {
      // 旧服务只回站点标题/时区；未读取且未手动编辑的字段不能以空值覆盖。
      payload = {};
      Object.keys(this.data.site).forEach((key) => {
        if ((this._siteReadKeys || []).indexOf(key) >= 0 || (this._siteEditedKeys || {})[key]) payload[key] = this.data.site[key];
      });
    } else if (tab === 'paypal') {
      payload = Object.assign({}, this.data.paypal);
    } else {
      payload = Object.assign({}, this.data.email);
      // smtp_pass 传空表示不修改；只有用户填了才提交
      if (this.data.emailPassword) payload.smtp_pass = this.data.emailPassword;
    }

    this.setData({ saving: true });
    api
      .updateSettingsSection(tab, payload)
      .then(() => {
        this.setData({ saving: false, emailPassword: '' });
        ui.success('已保存');
      })
      .catch((err) => {
        this.setData({ saving: false });
        ui.error(err);
      });
  },

  onEmailPassword(e) {
    this.setData({ emailPassword: e.detail.value });
  },

  testEmail() {
    wx.showModal({
      title: '发送测试邮件',
      editable: true,
      placeholderText: '收件邮箱',
      confirmText: '发送',
      success: (res) => {
        if (!res.confirm) return;
        const to = (res.content || '').trim();
        if (!to) {
          ui.toast('请填写收件邮箱');
          return;
        }
        ui.loading('发送中');
        api
          .testEmail(to)
          .then(() => {
            ui.hideLoading();
            ui.success('已发送');
          })
          .catch((err) => {
            ui.hideLoading();
            ui.error(err);
          });
      },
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
      auth.logout().catch(ui.error).then(() => wx.reLaunch({ url: '/pages/login/index' }));
    });
  },
});
