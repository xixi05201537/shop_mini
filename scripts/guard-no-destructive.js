#!/usr/bin/env node
/**
 * 测试安全护栏：确认测试脚本里没有任何会改动真实数据的调用。
 *
 * 背景：这套测试跑的是真实后端 + 真实数据库副本，订单详情页有退款按钮。
 * 一旦有人在测试里加了 submitRefund 或直接打 /refund 接口，就会真的把钱退掉。
 *
 * 允许的只读/无副作用调用：
 *   openRefund / closeRefund / fillFullAmount / validateRefund  （只操作前端弹层与校验）
 *   startEditNote / cancelEditNote / onNoteInput                 （只切换输入态）
 *   onField / switchTab / switchFilter / switchRange / onSearchInput（纯前端状态）
 *
 * 禁止出现在 tests/ 与 scripts/（除本文件）中的模式见下方 FORBIDDEN。
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SELF = path.basename(__filename);

const FORBIDDEN = [
  // 资金操作
  { re: /submitRefund\s*\(/, why: '会真的发起退款' },
  { re: /refundOrder\s*\(/, why: '直接调用退款接口' },
  { re: /\/api\/admin\/orders\/['"`]?\s*\+\s*[^)]*\+\s*['"`]\/refund/, why: '请求退款接口' },
  { re: /['"`]\/refund['"`]/, why: '引用退款接口路径' },
  // 破坏性写操作
  { re: /archivePendingOrders\s*\(/, why: '会批量归档真实订单' },
  { re: /archiveOrder\s*\(/, why: '会归档真实订单' },
  { re: /deleteProduct\s*\(|deleteArticle\s*\(|deleteMedia\s*\(|deleteFloatingWidget\s*\(/, why: '会删除真实数据' },
  { re: /deletePaymentSlip\s*\(|cancelPaymentSlip\s*\(/, why: '会作废真实付款单' },
  { re: /updateSettingsSection\s*\(/, why: '会写入真实站点配置' },
  { re: /updateAccount\s*\(/, why: '会修改管理员账号' },
  { re: /saveNotification\s*\(/, why: '会写入真实通知' },
  { re: /createProduct\s*\(|updateProduct\s*\(/, why: '会写入真实商品' },
  { re: /createArticle\s*\(|updateArticle\s*\(|pinArticle\s*\(/, why: '会写入真实文章' },
  { re: /setSubmissionStatus\s*\(|updateSubmissionNote\s*\(|updateSubmissionLine\s*\(/, why: '会修改客户提交' },
  { re: /createPaymentSlip\s*\(|updatePaymentSlip\s*\(/, why: '会写入真实付款单' },
  { re: /createBill\s*\(|updateBill\s*\(|deleteBill\s*\(/, why: '会写入或删除真实账单' },
  { re: /setHomeProduct\s*\(/, why: '会改变前台首页商品' },
  { re: /syncMediaToR2\s*\(/, why: '会触发真实对象存储写入' },
  { re: /backup\/import/, why: '会覆盖数据库' },
  { re: /mockWxMethod\([^)]*['"]request['"]/, why: 'mock 掉请求会让测试失去真实覆盖' },
];

function walk(dir, out) {
  fs.readdirSync(dir).forEach((name) => {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (name === 'node_modules' || name === '.tmp') return;
      walk(full, out);
      return;
    }
    if (!full.endsWith('.js')) return;
    out.push(full);
  });
  return out;
}

const targets = [];
walk(path.join(ROOT, 'tests'), targets);
walk(path.join(ROOT, 'scripts'), targets);

let problems = 0;
targets.forEach((file) => {
  const name = path.basename(file);
  if (name === SELF) return;
  // 预览/图标生成等纯工具不执行网络写操作，跳过
  if (name === 'render-preview.js' || name === 'wxml-render.js' || name === 'make-icons.js') return;

  const src = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);

  FORBIDDEN.forEach((rule) => {
    const m = rule.re.exec(src);
    if (!m) return;
    // 允许出现在注释里（说明为什么不能用）
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const lineEnd = src.indexOf('\n', m.index);
    const line = src.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;

    problems += 1;
    console.log('  BLOCK  ' + rel + ' 含 ' + rule.why + '：' + line.trim().slice(0, 90));
  });
});

console.log('');
if (problems) {
  console.log('发现 ' + problems + ' 处可能改动真实数据的调用，测试已阻断。');
  process.exitCode = 1;
} else {
  console.log('安全护栏通过：测试脚本没有任何改动真实数据的调用。');
}
