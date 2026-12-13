const defaults = [
  ['运费', '礼物费', '赠品成本', '包装费', '平台手续费', '广告投放', '其他'],
  ['销售收入', '退款', '补贴', '其他收入'],
];

function today() {
  const date = new Date();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

function cents(amount) {
  if (!/^[0-9]{1,9}([.][0-9]{1,2})?$/.test(amount)) return 0;
  return Math.round(Number(amount) * 100);
}

function money(value) {
  return (value / 100).toFixed(2);
}

function summarize(entries, tags, display = 'CNY') {
  const grouped = new Map();
  let income = 0;
  let expense = 0;
  entries.forEach(({ id, date, time, tag, note, value, currency = display, original = value }) => {
    if (!grouped.has(date)) grouped.set(date, { date, income: 0, expense: 0, rows: [] });
    const day = grouped.get(date);
    if (original > 0) {
      day.income += value;
      income += value;
    } else {
      day.expense -= value;
      expense -= value;
    }
    day.rows.push({ id, tag, note: [time, note, currency !== display ? '原币 ' + currency + ' ' + money(Math.abs(original)) : ''].filter(Boolean).join(' · '), incoming: original > 0, amount: (original > 0 ? '+' : '') + money(value) });
  });
  const days = Array.from(grouped.values());
  const maxIn = Math.max(1, ...days.map(day => day.income));
  const maxOut = Math.max(1, ...days.map(day => day.expense));
  return {
    income: money(income), expense: money(expense), balance: money(income - expense), count: entries.length,
    categories: defaults.map((items, kind) => Array.from(new Set(items.concat(tags[kind])))),
    days: days.map(day => ({
      date: day.date, label: day.date === today() ? '今天 · ' + day.date.slice(5) : day.date.slice(5),
      income: money(day.income), expense: money(day.expense), rows: day.rows,
      inWidth: day.income * 100 / maxIn, outWidth: day.expense * 100 / maxOut,
    })),
  };
}

function pressAmount(amount, key) {
  if (key === '退格') return amount.slice(0, -1);
  if (key === '清空') return '';
  if (key === '.') return amount.includes('.') ? amount : (amount || '0') + '.';
  if (!/^[0-9]$/.test(key)) return amount;
  const next = (amount === '0' ? '' : amount) + key;
  return /^[0-9]{1,9}([.][0-9]{0,2})?$/.test(next) ? next : amount;
}

function report(rows, incoming) {
  const categories = new Map();
  const dates = new Map();
  let count = 0;
  let total = 0;
  let largest = 0;
  for (const row of rows) {
    if ((row.original > 0) !== incoming) continue;
    const amount = Math.abs(row.value);
    total += amount;
    count += 1;
    largest = Math.max(largest, amount);
    categories.set(row.tag, (categories.get(row.tag) || 0) + amount);
    dates.set(row.date, (dates.get(row.date) || 0) + amount);
  }
  const peak = Math.max(0, ...dates.values());
  const daily = Array.from(dates).sort(([left], [right]) => right.localeCompare(left));
  const peakDay = daily.find(([, amount]) => amount === peak);
  return {
    count, average: money(count ? Math.round(total / count) : 0), largest: money(largest),
    peak: money(peak), peakDay: peakDay ? peakDay[0].slice(5) : '',
    ranking: Array.from(categories).sort((left, right) => right[1] - left[1]).map(([tag, amount]) => ({
      tag, amount: money(amount), percent: (100 * amount / (total || 1)).toFixed(1),
    })),
    daily: daily.map(([date, amount]) => ({ date, label: date.slice(5), amount: money(amount), width: 100 * amount / (peak || 1) })),
  };
}

function matching(rows, incoming, filter) {
  return rows.filter(row => (row.original > 0) === incoming &&
    (filter.date ? row.date === filter.date : row.tag === filter.tag));
}

module.exports = { report, matching, pressAmount, today, cents, summarize };
