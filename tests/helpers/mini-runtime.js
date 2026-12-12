const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 此运行时仅加载本地源码，wx 请求只进入内存队列，没有网络能力。
function runtime() {
  const root = path.resolve(__dirname, '../../miniprogram');
  const storage = {};
  const requests = [];
  const uploads = [];
  const navigation = [];
  const cache = new Map();
  let now = 1000000;
  let definition;
  const app = { globalData: { baseUrl: 'https://shop.test', username: '' } };
  const wx = {
    getStorageSync: (key) => storage[key] || '',
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: (key) => { delete storage[key]; },
    request: (opts) => requests.push(opts),
    uploadFile: (opts) => uploads.push(opts),
    reLaunch: (opts) => navigation.push(opts.url),
    navigateTo: (opts) => navigation.push(opts.url),
    showToast() {},
    showLoading() {},
    hideLoading() {},
    stopPullDownRefresh() {},
    setClipboardData(opts) { if (opts.success) opts.success(); },
  };
  const context = vm.createContext({
    wx, getApp: () => app, getCurrentPages: () => [],
    Page: (page) => { definition = page; },
    App: (value) => Object.assign(app, value),
    Date: class extends Date { static now() { return now; } },
    setTimeout, clearTimeout,
  });
  function load(name) {
    let file = path.resolve(root, name);
    if (!file.endsWith('.js')) file += '.js';
    if (!file.startsWith(root + path.sep)) throw new Error('只能加载小程序本地模块');
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const factory = vm.runInContext('(function(require,module,exports){\n' + fs.readFileSync(file, 'utf8') + '\n})', context);
    factory((relative) => load(path.resolve(path.dirname(file), relative)), module, module.exports);
    return module.exports;
  }
  function page(name) {
    load('pages/' + name + '/index');
    const result = Object.assign({}, definition);
    result.data = JSON.parse(JSON.stringify(result.data));
    result.setData = (patch, callback) => {
      for (const [key, value] of Object.entries(patch)) {
        const parts = key.split('.');
        let target = result.data;
        for (const part of parts.slice(0, -1)) target = target[part];
        target[parts[parts.length - 1]] = value;
      }
      if (callback) callback();
    };
    return result;
  }
  function reply(index, statusCode, data) { requests[index].success({ statusCode, data }); }
  async function flush() { for (let i = 0; i < 15; i += 1) await Promise.resolve(); }
  return { load, page, storage, requests, uploads, navigation, app, wx, reply, flush, advance: (ms) => { now += ms; } };
}

module.exports = { runtime };
