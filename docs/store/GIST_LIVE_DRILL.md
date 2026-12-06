# GitHub Gist 真实线上演练方案（v0.5.x 遗留项）

> 状态：**已执行，8/8 PASS**（2026-12-06）。
> 早期阻塞（仓库推送用 fine-grained PAT 无 gist 写权限，POST 返回 403）已由用户提供
> 含 `gist` scope 的专用凭证解除。演练用扩展**真实的** `sealSnapshot` /
> `restoreSealedSnapshot` / `runAutoBackup` / `uploadGist` / `restoreFromGist` 走真实 GitHub API，
> 端到端验证，结束即删除全部测试 Gist。全程 Token 只从环境变量读取，不落盘、不入日志、不进 git。

## 1. 所需凭证

创建一个 **Fine-grained PAT**，仅授权以下权限（最小权限原则）：

| 配置项 | 值 |
| --- | --- |
| Token 类型 | Fine-grained personal access token |
| Resource owner | `zeek-zhao` |
| 仓库访问 | 仅 Public repositories（gist 不属于仓库权限；fine-grained gist 权限独立） |
| Permissions | **Gists: Read and Write**（`gist` 读写） |
| 过期时间 | 建议短期（如 7 天） |
| 用途 | 仅本次演练，用完可在 GitHub Settings → Developer settings 撤销 |

> 注意： Fine-grained PAT 的 Gists 权限在 token 创建页的 "Permissions" 区勾选；若界面不提供独立 Gists 权限，则改用经典 PAT 仅勾选 `gist` scope（同样只授权 gist）。

## 2. 执行方式（凭证到位后）

```bash
# 1) 用环境变量注入 Token，绝不写入文件或命令行历史
export TH_GIST_TOKEN='<专用Token>'

# 2) 在仓库根执行演练脚本（脚本从 env 读 token，跑完自动删测试 Gist）
node tools/gist-live-drill.mjs

# 3) 用完清除环境变量
unset TH_GIST_TOKEN
```

## 3. 验证矩阵（脚本逐项断言）

| 步骤 | 操作 | 期望 | 对应代码 |
| --- | --- | --- | --- |
| V1 | `GET /user` | 200，取 login（加密密码来源） | `fetchGitHubLogin` |
| V2 | 用样例模型构造完整快照 + login 加密 | 生成合法 `encrypted-backup` 信封 | `buildFullSnapshot` + `sealSnapshot` |
| V3 | `POST /gists`（public=false） | 201，返回 gistId（20+ 位 hex）、html_url | `uploadGist` |
| V4 | `GET /gists/{id}` | 200，按 ghFileName 定位文件，`sniffImport` 识别为 encrypted-backup | `restoreFromGist` |
| V5 | owner.login 解密 + 结构校验 | 还原模型与原始快照一致（窗口/分组/标签计数、设置） | `restoreSealedSnapshot` |
| V6 | `PATCH /gists/{id}` 更新内容 | 200，gistId 不变，内容已更新 | `uploadGist`（isUpdate 分支） |
| V7 | 再次 `GET` 解密 | 还原为更新后的模型 | `restoreFromGist` |
| V8 | `DELETE /gists/{id}` | 204，测试 Gist 清理完成 | 直接 API |

脚本打印每项 PASS/FAIL 与汇总；任一 FAIL 以非零码退出，测试 Gist 在 `finally` 中强制删除。

## 4. 脚本骨架（`tools/gist-live-drill.mjs`）

凭证到位时按以下骨架落地（临时脚本，演练成功后可保留为受控工具或删除）。核心是复用真实模块：

```js
import { buildFullSnapshot, sealSnapshot, uploadGist, restoreFromGist } from "../src/core/import-export.js";
import sample from "../samples/datasets/tabharbor-sample.json" with { type: "json" };
import { strict as assert } from "node:assert";

const TOKEN = process.env.TH_GIST_TOKEN;
if (!TOKEN) throw new Error("请设置 TH_GIST_TOKEN");
const chromeStub = { permissions: { contains: async () => true } }; // 演练在 Node 环境，权限由 stub 放行
const settings = { ghToken: TOKEN, ghFileName: "tabharbor-drill.tbh", ghDesc: "TabHarbor live drill (DELETE)", ghPrivate: true };
const login = /* V1: GET /user 取 login */;
const sealed = await sealSnapshot(sample, {}, login);          // V2
const uploaded = await uploadGist(chromeStub, settings, sealed); // V3 POST
settings.ghGistId = uploaded.gistId;
try {
  const restored = await restoreFromGist(chromeStub, settings, fetch, ""); // V4+V5
  assert.deepEqual(/* 关键字段 */, /* 原值 */);
  const sealed2 = await sealSnapshot(/* 更新后的模型 */, {}, login);
  await uploadGist(chromeStub, settings, sealed2);              // V6 PATCH
  const restored2 = await restoreFromGist(chromeStub, settings, fetch, ""); // V7
  assert.deepEqual(/* ... */, /* ... */);
} finally {
  // V8: DELETE https://api.github.com/gists/{gistId}（Token 走 header，不打印）
}
```

> 注意：`uploadGist` / `restoreFromGist` 内部用 `chrome.permissions.contains` 做权限闸，
> Node 环境需用最小 stub 放行；网络部分用真实 `fetch`（不 mock），这才是「真实线上演练」。
> `fetchGitHubLogin` 可直接 import 或按 V1 用真实 fetch 调 `GET /user`。

## 5. 安全与清理

- Token 仅存于内存 / 环境变量，不写入脚本、日志、`evidence/`、git 对象；
- 测试 Gist 一律 `public=false`，文件名 / 描述含 `DELETE` 标识，演练结束在 `finally` 删除；
- 样例数据为 `samples/datasets/tabharbor-sample.json`（标注"样例网址，不连接真实"），无真实凭证；
- 演练输出只打印 PASS/FAIL 与 Gist ID 前缀，不打印 Token、不打印明文解密内容；
- 演练结论写入 `docs/store/` 或 `evidence/store/` 时，只记录验证项与结果，不含任何凭证。

## 6. 演练结论（2026-12-06 实跑）

| 项 | 结果 |
| --- | --- |
| 执行时间 | 2026-12-06 |
| 凭证 | 用户提供，含 `gist` scope（仅本次内存/env 使用，未落盘/未入日志/未进 git） |
| 身份 | `GET /user` → `zeek-zhao`（与预期一致） |
| 测试 Gist | 轮 A（新口径）1 个 + 轮 B（旧口径兼容）1 个，均 `public=false`、描述含 `DELETE ME` |

验证矩阵实跑结果：

| 步骤 | 结果 | 说明 |
| --- | --- | --- |
| V1 | PASS | `fetchGitHubLogin` 真实取到 login |
| V2/V3 | PASS | 新口径 `runAutoBackup`：login+盐派生 → 加密 → POST 私有 Gist；盐复用未重生成 |
| V4/V5 | PASS | GET + login+盐解密，窗口/分组/标签数一致；**快照 settings 的 ghToken 为空**（验证 v0.5.2 脱敏口径真实生效） |
| V6 | PASS | PATCH 更新，`gistId` 不变；以白名单字段 `theme` 作为更新标记 |
| V7 | PASS | 再次 GET 解密得到更新后内容（`theme=light`） |
| V3b/V5b | PASS | 旧口径（纯 login 加密的 Gist）用 `restoreFromGist` 回退 `legacy-login` 路径解密成功，验证 v0.5.2 向后兼容 |
| V8 | PASS | 两个测试 Gist 均 DELETE 返回 204；复查用户 gist 列表无演练残留 |

**汇总：8 PASS / 0 FAIL。**

附带确认的产品行为（非缺陷）：恢复时 `normalizeImportedSettings` 按 `DEFAULT_SETTINGS` 白名单收敛，
演练脚本自定义的未知字段 `drillMarker` 被正确丢弃——这正是导入白名单安全口径的预期表现；
因此改用白名单字段 `theme` 验证 PATCH 更新链路。

产物：演练脚本为临时脚本（artifact 目录，跑完即删，不含 Token、不入库）；本文件仅记录验证项与结果，无凭证、无明文快照内容。
