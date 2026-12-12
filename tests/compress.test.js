const test = require('node:test');
const assert = require('node:assert');

/**
 * compressImage 的行为约定：
 * - 压缩成功用压缩后的路径
 * - 压缩失败 / 微信不支持 / 返回空路径，一律回退原图
 * 宁可传大一点，也不能让压缩把上传搞挂。
 */

let compressBehaviour = 'ok';
let capturedUpload = null;

// request.js 在模块内读取 getApp()
global.getApp = () => ({ globalData: { baseUrl: 'https://shop.test', username: '' } });
let captured = null;

global.wx = {
  compressImage(opts) {
    captured = opts;
    if (compressBehaviour === 'ok') {
      opts.success({ tempFilePath: '/tmp/compressed.jpg' });
    } else if (compressBehaviour === 'empty') {
      opts.success({});
    } else {
      opts.fail({ errMsg: 'compressImage:fail' });
    }
  },
};

delete require.cache[require.resolve('../miniprogram/utils/request')];
const { compressImage } = require('../miniprogram/utils/request');

test('压缩成功时用压缩后的路径', async () => {
  compressBehaviour = 'ok';
  const out = await compressImage('/tmp/original.jpg');
  assert.strictEqual(out, '/tmp/compressed.jpg');
});

test('默认质量 80、长边 1600', async () => {
  compressBehaviour = 'ok';
  await compressImage('/tmp/a.jpg');
  assert.strictEqual(captured.quality, 80);
  assert.strictEqual(captured.compressedWidth, 1600);
});

test('可以覆盖压缩参数', async () => {
  compressBehaviour = 'ok';
  await compressImage('/tmp/a.jpg', { quality: 60, width: 900 });
  assert.strictEqual(captured.quality, 60);
  assert.strictEqual(captured.compressedWidth, 900);
});

test('压缩失败回退原图，不抛错', async () => {
  compressBehaviour = 'fail';
  const out = await compressImage('/tmp/original.jpg');
  assert.strictEqual(out, '/tmp/original.jpg', '压缩失败也必须返回可用路径');
});

test('压缩返回空路径时回退原图', async () => {
  compressBehaviour = 'empty';
  const out = await compressImage('/tmp/original.jpg');
  assert.strictEqual(out, '/tmp/original.jpg');
});

test('微信不支持 compressImage 时直接用原图', async () => {
  const saved = global.wx.compressImage;
  delete global.wx.compressImage;
  try {
    const out = await compressImage('/tmp/original.jpg');
    assert.strictEqual(out, '/tmp/original.jpg');
  } finally {
    global.wx.compressImage = saved;
  }
});

/* ---------------- 上传前补扩展名 ---------------- */

test('无扩展名的临时路径会被复制成 .jpg 再上传', async () => {
  let copied = null;
  global.wx.env = { USER_DATA_PATH: '/data' };
  global.wx.getFileSystemManager = () => ({
    copyFile(o) { copied = o; o.success(); },
  });
  global.wx.uploadFile = (o) => { capturedUpload = o; return { onProgressUpdate() {} }; };
  global.wx.getStorageSync = () => 'tok';

  const req = require('../miniprogram/utils/request');
  req.uploadFile({ url: '/api/x', filePath: 'wxfile://tmp_abc', name: 'file' });
  await new Promise((r) => setTimeout(r, 20));

  assert.ok(copied, '应当触发复制');
  assert.match(copied.destPath, /\.jpg$/, '复制目标必须带 .jpg');
});

test('已有合法扩展名的路径不复制', async () => {
  let copied = null;
  global.wx.env = { USER_DATA_PATH: '/data' };
  global.wx.getFileSystemManager = () => ({
    copyFile(o) { copied = o; o.success(); },
  });
  global.wx.uploadFile = () => ({ onProgressUpdate() {} });
  global.wx.getStorageSync = () => 'tok';

  const req = require('../miniprogram/utils/request');
  req.uploadFile({ url: '/api/x', filePath: '/tmp/a.jpg', name: 'file' });
  await new Promise((r) => setTimeout(r, 20));

  assert.strictEqual(copied, null, '有扩展名就不该复制');
});
