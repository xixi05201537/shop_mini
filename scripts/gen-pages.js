#!/usr/bin/env node
/**
 * 生成结构相似的列表 / 详情页，避免手写重复的 wxml/wxss。
 * 只生成页面骨架文件；业务逻辑仍在各自的 index.js 里手写后覆盖。
 * 运行：node scripts/gen-pages.js
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PAGES = path.join(ROOT, 'miniprogram/pages');

const SHARED_LIST_WXSS = `/* 列表页通用骨架，由 scripts/gen-pages.js 生成 */
.list { background: #fff; border-top: 1rpx solid #f0dde3; border-bottom: 1rpx solid #f0dde3; }
.row { display: flex; align-items: center; gap: 16rpx; padding: 24rpx 32rpx; }
.row + .row { border-top: 1rpx solid #f0dde3; }
.row-hover { background: #fdf6f9; }
.row-thumb {
  width: 96rpx; height: 96rpx; border-radius: 20rpx; flex: none;
  background: #fdf3f6; border: 1rpx solid #f0dde3;
}
.row-main { flex: 1; min-width: 0; }
.row-title { display: block; font-size: 28rpx; font-weight: 700; color: #2a1620; }
.row-desc { display: block; font-size: 23rpx; color: #8b7580; margin-top: 6rpx; }
.row-meta { display: flex; align-items: center; gap: 14rpx; margin-top: 8rpx; flex-wrap: wrap; }
.row-meta text { font-size: 21rpx; color: #8b7580; }
.row-right { flex: none; text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 8rpx; }
.row-amount { font-size: 30rpx; font-weight: 700; color: #2a1620; }
.toolbar { display: flex; gap: 12rpx; padding: 0 32rpx 20rpx; flex-wrap: wrap; }
.toolbar .btn { min-height: 72rpx; font-size: 25rpx; padding: 0 26rpx; }
.tabs { display: flex; gap: 8rpx; padding: 0 32rpx 16rpx; }
.tab {
  flex: 1; text-align: center; padding: 16rpx 0; border-radius: 18rpx;
  font-size: 25rpx; font-weight: 600; color: #5b414d;
  background: #fff; border: 1rpx solid #f0dde3;
}
.tab.on { background: #2a1620; border-color: #2a1620; color: #fff; }
`;

const SHARED_HEAD_WXSS = `/* 页头（列表页通用） */
.head { padding: calc(env(safe-area-inset-top) + 96rpx) 32rpx 20rpx; }
.head-title {
  display: block; font-size: 44rpx; font-weight: 800;
  letter-spacing: -0.01em; margin: 4rpx 0 6rpx;
}
.head-sub { display: block; font-size: 24rpx; color: #8b7580; }
.error-card { padding: 40rpx 32rpx; }
.error-title { font-size: 28rpx; font-weight: 700; color: #a02230; }
.ph { color: #b7a4ae; }
`;

function write(file, content) {
  const full = path.join(PAGES, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  console.log('wrote', path.relative(ROOT, full));
}

// 把通用样式追加到每个列表页的 wxss（已存在则跳过）
const listPages = [
  'products',
  'payment-slips',
  'profiles',
  'articles',
  'media',
  'notifications',
  'lottery',
  'floating-widgets',
];

listPages.forEach((page) => {
  const wxss = path.join(PAGES, page, 'index.wxss');
  if (fs.existsSync(wxss)) return;
  write(`${page}/index.wxss`, SHARED_HEAD_WXSS + '\n' + SHARED_LIST_WXSS);
});

console.log('done');
