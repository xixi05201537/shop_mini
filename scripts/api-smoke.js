#!/usr/bin/env node
/**
 * 对真实后端做冒烟测试：验证小程序实际消费的接口契约。
 *
 * 用法：
 *   node scripts/api-smoke.js [baseUrl] [username] [password]
 * 也可通过 SIM_BASE / SIM_USER / SIM_PASS 配置；不内置凭据。
 *
 * 只做读操作 + 登录，不改任何数据。
 * 用 node:http 而不是 fetch：Windows 上 Node 25 的 undici 连接池在进程退出时
 * 会打印 uv_close 断言，污染测试输出。
 */

const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');

const BASE = (process.argv[2] || process.env.SIM_BASE || '').replace(/\/+$/, '');
const USER = process.argv[3] || process.env.SIM_USER;
const PASS = process.argv[4] || process.env.SIM_PASS;

let token = '';
let passed = 0;
let failed = 0;

function ok(name, detail) {
  passed += 1;
  console.log('  PASS  ' + name + (detail ? '  (' + detail + ')' : ''));
}

function fail(name, reason) {
  failed += 1;
  console.log('  FAIL  ' + name + '  -> ' + reason);
}

function rawRequest(path, options) {
  const opts = options || {};
  return new Promise((resolve, reject) => {
    const target = new URL(BASE + path);
    const client = target.protocol === 'https:' ? https : http;
    const body = opts.body;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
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
          let json = null;
          try {
            json = JSON.parse(text);
          } catch (e) {
            json = null;
          }
          resolve({ status: res.statusCode, json, text, headers: res.headers });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('请求超时')));
    if (body) req.write(body);
    req.end();
  });
}

function req(path, opts) {
  return rawRequest(path, opts);
}

async function check(name, path, validate) {
  try {
    const r = await req(path);
    if (r.status !== 200) return fail(name, 'HTTP ' + r.status + ' ' + r.text.slice(0, 80));
    if (!r.json) return fail(name, '不是 JSON: ' + r.text.slice(0, 80));
    if (validate) {
      const problem = validate(r.json);
      if (problem) return fail(name, problem);
    }
    ok(name);
  } catch (e) {
    fail(name, e.message);
  }
}

function isArray(v) {
  return Array.isArray(v);
}

function needKeys(obj, keys) {
  const missing = keys.filter((k) => !(k in obj));
  return missing.length ? '缺少字段 ' + missing.join(', ') : '';
}

async function main() {
  if (!BASE || !USER || !PASS) throw new Error('请设置 SIM_BASE、SIM_USER、SIM_PASS 后再联调');
  console.log('目标后端: ' + BASE + '\n');

  console.log('[登录]');
  const login = await req('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  if (login.status !== 200 || !login.json || login.json.two_factor === true || login.json.ok !== true || !login.json.token) {
    fail('POST /api/admin/login', login.json && login.json.two_factor ? '账号需要两步验证；该只读脚本不自动兑换' : 'HTTP ' + login.status);
    console.log('\n登录失败，后续检查跳过。');
    process.exitCode = 1;
    return;
  }
  token = login.json.token;
  ok('POST /api/admin/login', '200');

  const probe = await req('/api/admin/stats?days=1');
  if (probe.status === 200) ok('正式 Bearer 生效');
  else fail('正式 Bearer 生效', 'HTTP ' + probe.status);

  console.log('\n[统计]');
  await check('GET /api/admin/stats', '/api/admin/stats?days=30', (d) =>
    needKeys(d, ['overview', 'daily_sales', 'pageview_stats', 'total_pv', 'total_uv'])
  );
  await check('stats.overview 字段完整', '/api/admin/stats?days=30', (d) =>
    needKeys(d.overview, [
      'total_revenue', 'total_orders', 'paid_orders', 'pending_orders',
      'avg_order_value', 'conversion_rate',
    ])
  );
  await check('GET /api/admin/pageview-details', '/api/admin/pageview-details?days=30&page_num=1', (d) =>
    needKeys(d, ['details', 'total', 'total_pages'])
  );

  console.log('\n[订单]');
  await check('GET /api/admin/orders', '/api/admin/orders?page=1', (d) => {
    if (!isArray(d.orders)) return 'orders 不是数组';
    return typeof d.total === 'number' ? '' : 'total 不是数字';
  });
  const ordersRes = await req('/api/admin/orders?page=1');
  const firstOrder = ordersRes.json && ordersRes.json.orders && ordersRes.json.orders[0];
  if (firstOrder) {
    await check('GET /api/admin/orders/:id', '/api/admin/orders/' + firstOrder.id, (d) =>
      needKeys(d, ['id', 'order_no', 'status', 'total_amount', 'refunded_amount', 'mail_buyer_status'])
    );
    await check('GET /api/admin/orders/:id/same-ip', '/api/admin/orders/' + firstOrder.id + '/same-ip', (d) =>
      isArray(d.orders) ? '' : 'orders 不是数组'
    );
    await check('GET /api/admin/orders/:id/related', '/api/admin/orders/' + firstOrder.id + '/related', (d) =>
      needKeys(d, ['orders', 'total', 'linked_ids'])
    );
  } else {
    fail('订单详情', '数据库里没有订单，无法取样');
  }
  await check('订单搜索', '/api/admin/orders?search=Kirsten&page=1', (d) =>
    isArray(d.orders) ? '' : 'orders 不是数组'
  );

  console.log('\n[内容]');
  await check('GET /api/admin/products', '/api/admin/products', (d) =>
    isArray(d) ? '' : '不是数组'
  );
  await check('GET /api/admin/articles', '/api/admin/articles', (d) =>
    isArray(d) ? '' : '不是数组'
  );
  await check('GET /api/admin/notifications', '/api/admin/notifications', (d) =>
    isArray(d) ? '' : '不是数组'
  );
  await check('GET /api/admin/media', '/api/admin/media?page=1', (d) => {
    if (!isArray(d.media)) return 'media 不是数组';
    return typeof d.total === 'number' ? '' : 'total 不是数字';
  });

  console.log('\n[补齐的只读接口]');
  await check('GET /api/admin/selection/lists', '/api/admin/selection/lists', (d) => {
    if (!isArray(d.lists)) return 'lists 不是数组（空库也必须返回 []）';
    return typeof d.total === 'number' ? '' : 'total 不是数字';
  });
  await check('GET /api/admin/selection/items', '/api/admin/selection/items', (d) =>
    isArray(d.items) ? '' : 'items 不是数组'
  );
  await check('GET /api/admin/selection/categories', '/api/admin/selection/categories', (d) =>
    isArray(d.categories) ? '' : 'categories 不是数组'
  );
  await check('GET /api/admin/profiles', '/api/admin/profiles', (d) => {
    if (!isArray(d.profiles)) return 'profiles 不是数组';
    return needKeys(d, ['total', 'page', 'per_page', 'total_pages']);
  });
  await check('GET /api/admin/payment-slips', '/api/admin/payment-slips', (d) => {
    if (!isArray(d.slips)) return 'slips 不是数组';
    if (!d.counts) return '缺少 counts';
    if (d.slips.length) {
      const s = d.slips[0];
      if (!s.slip) return '缺少 slip 对象';
      if (!s.display_status) return '缺少 display_status';
    }
    return '';
  });
  await check('GET /api/admin/floating-widget', '/api/admin/floating-widget', (d) =>
    isArray(d.widgets) ? '' : 'widgets 不是数组'
  );
  await check('GET /api/admin/lottery/campaigns', '/api/admin/lottery/campaigns', (d) =>
    isArray(d.campaigns) ? '' : 'campaigns 不是数组（空库也必须返回 []）'
  );
  await check('GET /api/admin/lottery/campaigns?include=detail', '/api/admin/lottery/campaigns?include=detail', (d) => {
    if (!isArray(d.campaigns)) return 'campaigns 不是数组';
    if (d.campaigns.length) {
      return needKeys(d.campaigns[0], ['campaign', 'prizes', 'links', 'draws']);
    }
    return '';
  });

  const lists = await req('/api/admin/selection/lists');
  const listId = lists.json && lists.json.lists && lists.json.lists[0] && lists.json.lists[0].id;
  if (listId) {
    await check(
      'GET /api/admin/selection/submissions?list_id=',
      '/api/admin/selection/submissions?list_id=' + listId,
      (d) => (isArray(d.submissions) ? '' : 'submissions 不是数组')
    );
  }
  const noList = await req('/api/admin/selection/submissions');
  if (noList.status === 400) ok('缺少 list_id 返回 400');
  else fail('缺少 list_id 返回 400', 'HTTP ' + noList.status);

  console.log('\n[账单]');
  await check('GET /api/admin/bills', '/api/admin/bills', (d) => {
    if (!Array.isArray(d.bills)) return 'bills 不是数组（空库也必须返回 []）';
    if (!d.summary) return '缺少 summary';
    const missing = needKeys(d.summary, ['bill_count', 'revenue_usd', 'cost_usd', 'profit_usd']);
    if (missing) return missing;
    if (!d.exchange_rate) return '缺少 exchange_rate';
    if (!(Number(d.exchange_rate.usd_to_cny) > 0)) return 'usd_to_cny 不是正数';
    if (d.bills.length) {
      const b = d.bills[0];
      const need = needKeys(b, [
        'id', 'name', 'revenue_usd', 'cost_usd', 'profit_usd', 'margin',
        'revenue_cny', 'cost_cny', 'profit_cny', 'costs', 'orders', 'order_count',
      ]);
      if (need) return need;
      if (!Array.isArray(b.costs)) return 'costs 不是数组';
      if (!Array.isArray(b.orders)) return 'orders 不是数组';
    }
    return '';
  });
  await check('GET /api/admin/bills/orders', '/api/admin/bills/orders?limit=5', (d) => {
    if (!Array.isArray(d.orders)) return 'orders 不是数组';
    if (d.orders.length) {
      const need = needKeys(d.orders[0], ['order_id', 'order_no', 'total_amount', 'net_usd', 'status']);
      if (need) return need;
      // 可关联订单只能是已支付，否则收入口径会算错
      const bad = d.orders.find((o) => o.status !== 'paid');
      if (bad) return '返回了非已支付订单 ' + bad.order_no;
    }
    return '';
  });
  await check('GET /api/admin/exchange-rate', '/api/admin/exchange-rate', (d) => {
    if (!(Number(d.usd_to_cny) > 0)) return 'usd_to_cny 不是正数';
    return needKeys(d, ['date', 'source', 'stale']);
  });

  const billsRes = await req('/api/admin/bills');
  const billId = billsRes.json && billsRes.json.bills && billsRes.json.bills[0] && billsRes.json.bills[0].id;
  if (billId) {
    await check('GET /api/admin/bills/:id', '/api/admin/bills/' + billId, (d) =>
      needKeys(d, ['id', 'name', 'revenue_usd', 'cost_usd', 'profit_usd', 'costs', 'orders'])
    );
  } else {
    console.log('  SKIP  账单详情：库里还没有账单');
  }

  console.log('\n[设置]');
  for (const section of ['site', 'paypal', 'email', 'storage', 'home']) {
    await check('GET /api/admin/settings/' + section, '/api/admin/settings/' + section, (d) =>
      d && typeof d === 'object' ? '' : '不是对象'
    );
  }

  console.log('\n[鉴权]');
  const saved = token;
  token = '';
  const anon = await req('/api/admin/stats?days=1');
  if (anon.status === 401 && anon.json && anon.json.error) {
    ok('未登录访问返回 401 unauthorized');
  } else {
    fail('未登录访问返回 401', 'HTTP ' + anon.status);
  }
  token = saved;

  console.log('\n────────────────────────────');
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  process.exitCode = failed > 0 ? 1 : 0;
}

main().catch((e) => {
  console.error('冒烟测试异常中断:', e);
  process.exitCode = 1;
});
