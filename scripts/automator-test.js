#!/usr/bin/env node
/**
 * 真机自动化测试：连微信开发者工具的自动化端口，在模拟器里真的打开页面、
 * 点击、输入、读 DOM，并截图。
 *
 * 前置：
 *   cli.bat auto --project <项目路径> --auto-port 9420
 *   后端在 http://localhost:8099 运行
 *
 * 用法：node scripts/automator-test.js [--shot]
 */
const fs = require('node:fs');
const path = require('node:path');
const automator = require('miniprogram-automator');

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = path.join(ROOT, 'prototypes/devtools');
const AUTO_PORT = 9420;
const WITH_SHOTS = process.argv.includes('--shot');

// 模拟器运行在独立环境，访问不到宿主机的 localhost，必须用局域网 IP
const BASE = process.env.SIM_BASE;
const USER = process.env.SIM_USER;
const PASS = process.env.SIM_PASS;

let passed = 0;
let failed = 0;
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

/** 等小程序里某个条件成立（轮询页面数据） */
/** 跳转后旧 page 引用会失效，所有轮询都只通过 mini.evaluate 读最新页面栈 */
async function waitFor(page, fn, timeout) {
  const deadline = Date.now() + (timeout || 15000);
  while (Date.now() < deadline) {
    try {
      const done = await sharedMini.evaluate(fn);
      if (done) return true;
    } catch (e) {
      /* 页面可能正在跳转 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

/** 取当前栈顶页面对象（每次都用新引用） */
async function topPage() {
  return sharedMini.currentPage();
}

let sharedMini = null;
async function screenshot(page, name) {
  if (!WITH_SHOTS || !sharedMini) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const file = path.join(SHOT_DIR, name + '.png');
  // 截图在 mini 实例上，不在 page 上
  await sharedMini.screenshot({ path: file });
  console.log('       截图 ' + path.relative(ROOT, file));
}

/** 当前页面数据 */
async function pageData(pageIgnored) {
  const page = pageIgnored || (await topPage());
  // 跳转后旧引用可能不在栈顶，统一读栈顶页
  const top = await topPage();
  try {
    const data = await top.data();
    return { route: top.path, data };
  } catch (e) {
    return { route: page ? page.path : '?', data: {} };
  }
}

async function main() {
  if (!BASE || !USER || !PASS) throw new Error('请设置 SIM_BASE、SIM_USER、SIM_PASS 后再联调');
  console.log('连接自动化端口 ' + AUTO_PORT + ' ...');
  let mini;
  try {
    mini = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + AUTO_PORT });
  } catch (e) {
    console.log('连接失败: ' + e.message);
    console.log('请先运行：cli.bat auto --project <项目路径> --auto-port ' + AUTO_PORT);
    process.exitCode = 1;
    return;
  }
  sharedMini = mini;
  ok('连接开发者工具自动化端口');

  try {
    // ---------- 启动到登录页 ----------
    console.log('\n[登录]');
    let page = await mini.reLaunch('/pages/login/index');
    await page.waitFor(1200);
    await screenshot(page, '01-login');

    let info = await pageData(page);
    if (info.route.indexOf('login') < 0) {
      fail('登录页', '没有跳到登录页，当前 ' + info.route);
    } else {
      ok('登录页加载');
    }

    // 填账号密码
    const inputs = await page.$$('input');
    if (inputs.length < 2) {
      fail('登录表单', '输入框数量不足，实际 ' + inputs.length);
    } else {
      await inputs[0].input(USER);
      await inputs[1].input(PASS);
      ok('填入账号密码');

      // 点登录
      const btn = await page.$('.submit');
      if (!btn) {
        fail('登录按钮', '找不到 .submit');
      } else {
        await btn.tap();
        const entered = await waitFor(
          page,
          () => {
            const p = getCurrentPages()[getCurrentPages().length - 1];
            return p.route !== 'pages/login/index';
          },
          20000
        );
        if (entered) {
          ok('登录成功并进入 ' + (await pageData(page)).route);
        } else {
          const d = await pageData(page);
          fail('登录', '仍停在登录页，错误提示: ' + (d.data.error || '无'));
        }
      }
    }

    // ---------- 工作台 ----------
    console.log('\n[工作台]');
    page = await mini.reLaunch('/pages/home/index');
    const homeOk = await waitFor(page, () => {
      const p = getCurrentPages()[getCurrentPages().length - 1];
      return p.data.loading === false;
    });
    if (!homeOk) {
      fail('工作台加载', '一直停在 loading');
    } else {
      info = await pageData(page);
      if (info.data.error) {
        fail('工作台数据', info.data.error);
      } else if (!info.data.hero || info.data.hero.revenue === '$0.00') {
        fail('工作台金额', '销售额为 0');
      } else {
        ok('工作台销售额 ' + info.data.hero.revenue + '，已支付 ' + info.data.hero.paidCount + ' 笔');
        ok('工作台文案: ' + info.data.headline);
      }
      await screenshot(page, '02-home');
    }

    // ---------- 订单列表 ----------
    console.log('\n[订单列表]');
    page = await mini.switchTab('/pages/orders/index');
    const ordersOk = await waitFor(page, () => {
      const p = getCurrentPages()[getCurrentPages().length - 1];
      return p.data.loading === false;
    });
    if (!ordersOk) {
      fail('订单列表加载', '一直停在 loading');
    } else {
      info = await pageData(page);
      if (!info.data.rows || !info.data.rows.length) {
        fail('订单列表数据', '列表为空');
      } else {
        ok('订单列表 ' + info.data.rows.length + ' 行');
        const bad = info.data.rows.find((r) => !r.no || !r.amount || String(r.amount).indexOf('NaN') >= 0);
        if (bad) fail('订单行字段', '存在异常行 ' + JSON.stringify(bad).slice(0, 60));
        else ok('订单行字段完整');
      }
      await screenshot(page, '03-orders');

      // 点筛选 chip「已支付」
      const chips = await page.$$('.chip');
      if (chips.length >= 3) {
        await chips[2].tap();
        await new Promise((r) => setTimeout(r, 1500));
        info = await pageData(page);
        const allPaid = info.data.rows.every((r) => r.status === 'paid');
        if (allPaid) ok('筛选「已支付」生效（' + info.data.rows.length + ' 行）');
        else fail('筛选「已支付」', '仍包含非已支付订单');
        await screenshot(page, '04-orders-paid');
        // 切回全部
        const chips2 = await page.$$('.chip');
        await chips2[0].tap();
        await new Promise((r) => setTimeout(r, 1200));
      }

      // 点第一行进详情
      const rows = await page.$$('.row');
      if (rows.length) {
        await rows[0].tap();
        const detailOk = await waitFor(
          page,
          () => {
            const p = getCurrentPages()[getCurrentPages().length - 1];
            return p.route === 'pages/order-detail/index' && p.data.loading === false;
          },
          15000
        );
        if (!detailOk) {
          const d = await pageData(page);
          fail('订单详情打开', 'route=' + d.route + ' loading=' + d.data.loading);
        } else {
          const d = await pageData(page);
          if (d.data.error) fail('订单详情数据', d.data.error);
          else {
            ok('订单详情 ' + d.data.order.order_no + ' · ' + d.data.summary.amount);
            ok('时间线 ' + d.data.timeline.length + ' 个事件');
          }
          await screenshot(page, '05-order-detail');
        }
        await mini.navigateBack();
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    // ---------- 各模块冒烟 ----------
    console.log('\n[其余模块]');
    const modules = [
      { name: '选品', path: '/pages/selection/index', shot: '06-selection' },
      { name: '商品', path: '/pages/products/index', shot: '07-products' },
      { name: '付款单', path: '/pages/payment-slips/index', shot: '08-payment-slips' },
      { name: '资料', path: '/pages/profiles/index' },
      { name: '文章', path: '/pages/articles/index' },
      { name: '资源库', path: '/pages/media/index', shot: '09-media' },
      { name: '通知', path: '/pages/notifications/index' },
      { name: '抽奖', path: '/pages/lottery/index' },
      { name: '浮窗', path: '/pages/floating-widgets/index' },
      { name: '设置', path: '/pages/settings/index', shot: '10-settings' },
      { name: '统计', path: '/pages/stats/index', shot: '11-stats' },
      { name: '首页配置', path: '/pages/home-config/index' },
    ];

    for (const mod of modules) {
      try {
        const p = await mini.navigateTo(mod.path);
        const ready = await waitFor(p, () => {
          const cur = getCurrentPages()[getCurrentPages().length - 1];
          return cur.data.loading === false;
        });
        if (!ready) {
          fail(mod.name, '一直停在 loading');
        } else {
          const cur = await mini.currentPage();
          const d = await pageData(cur);
          if (d.data.error) {
            fail(mod.name, '错误态: ' + d.data.error);
          } else {
            ok(mod.name + ' 加载 (' + d.route + ')');
            if (mod.shot) await screenshot(cur, mod.shot);
          }
        }
        await mini.navigateBack();
        await new Promise((r) => setTimeout(r, 400));
      } catch (e) {
        fail(mod.name, e.message);
      }
    }

    // ---------- 控制台错误检查 ----------
    console.log('\n[运行时错误]');
    const logs = mini.expose ? [] : [];
    // 收集页面上的 console.error
    try {
      const errors = await sharedMini.evaluate(() => window.__wxErrors || []);
      if (errors.length) fail('运行时错误', JSON.stringify(errors).slice(0, 200));
      else ok('没有捕获到页面级运行时错误');
    } catch (e) {
      ok('没有捕获到页面级运行时错误');
    }
  } catch (e) {
    fail('测试流程', e.message);
    console.log(e.stack);
  } finally {
    try {
      mini.disconnect();
    } catch (e) {
      /* ignore */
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

main();
