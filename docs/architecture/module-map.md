# TabHarbor 架构模块地图（module-map）

> 重建于 2026-11-24（v0.3.0 发布态）。零构建 MV3 扩展，ES Modules，全部源码位于 `src/`。

## 1. 顶层结构

```
src/
├── manifest.json          # MV3 清单：9 项必需权限（含 declarativeNetRequest）+
│                          #   可选主机权限 api.github.com + 4 个默认 GitHub 域（api/raw/gist/codeload）
│                          #   + github.com 网页域（仅页面加速开启时申请）+ *.workers.dev
├── background/
│   └── service-worker.js  # 工具栏/命令/右键菜单、启动默认值、定时备份 alarm、后台同步事件
├── core/                  # 纯逻辑层（可单测，不依赖 DOM）
│   ├── model.js           # 三层树模型、哈希 ID、查找/后代/移动/互转、防环
│   ├── levels.js          # kind 与数组归属判定、类型转换规则、拒绝原因
│   ├── store.js           # 模型/设置/回收站/lastBounds 持久化（storage.local 分键）
│   ├── align.js           # 启动快照配对、窗口归属、computeOpenIds 打开态派生
│   ├── invariants.js      # validateTree 树校验、脏节点检测与自动修复
│   ├── tabs-op.js         # openTab/openAll/closeLeaf/closeNode/formatCopy、
│   │                      #   queryInsertAnchor 相邻插入锚点、resolveHostWindow、seed 清理
│   ├── edit-op.js         # 重命名、分组创建、备注、删除后相邻焦点
│   ├── trash-op.js        # trashNode（入站清洗绑定）/restoreEntry/purgeEntry
│   ├── crypto.js          # PBKDF2 + AES-GCM 加密备份、完整性校验
│   ├── import-export.js   # JSON/HTML/LinkMap 嗅探、合并导入、本地/Gist 备份与恢复
│   ├── gh-proxy.js        # GitHub 加速纯函数：代理地址归一化（仅 *.workers.dev）、KEY 校验、
│   │                      #   DNR 规则构造（号段 9101–9105）、状态机、导出脱敏/导入白名单
│   ├── gh-proxy-dnr.js    # DNR 薄封装：apply/clear/read/sync（只动 9101–9105）+ 权限申请
│   └── homepage.js        # 内部主页配置、搜索引擎、常用站点规范化
├── ui/
│   ├── shell.js           # bootShell 主页面壳：宿主上下文（mainHost/pipHost/allHosts）、
│   │                      #   buildShellSkeleton、createShellController、弹窗/面板宿主化绑定、
│   │                      #   removeToTrash（删除入回收站同步关网页）、locateActiveTab
│   ├── render.js          # 树视图渲染：行内按钮（copy/close/rename/add/open/trash）、favicon 高亮灰度、折叠选中
│   └── menu.js            # 右键菜单模板：叶子仅「删除到回收站」、组/窗各 3 项
├── home/                  # 扩展内部主页（搜索/常用站点、天气、壁纸、音乐）
├── sidebar/sidebar.html   # 侧边栏骨架（与 window.html 同构）
└── window/window.html     # 独立窗口骨架
```

## 2. 数据流

1. **启动**：service-worker 写默认设置 → 页面加载 `bootShell` → `align.syncBrowserSnapshot`（真实窗口/标签快照 ↔ 模型配对、补挂游离标签、不变式修复）→ `applyOpenState` 派生打开态。
2. **打开态（派生态，不入库）**：`chrome.tabs.query({})` → `computeOpenIds(m, tabs.map(t => ({id: t.id})))`（tabId-only）→ 标签命中向上点亮分组/窗口；favicon 展示回退 `pendingUrl` 但不参与点亮。
3. **删除入回收站**（2026-11-24 口径）：`removeToTrash` → 容器 `closeNode`（逐叶 tabId 关闭、成功清绑定）/ 叶子 `closeLeaf` → `trashNode`（入站清洗 tabId/open/windowId）→ `realignIfEmpty` → saveModel → refreshOpen。
4. **新标签打开**：`openTab` → 存活 tabId 命中只聚焦 → `resolveHostWindow`（复用窗口查锚点 / 新建窗口）→ `queryInsertAnchor`（index=锚点+1 + openerTabId）→ seed 清理 → tabId 回填。
5. **实时同步**：storage.onChanged 广播 + tabs/windows 动态事件（onCreated/onRemoved/onUpdated 去抖刷新）→ 重派生打开态。
6. **备份**：`crypto.js` AES-GCM（密码临时输入，不落盘）→ 本地快照（≤20）或 Gist（可选主机权限）；恢复按四类失败提示，整体原子还原。

## 3. 宿主模型（多端一致）

| 宿主 | 页面 | 机制 |
| --- | --- | --- |
| mainHost | window.html / sidebar.html | `bootShell` 直接绑定 |
| pipHost | Document Picture-in-Picture | `buildShellSkeleton` 克隆骨架（清空动态树与残留输入）+ `createShellController(pipHost, {isPip:true})` |

- `say`/`toast`/主题/设置行广播遍历 `allHosts()`，PiP 与主页面共享同一套动作闭包与 `bind*Controls(host)` 面板绑定，无第二份规则。
- 壳设置**四分类**（外观 / 快捷键 / 备份 / 复制）、反馈入口（页脚指南右侧）、右键菜单、快捷键三端一致。
- 口径区分（2026-11-29 复核 D6）：**壳设置**指侧边栏/独立窗/PiP 的弹窗（四分类，管插件行为与备份）；
  **主页配置**指内部主页的设置面板（六分页：外观与壁纸 / 搜索引擎 / 常用网址 / 音乐 / 天气 / 数据导入导出，管主页内容）。
  两者不是同一套面板，文档不得混称「设置面板」。

## 4. 主页配置与渲染边界

- `src/core/homepage.js` 保持纯逻辑：主页字段规范化、外链音乐 URL/平台分类、播放列表和壁纸配置；URL 分类不请求第三方服务，也不保证远端媒体可播放。
- `src/home/home.js` 的 `persist({ render })` 保存规范化主页配置并按 `engines`、`sites`、`wallpaper`、`music` 显式更新对应分区；天气、便签等局部配置保存不重绘无关分区。
- `src/core/music-provider/netease.js`（2026-12-02）：网易云外链纯函数适配器——`parseNeteaseOutchain`（现代/legacy outchain 格式解析 type/id/height）、`normalizeNeteaseTrack`（TRACK_KEYS 白名单，dt ms→s、协议相对封面补 https、fee 标注）、`playlistDetailToQueue`（公开歌单详情→会话队列）、`fetchNeteasePlaylistDetail`（注入 fetcher）、`NETEASE_HOST_PERMISSION`。页面侧 `src/home/home.js` 会话队列（`neteaseQueue`，不落盘）经 service worker `netease-playlist-detail` 消息拉取（页面 fetch 受 CORS 限制，SW 侧无此限制），prev/next 模回绕接管，按曲目单曲 outchain iframe 回退（auto=0）；`manifest.json` 经 `optional_host_permissions` 声明 `https://music.163.com/*`，运行时用户手势授权。
- `renderMusicPlayer({ lists, tracks, queue })` 分离播放器控件刷新与列表 DOM/队列刷新。轻量控件动作不改列表 DOM；改变列表或曲目时显式重建相关区域。主页性能计数器记录持久化、分区、播放器及列表刷新。
- 音乐曲目新增/编辑使用结构化表单；Jamendo API 未接入，不新增权限或出站域名。天气定位仍是用户显式单次低精度调用；系统/浏览器授权体验须由用户实际环境验收。

## 5. 存储键（chrome.storage.local）

| 键 | 内容 |
| --- | --- |
| `windows` / `groups` / `tabs` | 三层树模型（MODEL_KEYS，整体原子读写） |
| `trash` | 回收站条目（payload+desc 已清洗活绑定） |
| `settings` | 外观/打开方式/复制/备份目标/Gist 配置/主页配置/restoreLast |
| `lastBounds` | 独立窗口上次位置 |

## 6. 权限（与 docs/PRIVACY.md 一一对应）

| 权限 | 用途 |
| --- | --- |
| tabs | 读标签建树、打开/关闭/聚焦/移动、打开态派生 |
| storage | 本地保存模型/设置/回收站 |
| sidePanel | 侧边栏展示 |
| contextMenus | 工具栏右键「打开侧边栏」 |
| alarms | GitHub 定时备份检查（关闭备份即清除） |
| commands | 键盘快捷键 |
| downloads | 保存导出文件/加密备份 |
| geolocation | 天气卡片「使用当前位置」一次性定位 |
| declarativeNetRequest | GitHub 加速：维护 9101–9105 号段动态重定向规则（不读请求内容、不做拦截） |
| optional: `https://api.github.com/*` | 用户显式授权后仅 backup 模块写 Gist |
| optional: `https://raw.githubusercontent.com/*` / `https://gist.githubusercontent.com/*` / `https://codeload.github.com/*` / `https://*.workers.dev/*` | GitHub 加速运行时申请：默认 4 域（api / raw / gist / codeload），把对应请求重定向到用户自建 Cloudflare Worker；未授权时功能降级为「未授权」态，不影响其它功能 |
| optional: `https://github.com/*` | GitHub 加速的网页通道（实验）：仅当用户开启页面加速时申请并重定向，默认不申请、不代理 |

红线：不申请 `bookmarks`/`cookies`/`webRequest`/`all_urls`；代码主动出站仅 backup 模块（唯一例外见上），首页壁纸的 https 图片链接为用户主动输入的运行时资源例外（非代码请求，`normalizeWallpaperUrl` 校验拒绝伪协议）；`tabs-op` 只信 tabId。GitHub 加速的 5 个通道域字面量（api / raw / gist / codeload / github.com）仅出现在 DNR 重定向规则与 manifest 可选主机权限（浏览器网络层改写，`gh-proxy.js` 不发起任何网络请求）；其中 github.com 网页通道默认不生成规则、不申请权限，仅页面加速开启时生效（2026-12-06 修正），C11/C12 白名单按此口径扩展（2026-12-04）。
