#!/usr/bin/env node
/**
 * 小程序运行时垫片（供 simulate.js 与 render-preview.js 共用）。
 * 在 Node 里模拟 wx.* + Page()，用真实后端跑通页面数据链路。
 */
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { URL } = require('node:url');

const MINI = path.resolve(__dirname, '../miniprogram');
/** argv[2] 只有在看起来像 URL 时才当作后端地址（render-preview 的 argv 是页面名） */
function argBase() {
  const a = process.argv[2];
  if (a && /^https?:\/\//.test(a)) return a;
  return process.env.SIM_BASE || '';
}
const BASE = argBase().replace(/\/+$/, '');
const USER = process.env.SIM_USER;
const PASS = process.env.SIM_PASS;

function httpRequest(url, options) {
  const opts = options || {};
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const client = target.protocol === 'https:' ? require('node:https') : http;
    const body = opts.body;
    const headers = Object.assign({}, opts.headers);
    if (body) headers['Content-Length'] = Buffer.byteLength(body);

    const req = client.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        path: target.pathname + target.search,
        method: opts.method || 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data = text;
          try {
            data = JSON.parse(text);
          } catch (e) {
            /* 非 JSON */
          }
          resolve({ statusCode: res.statusCode, data, headers: res.headers });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

let installed = false;
const logged = [];
const pendingTimers = [];

function installGlobals() {
  if (installed) return;
  installed = true;

  const storage = {};
  global.wx = {
    getStorageSync: (key) => (storage[key] === undefined ? '' : storage[key]),
    setStorageSync: (key, v) => {
      storage[key] = v;
    },
    removeStorageSync: (key) => { delete storage[key]; },
    request(opts) {
      const method = (opts.method || 'GET').toUpperCase();
      const body = opts.data === undefined ? undefined : JSON.stringify(opts.data);
      // wx.request 里是相对路径，垫片层补上 baseUrl
      const url = /^https?:\/\//.test(opts.url) ? opts.url : BASE + opts.url;
      const headers = Object.assign({}, opts.header);
      httpRequest(url, { method, body, headers })
        .then((res) => opts.success && opts.success(res))
        .catch((err) => opts.fail && opts.fail(err));
    },
    showToast: (o) => logged.push('toast:' + o.title),
    showLoading() {},
    hideLoading() {},
    showModal(o) {
      logged.push('modal:' + o.title);
      if (o.success) o.success({ confirm: false, cancel: true });
    },
    setClipboardData: (o) => o.success && o.success({}),
    navigateTo: (o) => logged.push('navigate:' + o.url),
    redirectTo: (o) => logged.push('redirect:' + o.url),
    switchTab: (o) => logged.push('switchTab:' + o.url),
    reLaunch: (o) => logged.push('reLaunch:' + o.url),
    navigateBack: () => logged.push('back'),
    stopPullDownRefresh() {},
    chooseMedia: () => logged.push('chooseMedia'),
    uploadFile: () => logged.push('uploadFile'),
    previewImage: () => logged.push('preview'),
    getWindowInfo: () => ({ statusBarHeight: 20, windowWidth: 390, windowHeight: 844 }),
    getSystemInfoSync: () => ({ statusBarHeight: 20, windowWidth: 390, windowHeight: 844 }),
    getMenuButtonBoundingClientRect: () => ({ top: 24, height: 32, bottom: 56, left: 278, right: 365, width: 87 }),
    // 页面滚动与节点测量：仿真里没有真实布局，返回零值让调用方走安全分支，
    // 页面不会因为拿不到尺寸而报错
    pageScrollTo: (o) => logged.push('pageScrollTo:' + o.scrollTop),
    createSelectorQuery: () => {
      const stub = {
        select: () => stub,
        selectViewport: () => stub,
        boundingClientRect: () => stub,
        scrollOffset: () => stub,
        exec: (cb) => cb([]),
      };
      return stub;
    },
  };

  global.getApp = () => ({
    globalData: { baseUrl: BASE, username: USER },
    setBaseUrl(url) {
      this.globalData.baseUrl = url;
    },
  });

  global.getCurrentPages = () => [];
  global.Component = (o) => o;

  global.setTimeout = (fn) => {
    pendingTimers.push(fn);
    return 0;
  };
  global.clearTimeout = () => {};
}

let capturedPage = null;
global.Page = (options) => {
  capturedPage = options;
};

function loadPage(pagePath) {
  installGlobals();
  const file = path.join(MINI, pagePath + '.js');
  Object.keys(require.cache).forEach((key) => {
    if (key.startsWith(MINI)) delete require.cache[key];
  });
  capturedPage = null;
  // eslint-disable-next-line no-new-func
  const factory = new Function('require', 'module', 'exports', '__file', fs.readFileSync(file, 'utf8'));
  const mod = { exports: {} };
  factory((p) => require(path.resolve(path.dirname(file), p)), mod, mod.exports, file);
  if (!capturedPage) throw new Error(pagePath + ' 没有调用 Page()');

  const page = Object.assign({}, capturedPage);
  page.data = JSON.parse(JSON.stringify(capturedPage.data || {}));
  page.route = pagePath;
  page.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach((key) => {
      const parts = key.split('.');
      let target = this.data;
      for (let i = 0; i < parts.length - 1; i += 1) {
        if (target[parts[i]] === undefined || target[parts[i]] === null) target[parts[i]] = {};
        target = target[parts[i]];
      }
      target[parts[parts.length - 1]] = patch[key];
    });
    if (cb) cb();
  };
  page.getTabBar = () => null;
  return page;
}

async function login() {
  if (!BASE || !USER || !PASS) throw new Error('请设置 SIM_BASE、SIM_USER、SIM_PASS 后再联调');
  installGlobals();
  const res = await httpRequest(BASE + '/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  if (res.statusCode === 200 && res.data && res.data.ok === true && res.data.two_factor !== true && res.data.token) {
    // 模拟小程序把 token 存进 storage
    global.wx.setStorageSync('misaki_token', res.data.token);
    return 302; // 与旧调用方约定一致：302 表示成功
  }
  if (res.data && res.data.two_factor === true) throw new Error('该账号需要两步验证，请在小程序手动登录验收');
  return res.statusCode;
}

const realWait = (ms) => new Promise((r) => {
  // 用未打补丁的 setTimeout 等真实时间
  setImmediate(() => require('node:timers').setTimeout(r, ms));
});

async function waitFor(predicate, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await realWait(40);
  }
  return false;
}

function flushTimers() {
  pendingTimers.splice(0).forEach((fn) => {
    try {
      fn();
    } catch (e) {
      /* 延迟回调错误忽略 */
    }
  });
}

/** 加载一个页面并等数据就绪，返回 data */
async function loadPageData(pagePath, query) {
  installGlobals();
  if (!global.wx.getStorageSync('misaki_token')) {
    const status = await login();
    if (status !== 302) throw new Error('登录失败 HTTP ' + status);
  }
  const page = loadPage(pagePath);
  if (page.onLoad) page.onLoad(query || {});
  if (page.onShow) page.onShow();
  await waitFor(() => page.data.loading === false || page.data.loading === undefined);
  flushTimers();
  return page.data;
}

module.exports = {
  BASE,
  MINI,
  httpRequest,
  installGlobals,
  loadPage,
  loadPageData,
  login,
  waitFor,
  flushTimers,
  logged,
};
