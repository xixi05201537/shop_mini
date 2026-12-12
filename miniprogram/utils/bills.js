/**
 * 账单（Bill）口径与计算。
 *
 * 与 shop_go 后台完全同源：
 *   收入 = 关联订单实收（已扣退款）+ 其他收入
 *   成本 = 各成本行按其币种折算成美元后求和
 *   净利润 = 收入 − 成本
 * 金额一律以美元为主口径落库，人民币只是展示层按汇率换算的结果。
 *
 * 纯函数，不依赖 wx.*，可以直接在 Node 里单测。
 */

/** 成本行与其他收入只开放这两种币种，和后台 normalizeBillCurrency 一致 */
const CURRENCIES = ['USD', 'CNY'];

/** 成本项的快捷名称，和网页后台的预设按钮一致 */
const COST_PRESETS = ['运费', '礼物费', '赠品成本', '包装费', '平台手续费', '广告投放', '其他'];

function num(value) {
  const n = typeof value === 'number' ? value : parseFloat(value);
  return isFinite(n) ? n : 0;
}

/**
 * 币种归一：只有 CNY/RMB/¥ 算人民币，其余一律按美元处理。
 * 这是后台 normalizeBillCurrency 的镜像，保证手机端预览和保存结果一致。
 */
function normalizeCurrency(currency) {
  const s = String(currency == null ? '' : currency).trim().toUpperCase();
  if (s === 'CNY' || s === 'RMB' || s === '¥') return 'CNY';
  return 'USD';
}

/** 按币种折算成美元 */
function toUSD(amount, currency, rate) {
  const n = num(amount);
  const r = num(rate);
  if (normalizeCurrency(currency) === 'CNY' && r > 0) return n / r;
  return n;
}

/** 把美元金额换算回目标币种 */
function fromUSD(usd, currency, rate) {
  const n = num(usd);
  const r = num(rate);
  if (normalizeCurrency(currency) === 'CNY' && r > 0) return n * r;
  return n;
}

/**
 * 金额格式化：两位小数 + 千分位，负数用「−」而不是「-」。
 * currency 传的是「这个数字本身是什么币种」，不做换算。
 */
function money(value, currency) {
  const n = num(value);
  const neg = n < 0;
  const parts = Math.abs(n).toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const symbol = normalizeCurrency(currency) === 'CNY' ? '¥' : '$';
  return (neg ? '−' : '') + symbol + parts.join('.');
}

/** 把美元金额按当前展示币种渲染成文案 */
function show(usd, displayCur, rate) {
  const cur = displayCur === 'CNY' ? 'CNY' : 'USD';
  return money(cur === 'CNY' ? fromUSD(usd, 'CNY', rate) : num(usd), cur);
}

/**
 * 单笔关联订单折算成美元实收。
 * 只有已支付订单算收入；退款后不足 0 按 0 计。与后台 sumBillOrderRevenue 一致。
 */
function orderNetUSD(order, rate) {
  if (!order || order.status !== 'paid') return 0;
  const net = Math.max(0, num(order.total_amount) - num(order.refunded_amount));
  return toUSD(net, order.currency, rate);
}

/** 一条成本行折算成美元 */
function costRowUSD(cost, rate) {
  if (!cost) return 0;
  return toUSD(cost.amount, cost.currency, rate);
}

/**
 * 清洗成本行，与后台 normalize() 一致：
 * 去空白、统一币种、金额不为负、名称为空且金额为 0 的行直接丢弃。
 */
function cleanCosts(costs) {
  const out = [];
  (costs || []).forEach((raw) => {
    const name = String(raw && raw.name != null ? raw.name : '').trim();
    const note = String(raw && raw.note != null ? raw.note : '').trim();
    const currency = normalizeCurrency(raw && raw.currency);
    const amount = Math.max(0, num(raw && raw.amount));
    if (!name && amount === 0) return;
    out.push({ name: name || '未命名成本', amount, currency, note });
  });
  return out;
}

/** 账单周期文案："12-01 ~ 12-15" */
function periodText(start, end) {
  const s = shortDate(start);
  const e = shortDate(end);
  if (s && e) return s + ' ~ ' + e;
  if (s) return s + ' 起';
  if (e) return '截至 ' + e;
  return '';
}

function shortDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value == null ? '' : value).trim());
  return m ? m[2] + '-' + m[3] : '';
}

/**
 * 编辑页的实时结算结果。
 * 输入：已选订单、成本行、其他收入、汇率、展示币种。
 * 输出：全部为可直接渲染的文案，外加 raw 里的美元原值。
 */
function computeView(input) {
  const src = input || {};
  const rate = num(src.rate);
  const orders = src.orders || [];
  const costs = src.costs || [];
  const cur = src.displayCur === 'CNY' ? 'CNY' : 'USD';

  const orderRevenueUSD = orders.reduce((sum, o) => sum + orderNetUSD(o, rate), 0);
  const otherIncomeUSD = toUSD(src.otherIncome, src.otherIncomeCurrency, rate);
  const costUSD = costs.reduce((sum, c) => sum + costRowUSD(c, rate), 0);
  const revenueUSD = orderRevenueUSD + otherIncomeUSD;
  const profitUSD = revenueUSD - costUSD;
  const margin = revenueUSD > 0 ? (profitUSD / revenueUSD) * 100 : 0;
  const orderCount = orders.length;

  // 与输入的 costs 一一对齐：编辑页每行下面展示人民币折算值，不能按清洗后的下标取
  const costConvert = costs.map((c) => {
    const currency = normalizeCurrency(c && c.currency);
    const amount = num(c && c.amount);
    if (currency !== 'CNY' || amount <= 0) return '';
    return show(toUSD(amount, currency, rate), cur, rate);
  });

  const breakdown = costs
    .filter((c) => num(c && c.amount) !== 0 || String((c && c.name) || '').trim())
    .map((c) => {
      const usd = costRowUSD(c, rate);
      const pct = costUSD > 0 ? (usd / costUSD) * 100 : 0;
      const currency = normalizeCurrency(c.currency);
      return {
        name: String(c.name || '').trim() || '未命名成本',
        currency,
        // 人民币行额外标出原币金额，方便核对
        original: currency === 'CNY' ? money(c.amount, 'CNY') : '',
        usdText: show(usd, cur, rate),
        pctText: pct.toFixed(1) + '%',
        pct: Math.max(0, Math.min(100, pct)),
      };
    });

  return {
    orderRevenue: show(orderRevenueUSD, cur, rate),
    otherIncome: show(otherIncomeUSD, cur, rate),
    // 其他收入用人民币录入时，补一句折算后的美元，和人民币成本行保持一致
    otherIncomeConvert: normalizeCurrency(src.otherIncomeCurrency) === 'CNY' && num(src.otherIncome) > 0
      ? show(otherIncomeUSD, cur, rate) : '',
    // 收入合计 = 订单实收 + 其他收入
    revenue: show(revenueUSD, cur, rate),
    cost: show(costUSD, cur, rate),
    profit: show(profitUSD, cur, rate),
    profitTone: profitUSD < 0 ? 'neg' : 'pos',
    margin: margin.toFixed(1) + '%',
    marginBar: Math.max(0, Math.min(100, margin)),
    avgPerOrder: orderCount ? show(profitUSD / orderCount, cur, rate) : '—',
    orderCount,
    costCount: breakdown.length,
    costConvert,
    breakdown,
    hasBreakdown: breakdown.length > 0,
    cur,
    raw: { orderRevenueUSD, otherIncomeUSD, costUSD, revenueUSD, profitUSD, margin },
  };
}

/** 列表页顶部汇总卡 */
function summaryView(input) {
  const src = input || {};
  const cur = src.displayCur === 'CNY' ? 'CNY' : 'USD';
  const rate = num(src.rate);
  const revenueUSD = num(src.revenueUSD);
  const costUSD = num(src.costUSD);
  const profitUSD = num(src.profitUSD);
  const margin = revenueUSD > 0 ? (profitUSD / revenueUSD) * 100 : 0;
  return {
    revenue: show(revenueUSD, cur, rate),
    cost: show(costUSD, cur, rate),
    profit: show(profitUSD, cur, rate),
    tone: profitUSD < 0 ? 'neg' : 'pos',
    margin: revenueUSD > 0 ? margin.toFixed(1) + '%' : '—',
    billCount: num(src.billCount),
    orderCount: num(src.orderCount),
  };
}

/** 汇率说明，saved 为 true 表示用的是账单保存时的汇率 */
function rateText(rate, saved) {
  const r = num(rate);
  if (!(r > 0)) return '汇率暂不可用';
  return (saved ? '保存时汇率 ' : '当前汇率 ') + '1 USD = ¥' + r.toFixed(4);
}

/**
 * 保存前校验。返回空串表示通过，否则返回给用户看的一句话。
 * 名称必填与后台一致；日期顺序是手机端多出来的保护，后台不校验。
 */
function validateBill(form, costs) {
  const f = form || {};
  if (!String(f.name || '').trim()) return '请填写账单名称';
  const start = String(f.period_start || '').trim();
  const end = String(f.period_end || '').trim();
  if (start && end && start > end) return '结束日期不能早于开始日期';

  const badCost = (costs || []).find((c) => {
    const raw = String((c && c.amount) == null ? '' : c.amount).trim();
    if (!raw) return false;
    const n = Number(raw);
    return !isFinite(n) || n < 0;
  });
  if (badCost) return '成本金额需为不小于 0 的数字';

  const other = String(f.other_income == null ? '' : f.other_income).trim();
  if (other) {
    const n = Number(other);
    if (!isFinite(n) || n < 0) return '其他收入需为不小于 0 的数字';
  }
  return '';
}

/** 组装创建/更新账单的请求体（字段名与后台 billRequest 一致） */
function buildPayload(form, costs, orders) {
  const f = form || {};
  const orderIds = [];
  (orders || []).forEach((o) => {
    const id = Number(o && o.order_id);
    if (id > 0 && orderIds.indexOf(id) < 0) orderIds.push(id);
  });
  return {
    name: String(f.name || '').trim(),
    note: String(f.note || '').trim(),
    period_start: String(f.period_start || '').trim(),
    period_end: String(f.period_end || '').trim(),
    order_ids: orderIds,
    costs: cleanCosts(costs).map((c) => ({
      name: c.name, amount: c.amount, currency: c.currency, note: c.note,
    })),
    other_income: Math.max(0, num(f.other_income)),
    other_income_currency: normalizeCurrency(f.other_income_currency),
  };
}

module.exports = {
  CURRENCIES,
  COST_PRESETS,
  num,
  normalizeCurrency,
  toUSD,
  fromUSD,
  money,
  show,
  orderNetUSD,
  costRowUSD,
  cleanCosts,
  periodText,
  shortDate,
  computeView,
  summaryView,
  rateText,
  validateBill,
  buildPayload,
};
