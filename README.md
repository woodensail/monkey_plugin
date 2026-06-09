# Monkey Plugin

油猴脚本（Tampermonkey）Monorepo 仓库。每个脚本独立开发、独立构建，共享基础依赖。

## 技术选型

| 类别     | 选型                        | 说明                                       |
| -------- | --------------------------- | ------------------------------------------ |
| 包管理   | pnpm workspace              | 依赖隔离清晰，避免幽灵依赖                 |
| 构建工具 | Vite + vite-plugin-monkey   | 自动生成 `==UserScript==` 头部，支持热更新 |
| 语言     | JavaScript（可渐进迁移 TS） | 无强制类型约束，按需引入 TypeScript        |

## 目录结构

```
monkey_plugin/
├── package.json                # 根 package：共享 devDependencies + 快捷脚本
├── pnpm-workspace.yaml         # 工作区配置：packages/*
└── packages/
    └── <script-name>/          # 每个脚本一个目录
        ├── package.json        # 脚本包信息（@monkey/<script-name>）
        ├── vite.config.js      # vite-plugin-monkey 配置（含 userscript 元数据）
        └── src/                # 源码
```

## 新增脚本

1. 在 `packages/` 下新建目录，如 `packages/my-script/`
2. 添加 `package.json`：

```json
{
  "name": "@monkey/my-script",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  }
}
```

3. 添加 `vite.config.js`，配置脚本入口和 userscript 元数据：

```js
import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';

export default defineConfig({
  plugins: [
    monkey({
      entry: 'src/index.js',
      userscript: {
        name: 'My Script',
        namespace: 'http://tampermonkey.net/',
        version: '0.1',
        match: '*://example.com/*',
        grant: 'none',
      },
      build: {
        fileName: 'my-script.user.js',
      },
    }),
  ],
});
```

4. 在根 `package.json` 中添加快捷脚本：

```json
{
  "scripts": {
    "dev:my-script": "pnpm -C packages/my-script dev",
    "build:my-script": "pnpm -C packages/my-script build"
  }
}
```

## 常用命令

```bash
# 安装依赖（首次或依赖变更后）
pnpm install

# 开发某个脚本（热更新）
pnpm dev:<script-name>

# 构建某个脚本
pnpm build:<script-name>

# 构建所有脚本
pnpm build:all
```

## 共享依赖策略

- **devDependencies**（vite、vite-plugin-monkey 等）统一在根 `package.json` 声明，子包无需重复
- **运行时依赖**由各子包自行声明
- 若多个脚本间存在复用代码，可创建 `packages/shared/` 公共包，其他脚本通过 `workspace:*` 引用：

```json
{
  "dependencies": {
    "@monkey/shared": "workspace:*"
  }
}
```
