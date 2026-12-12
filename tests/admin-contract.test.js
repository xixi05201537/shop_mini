const test = require('node:test');
const assert = require('node:assert/strict');
const { runtime } = require('./helpers/mini-runtime');

test('八个读取地址、snake_case 参数及分页范围明确', async () => {
  const r = runtime();
  const api = r.load('api/admin');
  r.load('utils/request').setToken('fixture-session');
  const cases = [
    [() => api.listSelectionLists(), '/api/admin/selection/lists', { lists: [], total: 0 }],
    [() => api.listSelectionItems(7), '/api/admin/selection/items?category_id=7', { items: [], total: 0 }],
    [() => api.listSelectionCategories(), '/api/admin/selection/categories', { categories: [], total: 0 }],
    [() => api.listSelectionSubmissions(2), '/api/admin/selection/submissions?list_id=2', { submissions: [], total: 0 }],
    [() => api.listProfiles({ search: '昵称', page: 2, perPage: 30 }), '/api/admin/profiles?page=2&per_page=30&search=' + encodeURIComponent('昵称'), { profiles: [], total: 0, page: 2, per_page: 30, total_pages: 0 }],
    [() => api.listPaymentSlips('expired'), '/api/admin/payment-slips?status=expired', { slips: [], total: 0, counts: {} }],
    [() => api.listFloatingWidgets(), '/api/admin/floating-widget', { widgets: [], total: 0 }],
    [() => api.listLotteryCampaigns(), '/api/admin/lottery/campaigns', { campaigns: [], total: 0 }],
  ];
  for (const [call, url, body] of cases) {
    const p = call();
    const index = r.requests.length - 1;
    assert.equal(r.requests[index].url, 'https://shop.test' + url);
    assert.equal(r.requests[index].header.Authorization, 'Bearer fixture-session');
    r.reply(index, 200, body);
    assert.equal(await p, body);
  }
});

for (const name of ['selection', 'payment-slips', 'lottery', 'floating-widgets', 'profiles']) {
  test(name + ' 空列表正常显示', async () => {
    const r = runtime();
    const page = r.page(name);
    const p = name === 'profiles' ? page.load(1, true) : page.load();
    r.reply(0, 200, { lists: [], slips: [], campaigns: [], widgets: [], profiles: [], counts: {}, total: 0, page: 1, per_page: 20, total_pages: 0 });
    await p;
    assert.equal(page.data.error, '');
    assert.equal(page.data.loading, false);
    const rows = name === 'selection' ? page.data.cards : page.data.rows;
    assert.equal(rows.length, 0);
  });
}

test('付款单解析外层 display_status，counts 为筛选前统计，缺键为零', async () => {
  const r = runtime();
  const page = r.page('payment-slips');
  page.data.tab = 'expired';
  const p = page.load();
  r.reply(0, 200, {
    slips: [{ slip: { id: 1, status: 'pending', mode: 'single', amount: 12 }, display_status: 'expired' }],
    total: 1, counts: { all: 8, expired: 1 },
  });
  await p;
  assert.equal(page.data.rows[0].status, 'expired');
  assert.equal(page.data.rows[0].amount, '$12.00');
  assert.equal(page.data.total, 1);
  assert.equal(page.data.counts.all, 8);
  assert.equal(page.data.counts.pending, 0);
});

test('资料夹使用服务端 page/total_pages，并防止加载期间触底重复拉取', async () => {
  const r = runtime();
  const page = r.page('profiles');
  let p = page.load(0, true);
  r.reply(0, 200, { profiles: [{ id: 1, title: '第一页' }], total: 2, page: 1, per_page: 1, total_pages: 2 });
  await p;
  assert.equal(page.data.page, 1);
  assert.equal(page.data.hasMore, true);
  p = page.load(2, false);
  page.onReachBottom();
  assert.equal(r.requests.length, 2);
  r.reply(1, 200, { profiles: [{ id: 2, title: '第二页' }], total: 2, page: 2, per_page: 1, total_pages: 2 });
  await p;
  assert.equal(page.data.rows.length, 2);
  assert.equal(page.data.page, 2);
  assert.equal(page.data.hasMore, false);
});

test('抽奖默认活动对象与 detail 嵌套对象分别解析，detail 可为空数组', async () => {
  const r = runtime();
  const list = r.page('lottery');
  let p = list.load();
  r.reply(0, 200, { campaigns: [{ id: 3, name: '活动', status: 'active' }], total: 1 });
  await p;
  assert.equal(list.data.rows[0].id, 3);
  const detail = r.page('lottery-detail');
  detail.data.id = 3;
  p = detail.load();
  assert.match(r.requests[1].url, /include=detail$/);
  r.reply(1, 200, { campaigns: [{ campaign: { id: 3, name: '活动' }, prizes: [], links: [], draws: [] }], total: 1 });
  await p;
  assert.equal(detail.data.campaign.id, 3);
  assert.equal(detail.data.draws.length, 0);
  assert.equal(detail.data.error, '');
});

test('两步管理完整流程复用正式 token，恢复码数字和明文数组分开', async () => {
  const r = runtime();
  r.load('utils/request').setToken('fixture-session');
  const page = r.page('two-factor');
  let p = page.loadStatus();
  r.reply(0, 200, { enabled: false, recovery_codes: 0 });
  await p;
  assert.equal(page.data.ready, true);
  p = page.setup();
  const repeated = page.setup();
  assert.equal(r.requests.length, 2);
  assert.equal(r.requests[1].url, 'https://shop.test/api/admin/2fa/setup');
  assert.equal(Object.keys(r.requests[1].data).length, 0);
  r.reply(1, 200, { secret: 'FIXTURE-SECRET', otpauth_url: 'otpauth://totp/fixture', qr: 'data:image/png;base64,fixture' });
  await Promise.all([p, repeated]);
  page.data.code = '012345';
  p = page.enable();
  assert.equal(r.requests[2].header.Authorization, r.requests[1].header.Authorization);
  assert.equal(r.requests[2].data.code, '012345');
  r.reply(2, 200, { ok: true, recovery_codes: ['ABCDE-FGHIJ', 'KLMNO-PQRST'] });
  await p;
  assert.equal(page.data.enabled, true);
  assert.equal(page.data.recoveryCount, 2);
  assert.equal(page.data.recoveryCodes.length, 2);
  assert.equal(page.data.secret, '');
  assert.equal(r.storage.misaki_token, 'fixture-session');
  page.onHide();
  assert.equal(page.data.recoveryCodes.length, 0);
  page.data.password = 'fixture-password';
  page.data.code = 'ABCDE-FGHIJ';
  p = page.disable();
  assert.equal(r.requests[3].data.password, 'fixture-password');
  assert.equal(r.requests[3].data.code, 'ABCDE-FGHIJ');
  r.reply(3, 200, { ok: true });
  await p;
  assert.equal(page.data.enabled, false);
  assert.equal(page.data.password, '');
  assert.equal(page.data.code, '');
});

for (const change of ['token', 'expiry']) {
  test('绑定期间' + (change === 'token' ? '更换会话' : '十分钟过期') + '阻止 enable，要求重新 setup', async () => {
    const r = runtime();
    const req = r.load('utils/request');
    req.setToken('fixture-session');
    const page = r.page('two-factor');
    const p = page.setup();
    r.reply(0, 200, { secret: 'FIXTURE-SECRET' });
    await p;
    if (change === 'token') req.setToken('fixture-new-session');
    else r.advance(600000);
    page.data.code = '012345';
    await page.enable();
    assert.equal(r.requests.length, 1);
    assert.equal(page.data.secret, '');
    assert.match(page.data.error, /重新生成/);
  });
}

test('setup 返回 409 时只刷新状态，不自动重新生成密钥', async () => {
  const r = runtime();
  r.load('utils/request').setToken('fixture-session');
  const page = r.page('two-factor');
  const p = page.setup();
  r.reply(0, 409, { error: '已经启用两步验证' });
  await r.flush();
  assert.equal(r.requests.length, 2);
  assert.equal(r.requests[1].url, 'https://shop.test/api/admin/2fa');
  r.reply(1, 200, { enabled: true, recovery_codes: 6 });
  await p;
  assert.equal(page.data.enabled, true);
  assert.equal(page.data.recoveryCount, 6);
  assert.equal(page.data.secret, '');
});

test('验证码页错误 401 留在本页，失效 401 回账号密码输入', async () => {
  const r = runtime();
  r.load('utils/request').setPendingToken('fixture-pending');
  const page = r.page('login');
  page.data.need2FA = true;
  page.data.code = '012345';
  page.submit2FA();
  page.submit2FA();
  assert.equal(r.requests.length, 1);
  r.reply(0, 401, { error: '验证码不正确' });
  await r.flush();
  assert.equal(page.data.need2FA, true);
  assert.equal(page.data.submitting, false);
  page.data.code = '012345';
  page.submit2FA();
  r.reply(1, 401, { error: '会话已失效，请重新登录' });
  await r.flush();
  assert.equal(page.data.need2FA, false);
  assert.match(page.data.error, /重新登录/);
});

test('验证码页收到 429 停止提交、保留仍有效 pending、显示后端提示', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  req.setPendingToken('fixture-pending');
  const page = r.page('login');
  page.data.need2FA = true;
  page.data.code = '012345';
  page.submit2FA();
  r.reply(0, 429, { error: '尝试次数过多，请 10 分钟后再试' });
  await r.flush();
  assert.equal(page.data.submitting, false);
  assert.equal(page.data.need2FA, true);
  assert.match(page.data.error, /10 分钟/);
  assert.equal(req.getPendingToken(), 'fixture-pending');
  assert.equal(r.requests.length, 1);
});

test('设置加载失败不能伪装为空配置，显示原始 403 错误', async () => {
  const r = runtime();
  const page = r.page('settings');
  const p = page.load();
  r.reply(0, 403, { error: '来源被拒绝' });
  r.reply(1, 200, {});
  r.reply(2, 200, {});
  await p;
  assert.equal(page.data.loading, false);
  assert.equal(page.data.error, '来源被拒绝');
});

test('工作台读取失败显示 429，不以空列表替代真实经营数据', async () => {
  const r = runtime();
  const page = r.page('home');
  const p = page.refresh();
  r.reply(0, 429, { error: '尝试次数过多，请稍后再试' });
  r.reply(1, 200, {});
  r.reply(2, 200, { lists: [] });
  r.reply(3, 200, { slips: [], counts: {} });
  await p;
  assert.equal(page.data.loaded, false);
  assert.match(page.data.error, /稍后再试/);
});

test('两步验证状态的 recovery_codes 必须是数量，不能误用启用时的明文数组', async () => {
  const r = runtime();
  const page = r.page('two-factor');
  const p = page.loadStatus();
  r.reply(0, 200, { enabled: true, recovery_codes: ['ABCDE-FGHIJ'] });
  await p;
  assert.equal(page.data.ready, false);
  assert.match(page.data.error, /状态响应无效/);
});
