const {
  request, setUnauthorizedHandler, setToken, getToken, clearSession,
  getPendingToken, setPendingToken, clearPendingToken, CODE_2FA,
} = require('./request');

let verifying = false;

function getSetupStatus() {
  return request({ url: '/api/admin/setup-status', silent: true });
}

function persist(token, username) {
  clearPendingToken();
  setToken(token);
  getApp().globalData.username = username || '';
  wx.setStorageSync('misaki_username', username || '');
}

function login(username, password) {
  clearSession();
  return request({
    url: '/api/admin/login', method: 'POST', data: { username, password }, silent: true,
  }).then((res) => {
    if (res && res.two_factor === true && typeof res.token === 'string' && res.token.trim()) {
      setPendingToken(res.token);
      return { ok: false, state: 'twoFactor', username: res.username };
    }
    if (!res || res.ok !== true || typeof res.token !== 'string' || !res.token.trim()) {
      throw new Error('登录响应无效，请重新登录');
    }
    persist(res.token, res.username || username);
    return { ok: true, state: 'ok' };
  });
}

function anonymous(message) {
  return Object.assign(new Error(message || '会话已失效，请重新登录'), { state: 'anonymous' });
}

/** 兑换没有重试；网络结果不确定时必须重新开始登录。 */
function verifyTwoFactor(code) {
  if (verifying) return Promise.reject(new Error('正在验证，请勿重复提交'));
  const pending = getPendingToken();
  if (!pending) return Promise.reject(anonymous());
  verifying = true;
  return request({
    url: '/api/admin/login/2fa', method: 'POST',
    data: { token: pending, code: String(code).trim() }, silent: true,
  }).then((res) => {
    if (getPendingToken() !== pending) throw anonymous();
    if (!res || res.ok !== true || typeof res.token !== 'string' || !res.token.trim()) {
      clearPendingToken();
      throw anonymous('验证响应无效，请重新登录');
    }
    persist(res.token, res.username);
    return { ok: true, state: 'ok' };
  }).catch((err) => {
    const expired = err.status === 401 && /会话.*失效|会话.*过期/.test(err.message);
    if (expired || err.code === 'NETWORK' || err.status >= 500) {
      clearPendingToken();
      err.state = 'anonymous';
      if (!expired) err.message = '无法确认验证是否成功，请重新输入账号密码登录';
    }
    throw err;
  }).finally(() => { verifying = false; });
}

function probeSession() {
  if (!getToken()) {
    return Promise.resolve({ ok: false, state: getPendingToken() ? 'twoFactor' : 'anonymous' });
  }
  return request({ url: '/api/admin/2fa', silent: true })
    .then(() => ({ ok: true, state: 'ok' }))
    .catch((err) => {
      if (err.code === CODE_2FA || err.code === 'UNAUTHORIZED') {
        clearSession();
        return { ok: false, state: 'anonymous' };
      }
      return { ok: false, state: 'offline', message: err.message };
    });
}

function logout() {
  const token = getToken() || getPendingToken();
  if (!token) { clearSession(); return Promise.resolve(); }
  return request({ url: '/api/admin/logout', method: 'POST', token, silent: true })
    .then((res) => {
      if (!res || res.ok !== true) throw new Error('退出响应无效');
    })
    .catch((err) => {
      if (err.status !== 401) {
        throw new Error('本机已退出，但无法确认服务端会话已吊销：' + err.message);
      }
    }).finally(clearSession);
}

function onUnauthorized(fn) { setUnauthorizedHandler(fn); }

module.exports = { getSetupStatus, login, probeSession, verifyTwoFactor, logout, onUnauthorized };
