// 与 shop_go 的 Product / paymentSlipRequest 对应；编辑时保留未改动字段。
const currencies = ['USD', 'JPY', 'EUR', 'GBP', 'CNY', 'KRW', 'HKD'];

function arrayValue(value, label) {
  if (value == null || value === '') return [];
  let parsed;
  try { parsed = typeof value === 'string' ? JSON.parse(value) : value; }
  catch (_) { throw new Error(label + '格式有误，已停止编辑以免覆盖原数据'); }
  if (!Array.isArray(parsed)) throw new Error(label + '不是数组，已停止编辑');
  return parsed;
}

function newProduct() {
  return {
    product_name: '', slug: '', title: '', status: 'draft', currency: 'USD',
    default_amount: 0, default_quantity: 1, max_quantity: 999999,
    description: '', details_markdown: '', image_url: '', images: '[]',
    price_options: [], custom_amount_enabled: true, min_amount: 0.01, max_amount: 999999,
    show_email_input: true, show_nickname_input: false,
    is_home_default: false, hide_from_home: false,
    brand_name: '', hero_title: '', hero_subtitle: '', contact_email: '', contact_widget: '',
    badge1_icon: '', badge1_text: '', badge2_icon: '', badge2_text: '', badge3_icon: '', badge3_text: '',
  };
}

function readProduct(raw) {
  if (!raw || !Array.isArray(raw.price_options)) {
    throw new Error('服务端尚未提供完整商品编辑数据（含金额选项），请部署商品详情接口后重试');
  }
  const form = Object.assign(newProduct(), raw);
  const images = arrayValue(raw.images, '商品图片');
  if (!images.length && raw.image_url) images.push(raw.image_url);
  return { form, images };
}

function numberValue(value, label, min, integer) {
  const n = Number(value);
  if (String(value).trim() === '' || !Number.isFinite(n) || n < min || (integer && !Number.isInteger(n))) {
    throw new Error(label + '需为' + (integer ? '整数' : '有效数字') + '，且不小于 ' + min);
  }
  return n;
}

function productPayload(form, images, prices) {
  const p = Object.assign({}, form);
  p.product_name = (p.product_name || '').trim();
  if (!p.product_name) throw new Error('请填写商品名称');
  p.title = p.product_name;
  p.slug = (p.slug || '').trim(); // 留空由后端生成，不在客户端发明链接规则
  p.default_amount = numberValue(p.default_amount, '默认金额', 0);
  p.default_quantity = numberValue(p.default_quantity, '默认数量', 1, true);
  p.max_quantity = numberValue(p.max_quantity, '最大数量', 1, true);
  if (p.default_quantity > p.max_quantity) throw new Error('默认数量不能超过最大数量');
  p.min_amount = numberValue(p.min_amount, '最小金额', 0);
  p.max_amount = numberValue(p.max_amount, '最大金额', 0);
  if (p.custom_amount_enabled && p.max_amount < p.min_amount) throw new Error('最大金额不能小于最小金额');
  p.price_options = prices.map((v, i) => ({
    amount: numberValue(v.amount, '预设金额', 0.01), sort: i, is_default: !!v.is_default,
  }));
  const chosen = p.price_options.find((v) => v.is_default);
  if (p.price_options.length && !chosen) throw new Error('请选择一个默认预设金额');
  if (chosen) p.default_amount = chosen.amount;
  p.images = JSON.stringify(images);
  p.image_url = images[0] || '';
  delete p.id;
  delete p.created_at;
  delete p.updated_at;
  return p;
}

function newSlip() {
  return {
    title: '', message: '', amount: '', mode: 'single', currency: 'USD',
    expires_days: 14, require_confirm: true, show_email_input: true, email_required: false,
    show_nickname_input: true, nickname_required: false,
  };
}

function slipPayload(form, images, items, editing) {
  const p = Object.assign({}, form, { title: form.title.trim(), message: form.message.trim(), images });
  if (!p.title) throw new Error('请填写标题');
  if (!p.message) throw new Error('请填写给客户的留言');
  p.expires_days = editing && Number(p.expires_days) === -1 ? -1 : numberValue(p.expires_days, '有效期天数', 0, true);
  if (p.expires_days > 365) throw new Error('有效期最多 365 天');
  if (p.mode === 'items') {
    if (!items.length) throw new Error('请添加至少一行明细');
    p.items = items.map((it) => {
      if (!it.name.trim()) throw new Error('请填写每行的项目名称');
      return { name: it.name.trim(), qty: numberValue(it.qty, '明细数量', 1, true), price: numberValue(it.price, '明细单价', 0) };
    });
    if (p.items.reduce((sum, it) => sum + it.qty * it.price, 0) <= 0) throw new Error('应付总额必须大于 0');
    p.amount = 0;
  } else {
    p.amount = numberValue(p.amount, '金额', 0.01);
    p.items = [];
  }
  p.email_required = !!p.show_email_input && !!p.email_required;
  p.nickname_required = !!p.show_nickname_input && !!p.nickname_required;
  return p;
}

function uploadedMedia(data) {
  if (data && data.url) return data;
  const first = data && Array.isArray(data.uploaded) && data.uploaded[0];
  if (first && first.url) return first;
  throw new Error((data && (data.error || (data.errors || [])[0])) || '上传未返回文件地址');
}

module.exports = { currencies, arrayValue, newProduct, readProduct, productPayload, newSlip, slipPayload, uploadedMedia };
