#!/usr/bin/env node
/**
 * 把小程序页面渲染成手机尺寸的 PNG，用于目检视觉。
 *
 * 这不是模拟器：它把 wxss 转成普通 CSS，把 wxml 用页面真实数据渲染成静态 HTML，
 * 再用 headless Chrome 截图。能真实反映排版、间距、层级，但交互不会真的发生。
 *
 * 用法：node scripts/render-preview.js [页面名...]
 * 输出：prototypes/preview/<页面名>.png
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');
const OUT = path.join(ROOT, 'prototypes/preview');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

fs.mkdirSync(OUT, { recursive: true });

/* ---------- wxss -> css ---------- */
function wxssToCss(wxss) {
  return wxss
    // rpx 按 390px 屏宽换算：750rpx = 390px，所以 1rpx = 0.52px
    .replace(/(\d*\.?\d+)rpx/g, (_, n) => (parseFloat(n) * 0.52).toFixed(2) + 'px')
    // env(safe-area-inset-*) 在预览里按 0 处理
    .replace(/env\(safe-area-inset-[a-z]+\)/g, '0px')
    // page 选择器换成 body。必须带 m：app.wxss 的 `page {` 在文件开头，
    // 前面没有 }，不加 m 时 (^|\}) 匹配不到，整套变量会失效（按钮变白底白字）
    .replace(/(^|\})\s*page\s*\{/gm, '$1 body {')
    .replace(/:host\s*\{/g, 'body {');
}

/* ---------- wxml -> html ---------- */
const { render } = require('./wxml-render');

function renderWxml(wxml, data) {
  return render(wxml, data);
}

/* ---------- 截图 ---------- */
function buildHtml(pagePath, data, pageCss) {
  const wxml = fs.readFileSync(path.join(MINI, pagePath + '.wxml'), 'utf8');
  const appCss = wxssToCss(fs.readFileSync(path.join(MINI, 'app.wxss'), 'utf8'));
  const navCss = wxssToCss(
    fs.readFileSync(path.join(MINI, 'components/nav-bar/index.wxss'), 'utf8')
  );

  const body = renderWxml(wxml, data);

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 390px; background: #fffaf8; }
  body { font-family: -apple-system, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif; }
  ${appCss}
  ${navCss}
  .nav-preview { position: relative; }
  .nav-preview .nav { position: relative; }
  input, textarea {
    border: 1px solid #e6cdd7; border-radius: 12px; padding: 10px 12px;
    font-size: 15px; font-family: inherit; background: #fff; width: 100%;
    color: #2a1620; outline: none;
  }
  input::placeholder, textarea::placeholder { color: #b7a4ae; }
  textarea { min-height: 88px; resize: none; }
  .fake-switch {
    display: inline-block; width: 46px; height: 28px; border-radius: 999px;
    background: #e6cdd7; position: relative; vertical-align: middle;
  }
  .fake-switch::after {
    content: ''; position: absolute; top: 2px; left: 2px; width: 24px; height: 24px;
    border-radius: 50%; background: #fff;
  }
  ${pageCss}
</style></head><body>${body}</body></html>`;
}

/* ---------- 主流程：复用 simulate.js 的加载器拿真实数据 ---------- */
async function main() {
  const targets = process.argv.slice(2);
  const { loadPageData, BASE } = require('./simulate-lib');
  const pages = targets.length
    ? targets
    : ['home', 'orders', 'order-detail', 'selection', 'products', 'payment-slips', 'profiles', 'stats'];

  // 需要参数的页面，用真实数据里的第一条
  const { httpRequest, login } = require('./simulate-lib');
  if (await login() !== 302) throw new Error('登录失败，停止读取预览数据');
  const headers = require('../miniprogram/utils/request').buildHeaders();
  const ordersRes = await httpRequest(BASE + '/api/admin/orders?page=1', { headers });
  const firstOrderId = ordersRes.data && ordersRes.data.orders && ordersRes.data.orders[0] && ordersRes.data.orders[0].id;
  const listsRes = await httpRequest(BASE + '/api/admin/selection/lists', { headers });
  const firstListId = listsRes.data && listsRes.data.lists && listsRes.data.lists[0] && listsRes.data.lists[0].id;
  const slipsRes = await httpRequest(BASE + '/api/admin/payment-slips', { headers });
  const firstSlipId = slipsRes.data && slipsRes.data.slips && slipsRes.data.slips[0] && slipsRes.data.slips[0].slip.id;
  const productsRes = await httpRequest(BASE + '/api/admin/products', { headers });
  const firstProductId = productsRes.data && productsRes.data[0] && productsRes.data[0].id;
  const profilesRes = await httpRequest(BASE + '/api/admin/profiles', { headers });
  const firstProfileId = profilesRes.data && profilesRes.data.profiles && profilesRes.data.profiles[0] && profilesRes.data.profiles[0].id;
  const campaignRes = await httpRequest(BASE + '/api/admin/lottery/campaigns', { headers });
  const firstCampaignId = campaignRes.data && campaignRes.data.campaigns && campaignRes.data.campaigns[0] && campaignRes.data.campaigns[0].id;
  // 账单编辑页需要真实账单；库里没有时传 0 走新建态（新建态也能看版式）
  const billsRes = await httpRequest(BASE + '/api/admin/bills', { headers });
  const firstBillId = billsRes.data && billsRes.data.bills && billsRes.data.bills[0] && billsRes.data.bills[0].id;

  const QUERIES = {
    'pages/order-detail/index': { id: String(firstOrderId || 1) },
    'pages/selection-detail/index': { id: String(firstListId || 1) },
    'pages/payment-slip-detail/index': { id: String(firstSlipId || 1) },
    'pages/product-edit/index': { id: String(firstProductId || 1) },
    'pages/profile-detail/index': { id: String(firstProfileId || 1) },
    'pages/lottery-detail/index': { id: String(firstCampaignId || 1) },
    'pages/bill-edit/index': firstBillId ? { id: String(firstBillId) } : {},
  };

  for (const name of pages) {
    const pagePath = name.indexOf('pages/') === 0 ? name : 'pages/' + name + '/index';
    let data;
    try {
      data = await loadPageData(pagePath, QUERIES[pagePath] || {});
    } catch (e) {
      console.log('跳过 ' + pagePath + ': ' + e.message);
      continue;
    }
    if (!data) {
      console.log('跳过 ' + pagePath + ': 没有拿到数据');
      continue;
    }
    const cssFile = path.join(MINI, pagePath + '.wxss');
    const pageCss = fs.existsSync(cssFile) ? wxssToCss(fs.readFileSync(cssFile, 'utf8')) : '';
    const html = buildHtml(pagePath, data, pageCss);
    const htmlFile = path.join(OUT, '_' + name.replace(/\//g, '_') + '.html');
    fs.writeFileSync(htmlFile, html, 'utf8');

    const png = path.join(OUT, name.replace(/\//g, '_') + '.png');
    const height = Math.min(2400, Math.max(844, estimateHeight(html)));
    execFileSync(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=2',
      '--window-size=390,' + height,
      '--screenshot=' + png,
      'file:///' + htmlFile.replace(/\\/g, '/'),
    ]);
    fs.unlinkSync(htmlFile);
    console.log('rendered ' + path.relative(ROOT, png) + ' (' + height + 'px)');
  }
}

function estimateHeight(html) {
  // 粗略估算内容高度：每行文字约 26px，先给一个保守值
  const lines = (html.match(/<(div|span|img|input|textarea)/g) || []).length;
  return Math.min(2400, Math.max(900, lines * 34));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
