# Web UI自动化测试助手

本科毕业设计主体工程：以自然语言需求为入口，生成结构化YAML用例，经校验和用户确认后，通过真实MCP工具链驱动Playwright执行，保存逐步截图与断言报告。

## 已实现的主体功能

- 自建酒店预订演示网站：酒店搜索、登录成功/失败、预订表单必填校验。
- YAML受控中间表示：7种动作，Zod + YAML三层校验，错误定位和最多2次模型校验反馈。
- 生成模式：OpenAI兼容大模型API；未配置密钥时明确标注为离线模板，不冒充模型输出。
- MCP：官方`@modelcontextprotocol/sdk`，真实客户端/服务端，9个工具，支持能力发现和参数校验。
- 执行器：Playwright确定性定位、输入、点击、等待、提取和断言；可选Midscene语义适配器。
- 执行安全：确认记录绑定用例SHA-256和项目环境，HMAC签名、10分钟有效期、修改后重新确认、站点白名单。
- 报告：SQLite保存执行快照和步骤记录，逐步截图、实际/预期结果、耗时、首个失败定位、取消任务。
- React 19工作台：需求输入、YAML编辑校验、保存、确认执行、历史任务、报告展示。

## 快速启动

要求：Node.js 22.13+（已在Node 24验证）、Windows PowerShell。

```powershell
cd web-test-assistant
npm install
npx playwright install chromium
npm run seed
npm start
```

打开：http://127.0.0.1:3000

演示网站：http://127.0.0.1:3000/demo/

也可以运行`./start.ps1`。开发模式（前端热更新）运行`./start-dev.ps1`，访问http://127.0.0.1:5173 。

### 浏览器二进制

`npm install` 只安装 `playwright` 这个 npm 包，**浏览器本体需要单独下载**。若跳过这一步，页面仍能打开，但点击“确认并执行”会失败：

```
Error: browserType.launch: Executable doesn't exist at ...\chromium_headless_shell-xxxx\...
```

修复：

```powershell
npx playwright install chromium
```

`./start.ps1` 已内置检测，缺失时自动下载。手工启动时，工作台顶部会显示“缺少浏览器”的红色提示，服务端启动日志也会打印警告；执行器会直接返回可读错误而不是原始堆栈。

国内网络下载较慢时，可设置镜像后重试：

```powershell
$env:PLAYWRIGHT_DOWNLOAD_HOST='https://npmmirror.com/mirrors/playwright'
npx playwright install chromium
```

### 依赖安装与镜像源

`package-lock.json`中的`resolved`地址统一使用公共源`registry.npmjs.org`，不绑定任何公司内网镜像。`npm`会把该主机名按当前`registry`配置自动替换，因此：

- 公司内网环境：使用已配置的镜像，无需改动。
- 外部网络环境：直接走公共源，不会因为访问内网镜像而卡住。

若`npm install`卡住或超时，先确认能访问自己的`registry`：

```powershell
npm config get registry
```

再按需临时指定源（不改配置文件）：

```powershell
npm install --registry https://registry.npmjs.org/
```

不要手工把锁文件改回内网地址：`npm`默认的`replace-registry-host=npmjs`只替换`registry.npmjs.org`，内网主机名不会被替换，会让其他机器持续卡在连接内网。

### 关于构建产物

`dist/`与`dist-server/`被`.gitignore`排除，不随仓库分发。因此全新克隆的仓库里没有编译产物。

`npm start`会先执行`prestart`检查：若缺少构建产物则自动运行一次`npm run build`，再启动服务。也可以手动先执行`npm run build`。

如果`npm start`报`Cannot find module ...\dist-server\server\index.js`，说明构建未成功，检查是否已`npm install`（`build`依赖`typescript`与`vite`，属devDependencies）。

### 依赖说明

数据存储使用Node内置`node:sqlite`，无需编译原生模块、无需安装数据库服务，`npm install`不会触发C++构建。因此不需要Visual Studio Build Tools或Python。

若Node版本低于22.13，`node:sqlite`需要`--experimental-sqlite`参数且API不稳定；请升级到22.13以上。检查版本：

```powershell
node -v
```

### 操作步骤

1. 输入需求，例如“测试酒店搜索功能，城市为上海，验证结果列表至少包含一家酒店”。
2. 点击“生成候选用例”。无密钥时界面会显示“离线演示模板”。
3. 检查或修改YAML，点击“校验YAML”，再点击“保存用例”。
4. 校验通过后点击“确认并执行”。修改YAML后必须重新保存和确认。
5. 右侧查看步骤状态、截图、断言与失败定位。

## 大模型API配置

系统读取OpenAI兼容的`/chat/completions`接口：

```powershell
$env:LLM_API_KEY='你的密钥'
$env:LLM_BASE_URL='https://api.openai.com/v1'
$env:LLM_MODEL='你的模型名'
npm start
```

`.env.example`提供配置样例；不会自动加载`.env`，避免意外覆盖环境。真实密钥不要写入仓库、PPT或论文。

生成模块最多尝试3次：首次生成 + 2次校验反馈。仍未通过则转人工编辑，不无限循环。当前prompt针对演示网站已知定位器，不宣称通用业务理解能力。

## MCP工具

| 工具 | 类型 | 用途 |
|---|---|---|
| list_projects | 只读 | 查询项目与环境白名单 |
| get_case | 只读 | 查询用例、YAML与哈希 |
| validate_case | 只读 | YAML与语义校验 |
| save_case | 写入 | 保存用例内容 |
| authorize_test_run | 写入 | 创建用户执行确认 |
| start_test_run | 写入 | 验证授权并创建执行任务 |
| get_run_status | 只读 | 查询任务状态 |
| get_run_report | 只读 | 查询报告与首个失败步骤 |
| cancel_test_run | 写入 | 请求取消任务 |

当前使用InMemory传输，适合单进程完整演示和论文实验；不是对外开放的HTTP MCP端点。MCP不是浏览器框架，实际浏览器控制由Playwright完成。

## 工程结构

```text
shared/case-schema.ts  YAML/Zod契约与校验
server/generator.ts    模型API、离线模板、有限校验反馈
server/database.ts     SQLite（node:sqlite）与授权、执行快照
server/mcp.ts          MCP服务端、客户端和9个工具
server/executor.ts     Playwright执行、截图与断言
server/http.ts         HTTP API、静态资源服务
src/                   React 19工作台（App.tsx / WorkspaceView.tsx / useWorkspace.ts）
demo-site/             独立被测酒店网站
tests/                 单元、授权和端到端测试
```

## 验证命令

```powershell
npm run check       # TypeScript与React前端类型检查
npm test            # YAML校验、MCP、授权与防篡改测试
npm run test:e2e    # 真实Chromium端到端与失败定位
npm run build       # 生产构建
```

## 当前边界与后续工作

- 已完成主体流程，但不等于大模型实验已完成。未提供API密钥时，只验证离线模板和真实执行链路。
- Midscene适配器按可选模块实现；当前未安装或验证特定Midscene版本，默认使用确定性selector。
- 未做用户登录、公网多租户、移动端、分布式队列和自动修复；不应直接暴露到公网。
- 生产部署请修改`AUTH_SECRET`，并将项目白名单限制在授权测试环境。
- 研究实验还需准备30—50条人工需求，对比普通提示词、结构化约束和校验反馈，记录结构有效率、断言正确性、执行通过率和人工修改成本。
