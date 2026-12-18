# 星星小园

一个宠物纪念小园。网页版可以在浏览器里游玩，微信版使用原生小游戏工程。

## 仓库结构

- `index.html` 是 H5 入口，包含页面、样式和游戏逻辑。`packs.js` 和 `assets/` 提供图集配置与游戏资源。
- `wx-minigame/` 是微信小游戏工程。`game.js` 和 `game.json` 是入口与配置，`src/` 是运行代码，`subpackages/` 存放分包资源。H5 也从 `wx-minigame/src/` 加载共用的园区状态与帧时钟模块。
- `tests/` 包含 Node 和浏览器回归，`release.json` 记录版本与核验文件的 SHA-256。

## 本机运行 H5

安装 Python 3 并从仓库根目录启动静态服务。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

用浏览器打开本机入口。存档按浏览器来源保存在本机，测试时可以使用独立的浏览器配置文件。[本机 H5](http://127.0.0.1:8000/)

微信版使用微信开发者工具的小游戏模式，项目目录是 `wx-minigame/`。官方编译、预览和发布使用对应项目的已授权身份。

## 回归测试

从仓库根目录用 Node.js 24 运行。

```sh
node --test tests/*.test.js
```

GitHub Actions 的 Game regression 在拉取请求以及对 `main` 和 `codex/**` 的推送时运行，也支持手动运行。它执行 Node、存档事务、H5 桌面与触屏浏览器测试及微信接口模拟，在 `main` 上还会核对两个线上 H5 站点。[工作流](.github/workflows/regression.yml)

## 网页部署

- GitHub Pages 从 `main` 分支的仓库根目录自动发布。[GitHub Pages](https://yanmeng0113-ctrl.github.io/cyber-cemetery-proto/)
- Cloudflare Pages 由同一仓库的 Git 集成发布，`main` 上的变更会部署到生产地址，拉取请求的分支也可能生成预览。[Cloudflare Pages](https://cyber-cemetery-proto.pages.dev/)

两个站点托管 H5 静态文件。微信小游戏的发布通过微信平台单独进行。
