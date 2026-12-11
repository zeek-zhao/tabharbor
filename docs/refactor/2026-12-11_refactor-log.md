# 重构执行日志 REFACTOR-LOG（M3）

| 字段 | 内容 |
| --- | --- |
| 文档标识 | REFLOG-20261211 |
| 规则 | 每个增量任务完成后立即追加一节；不得事后补写、不得删除历史条目 |

## 2026-12-11

### L-001 文档先行：SPEC/LOG/里程碑落库

- 动作：建立 main-refactor 分支（自 main @ 6ab23f3）；写入 milestone-plan / refactor-spec / 本日志。
- 前置事实：M4-T1 已合并（PR #44，CI 48811529387 绿）；src 基线 18933 行（js 14212 / css 2335 / html 2386）。
- 门禁：待本节随首个增量一并跑（纯文档无行为影响）。
- 状态：完成。

## L-002 · R1 三宿主 HTML 去重（2026-12-11）

- 变更：`window.html` / `sidebar.html`（94/94 id 全同，文本 diff 仅 89 行=窗口四控件）合并为共享面板 `src/assets/panel.html`（838 行）+ 窗口专属片段 `src/assets/win-extra.html`（61 行，win-ctrl→#titlebar、btnPip→#quickbar，`data-anchor`/`data-at` 声明锚点）；两壳页各收敛为约 13 行薄壳；`src/ui/shell.js` 尾部守卫改为异步装配（fetch panel → template 解析 → `#panelRoot.innerHTML` 注入 `#side` → window 宿主再按锚点注入 win-extra，失败降级 `#panelBootError`）。
- 行数：HTML 2386 → 1532（-35.8%）；src 总行 18933 → 18123。
- 验收：BDD 654/654、真机 e2e 冒烟 PASS、perf 预算 28 项 ×1 档全过、constraints/compliance/committer/format 全绿。
- BDD/e2e 适配：`tests/bdd.steps.mjs` 增加 `panelSource(host)`（壳页路径→壳+panel+win-extra 拼接文本，feature 断言路径不变；负向断言「sidebar 不含 btnMin/btnPip」仍成立）；「快捷栏图标序」步骤按锚点契约并入 win-extra 的 pip；`features/02_shell.feature` 占位文案断言统一为「输入搜索关键词…」。
- 事故与教训（主分支/重构分支通用规则候选）：
  1. **panelRoot 早闭合**：首版提取把 body 级节点（7 个弹窗+toast，原本就是 `#side` 的兄弟）误当 `#side` 内层，`#panelRoot` 在弹窗前闭合，运行时注入丢失全部弹窗（e2e 卡设置弹窗超时）。教训：**DOM 片段抽取必须以浏览器解析器为准**（Playwright `setContent` 后取 `innerHTML`），正则配平不可靠；抽取前先确认原始结构里目标容器的真实边界。
  2. **win-extra 锚点缺 `#`**：`data-anchor="quickbar"` 少写 `#`，`querySelector("quickbar")` 按标签名匹配落空，pip 被静默跳过。教训：**锚点类声明用完整选择器并写注入自检**（注入循环现改为缺锚点显式 `continue` + 剥离装配元数据 `data-anchor/data-at`）。
  3. **宿主文案差异被统一吞掉**：两宿主搜索占位文案不同（「搜索标签…」/「输入搜索关键词…」），去重后必须**逐条核对文本断言**并同步 feature（已在 feature 加注释说明）。
  4. **C11 主动出站红线**：首版用 `fetch()` 装配 HTML 资源被静态扫描拦下（扫描器按 `fetch(` 白名单模块判定，不区分同源扩展资源）。改为 **ES Module 模板字符串静态导入**（`panel.template.js`/`win-extra.template.js`，运行时零 fetch）——同时消除 CI 慢机上 fetch 拖高 renderMs 的粗筛回归。教训：**装配资源优先走静态导入，运行时 fetch 只留给白名单出站模块**。
  5. **门禁结论禁止 tail 截断判断**：本地复验时 `npm run constraints | tail -2` 把「结果：2 项命中」截掉，只看到白名单说明行，误判通过。教训：**门禁输出必须看到「结果：」结论行**；已按此修正复验命令。
  6. **C12 URL 白名单**：HTML 内容并入 JS 后进入 C12 扫描范围，占位提示里的 `https://example.com/page` 命中。改为无协议示例文案（`示例 example.com/page`），门禁与提示语义两全。
  7. **e2e 前置时序竞态**：R1 异步装配拉长 CI 慢机「空树先渲染」窗口，`容器加号相邻插入` 步在 auto-collect 绑定落库前抢跑断言（本地多次 PASS、CI 一次 FAIL 的典型时序差）。修法=该步前显式 `waitForFunction` 等待 storage 出现已绑定窗口节点（等待的是与本步断言无关的时序前置，非放松断言）。教训：**e2e 每步前置依赖异步落库状态时必须显式等待，不依赖步骤间隐式时序**。
- 残留：panel 模板内弹窗/toast 从 body 级移入 `#side` 内层（`.side` 无 transform，`.mask` fixed 定位不受影响，已真机验证）；R2（CSS 去重）待做。

（后续条目按 L-00N 递增追加）
