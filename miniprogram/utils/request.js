/**
 * 统一请求层。
 *
 * 认证用 Authorization: Bearer <token>。后端浏览器后台走 HttpOnly Cookie，
 * 但小程序拿不到服务端下发的 Set-Cookie，因此后端额外提供了 JSON 登录接口
 * （POST /api/admin/login）返回 token，由这里统一附加到请求头。
 */

const CODE_UNAUTHORIZED = 'UNAUTHORIZED';
const CODE_2FA = 'TWO_FACTOR_REQUIRED';
const CODE_NETWORK = 'NETWORK';
const CODE_RATE_LIMIT = 'RATE_LIMITED';

let unauthorizedHandler = null;
let unauthorizedNotified = false;
let pendingToken = '';
let pendingExpiresAt = 0;

/** Bearer token：小程序拿不到 HttpOnly Cookie，改用显式 token */
function getToken() {
  return wx.getStorageSync('misaki_token') || '';
}

function setToken(token) {
  if (token) {
    wx.setStorageSync('misaki_token', token);
    unauthorizedNotified = false;
  }
}

function clearToken() {
  wx.removeStorageSync('misaki_token');
}

function clearPendingToken() {
  pendingToken = '';
  pendingExpiresAt = 0;
  wx.removeStorageSync('misaki_pending_token');
}

function setPendingToken(token) {
  clearPendingToken();
  pendingToken = token.trim();
  pendingExpiresAt = Date.now() + 600000;
}

function getPendingToken() {
  if (Date.now() >= pendingExpiresAt) clearPendingToken();
  return pendingToken;
}

function clearSession() {
  clearToken();
  clearPendingToken();
  wx.removeStorageSync('misaki_username');
  getApp_().globalData.username = '';
  require('./tabbar').setBadges({ orders: 0, selection: 0 });
}

function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

function getApp_() {
  // eslint-disable-next-line no-undef
  return getApp();
}

function baseUrl() {
  return (getApp_().globalData.baseUrl || '').replace(/\/+$/, '');
}

/** 把相对路径拼成绝对地址，供 <image> 等需要完整 URL 的地方使用 */
function assetUrl(path) {
  if (!path) return '';
  if (/^(https?:)?\/\//.test(path) || path.indexOf('data:') === 0) return path;
  return baseUrl() + (path.charAt(0) === '/' ? path : '/' + path);
}

function buildHeaders(token = getToken()) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  return headers;
}

function responseError(res, opts, token) {
  const body = res.data;
  const status = res.statusCode;
  const serverError = body && typeof body.error === 'string' ? body.error : '';
  let code = 'HTTP_' + status;
  let message = serverError || 'HTTP ' + status;
  if (status === 401) {
    code = serverError === '2fa_required' ? CODE_2FA : CODE_UNAUTHORIZED;
    if (opts.auth !== false && !opts.silent) {
      message = code === CODE_2FA ? '需要两步验证，请重新登录' : '登录已失效，请重新登录';
      if (token === getToken() && !unauthorizedNotified) {
        clearSession();
        unauthorizedNotified = true;
        if (unauthorizedHandler) unauthorizedHandler(code);
      }
    }
  } else if (status === 429) {
    code = CODE_RATE_LIMIT;
    message = serverError || '尝试次数过多，请 10 分钟后再试';
  } else if (status === 503 && opts.url === '/api/admin/login') {
    message = '系统尚未初始化，请先通过网页完成管理员设置';
  }
  return makeError(code, message, { status, body });
}

function makeError(code, message, extra) {
  const err = new Error(message || code);
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}

function networkError(err, domainType = 'request') {
  const detail = err && typeof err.errMsg === 'string' ? err.errMsg : '';
  let message = '无法连接服务器，请检查网络与服务器地址';
  if (/not in (?:the )?domain list|合法域名/i.test(detail)) {
    message = '微信拦截了请求：请将服务器域名添加到小程序后台的 ' + domainType + ' 合法域名，刷新域名信息后重新编译';
  } else if (/ssl|certificate|cert_|tls/i.test(detail)) {
    message = 'HTTPS 连接失败，请检查服务器证书、证书链及 TLS 配置';
  } else if (/timeout|timed out/i.test(detail)) {
    message = '连接服务器超时，请检查网络后手动重试';
  } else if (/name_not_resolved|dns|resolve host/i.test(detail)) {
    message = '服务器域名解析失败，请检查域名和网络';
  }
  return makeError(CODE_NETWORK, message, { raw: err });
}

/**
 * @param {object} opts
 * @param {string} opts.url    以 / 开头的后端路径
 * @param {string} [opts.method] GET/POST/PUT/DELETE
 * @param {object} [opts.data]  JSON body（表单/上传请用 raw 形式另行处理）
 * @param {object} [opts.query] 查询参数，值为 undefined/null/'' 的会被丢弃
 * @param {boolean} [opts.silent] true 时不触发全局 401 跳转（登录页自己处理）
 */
function request(opts) {
  // 登录端点始终不携带业务会话，临时 token 只放在 JSON 中。
  if (/^\/api\/admin\/(login(?:\/2fa)?|setup-status)$/.test(opts.url)) {
    opts = Object.assign({}, opts, { auth: false });
  }
  const token = opts.auth === false ? '' : (opts.token === undefined ? getToken() : opts.token);
  const server = baseUrl();
  const method = (opts.method || 'GET').toUpperCase();
  let url = server + opts.url;

  if (opts.query) {
    const qs = Object.keys(opts.query)
      .filter((k) => opts.query[k] !== undefined && opts.query[k] !== null && opts.query[k] !== '')
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(opts.query[k]))
      .join('&');
    if (qs) url += (url.indexOf('?') >= 0 ? '&' : '?') + qs;
  }

  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method,
      data: opts.data,
      header: Object.assign({ 'Content-Type': 'application/json' }, buildHeaders(token)),
      timeout: opts.timeout || 20000,
      success(res) {
        if (server !== baseUrl() || (opts.auth !== false && opts.url !== '/api/admin/logout' && token !== getToken())) {
          reject(makeError('SESSION_CHANGED', '会话已更换，请重新加载'));
          return;
        }
        const body = res.data;
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(body);
          return;
        }
        reject(responseError(res, opts, token));
      },
      fail(err) {
        reject(networkError(err));
      },
    });
  });
}

/**
 * 上传前压缩图片。
 *
 * 凭证这类收据照片，重点是能看清文字，不需要原图分辨率：
 * 长边压到 1600px、质量 80，通常能把 4-5MB 的原图降到 200-400KB，
 * 弱网下上传时间能少一个数量级。
 *
 * 压缩失败时回退到原图——宁可传大一点，也不能因为压缩把上传搞挂。
 */
function compressImage(src, opts) {
  const options = opts || {};
  return new Promise((resolve) => {
    if (!wx.compressImage) {
      resolve(src);
      return;
    }
    wx.compressImage({
      src,
      quality: options.quality === undefined ? 80 : options.quality,
      compressedWidth: options.width || 1600,
      success(res) {
        // 极少数机型会返回空路径，兜底用原图
        resolve(res && res.tempFilePath ? res.tempFilePath : src);
      },
      fail() {
        resolve(src);
      },
    });
  });
}

/**
 * 保证上传的文件名带合法扩展名。
 *
 * 微信 wx.uploadFile 会用源文件路径的 basename 当 multipart 文件名，
 * 而 chooseMedia / compressImage 给出的临时路径经常没有扩展名（如 wxfile_tmp_123）。
 * 后端按扩展名判断格式，没有就直接 400「文件缺少扩展名」。
 *
 * wx.uploadFile 没有设置文件名的参数，所以这里先复制到一个带扩展名的临时路径。
 * 复制失败就原样返回，交给后端报错，不要因为这一步把上传彻底堵死。
 */
function ensureExtension(filePath) {
  const name = String(filePath || '');
  const base = name.split('?')[0].split('/').pop() || '';
  const ext = (base.match(/\.([a-zA-Z0-9]+)$/) || [])[1];
  if (ext && /^(jpe?g|png|gif|webp|pdf|docx?|pptx?|xlsx?|txt|md|csv|zip)$/i.test(ext)) {
    return Promise.resolve(filePath);
  }
  return new Promise((resolve) => {
    let fs = null;
    try {
      fs = wx.getFileSystemManager && wx.getFileSystemManager();
    } catch (e) {
      fs = null;
    }
    if (!fs || !wx.env || !wx.env.USER_DATA_PATH) {
      resolve(filePath);
      return;
    }
    const target = wx.env.USER_DATA_PATH + '/upload_' + Date.now() + '_' +
      Math.random().toString(36).slice(2, 7) + '.jpg';
    try {
      fs.copyFile({
        srcPath: filePath,
        destPath: target,
        success: () => resolve(target),
        fail: () => resolve(filePath),
      });
    } catch (e) {
      resolve(filePath);
    }
  });
}

/** multipart 的 Content-Type 由微信设置，不能使用 JSON 请求头。 */
function uploadFile(opts) {
  const token = getToken();
  const server = baseUrl();
  return ensureExtension(opts.filePath).then((filePath) => new Promise((resolve, reject) => {
    const task = wx.uploadFile({
      url: server + opts.url,
      filePath: opts.filePath,
      name: opts.name || 'file',
      header: buildHeaders(token),
      success(res) {
        if (token !== getToken() || server !== baseUrl()) {
          reject(makeError('SESSION_CHANGED', '会话已更换，请重新加载'));
          return;
        }
        let body = res.data;
        try { body = JSON.parse(body); } catch (e) { /* HTTP 错误可能返回非 JSON */ }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(responseError({ statusCode: res.statusCode, data: body }, opts, token));
        } else if (!body || typeof body !== 'object') {
          reject(makeError('INVALID_RESPONSE', '上传响应不是 JSON'));
        } else {
          resolve(body);
        }
      },
      fail(err) { reject(networkError(err, 'uploadFile')); },
    });
    // 字节进度：弱网下单张图可能要十几秒，没有这个用户会以为卡死
    if (task && task.onProgressUpdate && typeof opts.onProgress === 'function') {
      task.onProgressUpdate((res) => {
        opts.onProgress(res && typeof res.progress === 'number' ? res.progress : 0);
      });
    }
  }));
}

/** 站内受保护文件携带正式 Bearer，公共 R2 地址不泄露管理会话。 */
function downloadFile(opts) {
  const server = baseUrl();
  const url = assetUrl(opts.url);
  const sameServer = url.indexOf(server + '/') === 0;
  const token = getToken();
  return new Promise((resolve, reject) => {
    wx.downloadFile({
      url, header: sameServer ? buildHeaders(token) : {},
      success(res) {
        if (server !== baseUrl() || token !== getToken()) {
          reject(makeError('SESSION_CHANGED', '会话已更换，请重新加载'));
        } else if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(responseError(res, Object.assign({}, opts, { auth: sameServer }), token));
        } else resolve(res.tempFilePath);
      },
      fail(err) { reject(networkError(err, 'downloadFile')); },
    });
  });
}

/** 按页拉取全部数据，用于只提供页面/固定分页的后端接口 */
function fetchAllPages(fetchPage, opts) {
  const options = opts || {};
  const maxPages = options.maxPages || 50;
  const collected = [];

  function step(page) {
    return fetchPage(page).then((res) => {
      const items = (res && (res.items || [])) || [];
      collected.push.apply(collected, items);
      const total = res && res.total;
      const hasMore = typeof total === 'number'
        ? collected.length < total
        : items.length > 0;
      if (!hasMore || page >= maxPages || items.length === 0) return collected;
      return step(page + 1);
    });
  }

  return step(1);
}

module.exports = {
  getToken,
  setToken,
  clearToken,
  clearSession,
  getPendingToken,
  setPendingToken,
  clearPendingToken,
  buildHeaders,
  CODE_UNAUTHORIZED,
  CODE_2FA,
  CODE_NETWORK,
  CODE_RATE_LIMIT,
  setUnauthorizedHandler,
  assetUrl,
  request,
  uploadFile,
  compressImage,
  downloadFile,
  fetchAllPages,
  baseUrl,
};
