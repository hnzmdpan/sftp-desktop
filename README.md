# SFTP Desktop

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
  - [主界面与双栏工作区](#主界面与双栏工作区)
  - [顶部菜单（逐项说明）](#顶部菜单逐项说明)
  - [右键与下拉菜单](#右键与下拉菜单)
  - [菜单打开的功能窗口（全部为模态窗口）](#菜单打开的功能窗口全部为模态窗口)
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

### 主界面与双栏工作区

#### 主界面（服务器详情）

左侧为服务器侧栏：顶部搜索框可按名称 / IP / 账号 / 标签筛选，下方按分组折叠展示服务器，右上角数字为每个分组的服务器数量；选中服务器后在右侧显示连接详情（IP、端口、账号、密码、标签、添加时间）以及「删除服务器 / 编辑标签… / 编辑服务器…」快捷按钮。双击服务器行即可打开双栏标签页。

![主界面](docs/screenshots/00-main.png)

#### 双栏工作区（本地 ↔ 远程）

顶部标签栏可同时打开多个服务器连接；每侧路径栏提供 `↑` 返回上级、刷新、隐藏文件开关、可编辑路径输入框、`☆ 收藏`（把当前本地与远程目录保存为收藏）、`▾`（展开收藏列表）与连接状态；下方可展开传输队列显示进度。

![双栏工作区](docs/screenshots/01-workspace.png)

### 顶部菜单（逐项说明）

#### 服务器

| 菜单项 | 功能 |
| --- | --- |
| `添加服务器…`（`⌘/Ctrl+N`） | 打开「添加服务器」模态窗口，填写名称、IP、端口、账号、密码或私钥路径 |
| `编辑服务器…` | 编辑侧栏当前选中的服务器；未选中时不响应 |
| `刷新服务器列表`（`⌘/Ctrl+R`） | 从 SQLite 重新读取服务器、分组与收藏并刷新侧栏 |

![服务器菜单](docs/screenshots/02-menu-server.png)

#### 分组

| 菜单项 | 功能 |
| --- | --- |
| `分组管理…` | 打开「分组管理」模态窗口，对已有分组重命名或删除（删除后组内服务器归到「未分组」） |

![分组菜单](docs/screenshots/03-menu-group.png)

#### 收藏夹

| 菜单项 | 功能 |
| --- | --- |
| `收藏夹管理…` | 打开「收藏夹管理」模态窗口，按服务器维护本地路径 ↔ 远程路径收藏，支持添加、直接编辑、删除与清空全部收藏 |

![收藏夹菜单](docs/screenshots/04-menu-favorites.png)

#### 帮助

| 菜单项 | 功能 |
| --- | --- |
| `关于...` | 打开「关于」模态窗口，显示 `version.txt` 中的构建版本与开源地址 |
| `查看源代码` | 调用系统默认浏览器打开github仓库 |
| `刷新图标icon` | 强制从本机系统重新获取文件图标并写入 `~/.sftp-dektop/icons/`，打开该缓存目录，弹窗「刷新成功，请重启应用。」后自动退出程序 |

![帮助菜单](docs/screenshots/05-menu-help.png)

#### 打赏

| 菜单项 | 功能 |
| --- | --- |
| `捐赠` | 打开「打赏」模态窗口，显示支付宝 / 微信收款码 |

![打赏菜单](docs/screenshots/06-menu-donate.png)


### 右键与下拉菜单

#### 服务器列表右键

在侧栏服务器行上右键：`连接`（打开新标签页并登录）、分割线、`修改…`、`标签…`、分割线、`移动到分组`（子菜单含「未分组」和所有已有分组，当前所在分组置灰）、分割线、`删除`。

![服务器列表右键菜单](docs/screenshots/07-context-server.png)

#### 侧栏空白处右键

在侧栏非服务器区域右键：`新建分组…`，打开「新建分组」模态窗口。

![侧栏空白处右键菜单](docs/screenshots/08-context-sidebar.png)

#### 收藏夹下拉列表

点击路径栏中的 `▾` 展开当前服务器的收藏列表，按使用次数与收藏日期倒序排列，点击任一项即同时切换到对应的本地与远程目录。

![收藏夹下拉列表](docs/screenshots/09-favorites-list.png)

#### 远程文件列表右键

顶部灰显当前文件名，分割线下为 `下载…`、`删除`（传输中自动禁用）。

![远程文件右键菜单](docs/screenshots/10-context-remote-file.png)

#### 本地文件列表右键

顶部灰显当前文件名，分割线下为 `上传`、`上传文件夹…`、`在 Finder 里显示`（Windows 为资源管理器）、`删除`。

![本地文件右键菜单](docs/screenshots/11-context-local-file.png)

### 菜单打开的功能窗口（全部为模态窗口）

以下窗口均由统一的模态窗口管理器打开：父窗口覆盖遮罩并禁用菜单，弹窗置顶聚焦，关闭后自动恢复父窗口交互；支持嵌套（如「收藏夹管理 → 添加…」）。

#### 添加服务器

名称（可选）、服务器 IP、端口（默认 22）、账号、登录方式（密码 / 私钥）、密码或私钥路径；底部说明凭据加密存储位置。

![添加服务器](docs/screenshots/12-dialog-add-server.png)

#### 编辑服务器

与添加服务器共用同一表单，自动回填已有记录，修改后保存回 SQLite。

![编辑服务器](docs/screenshots/13-dialog-edit-server.png)

#### 新建分组

输入分组名即可创建，重复名称会被校验拦截。

![新建分组](docs/screenshots/14-dialog-new-group.png)

#### 分组管理

列出全部分组，可在列表中直接改名，或点击「删除」移除分组。

![分组管理](docs/screenshots/15-dialog-group-manager.png)

#### 标签

为单台服务器设置标签（空格分隔，最多 12 个；清空即删除全部标签），预览区按标签显示同色徽章。

![标签](docs/screenshots/16-dialog-tags.png)

#### 收藏夹管理

左侧列出全部服务器，右侧为所选服务器的收藏列表；名称、本地路径、远程路径三列可直接点击编辑并保存，右上角提供「添加…」与「清除全部收藏」。

![收藏夹管理](docs/screenshots/17-dialog-favorite-manager.png)

#### 收藏

把当前本地目录与远程目录连同自定义标题保存为收藏（对应路径栏的 `☆ 收藏` 按钮）。

![收藏](docs/screenshots/18-dialog-new-favorite.png)

#### 关于

显示应用名称、`version.txt` 构建版本与开源仓库链接。

![关于](docs/screenshots/19-dialog-about.png)

#### 打赏

支付宝 / 微信收款码与打赏说明文字。

![打赏](docs/screenshots/20-dialog-donate.png)

---

## 打包与分发

- macOS 打包默认生成 `dist/mac/SFTP Desktop - for Macos.app` 和 `dist/mac/SFTP Desktop - for Macos-<version>.dmg`（含 `/Applications` 快捷入口，打开后拖入即可安装）；加 `--no-dmg` 可跳过 dmg。
- 完整命令与产物说明见 [打包命令说明.md](打包命令说明.md)。
