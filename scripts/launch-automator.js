#!/usr/bin/env node
/**
 * 用 miniprogram-automator 自带的 launch 启动 IDE 自动化会话。
 * 路径写死在文件里，避免命令行转义把反斜杠吃掉。
 */
const automator = require('miniprogram-automator');

const CLI = 'D:/Apps/微信web开发者工具/cli.bat';
const PROJECT = 'D:/Code/ai/misaki_mini';
const PORT = 9420;

async function main() {
  console.log('launching automator...');
  const mini = await automator.launch({
    cliPath: CLI,
    projectPath: PROJECT,
    port: PORT,
    timeout: 120000,
  });
  console.log('LAUNCH OK');

  const page = await mini.currentPage();
  console.log('current page:', page.path);

  const data = await page.data();
  console.log('data keys:', Object.keys(data).slice(0, 12).join(', '));

  mini.disconnect();
}

main().catch((e) => {
  console.log('LAUNCH FAIL:', e && e.message ? e.message.slice(0, 400) : e);
  process.exitCode = 1;
});
