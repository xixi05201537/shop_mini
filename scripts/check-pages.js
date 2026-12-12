#!/usr/bin/env node
/**
 * 小程序页面静态检查（在无法启动模拟器时兜底）。
 *
 * 检查项：
 *  1. app.json 里每个页面的 4 个文件都存在（js/json/wxml/wxss）
 *  2. wxml 里 bind / catch 绑定的方法在 index.js 里都有定义
 *  3. 引用的自定义组件路径存在
 *  4. wxss 花括号配平
 *  5. js 语法可解析
 *  6. 使用了 wx:key 的列表都有 wx:for
 *
 * 退出码非 0 表示有问题，可直接接进 CI。
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');

let errors = 0;
let warnings = 0;
let checked = 0;

function error(msg) {
  errors += 1;
  console.log('  ERROR  ' + msg);
}
function warn(msg) {
  warnings += 1;
  console.log('  WARN   ' + msg);
}

const appJson = JSON.parse(fs.readFileSync(path.join(MINI, 'app.json'), 'utf8'));
const pages = appJson.pages || [];

console.log('检查 ' + pages.length + ' 个页面\n');

/** 从 js 源码里粗略提取 Page({...}) 上定义的方法名 */
function extractMethods(src) {
  const names = new Set();
  const pageStart = src.indexOf('Page({');
  if (pageStart < 0) return names;
  // 匹配 "  name(" 或 "  name:" 形式的键（缩进两空格，避免匹配到嵌套对象里的键）
  const re = /^\s{2}([A-Za-z_$][\w$]*)\s*[(:]/gm;
  let m;
  while ((m = re.exec(src))) names.add(m[1]);
  return names;
}

/** 提取 wxml 里所有事件绑定的处理函数名 */
function extractBindings(src) {
  const names = new Set();
  const re = /\b(?:bind|catch|capture-bind|capture-catch)[:]?([a-z]+)\s*=\s*"\{?\{?\s*([A-Za-z_$][\w$]*)/gi;
  let m;
  while ((m = re.exec(src))) names.add(m[2]);
  return names;
}

pages.forEach((page) => {
  const base = path.join(MINI, page);
  const files = {
    js: base + '.js',
    json: base + '.json',
    wxml: base + '.wxml',
    wxss: base + '.wxss',
  };

  Object.entries(files).forEach(([ext, file]) => {
    if (!fs.existsSync(file)) error(page + ' 缺少 ' + ext + ' 文件');
  });
  if (!fs.existsSync(files.js) || !fs.existsSync(files.wxml)) return;

  checked += 1;
  const js = fs.readFileSync(files.js, 'utf8');
  const wxml = fs.readFileSync(files.wxml, 'utf8');

  // 1) JS 语法
  try {
    new vm.Script(js, { filename: files.js });
  } catch (e) {
    error(page + '.js 语法错误: ' + e.message);
  }

  // 2) 事件绑定必须有对应方法
  const methods = extractMethods(js);
  const bindings = extractBindings(wxml);
  bindings.forEach((fn) => {
    if (!methods.has(fn)) {
      error(page + '.wxml 绑定了未定义的方法: ' + fn);
    }
  });

  // 3) 自定义组件
  if (fs.existsSync(files.json)) {
    let json;
    try {
      json = JSON.parse(fs.readFileSync(files.json, 'utf8'));
    } catch (e) {
      error(page + '.json 不是合法 JSON');
      json = null;
    }
    if (json && json.usingComponents) {
      Object.entries(json.usingComponents).forEach(([tag, p]) => {
        const resolved = path.join(MINI, p.replace(/^\//, ''));
        if (!fs.existsSync(resolved + '.js')) {
          error(page + ' 引用的组件不存在: ' + tag + ' -> ' + p);
        }
      });
    }
  }

  // 4) wxss 花括号配平
  if (fs.existsSync(files.wxss)) {
    const wxss = fs.readFileSync(files.wxss, 'utf8');
    const open = (wxss.match(/\{/g) || []).length;
    const close = (wxss.match(/\}/g) || []).length;
    if (open !== close) error(page + '.wxss 花括号不配平 (' + open + ' vs ' + close + ')');
  }

  // 5) wx:key 必须有对应 wx:for
  const forCount = (wxml.match(/wx:for=/g) || []).length;
  const keyCount = (wxml.match(/wx:key=/g) || []).length;
  if (keyCount > forCount) {
    warn(page + '.wxml 有 ' + keyCount + ' 个 wx:key 但只有 ' + forCount + ' 个 wx:for');
  }

  // 6) 未闭合的 <block
  const blockOpen = (wxml.match(/<block[\s>]/g) || []).length;
  const blockClose = (wxml.match(/<\/block>/g) || []).length;
  if (blockOpen !== blockClose) error(page + '.wxml <block> 标签不配对');
});

/* ---- 组件 ---- */
console.log('\n检查自定义组件');
const componentsDir = path.join(MINI, 'components');
if (fs.existsSync(componentsDir)) {
  fs.readdirSync(componentsDir).forEach((name) => {
    const dir = path.join(componentsDir, name);
    if (!fs.statSync(dir).isDirectory()) return;
    ['js', 'json', 'wxml', 'wxss'].forEach((ext) => {
      if (!fs.existsSync(path.join(dir, 'index.' + ext))) {
        error('component ' + name + ' 缺少 index.' + ext);
      }
    });
  });
}

/* ---- tabbar ---- */
const tabBarPath = path.join(MINI, 'custom-tab-bar/index.js');
if (appJson.tabBar && appJson.tabBar.custom) {
  ['js', 'json', 'wxml', 'wxss'].forEach((ext) => {
    if (!fs.existsSync(path.join(MINI, 'custom-tab-bar/index.' + ext))) {
      error('custom-tab-bar 缺少 index.' + ext);
    }
  });
  // tab 图标必须存在
  const tabJs = fs.readFileSync(tabBarPath, 'utf8');
  const iconRe = /icon:\s*'([^']+)'/g;
  let m;
  while ((m = iconRe.exec(tabJs))) {
    const iconPath = m[1].replace(/^\//, '');
    ['', '-on'].forEach((suffix) => {
      const file = path.join(MINI, iconPath + suffix + '.png');
      if (!fs.existsSync(file)) error('tab 图标缺失: ' + iconPath + suffix + '.png');
    });
  }
  // app.json 的 tab 页必须在 pages 里
  (appJson.tabBar.list || []).forEach((item) => {
    if (pages.indexOf(item.pagePath) < 0) {
      error('tabBar 页面不在 pages 里: ' + item.pagePath);
    }
  });
  // custom-tab-bar 的 pagePath 必须带前导斜杠且与 app.json 一致
  (appJson.tabBar.list || []).forEach((item) => {
    if (tabJs.indexOf('/' + item.pagePath) < 0 && tabJs.indexOf(item.pagePath) < 0) {
      warn('custom-tab-bar 里找不到对应 tab: ' + item.pagePath);
    }
  });
}

/* ---- 导航 API 用法 ---- */
console.log('\n检查导航调用');
const TAB_PATHS = (appJson.tabBar && appJson.tabBar.list || []).map((i) => '/' + i.pagePath);
const allPages = new Set(pages.map((p) => '/' + p));

function scanNav(dir) {
  fs.readdirSync(dir).forEach((name) => {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) return scanNav(full);
    if (!full.endsWith('.js')) return;
    const src = fs.readFileSync(full, 'utf8');
    const rel = path.relative(MINI, full);

    // navigateTo / redirectTo 不能指向 tabBar 页
    const navRe = /wx\.(navigateTo|redirectTo)\(\{\s*url:\s*'([^']+)'/g;
    let m;
    while ((m = navRe.exec(src))) {
      const target = m[2].split('?')[0];
      if (TAB_PATHS.indexOf(target) >= 0) {
        error(rel + ' 用 ' + m[1] + ' 跳 tabBar 页 ' + target + '，真机会失败，应使用 switchTab');
      } else if (allPages.has(target) === false && target.indexOf('/pages/') === 0) {
        warn(rel + ' 跳转到未注册的页面 ' + target);
      }
    }

    // switchTab 只能指向 tabBar 页
    const tabRe = /wx\.switchTab\(\{\s*url:\s*'([^']+)'/g;
    while ((m = tabRe.exec(src))) {
      const target = m[1].split('?')[0];
      if (TAB_PATHS.indexOf(target) < 0) {
        error(rel + ' 用 switchTab 跳非 tabBar 页 ' + target + '，真机会失败，应使用 navigateTo');
      }
    }
  });
}
scanNav(MINI);

/* ---- utils / api 里的 require 路径 ---- */
console.log('\n检查模块引用');
function walk(dir) {
  fs.readdirSync(dir).forEach((name) => {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) {
      walk(full);
      return;
    }
    if (!full.endsWith('.js')) return;
    const src = fs.readFileSync(full, 'utf8');
    const re = /require\(['"]([^'"]+)['"]\)/g;
    let m;
    while ((m = re.exec(src))) {
      const target = m[1];
      if (target.charAt(0) !== '.') continue; // 只查相对路径
      const resolved = path.resolve(path.dirname(full), target);
      if (!fs.existsSync(resolved) && !fs.existsSync(resolved + '.js')) {
        error(path.relative(MINI, full) + ' require 了不存在的模块: ' + target);
      }
    }
  });
}
walk(MINI);

console.log('\n────────────────────────────');
console.log(
  '检查 ' + checked + ' 个页面，' + errors + ' 个错误，' + warnings + ' 个警告'
);
process.exitCode = errors > 0 ? 1 : 0;
