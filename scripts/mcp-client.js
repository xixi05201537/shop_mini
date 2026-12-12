#!/usr/bin/env node
/**
 * 极简 MCP stdio 客户端：启一个常驻的 wechatide mcp 进程，
 * 通过 stdin/stdout 发 JSON-RPC 请求，用于自动化调用微信开发者工具。
 *
 * 用法：
 *   node scripts/mcp-client.js list                    列出工具
 *   node scripts/mcp-client.js call <tool> '<json>'    调用工具
 *   node scripts/mcp-client.js raw '<jsonrpc line>'    原样发一条
 */
const { spawn } = require('node:child_process');
const path = require('node:path');

const TOOL_DIR = 'D:/Apps/微信web开发者工具';
const TOKEN = process.env.WECHAT_MCP_TOKEN;

function startServer() {
  if (!TOKEN) throw new Error('请通过 WECHAT_MCP_TOKEN 配置开发者工具令牌');
  const child = spawn(path.join(TOOL_DIR, 'wechatide.cmd'), ['mcp', '--token=' + TOKEN], {
    cwd: TOOL_DIR,
    shell: true,
    windowsHide: true,
  });

  let buffer = '';
  const pending = new Map();
  const logs = [];

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    // 按行切，逐行找 JSON
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      if (line.startsWith('[wechatide]')) {
        logs.push(line);
        continue;
      }
      let msg;
      try {
        msg = JSON.parse(line);
      } catch (e) {
        logs.push('RAW ' + line);
        continue;
      }
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  child.stderr.on('data', (chunk) => {
    logs.push('ERR ' + chunk.toString('utf8').trim());
  });

  return { child, pending, logs };
}

function rpc(server, id, method, params) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.pending.delete(id);
      reject(new Error('MCP 请求超时: ' + method));
    }, 60000);

    server.pending.set(id, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });

    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    server.child.stdin.write(payload + '\n');
  });
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const server = startServer();

  // 等 bridge 连上 IDE
  await new Promise((r) => setTimeout(r, 3500));

  try {
    const init = await rpc(server, 1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'misaki-test', version: '1.0' },
    });
    if (init.error) {
      console.error('initialize 失败:', JSON.stringify(init.error));
      process.exitCode = 1;
      return;
    }
    server.child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'
    );

    if (cmd === 'list') {
      const res = await rpc(server, 2, 'tools/list', {});
      const tools = (res.result && res.result.tools) || [];
      console.log('共 ' + tools.length + ' 个工具:\n');
      tools.forEach((t) => {
        console.log('- ' + t.name);
        if (t.description) console.log('    ' + t.description.split('\n')[0].slice(0, 100));
        const props = (t.inputSchema && t.inputSchema.properties) || {};
        const keys = Object.keys(props);
        if (keys.length) console.log('    参数: ' + keys.join(', '));
      });
    } else if (cmd === 'call') {
      const tool = rest[0];
      const args = rest[1] ? JSON.parse(rest[1]) : {};
      const res = await rpc(server, 3, 'tools/call', { name: tool, arguments: args });
      console.log(JSON.stringify(res.result || res.error, null, 2));
    } else if (cmd === 'raw') {
      const line = rest.join(' ');
      const res = await rpc(server, 4, JSON.parse(line).method, JSON.parse(line).params);
      console.log(JSON.stringify(res, null, 2));
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    if (process.env.MCP_VERBOSE) {
      console.log('\n--- bridge 日志 ---');
      server.logs.slice(-20).forEach((l) => console.log(l));
    }
    server.child.stdin.end();
    setTimeout(() => server.child.kill(), 500);
  }
}

main();
