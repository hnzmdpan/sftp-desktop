# SFTP Dstktop

## 软件诞生的背景

本人自从上班以来一直在使用windows笔记本电脑，很想买台苹果本本。终有有幸买了台苹果笔记本。发现在macos下，SSH软件有很多，但是吧，SFTP类软件挺少的，要么就是功能不好用（我之前在win系统用cuteFtp，这个软件时的收藏夹功能超好用，有用的都懂）。那为什么不自己造一个呢，哈哈。说干就干。



此应用基于 **NW.js + ssh2** 的跨平台 SFTP 客户端，支持 macOS / Windows / Linux。
开源地址：<https://github.com/hnzmdpan/sftp-desktop>

主要特性：

- 服务器分组管理、标签着色、快速搜索；密码 / 私钥两种登录方式
- 本地 ↔ 远程双栏文件浏览，支持上传、下载、重命名、删除、拖拽传输与目录同步
- 收藏夹（本地路径 ↔ 远程路径一键切换，按使用频次排序）、隐藏文件开关、传输队列
- 服务器 / 分组 / 收藏 / 标签颜色统一存放在 **SQLite**（`node:sqlite`，零原生依赖），敏感字段 AES-256-GCM 加密落盘

---

## 目录

- [快速开始](#快速开始)
- [SQLite 数据与演示数据库](#sqlite-数据与演示数据库)
- [界面与功能菜单截图](#界面与功能菜单截图)
  - [主界面](#主界面)
  - [顶部功能菜单](#顶部功能菜单)
  - [右键与下拉菜单](#右键与下拉菜单)
  - [菜单打开的功能窗口](#菜单打开的功能窗口)
- [打包与分发](#打包与分发)

---

## 快速开始

需要 Node.js（含 `node:sqlite`，建议 22.5+）：

```shell
npm install
npm run install:nw      # 下载 macOS 运行时；也可 install:nw:win / :linux / :all
npm start               # 开发模式启动（带 DevTools）
```

若已自行准备好三平台运行时，可直接打包：

```shell
./build.command             # 一键打三平台
npm run build:win           # 单独打 Windows
npm run build:linux         # 单独打 Linux
npm run build:mac           # 单独打 macOS
```

更多打包细节见 [打包命令说明.md](打包命令说明.md)。

---

## SQLite 数据与演示数据库

应用数据固定放在用户家目录的 `~/.sftp-dektop/config/`（三平台一致）：

| 文件 | 说明 |
| --- | --- |
| `sftp.sqlite` | `servers` / `groups` / `favorites` / `tag_colors` 四张表 |
| `.sftp-crypto.key` | 32 字节 AES-256-GCM 密钥，首次启动自动生成（权限 `0600`），用于加密服务器的 IP、账号、密码 |

> 数据库由 NW.js 内置 `node:sqlite` 读写，无需额外 npm 原生模块。旧版 `servers.json` 与旧目录 `sftp.sqlite` 会在首次启动时自动迁移；`nw.App.getDataPath()` 下的旧库与密钥会成对复制，不删除原件。请一并备份 `.sftp-crypto.key`，密钥丢失后无法解密已保存的连接凭据。

---

## 界面与功能菜单截图

以下截图均由演示数据库启动的真实应用截取。为便于图文展示，截图中下拉菜单是根据运行中应用的 NW.js 菜单对象逐项绘制的预览（内容与顺序与实际菜单一致）。

### 主界面

侧栏展示服务器分组与标签筛选，右侧为当前选中服务器的连接详情。

![主界面](docs/screenshots/00-main.png)

### 顶部功能菜单

Windows / Linux 自建菜单栏为「服务器 | 分组 | 收藏夹 | 帮助 | 打赏」。

#### 服务器

`添加服务器…`（⌘/Ctrl+N）、`编辑服务器…`、`刷新服务器列表`（⌘/Ctrl+R）。

![服务器菜单](docs/screenshots/01-menu-server.png)

#### 分组

`分组管理…`：新增、重命名、删除服务器分组。

![分组菜单](docs/screenshots/02-menu-group.png)

#### 收藏夹

`收藏夹管理…`：维护本地路径与远程路径的配对收藏，工具栏收藏按钮还可直接展开收藏列表。

![收藏夹菜单](docs/screenshots/03-menu-favorites.png)

#### 帮助

`关于...`（显示 `version.txt` 中的构建版本）、`查看源代码`（调用系统浏览器打开 GitHub 仓库）、`刷新图标icon`（强制重新从系统获取文件图标缓存，打开 `~/.sftp-dektop/icons/` 目录并提示重启，随后自动退出应用）。

![帮助菜单](docs/screenshots/04-menu-help.png)

#### 打赏

`捐赠`：支付宝 / 微信收款码，支持一下呗，感谢感谢了。

![打赏菜单](docs/screenshots/05-menu-donate.png)

### 右键与下拉菜单

#### 服务器列表右键

`连接`、`修改…`、`标签…`、`移动到分组`（含分组子菜单）、`删除`。

![image-20261226205851705](docs/screenshots/image-20261226205851705.png)

#### 侧栏空白处右键

`新建分组…`。

![image-20261226210231039](docs/screenshots/image-20261226210231039.png)

#### 收藏夹下拉列表

按使用次数与收藏时间倒序展示收藏项，点击即切换到对应的本地 / 远程目录。

![收藏夹下拉列表](docs/screenshots/08-menu-favorites-list.png)

#### 远程文件列表右键

`下载…`、`删除`（顶部灰显行为当前文件名）。

![远程文件右键菜单](docs/screenshots/09-context-remote-file.png)

#### 本地文件列表右键

`上传`、`上传文件夹…`、`在 Finder 里显示`（Windows 为资源管理器）、`删除`。

![本地文件右键菜单](docs/screenshots/10-context-local-file.png)

### 菜单打开的功能窗口

#### 添加服务器

支持名称、IP、端口、账号、密码 / 私钥登录，下方提示凭据加密存储位置。

![添加服务器](docs/screenshots/11-dialog-add-server.png)

#### 分组管理

![分组管理](docs/screenshots/12-dialog-group-manager.png)

#### 收藏夹管理

![收藏夹管理](docs/screenshots/13-dialog-favorite-manager.png)

#### 关于

读取打包时写入的 `version.txt` 显示当前版本。

![关于](docs/screenshots/14-dialog-about.png)

#### 打赏

![打赏](docs/screenshots/15-dialog-donate.png)

---

## 打包与分发

- 完整命令与产物说明见 [打包命令说明.md](打包命令说明.md)。
- 文件列表图标在程序启动时按当前操作系统动态获取并缓存到 `~/.sftp-dektop/icons/`（Windows 用 PowerShell + `SHGetFileInfo` 跟随本机文件关联，macOS 用 `swift` + `NSWorkspace` 跟随 Finder 图标，Linux 用 `python3-gi` + GTK 跟随当前图标主题；7 天自动刷新，删除目录或通过「帮助 → 刷新图标icon」即可重建），因此 `.csv`、`.sql`、`.txt` 等会显示本机实际关联程序的图标；首次生成前与异常时回退到随包内置的 `icons/mac/` 图标包。
