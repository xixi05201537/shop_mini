const api = require('../../api/admin');
const ui = require('../../utils/ui');

Page({
  data: {
    id: 0,
    isNew: true,
    loading: false,
    saving: false,
    ready: true,
    error: '',
    uploading: false,
    covers: [],
    previewHtml: '',
    form: {
      title: '',
      slug: '',
      content: '',
      status: 'draft',
      show_in_blog: true,
    },
  },

  onLoad(query) {
    if (query.id) {
      this.setData({ id: Number(query.id), isNew: false, loading: true, ready: false });
      this.load();
    }
  },

  load() {
    api
      .listArticles()
      .then((list) => {
        const found = (list || []).find((a) => a.id === this.data.id);
        if (!found) {
          this.setData({ loading: false, ready: false, error: '文章不存在' });
          ui.toast('文章不存在');
          return;
        }
        this.setData({
          loading: false,
          ready: true,
          covers: found.cover ? [found.cover] : [],
          form: Object.assign({}, found, {
            title: found.title || '',
            slug: found.slug || '',
            content: found.content || '',
            status: found.status || 'draft',
            show_in_blog: !!found.show_in_blog,
          }),
        });
      })
      .catch((err) => {
        this.setData({ loading: false, ready: false, error: err.message || '文章加载失败' });
        ui.error(err);
      });
  },

  onField(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ ['form.' + key]: e.detail.value, previewHtml: '' });
  },

  onCover(e) {
    const covers = e.detail.value.slice(-1);
    this.setData({ covers, 'form.cover': covers[0] || '' });
  },
  onUploadBusy(e) { this.setData({ uploading: e.detail.value }); },
  preview() {
    api.previewMarkdown(this.data.form.content).then((res) => this.setData({ previewHtml: res.html || '<p>暂无正文</p>' })).catch(ui.error);
  },

  toggleBlog() {
    this.setData({ 'form.show_in_blog': !this.data.form.show_in_blog });
  },

  setStatus(e) {
    this.setData({ 'form.status': e.currentTarget.dataset.status });
  },

  save(publish) {
    if (this.data.saving || this.data.uploading || !this.data.ready) return;
    const form = this.data.form;
    if (!form.title.trim()) {
      ui.toast('请填写标题');
      return;
    }
    const payload = Object.assign({}, form, {
      title: form.title.trim(),
      slug: form.slug.trim(),
      content: form.content,
      status: publish === true ? 'published' : form.status,
      show_in_blog: form.show_in_blog,
    });
    this.setData({ saving: true });
    const task = this.data.isNew ? api.createArticle(payload) : api.updateArticle(this.data.id, payload);
    task
      .then((res) => {
        this.setData({ saving: false });
        ui.success(this.data.isNew ? '已创建' : '已保存');
        if (this.data.isNew && res && res.id) {
          this.setData({ id: res.id, isNew: false });
        } else {
          setTimeout(() => wx.navigateBack(), 500);
        }
      })
      .catch((err) => {
        this.setData({ saving: false });
        ui.error(err);
      });
  },

  onSaveDraft() {
    this.save(false);
  },
  onPublish() {
    this.save(true);
  },
});
