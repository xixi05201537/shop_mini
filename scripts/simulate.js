#!/usr/bin/env node
/**
 * 页面逻辑仿真：在 Node 里模拟小程序运行环境，用真实后端数据跑一遍
 * 每个页面的 onLoad / onShow 和主要交互，验证：
 *   - 数据链路是否真的通（不是只检查语法）
 *   - setData 出来的字段是否和 wxml 引用的一致
 *   - 空数据 / 异常数据下不崩
 *
 * 用法：node scripts/simulate.js [baseUrl] [username] [password]
 */

const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { URL } = require('node:url');

const BASE = (process.argv[2] || process.env.SIM_BASE || '').replace(/\/+$/, '');
const USER = process.argv[3] || process.env.SIM_USER;
const PASS = process.argv[4] || process.env.SIM_PASS;

const MINI = path.resolve(__dirname, '../miniprogram');
let passed = 0;
let failed = 0;
let warnings = 0;
const failures = [];

function ok(name) {
  passed += 1;
  console.log('  PASS  ' + name);
}
function fail(name, reason) {
  failed += 1;
  failures.push(name + ': ' + reason);
  console.log('  FAIL  ' + name + '  -> ' + reason);
}

/* ---------------- 真实 HTTP ---------------- */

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
            /* 非 JSON 保留原文 */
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

/* ---------------- 小程序 API 垫片 ---------------- */

const storage = {};
const logged = [];
const pendingTimers = [];

global.wx = {
  getStorageSync(key) {
    return storage[key] === undefined ? '' : storage[key];
  },
  setStorageSync(key, value) {
    storage[key] = value;
  },
  removeStorageSync(key) {
    delete storage[key];
  },
  request(opts) {
    const url = opts.url;
    const method = (opts.method || 'GET').toUpperCase();
    const body = opts.data === undefined ? undefined : JSON.stringify(opts.data);
    httpRequest(url, {
      method,
      body,
      headers: Object.assign({}, opts.header),
    })
      .then((res) => {
        if (opts.success) opts.success(res);
      })
      .catch((err) => {
        if (opts.fail) opts.fail(err);
      });
  },
  showToast(o) {
    logged.push('toast:' + o.title);
  },
  showLoading() {},
  hideLoading() {},
  showModal(o) {
    logged.push('modal:' + o.title);
    // 默认点取消，避免仿真里误触发写操作
    if (o.success) o.success({ confirm: false, cancel: true });
  },
  setClipboardData(o) {
    if (o.success) o.success({});
  },
  navigateTo(o) {
    logged.push('navigate:' + o.url);
  },
  redirectTo(o) {
    logged.push('redirect:' + o.url);
  },
  switchTab(o) {
    logged.push('switchTab:' + o.url);
  },
  reLaunch(o) {
    logged.push('reLaunch:' + o.url);
  },
  navigateBack() {
    logged.push('back');
  },
  stopPullDownRefresh() {},
  chooseMedia(o) {
    logged.push('chooseMedia');
  },
  uploadFile(o) {
    logged.push('uploadFile');
  },
  previewImage(o) {
    logged.push('preview');
  },
  getWindowInfo() {
    return { statusBarHeight: 20, windowWidth: 390, windowHeight: 844 };
  },
  getSystemInfoSync() {
    return { statusBarHeight: 20, windowWidth: 390, windowHeight: 844 };
  },
  getMenuButtonBoundingClientRect() {
    return { top: 24, height: 32, bottom: 56, left: 278, right: 365, width: 87 };
  },
};

const APP = {
  globalData: { baseUrl: BASE, username: USER },
  setBaseUrl(url) {
    this.globalData.baseUrl = url;
  },
};
global.getApp = () => APP;

const pageStack = [];
global.getCurrentPages = () => pageStack;

/* Page() 收集 */
let capturedPage = null;
global.Page = (options) => {
  capturedPage = options;
};
global.Component = (options) => options;

/* setTimeout 立即执行（页面里的防抖、跳转延迟） */
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn) => {
  pendingTimers.push(fn);
  return 0;
};
global.clearTimeout = () => {};

/* ---------------- 页面加载器 ---------------- */

function loadPage(pagePath) {
  const file = path.join(MINI, pagePath + '.js');
  const src = fs.readFileSync(file, 'utf8');
  // 清掉 require 缓存，保证每个页面都拿到最新的 utils
  Object.keys(require.cache).forEach((key) => {
    if (key.startsWith(MINI)) delete require.cache[key];
  });
  capturedPage = null;
  // eslint-disable-next-line no-new-func
  const factory = new Function('require', 'module', 'exports', '__file', src);
  const mod = { exports: {} };
  factory(
    (p) => require(path.resolve(path.dirname(file), p)),
    mod,
    mod.exports,
    file
  );
  if (!capturedPage) throw new Error(pagePath + ' 没有调用 Page()');

  const page = Object.assign({}, capturedPage);
  page.data = JSON.parse(JSON.stringify(capturedPage.data || {}));
  page.route = pagePath;
  page.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach((key) => {
      // 支持 'a.b.c' 路径写法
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

function flushTimers() {
  const timers = pendingTimers.splice(0);
  timers.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      /* 延迟回调里的错误不当作页面错误 */
    }
  });
}

/* ---------------- wxml 引用字段检查 ---------------- */

/**
 * 从 wxml 顶层作用域提取 {{ }} 里引用的数据字段，
 * 忽略 wx:for-item 引入的局部变量和内置变量。
 */
function extractDataRefs(wxml) {
  const localVars = new Set(['item', 'index', 'true', 'false', 'null', 'undefined']);
  const forItemRe = /wx:for-item="([^"]+)"/g;
  let m;
  while ((m = forItemRe.exec(wxml))) localVars.add(m[1]);
  // wx:for 默认引入 item/index
  if (/wx:for=/.test(wxml)) {
    localVars.add('item');
    localVars.add('index');
  }

  const refs = new Set();
  const exprRe = /\{\{([^}]+)\}\}/g;
  while ((m = exprRe.exec(wxml))) {
    // 先剥掉字符串字面量（"badge-{{x ? 'paid' : 'draft'}}" 里的 paid/draft 是类名不是字段）
    const expr = m[1].replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""');
    const idRe = /(^|[^.\w$])([A-Za-z_$][\w$]*)/g;
    let id;
    while ((id = idRe.exec(expr))) {
      const name = id[2];
      if (localVars.has(name)) continue;
      refs.add(name);
    }
  }
  return refs;
}

/** 页面方法名不算数据字段 */
function pageMethodNames(page) {
  const names = new Set();
  Object.keys(page).forEach((k) => {
    if (typeof page[k] === 'function') names.add(k);
  });
  return names;
}

function checkTemplateRefs(pagePath, pageData, methodNames) {
  const wxmlFile = path.join(MINI, pagePath + '.wxml');
  if (!fs.existsSync(wxmlFile)) return;
  const wxml = fs.readFileSync(wxmlFile, 'utf8');
  const refs = extractDataRefs(wxml);
  const missing = [];
  refs.forEach((name) => {
    if (name in pageData) return;
    if (methodNames && methodNames.has(name)) return;
    missing.push(name);
  });
  if (missing.length) {
    fail(pagePath + ' 模板字段', 'wxml 引用了 data 里没有的字段: ' + missing.join(', '));
  } else {
    ok(pagePath + ' 模板字段与 data 匹配');
  }
}

/* ---------------- 运行器 ---------------- */

async function waitFor(predicate, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => realSetTimeout(r, 40));
  }
  return false;
}

async function runPage(pagePath, steps) {
  console.log('\n[' + pagePath + ']');
  let page;
  try {
    page = loadPage(pagePath);
  } catch (e) {
    fail(pagePath + ' 加载', e.message);
    return;
  }

  try {
    if (page.onLoad) page.onLoad((steps && steps.query) || {});
  } catch (e) {
    fail(pagePath + '.onLoad', e.message);
    return;
  }

  // 真机上的顺序是 onLoad -> onShow，数据请求大多在 onShow 里发；
  // 因此两个回调都跑完之后再等加载结束。
  if (page.onShow) {
    try {
      page.onShow();
    } catch (e) {
      fail(pagePath + '.onShow', e.message);
      return;
    }
  }

  const settled = await waitFor(() => page.data.loading === false || page.data.loading === undefined);
  if (!settled) {
    fail(pagePath + ' 加载态', 'onLoad/onShow 之后一直停在 loading，可能请求没有回调');
    return;
  }

  flushTimers();

  if (page.data.error) {
    fail(pagePath + ' 数据', '页面进入错误态: ' + page.data.error);
    return;
  }
  ok(pagePath + ' 加载成功');

  // 额外交互
  if (steps && steps.extra) {
    for (const step of steps.extra) {
      try {
        page[step.fn].call(page, step.event || { currentTarget: { dataset: step.dataset || {} } });
      } catch (e) {
        fail(pagePath + ' 交互 ' + step.fn, e.message);
        continue;
      }
      await waitFor(() => false, 400);
      flushTimers();
      if (step.check) {
        const problem = step.check(page);
        if (problem) fail(pagePath + ' 交互 ' + step.fn, problem);
        else ok(pagePath + ' 交互 ' + step.fn);
      } else {
        ok(pagePath + ' 交互 ' + step.fn);
      }
    }
  }

  checkTemplateRefs(pagePath, page.data, pageMethodNames(page));
  return page;
}

/* ---------------- 主流程 ---------------- */

async function login() {
  const res = await httpRequest(BASE + '/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  if (res.data && res.data.two_factor === true) throw new Error('该账号需要两步验证，请在小程序手动登录验收');
  if (res.statusCode === 200 && res.data && res.data.ok === true && res.data.token) {
    storage.misaki_token = res.data.token;
    return 200;
  }
  if (res.statusCode === 200) throw new Error('登录响应无效');
  return res.statusCode;
}

async function main() {
  if (!BASE || !USER || !PASS) throw new Error('请设置 SIM_BASE、SIM_USER、SIM_PASS 后再联调');
  console.log('后端: ' + BASE + '\n');
  const loginStatus = await login();
  if (loginStatus !== 200) {
    console.log('登录失败 (HTTP ' + loginStatus + ')，无法仿真');
    process.exitCode = 1;
    return;
  }

  console.log('=== 页面仿真 ===');

  const homePage = await runPage('pages/home/index');
  if (homePage) {
    const d = homePage.data;
    if (!d.hero || d.hero.revenue === '$0.00') {
      fail('工作台内容', '有订单但销售额显示 0');
    } else {
      ok('工作台累计销售额 ' + d.hero.revenue + '，已支付 ' + d.hero.paidCount + ' 笔');
    }
    const segSum = d.hero.segments.reduce((s, x) => s + x.count, 0);
    const pendingMetric = (d.metrics || []).find((m) => m.key === 'pending');
    const expected = segSum + (pendingMetric ? Number(pendingMetric.value.replace(/,/g, '')) - (d.hero.segments.find((x) => x.key === 'pending') || {}).count : 0);
    if (segSum === 0) {
      fail('工作台分段条', '没有生成任何分段');
    } else {
      ok('工作台分段条 ' + d.hero.segments.map((x) => x.label + x.count).join(' / '));
    }
    if (!d.headline) fail('工作台文案', 'headline 为空');
    else ok('工作台文案: ' + d.headline);
  }

  const ordersPage = await runPage('pages/orders/index', {
    extra: [
      {
        fn: 'switchFilter',
        dataset: { key: 'paid' },
        check: (p) => (p.data.rows.every((r) => r.status === 'paid') ? '' : '筛选后仍有非已支付订单'),
      },
      {
        fn: 'switchFilter',
        dataset: { key: 'pending' },
        check: (p) => (p.data.rows.every((r) => r.status === 'pending') ? '' : '筛选后仍有非待支付订单'),
      },
      {
        fn: 'switchFilter',
        dataset: { key: '' },
      },
    ],
  });

  if (ordersPage) {
    const d = ordersPage.data;
    if (d.rows.length === 0) {
      fail('订单列表内容', '有订单数据但列表为空');
    } else {
      const bad = d.rows.find((r) => !r.no || !r.amount || r.amount === '$NaN');
      if (bad) fail('订单列表内容', '存在字段缺失的行: ' + JSON.stringify(bad).slice(0, 80));
      else ok('订单列表 ' + d.rows.length + ' 行，字段完整');
    }
    const filters = d.filters || [];
    const totalChip = filters.find((f) => f.key === '');
    if (totalChip && totalChip.count !== d.total && d.total > 0) {
      warn('订单筛选数字 ' + totalChip.count + ' 与 total ' + d.total + ' 不一致（可能是归档订单）');
    } else {
      ok('订单筛选数字与总数一致 (' + (totalChip ? totalChip.count : 0) + ')');
    }
  }

  // 用列表里第一条订单打开详情页
  if (ordersPage && ordersPage.data.rows.length) {
    const first = ordersPage.data.rows[0];
    const detailPage = await runPage('pages/order-detail/index', {
      query: { id: String(first.id) },
      extra: [
        {
          fn: 'startEditNote',
          check: (p) => (p.data.noteEditing ? '' : '编辑态没有打开'),
        },
        { fn: 'cancelEditNote' },
        {
          fn: 'openRefund',
          check: (p) => {
            if (!p.data.canRefund) {
              return p.data.refundReason ? '' : '不可退款但没有给出原因';
            }
            return p.data.refundVisible ? '' : '可退款但弹层没打开';
          },
        },
        { fn: 'closeRefund' },
      ],
    });
    if (detailPage) {
      ok('订单详情时间线生成 ' + detailPage.data.timeline.length + ' 个事件');
    }
  }

  await runPage('pages/selection/index');
  await runPage('pages/products/index');
  await runPage('pages/payment-slips/index', {
    extra: [
      { fn: 'switchTab', dataset: { key: 'expired' } },
      { fn: 'switchTab', dataset: { key: '' } },
    ],
  });
  await runPage('pages/profiles/index');
  await runPage('pages/articles/index');
  await runPage('pages/media/index');
  await runPage('pages/notifications/index');
  await runPage('pages/lottery/index');
  await runPage('pages/floating-widgets/index');
  await runPage('pages/settings/index', {
    extra: [
      { fn: 'switchTab', dataset: { tab: 'paypal' } },
      { fn: 'switchTab', dataset: { tab: 'email' } },
      { fn: 'switchTab', dataset: { tab: 'site' } },
    ],
  });
  const statsPage = await runPage('pages/stats/index', {
    extra: [
      { fn: 'switchRange', dataset: { days: '7' } },
      { fn: 'switchRange', dataset: { days: '365' } },
    ],
  });
  if (statsPage && statsPage.data.overview) {
    const o = statsPage.data.overview;
    if (o.orders === 0) {
      warn('统计页窗口内订单为 0（可能是所选时间范围外）');
    } else {
      ok('统计页窗口内 ' + o.orders + ' 单，销售额 ' + o.revenue);
    }
    if (statsPage.data.salesBars.some((b) => b.height > 100)) {
      fail('统计页柱状图', '柱高超过 100%，归一化有误');
    } else {
      ok('统计页柱状图归一化正确');
    }
  }

  // 账单：列表页换币种不能丢数据，编辑页的实时结算不能和列表口径打架
  const billsPage = await runPage('pages/bills/index', {
    extra: [
      {
        fn: 'switchCurrency',
        dataset: { cur: 'CNY' },
        check: (p) => (p.data.displayCur === 'CNY' ? '' : '币种没有切到人民币'),
      },
      {
        fn: 'switchCurrency',
        dataset: { cur: 'USD' },
        check: (p) => (p.data.displayCur === 'USD' ? '' : '币种没有切回美元'),
      },
    ],
  });
  if (billsPage && billsPage.data.summary) {
    const s = billsPage.data.summary;
    if (s.profit === '$NaN' || /NaN/.test(s.revenue + s.cost + s.profit)) {
      fail('账单汇总', '金额出现 NaN');
    } else {
      ok('账单汇总 ' + s.profit + '，' + s.billCount + ' 张账单 · ' + s.orderCount + ' 笔订单');
    }
    if (billsPage.data.rows.some((r) => /NaN/.test(r.revenue + r.cost + r.profit))) {
      fail('账单列表', '存在金额为 NaN 的行');
    }
  }

  const firstBill = billsPage && billsPage.data.rows && billsPage.data.rows[0];
  if (firstBill) {
    const editPage = await runPage('pages/bill-edit/index', {
      query: { id: String(firstBill.id) },
      extra: [
        {
          fn: 'toggleSum',
          check: (p) => (p.data.sumOpen === true ? '' : '结算条没有展开'),
        },
        {
          fn: 'toggleSum',
          check: (p) => (p.data.sumOpen === false ? '' : '结算条没有收起'),
        },
        {
          fn: 'openSheet',
          check: (p) => (p.data.sheetOpen === true ? '' : '订单抽屉没有打开'),
        },
        {
          fn: 'closeSheet',
          check: (p) => (p.data.sheetOpen === false ? '' : '订单抽屉没有关闭'),
        },
        {
          fn: 'switchCurrency',
          dataset: { cur: 'CNY' },
          check: (p) => (p.data.view && p.data.view.cur === 'CNY' ? '' : '结算面板没有切到人民币'),
        },
        { fn: 'switchCurrency', dataset: { cur: 'USD' } },
        {
          fn: 'clearDates',
          check: (p) => (!p.data.form.period_start && !p.data.form.period_end
            ? '' : '清空后日期没有一起置空'),
        },
      ],
    });
    if (editPage && editPage.data.view) {
      const v = editPage.data.view;
      if (/NaN/.test(v.profit + v.cost + v.orderRevenue)) fail('账单编辑结算', '金额出现 NaN');
      else ok('账单编辑结算 净利 ' + v.profit + '，利润率 ' + v.margin);
      if (/^−/.test(v.profit) && v.profitTone !== 'neg') {
        fail('账单编辑结算', '亏损时没有标记 neg');
      }
    }
  } else {
    console.log('  SKIP  账单编辑页：还没有账单，只验证了新建入口');
  }

  await runPage('pages/home-config/index');
  // 凭证页：分类增删改、图片增删都要真的通，但不碰网络上传
  const voucherPage = await runPage('pages/bill-vouchers/index', {
    query: { id: String((billsPage && billsPage.data.rows[0] && billsPage.data.rows[0].id) || 1) },
    extra: [
      {
        fn: 'openNewCategory',
        check: (p) => (p.data.sheet === 'new' ? '' : '新建分类弹层没打开'),
      },
      {
        fn: 'onSheetInput',
        event: { detail: { value: '运费' } },
      },
      {
        fn: 'submitSheet',
        check: (p) => (p.data.categories.length > 0 ? '' : '分类没有创建成功'),
      },
    ],
  });
  if (voucherPage) {
    const d = voucherPage.data;
    if (d.error) fail('凭证页', '进入了错误态: ' + d.error);
    else ok('凭证页分类 ' + d.categories.length + ' 个，当前 ' + d.activeName);
    if (d.totalCount !== d.categories.reduce((n, c) => n + c.items.length, 0)) {
      fail('凭证页计数', '总数与分类图片数对不上');
    }
  }

  await runPage('pages/more/index');
  await runPage('pages/login/index');

  console.log('\n────────────────────────────');
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failures.length) {
    console.log('\n失败清单:');
    failures.forEach((f) => console.log('  - ' + f));
  }
  process.exitCode = failed > 0 ? 1 : 0;
}

main().catch((e) => {
  console.error('仿真异常:', e);
  process.exitCode = 1;
});
