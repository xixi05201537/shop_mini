const api = require('../../api/admin');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

const EMPTY_FORM = { id: 0, title: '', content: '', link_url: '', published: true };

Page({
  noop() {},

  data: {
    loading: true,
    error: '',
    rows: [],
    editing: false,
    saving: false,
    form: Object.assign({}, EMPTY_FORM),
  },

  onShow() {
    this.load();
  },
  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    return api
      .listNotifications()
      .then((list) => {
        const rows = (list || []).map((n) => ({
          id: n.id,
          title: n.title || '无标题',
          content: n.content || '',
          published: !!n.published,
          linkUrl: n.link_url || '',
          startsAt: n.starts_at || null,
          endsAt: n.ends_at || null,
          time: fmt.shortTime(n.created_at || n.published_at || ''),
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

  openNew() {
    this.setData({ editing: true, form: Object.assign({}, EMPTY_FORM) });
  },

  openEdit(e) {
    const id = Number(e.currentTarget.dataset.id);
    const row = this.data.rows.find((r) => r.id === id);
    if (!row) return;
    this.setData({
      editing: true,
      form: {
        id: row.id,
        title: row.title,
        content: row.content,
        link_url: row.linkUrl,
        published: row.published,
        starts_at: row.startsAt,
        ends_at: row.endsAt,
      },
    });
  },

  closeEdit() {
    this.setData({ editing: false, form: Object.assign({}, EMPTY_FORM) });
  },

  onField(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ ['form.' + key]: e.detail.value });
  },

  togglePublished() {
    this.setData({ 'form.published': !this.data.form.published });
  },

  save() {
    const f = this.data.form;
    if (!f.title.trim() || !f.content.trim()) {
      ui.toast('标题和内容都要填');
      return;
    }
    if (f.title.length > 100) {
      ui.toast('标题最多 100 字');
      return;
    }
    if (f.content.length > 10000) {
      ui.toast('内容最多 10000 字');
      return;
    }
    // 后端会校验协议，这里提前拦一次，省一次往返
    const link = f.link_url.trim();
    if (link && !/^https?:\/\//.test(link)) {
      ui.toast('链接必须以 http:// 或 https:// 开头');
      return;
    }
    if (link.length > 500) {
      ui.toast('链接最多 500 个字符');
      return;
    }

    this.setData({ saving: true });
    api
      .saveNotification({
        id: f.id || undefined,
        title: f.title.trim(),
        content: f.content.trim(),
        link_url: link,
        published: f.published,
        starts_at: f.starts_at || null,
        ends_at: f.ends_at || null,
      })
      .then(() => {
        this.setData({ saving: false, editing: false, form: Object.assign({}, EMPTY_FORM) });
        ui.success('已保存');
        this.load();
      })
      .catch((err) => {
        this.setData({ saving: false });
        ui.error(err);
      });
  },
});
