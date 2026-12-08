import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

export type BrowserCheck = {
  available: boolean;
  /** 期望的浏览器可执行文件路径，便于用户定位问题。 */
  executablePath: string;
  /** 缺失时给用户的修复命令。 */
  hint: string;
};

/**
 * 检测 Chromium 是否已下载。
 * `npm install` 只安装 playwright 这个 npm 包，浏览器二进制需要单独执行
 * `npx playwright install chromium` 下载；两者属于不同步骤，缺二进制时
 * 执行测试会在 launch 阶段直接抛错，因此启动时先做一次预检。
 */
export function checkChromium(): BrowserCheck {
  let executablePath = '';
  try {
    executablePath = chromium.executablePath();
  } catch {
    executablePath = '';
  }
  const available = Boolean(executablePath) && existsSync(executablePath);
  return {
    available,
    executablePath,
    hint: 'npx playwright install chromium',
  };
}
