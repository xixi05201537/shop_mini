#!/usr/bin/env node
/**
 * 一键跑完全部测试，任一环节失败即整体失败。
 * 页面仿真与接口冒烟需要显式配置 SIM_BASE / SIM_USER / SIM_PASS。
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STEPS = [
  { name: '安全护栏（禁止测试动真实数据）', args: ['scripts/guard-no-destructive.js'], optional: false },
  { name: '单元测试（纯逻辑）', args: ['--test', 'tests/**/*.test.js'], optional: false },
  { name: '页面静态检查', args: ['scripts/check-pages.js'], optional: false },
  { name: '接口冒烟（需后端）', args: ['scripts/api-smoke.js'], optional: true },
  { name: '页面仿真（需后端）', args: ['scripts/simulate.js'], optional: true },
];

let failed = 0;
let skipped = 0;

STEPS.forEach((step, i) => {
  console.log('\n─── ' + (i + 1) + '/' + STEPS.length + ' ' + step.name + ' ───');
  if (step.optional && (!process.env.SIM_BASE || !process.env.SIM_USER || !process.env.SIM_PASS)) {
    skipped += 1;
    console.log('未配置 SIM_BASE / SIM_USER / SIM_PASS，跳过真实后端联调。');
    return;
  }
  try {
    execFileSync(process.execPath, step.args, { cwd: ROOT, stdio: 'inherit' });
  } catch (e) {
    failed += 1;
  }
});

console.log('\n════════════════════════════');
console.log(failed === 0 ? '全部通过' : failed + ' 个环节失败');
if (skipped) console.log(skipped + ' 个需后端的环节被跳过');
process.exitCode = failed > 0 ? 1 : 0;
