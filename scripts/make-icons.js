#!/usr/bin/env node
/**
 * 把 Tabler 图标 SVG 渲染成小程序可用的 PNG（透明背景）。
 * 只在需要重新生成图标时运行：node scripts/make-icons.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const ICON_SRC = path.join(ROOT, 'prototypes/_render/icons');
const OUT = path.join(ROOT, 'miniprogram/assets/tab');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const ICONS = {
  home: 'layout-dashboard',
  orders: 'receipt-2',
  selection: 'package',
  ledger: 'wallet',
  more: 'adjustments',
};
const COLORS = { '': '#8b7580', '-on': '#a62660' };
const SIZE = 81;

fs.mkdirSync(OUT, { recursive: true });

Object.entries(ICONS).forEach(([key, iconName]) => {
  const raw = fs.readFileSync(path.join(ICON_SRC, iconName + '.svg'), 'utf8');
  const inner = raw.slice(raw.indexOf('>') + 1, raw.lastIndexOf('</svg>')).trim();

  Object.entries(COLORS).forEach(([suffix, color]) => {
    const html = `<html><body style="margin:0;background:transparent">
<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 24 24"
  fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
${inner}
</svg></body></html>`;

    const htmlPath = path.join(OUT, `_${key}${suffix}.html`);
    const pngPath = path.join(OUT, `${key}${suffix}.png`);
    fs.writeFileSync(htmlPath, html, 'utf8');

    execFileSync(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      '--force-device-scale-factor=1',
      `--window-size=${SIZE},${SIZE}`,
      `--screenshot=${pngPath}`,
      'file:///' + htmlPath.replace(/\\/g, '/'),
    ]);
    fs.unlinkSync(htmlPath);
    console.log('generated', path.basename(pngPath));
  });
});
