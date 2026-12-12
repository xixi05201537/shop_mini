const test = require('node:test');
const assert = require('node:assert/strict');
const { runtime } = require('./helpers/mini-runtime');

test('账号密码登录严格要求 ok=true，并保存不透明正式会话', async () => {
  const r = runtime();
  const auth = r.load('utils/auth');
  const promise = auth.login('admin', 'fixture-password');
  assert.equal(r.requests[0].header.Authorization, undefined);
  r.reply(0, 200, { ok: true, token: 'fixture-session', username: 'admin', expires_in: 604800 });
  assert.equal((await promise).ok, true);
  assert.equal(r.storage.misaki_token, 'fixture-session');
  r.advance(604801000);
  const probe = auth.probeSession();
  assert.match(r.requests[1].url, /\/api\/admin\/2fa$/);
  r.reply(1, 200, { enabled: false, recovery_codes: 0 });
  assert.equal((await probe).ok, true);
});

test('ok=false 且带 token 的异常登录响应不能成为正式会话', async () => {
  const r = runtime();
  const p = r.load('utils/auth').login('admin', 'fixture-password');
  r.reply(0, 200, { ok: false, token: 'fixture-session' });
  await assert.rejects(p, /响应无效/);
  assert.equal(r.storage.misaki_token, undefined);
});

test('两步登录优先识别 two_factor，临时 token 仅在内存并且不进业务头', async () => {
  const r = runtime();
  const auth = r.load('utils/auth');
  const req = r.load('utils/request');
  const login = auth.login('admin', 'fixture-password');
  r.reply(0, 200, { ok: false, two_factor: true, token: '  fixture-pending  ' });
  assert.equal((await login).state, 'twoFactor');
  assert.equal(req.getPendingToken(), 'fixture-pending');
  assert.equal(r.storage.misaki_pending_token, undefined);
  assert.equal(r.storage.misaki_token, undefined);
  const business = req.request({ url: '/api/admin/products' });
  assert.equal(r.requests[1].header.Authorization, undefined);
  r.reply(1, 200, []);
  await business;
});

test('前导零按字符串兑换，新正式 token 替换临时 token，同一时刻只能兑换一次', async () => {
  const r = runtime();
  const auth = r.load('utils/auth');
  const req = r.load('utils/request');
  req.setPendingToken('fixture-pending');
  const first = auth.verifyTwoFactor('012345');
  await assert.rejects(auth.verifyTwoFactor('012345'), /重复提交/);
  assert.equal(r.requests.length, 1);
  assert.equal(r.requests[0].data.code, '012345');
  assert.equal(r.requests[0].data.token, 'fixture-pending');
  assert.equal(r.requests[0].header.Authorization, undefined);
  r.reply(0, 200, { ok: true, token: 'fixture-new-session', username: 'admin' });
  await first;
  assert.equal(r.storage.misaki_token, 'fixture-new-session');
  assert.equal(req.getPendingToken(), '');
  await assert.rejects(auth.verifyTwoFactor('012345'), /失效/);
  assert.equal(r.requests.length, 1);
});

test('恢复码原样提交；验证码错误保留 pending，失效提示清除 pending', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  const auth = r.load('utils/auth');
  let redirects = 0;
  auth.onUnauthorized(() => { redirects += 1; });
  req.setPendingToken('fixture-pending');
  const wrong = auth.verifyTwoFactor('ABCDE-FGHIJ');
  assert.equal(r.requests[0].data.code, 'ABCDE-FGHIJ');
  r.reply(0, 401, { error: '验证码不正确' });
  await assert.rejects(wrong, (err) => err.message === '验证码不正确' && !err.state);
  assert.equal(req.getPendingToken(), 'fixture-pending');
  const expired = auth.verifyTwoFactor('012345');
  r.reply(1, 401, { error: '会话已失效，请重新登录' });
  await assert.rejects(expired, (err) => err.state === 'anonymous');
  assert.equal(req.getPendingToken(), '');
  assert.equal(redirects, 0);
});

test('pending 固定十分钟过期，错误响应不会滑动续期', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  const auth = r.load('utils/auth');
  req.setPendingToken('fixture-pending');
  r.advance(590000);
  const p = auth.verifyTwoFactor('012345');
  r.reply(0, 401, { error: '验证码不正确' });
  await assert.rejects(p);
  r.advance(10000);
  await assert.rejects(auth.verifyTwoFactor('012345'), /失效/);
  assert.equal(r.requests.length, 1);
});

test('兑换网络超时后不重试，清 pending 并要求从密码登录开始', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  req.setPendingToken('fixture-pending');
  const p = r.load('utils/auth').verifyTwoFactor('012345');
  r.requests[0].fail({ errMsg: 'timeout' });
  await assert.rejects(p, (err) => err.state === 'anonymous' && /无法确认/.test(err.message));
  assert.equal(req.getPendingToken(), '');
  assert.equal(r.requests.length, 1);
});

for (const endpoint of ['/api/admin/login', '/api/admin/login/2fa']) {
  test(endpoint + ' 的 429 保留原提示且不重试、不导航', async () => {
    const r = runtime();
    const req = r.load('utils/request');
    req.setToken('fixture-session');
    req.setUnauthorizedHandler(() => assert.fail('不应跳转'));
    const p = req.request({ url: endpoint, method: 'POST' });
    assert.equal(r.requests[0].header.Authorization, undefined);
    r.reply(0, 429, { error: '尝试次数过多，请 10 分钟后再试' });
    await assert.rejects(p, (err) => err.code === 'RATE_LIMITED' && err.status === 429 && /10 分钟/.test(err.message));
    assert.equal(r.requests.length, 1);
    assert.equal(req.getToken(), 'fixture-session');
  });
}

test('登录 401 保留密码错误，不触发通用导航；503 提示网页初始化', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  req.setUnauthorizedHandler(() => assert.fail('不应跳转'));
  const p = req.request({ url: '/api/admin/login' });
  r.reply(0, 401, { error: '用户名或密码错误' });
  await assert.rejects(p, /用户名或密码错误/);
  const unavailable = req.request({ url: '/api/admin/login' });
  r.reply(1, 503, { error: 'setup_required' });
  await assert.rejects(unavailable, /网页完成管理员设置/);
});

test('并发业务 401 只导航一次，同时清除会话、用户名与角标', async () => {
  const r = runtime();
  r.load('app');
  r.app.onLaunch();
  const req = r.load('utils/request');
  const badges = r.load('utils/tabbar');
  req.setToken('fixture-session');
  r.storage.misaki_username = 'admin';
  req.setPendingToken('fixture-pending');
  badges.setBadges({ orders: 3, selection: 2 });
  const first = req.request({ url: '/api/admin/products' });
  const second = req.request({ url: '/api/admin/orders' });
  assert.equal(r.requests[0].header.Authorization, 'Bearer fixture-session');
  r.reply(0, 401, { error: 'unauthorized' });
  r.reply(1, 401, { error: 'unauthorized' });
  await Promise.allSettled([first, second]);
  assert.equal(r.navigation.length, 1);
  assert.equal(req.getToken(), '');
  assert.equal(req.getPendingToken(), '');
  assert.equal(r.storage.misaki_username, undefined);
  assert.equal(badges.getBadges().orders, 0);
  req.setToken('fixture-next-session');
  const next = req.request({ url: '/api/admin/products' });
  r.reply(2, 401, { error: '2fa_required' });
  await assert.rejects(next, (err) => err.code === 'TWO_FACTOR_REQUIRED');
  assert.equal(r.navigation.length, 2);
});

for (const status of [400, 403, 409, 500]) {
  test('业务 HTTP ' + status + ' 显示具体错误而保留正式登录态', async () => {
    const r = runtime();
    const req = r.load('utils/request');
    req.setToken('fixture-session');
    const p = req.request({ url: '/api/admin/products' });
    r.reply(0, status, { error: '具体错误' });
    await assert.rejects(p, (err) => err.status === status && err.message === '具体错误');
    assert.equal(req.getToken(), 'fixture-session');
  });
}

test('启动探测清失效正式 token；网络失败保留会话', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  const auth = r.load('utils/auth');
  req.setToken('fixture-session');
  let p = auth.probeSession();
  r.requests[0].fail({});
  assert.equal((await p).state, 'offline');
  assert.equal(req.getToken(), 'fixture-session');
  p = auth.probeSession();
  r.reply(1, 401, { error: 'unauthorized' });
  assert.equal((await p).state, 'anonymous');
  assert.equal(req.getToken(), '');
});

for (const pending of [false, true]) {
  test('退出携带' + (pending ? '临时' : '正式') + ' Bearer 并清理本地状态', async () => {
    const r = runtime();
    const req = r.load('utils/request');
    if (pending) req.setPendingToken('fixture-pending');
    else req.setToken('fixture-session');
    const p = r.load('utils/auth').logout();
    assert.equal(r.requests[0].header.Authorization, 'Bearer ' + (pending ? 'fixture-pending' : 'fixture-session'));
    r.reply(0, 200, { ok: true });
    await p;
    assert.equal(req.getToken(), '');
    assert.equal(req.getPendingToken(), '');
  });
}

test('上传带正式 Bearer 且不覆盖 multipart Content-Type；401 使用统一导航', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  req.setToken('fixture-session');
  let redirects = 0;
  req.setUnauthorizedHandler(() => { redirects += 1; });
  const p = req.uploadFile({ url: '/api/admin/media', filePath: 'fixture.jpg' });
  // uploadFile 会先异步确认扩展名，等一个 tick 才会有 uploads[0]
  await new Promise((r2) => setTimeout(r2, 10));
  assert.equal(r.uploads[0].header.Authorization, 'Bearer fixture-session');
  assert.equal(r.uploads[0].header['Content-Type'], undefined);
  r.uploads[0].success({ statusCode: 401, data: JSON.stringify({ error: 'unauthorized' }) });
  await assert.rejects(p, (err) => err.status === 401);
  assert.equal(redirects, 1);
});

test('旧请求的迟到 401 不会清除新会话，迟到成功响应也不更新管理数据', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  req.setUnauthorizedHandler(() => assert.fail('旧会话不能触发新会话导航'));
  req.setToken('fixture-old-session');
  const oldError = req.request({ url: '/api/admin/products' });
  const oldSuccess = req.request({ url: '/api/admin/orders' });
  req.setToken('fixture-new-session');
  r.reply(0, 401, { error: 'unauthorized' });
  r.reply(1, 200, { orders: [{ id: 1 }] });
  await assert.rejects(oldError, (err) => err.code === 'SESSION_CHANGED');
  await assert.rejects(oldSuccess, (err) => err.code === 'SESSION_CHANGED');
  assert.equal(req.getToken(), 'fixture-new-session');
});

test('切换服务器清会话，旧服务器迟到登录响应不写入新服务器登录态', async () => {
  const r = runtime();
  r.load('app');
  const req = r.load('utils/request');
  const auth = r.load('utils/auth');
  r.app.setBaseUrl('https://first.test');
  const p = auth.login('admin', 'fixture-password');
  r.app.setBaseUrl('https://second.test');
  r.reply(0, 200, { ok: true, token: 'fixture-old-server-session' });
  await assert.rejects(p, (err) => err.code === 'SESSION_CHANGED');
  assert.equal(req.getToken(), '');
});

test('退出网络失败仍清本地缓存，并提示服务端吊销结果不确定', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  req.setToken('fixture-session');
  const p = r.load('utils/auth').logout();
  r.requests[0].fail({});
  await assert.rejects(p, /无法确认服务端会话已吊销/);
  assert.equal(req.getToken(), '');
});

test('上传成功解析 JSON；429 显式报错且没有自动重传', async () => {
  const r = runtime();
  const req = r.load('utils/request');
  req.setToken('fixture-session');
  let p = req.uploadFile({ url: '/api/admin/media', filePath: 'fixture.jpg' });
  await new Promise((r2) => setTimeout(r2, 10));
  r.uploads[0].success({ statusCode: 200, data: JSON.stringify({ media: [{ url: '/fixture.jpg' }] }) });
  assert.equal((await p).media[0].url, '/fixture.jpg');
  p = req.uploadFile({ url: '/api/admin/media', filePath: 'fixture.jpg' });
  await new Promise((r2) => setTimeout(r2, 10));
  r.uploads[1].success({ statusCode: 429, data: JSON.stringify({ error: '稍后再试' }) });
  await assert.rejects(p, (err) => err.code === 'RATE_LIMITED' && err.message === '稍后再试');
  assert.equal(r.uploads.length, 2);
  assert.equal(req.getToken(), 'fixture-session');
});
