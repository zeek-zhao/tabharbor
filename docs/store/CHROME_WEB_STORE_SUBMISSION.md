# Chrome Web Store 上架填写清单（v0.5.1）

> 本文件把 `docs/PRIVACY.md` 与 `src/manifest.json` 的**真实内容**整理成可直接填入 Chrome Web Store
> Developer Dashboard 的字段。所有权限理由与数据类别均对应已实现功能，不夸大、不漏报。
> 素材：截图与推广图在 `evidence/store/`；隐私政策 URL 见本文 §5。
> 本清单是「材料准备」，是否正式提交上架由产品/用户决定（历史发布说明一致口径：本 Release 不含商店上架）。

## 1. 商品信息

| 字段 | 填写内容 |
| --- | --- |
| 名称 | TabHarbor |
| 简述（≤132 字符） | 把浏览器窗口 / 分组 / 标签整理成一棵可拖拽的树，侧边栏 / 独立窗口 / 置顶小窗一致体验，与浏览器实时同步。 |
| 详细说明 | 见本文 §2（可直接粘贴）。 |
| 类别 | 生产力工具（Productivity） |
| 语言 | 简体中文 |
| 版本 | 0.5.1（与 `src/manifest.json` 一致） |

## 2. 详细说明（商店正文，可直接粘贴）

TabHarbor 是一款 Chrome MV3 标签管理扩展，把真实浏览器窗口、分组（可嵌套）与标签整理为一棵可拖拽的树，在侧边栏、独立窗口与置顶小窗三种宿主下共享同一份数据，并与浏览器标签严格实时同步。

主要功能：
- 三层树管理：窗口 → 分组（可嵌套）→ 标签，拖拽排序、拖拽互转；
- 打开 / 关闭 / 聚焦、复制、搜索与定位当前标签、回收站；
- JSON / Netscape HTML / LinkMap 导入导出（单按钮自动嗅探）；
- 本地文件与 GitHub 私有 Gist 加密备份，密码不落盘；
- 内部主页：搜索引擎、常用网址、天气卡片、便签、壁纸与快捷键；
- 可选的 GitHub 加速与在线壁纸图源（均需用户主动启用并授权）。

隐私承诺：不读取浏览历史、不监听书签变更、不注入网页脚本、不追踪用户行为；标签数据默认只保存在本机。仅当用户主动配置 GitHub 备份 / GitHub 加速 / 在线图源时才发起相应网络请求。完整隐私政策见 §5 链接。

## 3. 权限理由（逐项，对应 manifest 9 项）

| 权限 | 理由（Dashboard 填写） |
| --- | --- |
| `tabs` | 读取当前标签以建立窗口 / 分组 / 标签树，并按用户操作打开、关闭、聚焦或移动标签。 |
| `storage` | 在本机保存标签结构、回收站、设置与主页配置。 |
| `sidePanel` | 在浏览器侧边栏展示标签树。 |
| `contextMenus` | 在工具栏图标右键菜单提供「打开侧边栏」入口。 |
| `alarms` | GitHub Gist 定时备份；触发时用已保存 Token 重新获取登录名派生密码（密码不落盘），Token 缺失不发网络请求。 |
| `commands` | 支持键盘快捷键唤起扩展与常用树操作。 |
| `downloads` | 保存用户主动导出的书签文件或加密备份到本地。 |
| `geolocation` | 仅当用户在天气卡片主动点击「使用当前位置」时调用一次定位（浏览器原生授权），不后台监听。 |
| `declarativeNetRequest` | GitHub 加速（可选功能）：按用户配置最多维护 5 条动态重定向规则（号段 9101–9105），默认 4 条（api / raw / gist / codeload），把对应 GitHub 域的请求改写到用户自建 Cloudflare Worker；`github.com` 网页通道为实验项，默认关闭，用户显式开启后才生成第 5 条。只改写请求落点，不读取、不记录、不拦截请求内容；关闭功能即清空规则。 |

## 4. 可选主机权限理由（12 项，需逐项说明用途）

> 这些是可选主机权限（`optional_host_permissions`），默认不授权，仅在用户主动启用对应功能时申请。

| 主机 | 用途与理由 |
| --- | --- |
| `https://api.github.com/*` | 用户配置 GitHub 私有 Gist 备份并授权后，创建 / 更新 Gist；不访问其他站点。 |
| `https://api.open-meteo.com/*`、`https://geocoding-api.open-meteo.com/*` | 仅天气卡片启用且主页打开时，按用户配置请求一次天气 / 地名数据；不后台轮询。 |
| `https://music.163.com/*` | 用户主动点击「获取网易云歌单」并授权后，拉取一次公开歌单元数据（标题 / 曲目名 / 歌手 / 时长 / 封面）构建会话队列；不读取账号 / Cookie / 登录态。 |
| `https://wallhaven.cc/*`、`https://w.wallhaven.cc/*`、`https://nekos.best/*` | 用户在壁纸设置主动点击「加载候选」后查询一次图源并加载缩略图 / 原图；SFW 过滤，不自动轮询。 |
| `https://github.com/*`、`https://raw.githubusercontent.com/*`、`https://gist.githubusercontent.com/*`、`https://codeload.github.com/*`、`https://*.workers.dev/*` | GitHub 加速（可选）：用户主动启用并授权后，把对应 GitHub 域的请求重定向到用户自建 Worker 代理以加速访问；其中 `https://github.com/*`（`github.com` 网页通道）为实验项，**仅当用户开启页面加速时申请并代理**，默认 4 域（api / raw / gist / codeload）。扩展不读取请求内容、不缓存响应；`passBackup` 默认关闭，扩展自身备份请求（含 Token）不经代理；代理地址仅允许 `*.workers.dev` 子域。 |

## 5. 隐私政策 URL（公开可访问，已验证）

- **主用**：<https://github.com/zeek-zhao/tabharbor/blob/main/docs/PRIVACY.md>（仓库 public，无 token 直接访问返回 HTTP 200；扩展主页 footer「隐私说明」即指向此链接）
- **备选 raw**：<https://raw.githubusercontent.com/zeek-zhao/tabharbor/main/docs/PRIVACY.md>（同样返回 HTTP 200，纯文本渲染）
- 验证时间：2026-12-05；两者内容同源（`docs/PRIVACY.md`），仓库为 public，链接稳定。

> 若后续希望使用独立 Pages 页面，可另建 `gh-pages` 分支启用 GitHub Pages 并更新此链接；当前 blob/raw 链接已满足「公开可访问」要求，无需额外仓库配置变更。

## 6. 数据类别勾选（Dashboard「Data Usage」）

| 勾选 | 类别 | 依据 |
| --- | --- | --- |
| ✅ | Web history / Website content | 读取标签标题 / URL / favicon 以构建树（见 PRIVACY §1、§7）。 |
| ✅ | Authentication information | 仅当启用 GitHub Gist 备份时，用户填写 PAT 并保存在本机（见 PRIVACY §5、§7）。 |
| ❌ | Location | 天气定位为用户主动一次性调用、不后台上报；按 PRIVACY §7 建议不勾位置类别。 |
| ❌ | Personal communications / Health / Financial / Identifiers 等 | 与本扩展功能无关。 |

> 勾选口径沿用 `docs/PRIVACY.md` §7；Chrom 商店 Data Usage 表单字段可能随后台版本调整，按实际表单项对应勾选。

## 7. 截图与推广图索引

截图（真实扩展 + 样例数据，全部 1280×800，符合 Chrome Web Store 截图规格；侧边栏视图以真实侧边栏渲染为主体、品牌留白合成，不使用不合规的 420 宽）：

| 文件 | 内容 |
| --- | --- |
| `evidence/store/01-window-tree-dark.png` | 独立窗口 · 深色 · 三层树与嵌套分组 |
| `evidence/store/02-window-tree-light.png` | 独立窗口 · 浅色主题 |
| `evidence/store/03-settings-appearance.png` | 设置 · 外观分页 |
| `evidence/store/04-settings-backup.png` | 设置 · 备份分页（本地 / Gist / HTML 三分类 + GitHub 加速） |
| `evidence/store/05-home.png` | 内部主页 · 搜索 / 常用网址 / 快捷键 |
| `evidence/store/06-sidebar.png` | 侧边栏宿主视图 |

推广图：

| 文件 | 规格 | 用途 |
| --- | --- | --- |
| `evidence/store/promo-large-920x680.png` | 920×680 | Large promo tile |
| `evidence/store/promo-marquee-1400x560.png` | 1400×560 | Marquee promo tile |
| `evidence/store/promo-small-440x280.png` | 440×280 | Small promo tile |

**尺寸合规核对（2026-12-06 逐条核验，全部符合）：**

| 文件 | 尺寸 | 商店要求 | 结论 |
| --- | --- | --- | --- |
| 01–06 截图 | 1280×800 | 截图须 1280×800 或 640×400 | ✅ 符合 |
| promo-large | 920×680 | Large tile 920×680 | ✅ 符合 |
| promo-marquee | 1400×560 | Marquee tile 1400×560 | ✅ 符合 |
| promo-small | 440×280 | Small tile 440×280 | ✅ 符合 |

> Chrome Web Store 截图只接受 1280×800 或 640×400；v0.5.2 已将原 420×800 的侧边栏图重制为 1280×800。全部素材由真实扩展渲染 / 裁切生成，文案对应已实现功能，无夸大。

## 8. 提交前核对

- [ ] 商店版本号与 `src/manifest.json`（0.5.2）一致；
- [ ] 隐私政策 URL 仍返回 200；
- [ ] 9 项权限理由与 12 项可选主机域理由已逐项填写；
- [ ] 数据类别仅勾选 Web history/website content 与 Authentication information；
- [ ] Token / KEY 未出现在任何截图、文案或素材中（截图为样例数据，无真实凭证）；
- [ ] 由产品 / 用户确认后正式提交上架（本清单不含提交动作）。
