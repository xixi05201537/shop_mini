const api = require('../../api/admin');
const ui = require('../../utils/ui');
const { uploadedMedia } = require('../../utils/admin-forms');

// 取值以后端为准（database.go 的 position 默认值与后台编辑页下拉一致）。
// 文档里写的 bottom-right 是错的，后端反而有迁移把 bottom-right 改回 right-bottom。
const POSITIONS = [
  { value: 'right-bottom', label: '右下角' },
  { value: 'left-bottom', label: '左下角' },
  { value: 'right-middle', label: '右侧居中' },
  { value: 'left-middle', label: '左侧居中' },
];

const SHAPES = [
  { value: 'rounded', label: '圆角' },
  { value: 'circle', label: '圆形' },
  { value: 'square', label: '方形' },
  { value: 'pill', label: '胶囊' },
];

Page({
  data: {
    id: 0,
    isNew: true,
    loading: false,
    saving: false,
    positions: POSITIONS,
    shapes: SHAPES,
    form: {
      name: '',
      enabled: true,
      image: '',
      text: '',
      position: 'right-bottom',
      link: '',
      target: '_blank',
      shape: 'rounded',
      height: 64,
      text_bg_color: '',
    },
    allowPhotos: false,
  },

  onLoad(query) {
    if (query.id) {
      this.setData({ id: Number(query.id), isNew: false, loading: true });
      this.load();
    }
  },

  load() {
    api
      .listFloatingWidgets()
      .then((res) => {
        const found = (res.widgets || []).find((w) => w.id === this.data.id);
        if (!found) {
          this.setData({ loading: false });
          ui.toast('浮窗不存在');
          return;
        }
        this.setData({
          loading: false,
          form: {
            name: found.name || '',
            enabled: !!found.enabled,
            image: found.image || '',
            text: found.text || '',
            position: found.position || 'right-bottom',
            link: found.link || '',
            target: found.target || '_blank',
            shape: found.shape || 'rounded',
            height: found.height || 64,
            text_bg_color: found.text_bg_color || '',
          },
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        ui.error(err);
      });
  },

  onField(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ ['form.' + key]: e.detail.value });
  },

  onPosition(e) {
    const index = Number(e.detail.value);
    this.setData({ 'form.position': POSITIONS[index].value });
  },

  onShape(e) {
    const index = Number(e.detail.value);
    this.setData({ 'form.shape': SHAPES[index].value });
  },

  toggleEnabled() {
    this.setData({ 'form.enabled': !this.data.form.enabled });
  },

  toggleTarget() {
    this.setData({ 'form.target': this.data.form.target === '_blank' ? '_self' : '_blank' });
  },

  chooseImage() {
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
          const url = uploaded && (uploaded.url || '');
          if (url) {
            this.setData({ 'form.image': url });
            ui.success('已上传');
          } else {
            ui.toast('上传失败：响应里没有地址', 'error');
          }
        }).catch(ui.error).finally(ui.hideLoading);
      },
    });
  },

  save() {
    const f = this.data.form;
    if (!f.name.trim()) {
      ui.toast('请填写名称');
      return;
    }
    if (f.link && !/^https?:\/\//.test(f.link) && f.link.charAt(0) !== '/') {
      ui.toast('链接需以 http(s):// 或 / 开头');
      return;
    }
    const payload = {
      id: f.id || undefined,
      name: f.name.trim(),
      enabled: f.enabled,
      image: f.image,
      text: f.text,
      position: f.position,
      link: f.link.trim(),
      target: f.target,
      shape: f.shape,
      height: Number(f.height) || 64,
      text_bg_color: f.text_bg_color,
    };
    this.setData({ saving: true });
    const task = this.data.isNew
      ? api.createFloatingWidget(payload)
      : api.updateFloatingWidget(this.data.id, payload);
    task
      .then(() => {
        this.setData({ saving: false });
        ui.success('已保存');
        setTimeout(() => wx.navigateBack(), 500);
      })
      .catch((err) => {
        this.setData({ saving: false });
        ui.error(err);
      });
  },
});
