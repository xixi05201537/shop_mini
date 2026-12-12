const api = require('../../api/admin');
const ui = require('../../utils/ui');
const { uploadedMedia } = require('../../utils/admin-forms');

/**
 * 官网首页配置。后端返回的是结构化的 OfficialHomeConfig
 * （hero / gallery / cta / footer 四段），不是扁平键值，必须原样回传。
 */

const IMAGE_KEYS = ['gallery_image1', 'gallery_image2', 'gallery_image3', 'gallery_image4', 'gallery_image5', 'gallery_image6'];

Page({
  data: {
    loading: true,
    error: '',
    saving: false,
    cfg: null,
    galleryImages: [],
    tab: 'hero',
  },

  onLoad() {
    this.load();
  },

  load() {
    return api
      .getSettingsSection('home')
      .then((cfg) => {
        this.setData({
          loading: false,
          error: '',
          cfg,
          galleryImages: IMAGE_KEYS.map((key, i) => ({
            key,
            index: i + 1,
            url: cfg[key] || '',
          })),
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
    const key = e.currentTarget.dataset.key;
    this.setData({ ['cfg.' + key]: e.detail.value });
  },

  toggleEnabled() {
    this.setData({ 'cfg.enabled': !this.data.cfg.enabled });
  },

  addLink(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ ['cfg.' + key]: (this.data.cfg[key] || []).concat({ label: '', url: '' }) });
  },
  onLink(e) {
    const d = e.currentTarget.dataset;
    const links = (this.data.cfg[d.key] || []).map((link, i) => i === Number(d.index) ? Object.assign({}, link, { [d.field]: e.detail.value }) : link);
    this.setData({ ['cfg.' + d.key]: links });
  },
  removeLink(e) {
    const d = e.currentTarget.dataset;
    this.setData({ ['cfg.' + d.key]: (this.data.cfg[d.key] || []).filter((_, i) => i !== Number(d.index)) });
  },
  moveLink(e) {
    const d = e.currentTarget.dataset;
    const index = Number(d.index);
    const links = (this.data.cfg[d.key] || []).slice();
    if (index > 0) { links.splice(index - 1, 0, links.splice(index, 1)[0]); this.setData({ ['cfg.' + d.key]: links }); }
  },

  chooseImage(e) {
    const key = e.currentTarget.dataset.key;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0];
        if (!file) return;
        const { uploadFile } = require('../../utils/request');
        ui.loading('上传中');
        uploadFile({
          url: '/api/admin/media',
          filePath: file.tempFilePath,
          name: 'file',
        }).then((data) => {
          const uploaded = uploadedMedia(data);
          if (uploaded && uploaded.url) {
            this.setData({ ['cfg.' + key]: uploaded.url });
            if (key.indexOf('gallery_') === 0) {
              const gallery = this.data.galleryImages.map((g) =>
                g.key === key ? Object.assign({}, g, { url: uploaded.url }) : g
              );
              this.setData({ galleryImages: gallery });
            }
            ui.success('已上传');
          } else {
            ui.toast('上传失败', 'error');
          }
        }).catch(ui.error).finally(ui.hideLoading);
      },
    });
  },

  save() {
    if (this.data.saving) return;
    this.setData({ saving: true });
    api
      .updateSettingsSection('home', this.data.cfg)
      .then(() => {
        this.setData({ saving: false });
        ui.success('已保存');
      })
      .catch((err) => {
        this.setData({ saving: false });
        ui.error(err);
      });
  },
});
