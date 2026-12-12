/**
 * 轻量交互反馈。不用 wx.showToast 的默认图标，避免出现系统对勾/叉号，
 * 保持与后台视觉一致（圆角胶囊 + 深色底）。
 */

function toast(title, kind) {
  wx.showToast({
    title: String(title || ''),
    icon: 'none',
    duration: (kind === 'error' ? 2600 : 1800),
    mask: false,
  });
}

function success(title) {
  toast(title || '已完成');
}

function error(err, fallback) {
  const message = (err && (err.message || err.errMsg)) || fallback || '操作失败';
  toast(message, 'error');
}

function confirm(options) {
  return new Promise((resolve) => {
    wx.showModal({
      title: options.title || '确认',
      content: options.content || '',
      confirmText: options.confirmText || '确定',
      cancelText: options.cancelText || '取消',
      confirmColor: options.danger ? '#a02230' : '#a62660',
      success(res) {
        resolve(!!res.confirm);
      },
      fail() {
        resolve(false);
      },
    });
  });
}

/** 密码输入（退款等资金操作需要二次确认） */
function promptPassword(title, content) {
  return new Promise((resolve) => {
    wx.showModal({
      title: title || '需要管理员密码',
      content: content || '',
      editable: true,
      placeholderText: '输入管理员密码',
      confirmText: '确认',
      confirmColor: '#a02230',
      success(res) {
        resolve(res.confirm ? (res.content || '').trim() : null);
      },
      fail() {
        resolve(null);
      },
    });
  });
}

function loading(title) {
  wx.showLoading({ title: title || '加载中', mask: true });
}

function hideLoading() {
  wx.hideLoading();
}

function copy(text, label) {
  if (!text) {
    toast('没有可复制的内容');
    return;
  }
  wx.setClipboardData({
    data: String(text),
    success() {
      toast(label || '已复制');
    },
  });
}

module.exports = { toast, success, error, confirm, promptPassword, loading, hideLoading, copy };
