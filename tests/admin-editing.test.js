const test = require('node:test');
const assert = require('node:assert/strict');
const { runtime } = require('./helpers/mini-runtime');
const forms = require('../miniprogram/utils/admin-forms');

test('完整商品编辑保留多图、浮标、首页设置、联系方式与金额选项', () => {
  const raw = Object.assign(forms.newProduct(), { id: 4, product_name: 'Original',
    images: '["/uploads/a.png","/uploads/b.png"]', image_url: '/uploads/a.png',
    details_markdown: '## Full content', badge1_icon: '🌸', badge1_text: 'Badge',
    hide_from_home: true, is_home_default: true, contact_widget: '{"enabled":true}',
    price_options: [{ amount: 5, is_default: false }, { amount: 20, is_default: true }],
  });
  const state = forms.readProduct(raw);
  state.form.description = 'New description';
  const p = forms.productPayload(state.form, state.images, state.form.price_options);
  for (const k of ['images', 'details_markdown', 'badge1_icon', 'badge1_text', 'hide_from_home', 'is_home_default', 'contact_widget']) assert.equal(p[k], raw[k]);
  assert.equal(p.default_amount, 20);
  assert.deepEqual(p.price_options.map((v) => v.amount), [5, 20]);
  assert.throws(() => forms.readProduct({ images: '[]' }), /完整商品/);
  assert.throws(() => forms.readProduct({ price_options: [], images: '{bad' }), /停止编辑/);
  assert.throws(() => forms.productPayload(Object.assign(state.form, { default_quantity: 1.5 }), [], []), /整数/);
});

test('付款单按实际数组字段传图和明细，币种和客户必填选项保留', () => {
  const f = Object.assign(forms.newSlip(), { title: 'Bill', message: 'Details', mode: 'items', currency: 'JPY',
    email_required: true, nickname_required: true, show_nickname_input: false });
  const p = forms.slipPayload(f, ['/uploads/a.png'], [{ name: 'Item', qty: '2', price: '10.5' }]);
  assert.deepEqual(p.images, ['/uploads/a.png']);
  assert.deepEqual(p.items, [{ name: 'Item', qty: 2, price: 10.5 }]);
  assert.equal(p.currency, 'JPY');
  assert.equal(p.email_required, true);
  assert.equal(p.nickname_required, false);
  assert.throws(() => forms.slipPayload(f, [], []), /至少一行/);
  assert.throws(() => forms.slipPayload(f, [], [{ name: 'Item', qty: 1.2, price: 3 }]), /整数/);
  f.expires_days = -1;
  assert.throws(() => forms.slipPayload(f, [], [{ name: 'Item', qty: 1, price: 3 }]), /有效期/);
  assert.equal(forms.slipPayload(f, [], [{ name: 'Item', qty: 1, price: 3 }], true).expires_days, -1);
});

test('资源上传解析后端直接对象，支持批量 uploaded，错误不会显示假成功', () => {
  assert.equal(forms.uploadedMedia({ id: 1, url: '/uploads/a.png' }).url, '/uploads/a.png');
  assert.equal(forms.uploadedMedia({ uploaded: [{ url: '/uploads/b.png' }] }).url, '/uploads/b.png');
  assert.throws(() => forms.uploadedMedia({ errors: ['超过 25MB'] }), /25MB/);
});

test('提交详情从所属选品单读取，不再请求不存在的 GET 详情地址', async () => {
  const r = runtime();
  r.storage.misaki_token = 'formal';
  const page = r.page('selection-detail');
  page.onLoad({ submissionId: '11', listId: '3' });
  assert.equal(r.requests.length, 2);
  assert.equal(r.requests[0].url, 'https://shop.test/api/admin/selection/submissions?list_id=3');
  assert.equal(r.requests[1].url, 'https://shop.test/api/admin/selection/lists/3');
  r.reply(0, 200, { submissions: [{ id: 11, list_id: 3, no: 'SUB11', items: '[{"item_id":8,"note":"Keep","soldout_qty":2,"qty":4}]', internal_note: 'Note' }] });
  r.reply(1, 200, { id: 3, title: '十二月选品单' });
  await r.flush();
  assert.equal(page.data.submission.no, 'SUB11');
  assert.equal(page.data.submission.listTitle, '十二月选品单');
  page.goLinkedList();
  assert.equal(r.navigation[0], '/pages/selection-detail/index?id=3');
  assert.equal(page.data.lines[0].soldoutQty, 2);
  page.togglePurchased({ currentTarget: { dataset: { id: 8 } } });
  assert.equal(r.requests[2].data.note, 'Keep');
  assert.equal(r.requests[2].data.soldout_qty, 2);
  assert.equal(r.requests[2].data.purchased, true);
  page.togglePurchased({ currentTarget: { dataset: { id: 8 } } });
  assert.equal(r.requests.length, 3);
  r.reply(2, 200, { ok: true }); await r.flush();
  page.saveNote();
  assert.equal(r.requests[3].data.note, 'Note');
  assert.equal(r.requests[3].data.internal_note, undefined);
  r.reply(3, 400, { error: 'local test ends' }); await r.flush();
});

test('客户提交汇总按所属选品单保留名称，筛选和打开详情不串单', async () => {
  const r = runtime();
  const page = r.page('selection');
  const loaded = page.load();
  r.reply(0, 200, { lists: [{ id: 3, title: '十二月选品' }, { id: 4, title: '新年选品' }] });
  await r.flush();
  r.reply(1, 200, { submissions: [{ id: 11, list_id: 3, status: 'pending' }] });
  r.reply(2, 200, { submissions: [{ id: 12, list_id: 4, status: 'confirmed' }] });
  await loaded;
  assert.equal(page.data.filteredSubs[0].listTitle, '十二月选品');
  page.switchSubFilter({ currentTarget: { dataset: { key: 'confirmed' } } });
  assert.equal(page.data.filteredSubs[0].listTitle, '新年选品');
  page.goSubmission({ currentTarget: { dataset: { id: 12 } } });
  assert.equal(r.navigation[0], '/pages/selection-detail/index?submissionId=12&listId=4');
});

test('商品详情读取失败阻止保存，防止价格与未展示字段被覆盖', async () => {
  const r = runtime();
  const page = r.page('product-edit');
  page.onLoad({ id: '4' });
  assert.equal(r.requests[0].url, 'https://shop.test/api/admin/products/4');
  r.reply(0, 404, {}); await r.flush();
  assert.equal(page.data.ready, false);
  assert.match(page.data.error, /保护原金额选项/);
  page.save();
  assert.equal(r.requests.length, 1);
});

test('付款明细表单允许本地构造完整 payload，重复保存被锁住', async () => {
  const r = runtime();
  const page = r.page('payment-slip-detail');
  page.onLoad({});
  page.setData({ form: Object.assign(forms.newSlip(), { title: 'Bill', message: 'Hello', mode: 'items', currency: 'EUR' }),
    images: ['/uploads/a.png'], items: [{ name: 'A', qty: 3, price: 4 }] });
  page.save(); page.save();
  assert.equal(r.requests.length, 1);
  assert.equal(r.requests[0].data.mode, 'items');
  assert.equal(r.requests[0].data.currency, 'EUR');
  assert.equal(r.requests[0].data.items[0].qty, 3);
  r.reply(0, 400, { error: 'local only' }); await r.flush();
  assert.equal(page.data.saving, false);
});

test('Markdown 预览字段是 markdown，不是 content', async () => {
  const r = runtime();
  const promise = r.load('api/admin').previewMarkdown('## Title');
  assert.equal(r.requests[0].data.markdown, '## Title');
  r.reply(0, 200, { html: '<h2>Title</h2>' }); await promise;
});

test('文件下载站内带 Bearer，R2 不泄露 token，失败不重试', async () => {
  const r = runtime();
  const downloads = [];
  r.storage.misaki_token = 'formal';
  r.wx.downloadFile = (opts) => downloads.push(opts);
  const request = r.load('utils/request');
  const local = request.downloadFile({ url: '/api/admin/profiles/1/export' });
  assert.equal(downloads[0].header.Authorization, 'Bearer formal');
  downloads[0].success({ statusCode: 200, tempFilePath: '/tmp/test.zip' });
  assert.equal(await local, '/tmp/test.zip');
  const remote = request.downloadFile({ url: 'https://r2.test/file.pdf' });
  assert.equal(downloads[1].header.Authorization, undefined);
  downloads[1].success({ statusCode: 429 });
  await assert.rejects(remote, { code: 'RATE_LIMITED' });
  assert.equal(downloads.length, 2);
});

test('资料夹搜索接口分页后只展示已关联订单', async () => {
  const r = runtime();
  const promise = r.load('api/admin').getProfileOrders(3);
  assert.match(r.requests[0].url, /profiles\/3\/orders\?page=1$/);
  r.reply(0, 200, { orders: [{ id: 1, linked: false }, { id: 2, linked: true }], total: 3 });
  await r.flush();
  r.reply(1, 200, { orders: [{ id: 3, linked: true }], total: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify((await promise).orders)).map((o) => o.id), [2, 3]);
});

test('文章编辑保存保留封面、置顶和发布时间，正文不丢失', async () => {
  const r = runtime();
  const page = r.page('article-edit');
  page.onLoad({ id: '7' });
  r.reply(0, 200, [{ id: 7, title: 'Title', cover: '/uploads/cover.png', content: 'Long content',
    slug: 'title', status: 'published', show_in_blog: true, pinned_at: '2026-12-01', published_at: '2026-12-02' }]);
  await r.flush();
  page.save(false);
  assert.equal(r.requests[1].data.cover, '/uploads/cover.png');
  assert.equal(r.requests[1].data.pinned_at, '2026-12-01');
  assert.equal(r.requests[1].data.published_at, '2026-12-02');
  r.reply(1, 400, { error: 'local only' }); await r.flush();
});

test('保存旧版站点设置时不清空 GET 未提供的邮箱字段', async () => {
  const r = runtime();
  const page = r.page('settings');
  page.load();
  r.reply(0, 200, { site_title: 'Shop', global_timezone: 'Asia/Shanghai' });
  r.reply(1, 200, { paypal_env: 'live' });
  r.reply(2, 200, {}); await r.flush();
  page.save();
  assert.equal(r.requests[3].data.support_email, undefined);
  assert.equal(r.requests[3].data.admin_notify_email, undefined);
  assert.equal(r.requests[3].data.site_title, 'Shop');
  r.reply(3, 200, { ok: true }); await r.flush();
  page.onField({ currentTarget: { dataset: { group: 'site', key: 'support_email' } }, detail: { value: 'new@example.test' } });
  page.save();
  assert.equal(r.requests[4].data.support_email, 'new@example.test');
  r.reply(4, 200, { ok: true }); await r.flush();
});

test('订单备注同时提交付款人备注，保存期间不能重复提交或取消', async () => {
  const r = runtime();
  const page = r.page('order-detail');
  page.setData({ id: 197, noteEditing: true, orderNote: '本单打包', payerNote: '常客，合并发货' });
  page.saveNote();
  page.saveNote();
  page.cancelEditNote();
  assert.equal(r.requests.length, 1);
  assert.equal(r.requests[0].url, 'https://shop.test/api/admin/orders/197/notes');
  assert.equal(r.requests[0].data.order_note, '本单打包');
  assert.equal(r.requests[0].data.payer_note, '常客，合并发货');
  assert.equal(page.data.noteEditing, true);
  r.reply(0, 400, { error: 'local only' }); await r.flush();
  assert.equal(page.data.savingNote, false);
  assert.equal(page.data.payerNote, '常客，合并发货');
});

test('批量归档先确认且防重复，取消不发请求，失败不自动重试', async () => {
  // VM 运行时的请求仅进入内存队列，不连接真实服务。
  const r = runtime();
  r.storage.misaki_token = 'formal';
  const modals = [];
  r.wx.showModal = (opts) => modals.push(opts);
  const page = r.page('orders');
  page.setData({ search: 'buyer', activeFilter: 'paid' });
  let reloads = 0;
  page.reload = () => { reloads += 1; return Promise.resolve(); };
  const cancelled = page.archiveStale();
  page.archiveStale();
  assert.equal(modals.length, 1);
  assert.match(modals[0].content, /所有未归档的待支付订单/);
  assert.match(modals[0].content, /不受当前搜索、筛选或订单时间限制/);
  assert.equal(r.requests.length, 0);
  modals[0].success({ confirm: false });
  await cancelled;
  assert.equal(page.data.archiving, false);
  assert.equal(r.requests.length, 0);

  const confirmed = page.archiveStale();
  modals[1].success({ confirm: true });
  await r.flush();
  page.archiveStale();
  assert.equal(modals.length, 2);
  assert.equal(r.requests.length, 1);
  assert.equal(r.requests[0].url, 'https://shop.test/api/admin/orders/archive-pending');
  assert.equal(r.requests[0].method, 'POST');
  assert.equal(r.requests[0].header.Authorization, 'Bearer formal');
  r.reply(0, 200, { ok: true, archived: 3 });
  await confirmed;
  assert.equal(reloads, 1);
  assert.equal(page.data.archiving, false);

  const failed = page.archiveStale();
  modals[2].success({ confirm: true });
  await r.flush();
  r.reply(1, 500, { error: 'local only' });
  await failed;
  assert.equal(page.data.archiving, false);
  assert.equal(r.requests.length, 2);
  assert.equal(reloads, 1);
});
