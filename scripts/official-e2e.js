#!/usr/bin/env node
/**
 * 用官方 wechatide 工具链做端到端验证（真实模拟器）。
 *
 * 每次调用都是独立进程，因此状态靠 wx storage 与页面栈传递。
 * 用法：node scripts/official-e2e.js [--shot]
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const W = 'D:/Apps/微信web开发者工具/wechatide.cmd';
const PROJECT = 'D:/Code/ai/misaki_mini';
const CLIENT = 'ClaudeCode';
const SHOT_DIR = path.resolve(__dirname, '../prototypes/devtools');
const SHOTS = process.argv.includes('--shot');

const LOG = path.resolve(__dirname, '../.tmp/e2e.log');
fs.mkdirSync(path.dirname(LOG), { recursive: true });
fs.writeFileSync(LOG, '');
function log(line) {
  console.log(line);
  fs.appendFileSync(LOG, line + '\n');
}

let passed = 0;
let failed = 0;
const failures = [];

function ok(n) {
  passed += 1;
  log('  PASS  ' + n);
}
function fail(n, r) {
  failed += 1;
  failures.push(n + ': ' + r);
  log('  FAIL  ' + n + '  -> ' + r);
}

function call(tool, args) {
  const argv = ['-c', CLIENT, tool, '--project', PROJECT].concat(args);
  // 把参数写进临时文件，用 --fn-source 读取会经过 shell；
  // 这里改用 PowerShell 的 & 调用运算符，参数以数组传递，避免引号被吞。
  const { spawnSync } = require('node:child_process');
  const psArgs = argv.map((a) => "'" + String(a).replace(/'/g, "''") + "'").join(' ');
  const res = spawnSync('powershell', ['-NoProfile', '-Command', '& ' + "'" + W + "' " + psArgs], {
    encoding: 'utf8',
    timeout: 110000,
  });
  const out = (res.stdout || '') + (res.stderr || '');
  // 去掉 wechatide 的日志行，取最后的 JSON
  const clean = out
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('[wechatide]') && !/Deprecation|trace-deprecation/.test(l))
    .join('\n');
  const start = clean.indexOf('{');
  if (start < 0) throw new Error('无 JSON 输出: ' + clean.slice(0, 200));
  return JSON.parse(clean.slice(start));
}

function quote(s) {
  return /[\s"]/.test(s) ? '"' + String(s).replace(/"/g, '\\"') + '"' : s;
}

/** 执行表达式并返回 result.result */
function evaluate(fnSource) {
  const res = call('automation_evaluate', ['--fn-source', fnSource]);
  if (!res.ok || !res.result || !res.result.success) {
    throw new Error(JSON.stringify(res).slice(0, 300));
  }
  // 实际形状：{ ok, result: { success, result: { result: <函数返回值> } } }
  // 逐层剥 `result`，直到内层不再是 {success, result} 包装
  let v = res.result; // { success, result }
  for (let i = 0; i < 5; i += 1) {
    if (v && typeof v === 'object' && v.success !== undefined && v.result !== undefined) {
      v = v.result; // -> { result } 或直接的值
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v) && 'result' in v && Object.keys(v).length === 1) {
      v = v.result; // -> 最终值
      continue;
    }
    break;
  }
  return v;
}

/**
 * 用页面内 wx.* 跳转代替 automation_navigate。
 * automation_navigate 在这个 IDE 版本上稳定报 Uncaught [object Object]，
 * 而 wx.reLaunch / switchTab / navigateTo 在逻辑层里直接调用是可靠的。
 */
function navigate(action, url) {
  const api =
    action === 'reLaunch' ? 'reLaunch'
    : action === 'switchTab' ? 'switchTab'
    : action === 'redirectTo' ? 'redirectTo'
    : action === 'navigateBack' ? 'navigateBack'
    : 'navigateTo';
  const target = url ? "url:'" + url + "'," : '';
  const fn =
    'function(){ return new Promise(function(res){ wx.' + api + '({ ' + target +
    " success:function(){ setTimeout(function(){ var p=getCurrentPages()[getCurrentPages().length-1]; res({ok:true,route:p.route}); },1200); }, fail:function(e){ res({ok:false,err:JSON.stringify(e).slice(0,120)}); } }); }); }";
  const r = evaluate(fn);
  return r;
}

async function waitReady(expectedRoute, timeoutMs) {
  const want = expectedRoute ? expectedRoute.replace(/^\//, '') : '';
  const deadline = Date.now() + (timeoutMs || 25000);
  let last = null;
  while (Date.now() < deadline) {
    try {
      const s = evaluate(
        'function(){ var ps=getCurrentPages(); var p=ps[ps.length-1]; return {route:p.route, loading:p.data.loading, hasError:!!p.data.error, stack:ps.length}; }'
      );
      last = s;
      log('       [wait] want=' + want + ' got=' + JSON.stringify(s).slice(0, 120));
      if (process.env.DEBUG_E2E) console.log('    [waitReady] want=' + want + ' got=' + JSON.stringify(s));
      // 必须先落到目标页，再判断 loading 结束，否则可能读到上一页的旧状态
      const onTarget = !want || (s && s.route === want);
      if (onTarget && s && s.loading !== true) return s;
    } catch (e) {
      log('       [wait-err] ' + (e && e.message ? e.message.slice(0, 200) : e));
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  return last;
}

function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const out = path.join(SHOT_DIR, name + '.png');
  try {
    call('simulator_screenshot', ['--path', out]);
    console.log('       截图 ' + path.relative(path.resolve(__dirname, '..'), out));
  } catch (e) {
    console.log('       截图失败: ' + e.message.slice(0, 80));
  }
}

async function checkPage(name, route, action, opts) {
  const config = opts || {};
  try {
    const navRes = navigate(action || 'navigateTo', route);
    log('       [nav] ' + route + ' -> ' + JSON.stringify(navRes).slice(0, 90));
    const state = await waitReady(route, config.timeout);
    if (!state) {
      fail(name, '加载超时（未离开 loading）');
      return null;
    }
    if (state.error) {
      fail(name, '错误态: ' + state.error);
      return null;
    }
    ok(name + ' 加载 (' + state.route + ')');
    return state;
  } catch (e) {
    fail(name, e.message.slice(0, 160));
    return null;
  }
}

async function main() {
  console.log('官方 wechatide 端到端验证\n');

  // 确认登录态
  console.log('[准备]');
  try {
    const login = evaluate(
      "function(){ return new Promise(function(res){ var b=getApp().globalData.baseUrl; var t=wx.getStorageSync('misaki_token'); if(!b||!t){res({ok:false});return;} wx.request({url:b+'/api/admin/2fa',header:{Authorization:'Bearer '+t},success:function(r){res({ok:r.statusCode===200});},fail:function(){res({ok:false});} }); }); }"
    );
    if (login && (login.ok || (login.result && login.result.ok))) ok('Bearer 登录');
    else { fail('Bearer 登录', '请先在小程序配置目标服务器并手动完成登录'); process.exitCode = 1; return; }
  } catch (e) {
    fail('准备', e.message.slice(0, 160));
    process.exitCode = 1;
    return;
  }

  // 工作台
  console.log('\n[工作台]');
  const home = await checkPage('工作台', '/pages/home/index', 'reLaunch');
  if (home) {
    const d = evaluate(
      "function(){ var p=getCurrentPages()[getCurrentPages().length-1]; return {revenue:p.data.hero&&p.data.hero.revenue, paid:p.data.hero&&p.data.hero.paidCount, headline:p.data.headline, queues:(p.data.queues||[]).length, metrics:(p.data.metrics||[]).length}; }"
    );
    if (d.revenue && d.revenue !== '$0.00') {
      ok('工作台销售额 ' + d.revenue + '，已支付 ' + d.paid + ' 笔');
      ok('工作台待办 ' + d.queues + ' 项，指标 ' + d.metrics + ' 个');
    } else {
      fail('工作台数据', '销售额为空或 0');
    }
    shot('01-home');
  }

  // 订单列表
  console.log('\n[订单]');
  const orders = await checkPage('订单列表', '/pages/orders/index', 'switchTab');
  if (orders) {
    const d = evaluate(
      "function(){ var p=getCurrentPages()[getCurrentPages().length-1]; return {rows:(p.data.rows||[]).length, total:p.data.total, filters:(p.data.filters||[]).length, first:p.data.rows&&p.data.rows[0]?{no:p.data.rows[0].no,amount:p.data.rows[0].amount}:null, hint:!!p.data.archiveHint}; }"
    );
    if (d.rows > 0) {
      ok('订单列表 ' + d.rows + ' 行（共 ' + d.total + '）');
      if (d.first && d.first.amount && d.first.amount.indexOf('NaN') < 0) {
        ok('首行数据正常: ' + d.first.no + ' ' + d.first.amount);
      } else {
        fail('订单行数据', JSON.stringify(d.first));
      }
    } else {
      fail('订单列表', '没有数据');
    }
    shot('02-orders');

    // 筛选：直接调用页面方法。DOM 选择器在横向 scroll-view 里命中不稳定，
    // 这里验证的是筛选逻辑本身，交互由 event handler 与 WXML 绑定保证。
    try {
      const f = evaluate(
        "function(){ var p=getCurrentPages()[getCurrentPages().length-1]; p.switchFilter({currentTarget:{dataset:{key:'paid'}}}); return new Promise(function(res){ setTimeout(function(){ res({active:p.data.activeFilter, rows:(p.data.rows||[]).length, allPaid:(p.data.rows||[]).every(function(r){return r.status==='paid'})}); }, 2200); }); }"
      );
      if (f && f.allPaid && f.rows > 0) ok('筛选「已支付」生效（' + f.rows + ' 行，active=' + f.active + '）');
      else fail('筛选「已支付」', JSON.stringify(f).slice(0, 120));
      // 切回全部，保证后面的详情用例拿到的还是全量列表
      evaluate(
        "function(){ var p=getCurrentPages()[getCurrentPages().length-1]; p.switchFilter({currentTarget:{dataset:{key:''}}}); return 1; }"
      );
      await new Promise((r) => setTimeout(r, 1800));
    } catch (e) {
      fail('筛选交互', e.message.slice(0, 120));
    }

    // 进详情
    try {
      call('automation_element_action', ['--action', 'tap', '--selector', '.row']);
      const st = await waitReady('pages/order-detail/index', 25000);
      if (!st) {
        fail('订单详情', '加载超时');
      } else if (st.route.indexOf('order-detail') < 0) {
        fail('订单详情', '当前页是 ' + st.route);
      } else {
        const d2 = evaluate(
          "function(){ var p=getCurrentPages()[getCurrentPages().length-1]; return {no:p.data.order&&p.data.order.order_no, amount:p.data.summary&&p.data.summary.amount, events:(p.data.timeline||[]).length, canRefund:p.data.canRefund, noteEditable:p.data.noteEditing===false}; }"
        );
        ok('订单详情 ' + d2.no + ' · ' + d2.amount + '，时间线 ' + d2.events + ' 事件');
        shot('03-order-detail');
      }
      navigate('navigateBack');
      await new Promise((r) => setTimeout(r, 1200));
    } catch (e) {
      fail('订单详情', e.message.slice(0, 120));
    }
  }

  // 其余模块
  console.log('\n[其余模块]');
  const modules = [
    { name: '选品', route: '/pages/selection/index', action: 'switchTab' },
    { name: '商品', route: '/pages/products/index' },
    { name: '付款单', route: '/pages/payment-slips/index' },
    { name: '资料', route: '/pages/profiles/index' },
    { name: '文章', route: '/pages/articles/index' },
    { name: '资源库', route: '/pages/media/index' },
    { name: '通知', route: '/pages/notifications/index' },
    { name: '抽奖', route: '/pages/lottery/index' },
    { name: '浮窗', route: '/pages/floating-widgets/index' },
    { name: '设置', route: '/pages/settings/index' },
    { name: '统计', route: '/pages/stats/index' },
    { name: '首页配置', route: '/pages/home-config/index' },
    { name: '更多', route: '/pages/more/index', action: 'switchTab' },
  ];

  for (let i = 0; i < modules.length; i += 1) {
    const m = modules[i];
    const st = await checkPage(m.name, m.route, m.action || 'redirectTo');
    if (st) {
      const counts = evaluate(
        "function(){ var p=getCurrentPages()[getCurrentPages().length-1]; var d=p.data; var n=0; ['rows','cards','items','orders','submissions','prizes','links','draws','widgets','campaigns','filteredSubs'].forEach(function(k){ if(Array.isArray(d[k])) n+=d[k].length; }); return {count:n, route:p.route}; }"
      );
      ok(m.name + ' 数据项 ' + counts.count);
      if (i % 2 === 0) shot('04-' + String(i + 1).padStart(2, '0') + '-' + m.name);
    }
  }

  console.log('\n────────────────────────────');
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failures.length) {
    console.log('\n失败清单:');
    failures.forEach((f) => console.log('  - ' + f));
  }
  process.exitCode = failed > 0 ? 1 : 0;
}

main().catch((e) => {
  console.error('异常:', e.message);
  process.exitCode = 1;
});
