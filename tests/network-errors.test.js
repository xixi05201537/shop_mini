const test = require('node:test');
const assert = require('node:assert/strict');
const { runtime } = require('./helpers/mini-runtime');

const cases = [
  ['request:fail url not in domain list', /request 合法域名/],
  ['request:fail ssl hand shake error', /HTTPS.*证书/],
  ['request:fail timeout', /超时/],
  ['request:fail net::ERR_NAME_NOT_RESOLVED', /域名解析失败/],
  ['request:fail net::ERR_CONNECTION_REFUSED', /无法连接服务器/],
];

for (const [errMsg, expected] of cases) {
  test('微信网络错误区分原因：' + errMsg, async () => {
    const r = runtime();
    const req = r.load('utils/request');
    const p = req.request({ url: '/api/admin/login', method: 'POST' });
    r.requests[0].fail({ errMsg });
    await assert.rejects(p, (err) => err.code === 'NETWORK' && expected.test(err.message));
    assert.equal(r.requests.length, 1);
  });
}

test('登录页直接展示合法域名错误，不再覆盖成笼统网络提示', async () => {
  const r = runtime();
  const page = r.page('login');
  page.data.checking = false;
  page.data.username = 'admin';
  page.data.password = 'fixture-password';
  page.submit();
  r.requests[0].fail({ errMsg: 'request:fail url not in domain list' });
  await r.flush();
  assert.equal(page.data.submitting, false);
  assert.match(page.data.error, /request 合法域名/);
  assert.equal(r.navigation.length, 0);
  assert.equal(r.requests.length, 1);
});

test('上传同样展示 uploadFile 合法域名错误，不自动重传', async () => {
  const r = runtime();
  const p = r.load('utils/request').uploadFile({ url: '/api/admin/media', filePath: 'fixture.jpg' });
  await new Promise((r2) => setTimeout(r2, 10));
  r.uploads[0].fail({ errMsg: 'uploadFile:fail url not in domain list' });
  await assert.rejects(p, /uploadFile 合法域名/);
  assert.equal(r.uploads.length, 1);
});
