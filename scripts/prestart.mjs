// npm start 的前置检查：构建产物不入库（见 .gitignore），
// 全新克隆的仓库里没有 dist/ 与 dist-server/，直接 start 会报 MODULE_NOT_FOUND。
// 这里在缺失时自动补一次构建，让 `npm start` 成为可以独立跑通的入口。
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const targets = ['dist-server/server/index.js', 'dist/index.html'];
const missing = targets.filter(target => !existsSync(join(root, target)));

if (missing.length === 0) process.exit(0);

console.log(`未找到构建产物：${missing.join('、')}`);
console.log('正在执行 npm run build，请稍候…');

const isWindows = process.platform === 'win32';
// Windows 下 npm 是 npm.cmd，必须经 shell 启动；把完整命令作为单条字符串传入，
// 避免 "args + shell" 组合触发 DEP0190 警告。
const result = isWindows
  ? spawnSync('npm run build', { cwd: root, stdio: 'inherit', shell: true })
  : spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });

if (result.status !== 0) {
  console.error('');
  console.error('构建失败。请确认已执行 npm install（需要 devDependencies 里的 typescript 与 vite），');
  console.error('并检查 Node 版本是否满足 package.json 中的 engines 要求。');
  process.exit(result.status ?? 1);
}

console.log('构建完成。');
