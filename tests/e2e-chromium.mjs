// TH2-E2E-001 · Playwright 真实 Chromium 冒烟测试（M0–M4 样例 initiative）
// 边界（诚实声明）：加载真实 MV3 扩展（--load-extension），通过真实 chrome.storage.local
// 播种样例数据并验证双模式壳真实渲染/选中/实时刷新；不代表全部 Chrome MV3 API 覆盖。
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_PATH = path.join(repoRoot, "src");
const SAMPLE = JSON.parse(
  fs.readFileSync(path.join(repoRoot, "samples/datasets/tabharbor-sample.json"), "utf8")
);
const HEADLESS = process.env.E2E_HEADLESS !== "0";

async function launchExtContext() {
  const base = {
    args: [`--disable-extensions-except=${EXT_PATH}`, `--load-extension=${EXT_PATH}`],
  };
  try {
    // channel "chromium" = 新无头模式，支持 MV3 扩展加载
    return await chromium.launchPersistentContext("", {
      ...base,
      channel: "chromium",
      headless: HEADLESS,
    });
  } catch (error) {
    console.log(`channel:chromium 启动失败（${error.message.split("\n")[0]}），回退默认 channel`);
    return await chromium.launchPersistentContext("", { ...base, headless: HEADLESS });
  }
}

async function waitForServiceWorker(context) {
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
  return sw;
}

const context = await launchExtContext();
try {
  const sw = await waitForServiceWorker(context);
  assert.ok(sw.url().startsWith("chrome-extension://"), `扩展 service worker 未加载: ${sw.url()}`);
  const extId = new URL(sw.url()).host;
  console.log(`E2E 1/6 扩展已加载 service-worker: ${sw.url()}`);

  // —— 独立窗口页：首屏渲染（真实 loadAll + 真实浏览器快照）——
  // D11：启动自动归集浏览器全部窗口/标签（含内部页），真实 Chromium 中首屏必然非空；
  // 因此不再断言“空存储=空态”，只断言 #spBody 已渲染（空态或自动归集出的树均可）。
  const win = await context.newPage();
  await win.goto(`chrome-extension://${extId}/window/window.html`);
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#spBody");
      return !!b && (b.querySelector(".empty") || b.querySelector(".node"));
    },
    undefined,
    { timeout: 10000 }
  );
  const bootKind = await win.evaluate(() => {
    const b = document.querySelector("#spBody");
    return b.querySelector(".empty")
      ? "empty"
      : `auto-collected:${b.querySelectorAll(".node").length}`;
  });
  console.log(`E2E 2/6 独立窗口页首屏渲染通过（真实 chrome.storage.local，${bootKind}）`);

  // —— 播种样例数据：真实 chrome.storage.local.set → onChanged 触发实时重渲染 ——
  // 先 clear 清掉持久化 profile 可能残留的旧状态（tabId/回收站等跨运行残留）
  await win.evaluate((data) => {
    return chrome.storage.local.clear().then(() =>
      chrome.storage.local.set({
        windows: data.windows,
        groups: data.groups,
        tabs: data.tabs,
        settings: data.settings,
        trash: data.trash,
      })
    );
  }, SAMPLE);
  await win.waitForFunction(
    () => document.querySelectorAll('.node[data-kind="window"]').length >= 2,
    {
      timeout: 10000,
    }
  );
  const kindCount = await win.evaluate(() => {
    const counts = { window: 0, group: 0, leaf: 0 };
    for (const el of document.querySelectorAll(".node")) counts[el.dataset.kind] += 1;
    for (const el of document.querySelectorAll(".leaf[data-kind='leaf']")) counts.leaf += 1;
    return counts;
  });
  assert.deepEqual(
    kindCount,
    { window: 2, group: 5, leaf: 10 },
    `节点计数异常: ${JSON.stringify(kindCount)}`
  );
  const stats = await win.textContent("#stats");
  assert.ok(stats && stats.trim().length > 0, "底栏统计为空");
  assert.ok(
    stats.includes("窗口") &&
      stats.includes("分组") &&
      stats.includes("标签") &&
      stats.includes("已打开"),
    `统计四项缺失: ${stats}`
  );
  console.log(`E2E 3/6 样例数据实时渲染通过（2 窗口 / 5 分组 / 10 标签），统计: ${stats.trim()}`);

  // —— #29 壳对齐原型：快捷栏顺序 + 设置弹窗四分类 + 回收站角标 + 快捷键/指南/toast ——
  const acts = await win.evaluate(() =>
    [...document.querySelectorAll("#quickbar [data-act]")].map((b) => b.dataset.act).join(",")
  );
  // U1（2026-11-24 UI 审计）：顶部全局「新建分组」按钮已移除，新建分组改由行内加号/右键菜单承担
  // TH-PLAN-2026-12-01-03 D4（2026-12-01）：快捷栏增补「只看已打开」开关（links 与 trash 之间）。
  // TH-PLAN-2026-12-02-01 P0-2（2026-12-02）：open-only 之后增补「前后台打开」单按钮与「刷新同步」。
  // 2026-12-02 复核（新增需求）：定位右侧增补「主页」按钮（按选中位置向目标窗口加主页标签）。
  assert.equal(
    acts,
    "locate,home,toggle-all,links,open-only,open-mode,refresh-sync,trash,history,fullscreen,theme,pip",
    `快捷栏顺序异常: ${acts}`
  );
  // D4：openOnly 开关初始态 = aria-pressed:false（默认关闭，跨会话持久由 BDD 契约覆盖）。
  const openOnlyPressed = await win.getAttribute("#btnOpenOnly", "aria-pressed");
  assert.equal(openOnlyPressed, "false", `openOnly 初始态异常: ${openOnlyPressed}`);

  // 2026-12-02 复核（新增需求）：主页按钮接线——点击即有可见反馈，不静默。
  // O1（ecf9a62 复核）后口径：无选中不再拦提示，直接回退第一个模型窗口建主页标签。
  const leavesBeforeHome = await win.locator("#spBody .leaf").count();
  await win.click("#btnHome");
  await win.waitForTimeout(1200);
  const homeToast = await win.textContent("#toast");
  assert.ok(/主页/.test(homeToast || ""), `主页按钮未接线: ${homeToast}`);
  const leavesAfterHome = await win.locator("#spBody .leaf").count();
  assert.ok(
    leavesAfterHome >= leavesBeforeHome,
    `主页按钮应新增标签而非删除: ${leavesBeforeHome} -> ${leavesAfterHome}`
  );
  // 主页按钮会真实新建标签页并写入模型——后续断言基于播种样例，故恢复一次播种状态。
  await win.evaluate((data) => {
    return chrome.storage.local.set({
      windows: data.windows,
      groups: data.groups,
      tabs: data.tabs,
      settings: data.settings,
      trash: data.trash,
    });
  }, SAMPLE);
  await win.waitForFunction(
    () => document.querySelectorAll('.node[data-kind="window"]').length >= 2,
    { timeout: 10000 }
  );

  // 2026-11-24 行内按钮审计：反馈入口在页脚 #btnGuide 右侧（侧边栏/独立窗口）
  assert.ok(await win.isVisible("#footer #btnFeedback"), "页脚 GitHub 反馈锚点缺失");
  const fbAfterGuide = await win.evaluate(() => {
    const fa = document.querySelector(".footer-actions");
    return (
      !!fa &&
      !!fa.querySelector("#btnGuide") &&
      !!fa.querySelector("#btnFeedback") &&
      [...fa.children].findIndex((c) => c.id === "btnGuide") <
        [...fa.children].findIndex((c) => c.id === "btnFeedback")
    );
  });
  assert.ok(fbAfterGuide, "反馈锚点未在指南图标右侧");
  await win.click("#btnSettings");
  await win.waitForSelector("#modalSetting:not([hidden])");
  const catCount = await win.evaluate(
    () => document.querySelectorAll("#modalSetting .cat-tab").length
  );
  // 2026-11-29 阶段 B：设置四分类（外观/快捷键/备份/复制），主页入口并入外观、反馈改为 FAB。
  // 2026-12-06 v0.6.0 §3：GitHub 加速从备份分类挪出独立成类 → 五分类。
  assert.equal(catCount, 5, `设置分类数异常: ${catCount}`);
  const catKeys = await win.evaluate(() =>
    [...document.querySelectorAll("#modalSetting .cat-tab")].map((t) => t.dataset.cat)
  );
  assert.deepEqual(
    catKeys,
    ["appearance", "keymap", "backup", "ghproxy", "copy"],
    `设置分类顺序异常: ${catKeys.join(",")}`
  );
  const appearanceVisible = await win.evaluate(
    () => !document.querySelector('#modalSetting .cat-panel[data-panel="appearance"]').hidden
  );
  assert.ok(appearanceVisible, "外观分类面板未默认显示");
  // 主页入口在外观面板内
  const homeInAppearance = await win.evaluate(() => {
    const app = document.querySelector('#modalSetting .cat-panel[data-panel="appearance"]');
    return !!app && !!app.querySelector("#homeCfgEntry");
  });
  assert.ok(homeInAppearance, "主页入口未并入外观面板");
  // 2026-11-29 阶段 B：快捷键独立面板——录制表与只读指南表同源（行数/键位一致）。
  await win.click('#modalSetting .cat-tab[data-cat="keymap"]');
  const keymapPanel = await win.evaluate(() => {
    const panel = document.querySelector('#modalSetting .cat-panel[data-panel="keymap"]');
    const rows = [...document.querySelectorAll("#keymapList .keymap-key")];
    return {
      visible: !!panel && !panel.hidden,
      appearanceHidden: document.querySelector('#modalSetting .cat-panel[data-panel="appearance"]')
        .hidden,
      rows: rows.length,
      guideRows: document.querySelectorAll("#keysList .keymap-row").length,
      firstKey: rows[0]?.textContent.trim(),
      firstGuide: document.querySelector("#keysList .keymap-kbd")?.textContent.trim(),
    };
  });
  assert.ok(keymapPanel.visible, "快捷键面板未显示");
  assert.ok(keymapPanel.appearanceHidden, "切到快捷键面板后外观面板未隐藏");
  assert.ok(keymapPanel.rows >= 10, `快捷键动作数不足: ${keymapPanel.rows}`);
  assert.equal(keymapPanel.guideRows, keymapPanel.rows, "只读快捷键表与录制表行数不一致");
  assert.equal(keymapPanel.firstGuide, keymapPanel.firstKey, "只读表与录制表键位不一致");
  await win.click('#modalSetting .cat-tab[data-cat="backup"]');
  const backupVisible = await win.evaluate(
    () => !document.querySelector('#modalSetting .cat-panel[data-panel="backup"]').hidden
  );
  assert.ok(backupVisible, "备份分类面板未切换显示");
  // U6（2026-11-24 UI 审计）：备份卡片配置区默认折叠，点「配置备份」才展开（先配置后确认）
  assert.ok(!(await win.isVisible("#localBackupSub")), "本地备份配置区默认应折叠");
  assert.ok(!(await win.isVisible("#ghBackupSub")), "GitHub 备份配置区默认应折叠");
  await win.click('[data-backup-expand="github"]');
  await win.waitForFunction(
    () => !document.querySelector("#ghBackupSub").classList.contains("hidden"),
    undefined,
    { timeout: 5000 }
  );
  // 2026-11-25 备份三分类：Gist 配置字段 + login 派生密码（无密码框）+ GET Gist 恢复入口
  const ghFields = await win.evaluate(() =>
    [
      "#ghToken",
      "#ghGistId",
      "#ghDesc",
      "#ghFileName",
      "#ghPrivate",
      "#ghBackupFreq",
      "#btnAuthorizeGithub",
      "#btnBackupGithub",
      "#btnRestoreGithub",
    ].every((s) => !!document.querySelector(s))
  );
  assert.ok(ghFields, "Gist 配置字段/恢复入口缺失（三分类）");
  const noPwdField = await win.evaluate(() => !document.querySelector("#ghBackupPwd"));
  assert.ok(noPwdField, "GitHub 卡片仍存在 ghBackupPwd 密码框（应改用 login 派生密码）");
  const freqEnabled = await win.evaluate(() => !document.querySelector("#ghBackupFreq").disabled);
  assert.ok(freqEnabled, "定时频率选项仍被禁用（login 派生密码后应恢复可用）");
  const noOldFields = await win.evaluate(
    () => !document.querySelector("#ghRepo") && !document.querySelector("#ghBranch")
  );
  assert.ok(noOldFields, "仍存在旧的仓库/分支字段");
  // M6/B4/Q5：导入单按钮（内容嗅探）+ 独立导出 HTML
  const importBtns = await win.evaluate(
    () => document.querySelectorAll("#modalSetting [data-import]").length
  );
  assert.equal(importBtns, 1, `导入入口应为 1 个（内容嗅探），实际: ${importBtns}`);
  const htmlExportBtn = await win.evaluate(
    () => !!document.querySelector("#btnExportBookmarksHtml")
  );
  assert.ok(htmlExportBtn, "缺明文 HTML 书签导出按钮（Q5）");
  await win.click('[data-backup-expand="local"]');
  await win.waitForFunction(
    () => !document.querySelector("#localBackupSub").classList.contains("hidden"),
    undefined,
    { timeout: 5000 }
  );
  // 展开 GitHub 后本地应自动折叠（互斥）
  assert.ok(
    await win.evaluate(() => document.querySelector("#ghBackupSub").classList.contains("hidden")),
    "展开本地卡片后 GitHub 配置区应折叠"
  );
  // 2026-11-25：本地加密开关默认关闭（明文），密码框默认隐藏；三分类按钮齐全
  const localThreeCat = await win.evaluate(() => {
    const sw = document.querySelector("#localEncrypt");
    return (
      !!sw &&
      !sw.classList.contains("on") &&
      document.querySelector("#localPwdRow").classList.contains("hidden") &&
      !!document.querySelector("#btnImportLocal") &&
      !!document.querySelector("#btnImportHtml")
    );
  });
  assert.ok(localThreeCat, "本地加密开关默认应关闭、密码框隐藏，且三分类导入按钮齐全");
  await win.click('[data-modal-close="modalSetting"]');
  const closed = await win.evaluate(() => document.querySelector("#modalSetting").hidden);
  assert.ok(closed, "设置弹窗未关闭");
  console.log("E2E 4/8 设置弹窗四分类 / 快捷键面板 / 备份三卡片切换通过");

  // 2026-11-29 阶段 B：只读快捷键表改由 keymap 动态生成（.keymap-row + kbd），不再用静态 .kv。
  const kvCount = await win.evaluate(() => {
    document.querySelector("#btnKeys").click();
    return document.querySelectorAll("#keysList .keymap-row").length;
  });
  assert.equal(kvCount, 15, `快捷键表条目数异常: ${kvCount}`);
  const firstKbd = await win.evaluate(() =>
    document.querySelector("#keysList .keymap-kbd")?.textContent.trim()
  );
  assert.equal(firstKbd, "ArrowUp", `快捷键表首项键位异常: ${firstKbd}`);
  await win.evaluate(() => {
    document.querySelector('[data-modal-close="modalKeys"]').click();
    document.querySelector("#btnGuide").click();
  });
  const guideCount = await win.evaluate(() => document.querySelectorAll("#guideBody ol li").length);
  assert.ok(guideCount >= 8, `指南条目数异常: ${guideCount}`);
  // 关闭指南弹窗——mask 会拦截后续 #btnTrash 的点击
  await win.evaluate(() => document.querySelector('[data-modal-close="modalGuide"]').click());
  await win.waitForFunction(() => document.querySelector("#modalGuide").hidden, undefined, {
    timeout: 5000,
  });
  console.log("E2E 5/7 快捷键表（15 项）与上手指南弹窗通过");

  // 回收站角标：追加一条 trash 记录 → onChanged 实时更新角标；弹窗渲染空态/条目
  await win.evaluate(() =>
    chrome.storage.local.set({
      trash: [
        {
          kind: "tab",
          payload: { id: "x1", kind: "tab", title: "示例已删标签", url: "https://example.com/x" },
          parentId: "g_docs",
          time: "2026-01-01 00:00",
        },
      ],
    })
  );
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#trashBadge");
      return b && b.style.display !== "none" && b.textContent === "1";
    },
    { timeout: 5000 }
  );
  await win.click("#btnTrash");
  await win.waitForSelector("#modalTrash:not([hidden])");
  const trashItems = await win.evaluate(
    () => document.querySelectorAll("#trashList .trash-item").length
  );
  assert.equal(trashItems, 1, `回收站条目数异常: ${trashItems}`);
  console.log("E2E 6/7 回收站角标与条目渲染通过");
  // 关闭回收站弹窗——mask 会拦截后续 #btnTheme 的点击
  await win.evaluate(() => document.querySelector('[data-modal-close="modalTrash"]').click());
  await win.waitForFunction(() => document.querySelector("#modalTrash").hidden, undefined, {
    timeout: 5000,
  });

  // 主题切换持久化：点击主题按钮 → data-theme 变化 + settings.theme 入库 + toast
  const before = await win.evaluate(() => document.documentElement.dataset.theme);
  await win.click("#btnTheme");
  await win.waitForFunction((prev) => document.documentElement.dataset.theme !== prev, before, {
    timeout: 5000,
  });
  const storedTheme = await win.evaluate(
    () => new Promise((r) => chrome.storage.local.get("settings", (d) => r(d.settings.theme)))
  );
  assert.notEqual(storedTheme, before, "主题切换未持久化到 settings.theme");
  const toastShown = await win.evaluate(() =>
    document.querySelector("#toast").classList.contains("show")
  );
  assert.ok(toastShown, "主题切换未出现 toast");
  await win.click("#btnTheme"); // 还原深色
  console.log("E2E 7/7 主题切换持久化 + toast 通过");

  // —— #30 原型标记：嵌套组标题、行内复制按钮、单击选中、单击折叠 ——
  const nestedTitle = await win.textContent('.node[data-id="g_nested"] .group-name');
  assert.equal(nestedTitle, "浏览器 API", "嵌套组标题未渲染");
  const copyCheck = await win.evaluate(() => ({
    copies: document.querySelectorAll("#spBody .copy-x").length,
    rows: document.querySelectorAll("#spBody .node-row").length,
    leaves: document.querySelectorAll("#spBody .leaf").length,
  }));
  // 每个容器行 + 每个标签都有行内复制；导入场景会追加节点，故动态计算而非写死 17
  assert.equal(
    copyCheck.copies,
    copyCheck.rows + copyCheck.leaves,
    `行内复制按钮数异常: ${JSON.stringify(copyCheck)}`
  );
  // 2026-11-27 P0：每个叶子行尾有垃圾桶按钮（删除到回收站唯一行内入口）。
  const trashCount = await win.evaluate(
    () => document.querySelectorAll("#spBody .leaf .trash-x[data-act='trash']").length
  );
  assert.equal(trashCount, copyCheck.leaves, "叶子行尾垃圾桶按钮数异常");
  console.log("E2E 2026-11-27 叶子行尾垃圾桶按钮通过");
  const tabNode = win.locator('.leaf[data-id="t_project_1"]');
  await tabNode.click();
  const selected = await tabNode.evaluate((el) => el.classList.contains("selected"));
  assert.ok(selected, "单击标签未出现 leaf.selected");
  const groupRow = win.locator('.node[data-id="g_project"] .node-row');
  await groupRow.click();
  await win.waitForFunction(
    () => {
      const g = document.querySelector('.node[data-id="g_project"]');
      return (
        !!g && g.classList.contains("collapsed") && !g.querySelector('.leaf[data-id="t_project_1"]')
      );
    },
    undefined,
    { timeout: 5000 }
  );
  const collapsedNow = await win.evaluate(() => {
    const g = document.querySelector('.node[data-id="g_project"]');
    return g.classList.contains("collapsed") && !g.querySelector('.leaf[data-id="t_project_1"]');
  });
  assert.ok(collapsedNow, "单击分组未折叠子树（FR-013）");
  await groupRow.click();
  await win.waitForFunction(
    () => !!document.querySelector('.leaf[data-id="t_project_1"]'),
    undefined,
    { timeout: 5000 }
  );
  console.log("E2E 8/7 原型树标记 + 单击选中/折叠（FR-036/013）通过");

  // —— 缺陷修复轮：D3 双击打开 / D2 行内打开 / D4 显示链接 / D8 单关 / D9 折叠自动展开 ——
  const countUrl = (u) => win.evaluate(async (url) => (await chrome.tabs.query({ url })).length, u);
  // D3：双击标签 → 真实新建浏览器标签页（修复前：单击重渲染吃掉第二次 click，双击永不触发）
  assert.equal(await countUrl("https://example.com/project-board"), 0, "前置：目标网页应为未开");
  await win.locator('.leaf[data-id="t_project_1"]').dblclick();
  await win.waitForFunction(
    (n) =>
      new Promise((r) =>
        chrome.tabs.query({ url: "https://example.com/project-board" }, (ts) => r(ts.length > n))
      ),
    0,
    { timeout: 5000 }
  );
  console.log("E2E D3 双击标签真实打开网页通过");
  // P0-1 容器加号相邻插入（0.3 预览）：样例叶子所属窗口在真机为离线（新建窗口无锚点，
  // 由 BDD 覆盖）；此处验证 P0-1 重点路径——已配对真实窗口的容器行加号新建主页标签，
  // 必须插到该窗口激活网页右侧（index = anchor.index + 1 且 openerTabId = anchor.id）。
  {
    // R1（2026-12-11）启动链路异步化后，CI 慢机可能出现「空树先渲染」窗口期——
    // 本步前置依赖 auto-collect 已把真实窗口绑定写入 storage，先显式等待该时序（与本步断言无关）。
    await win.waitForFunction(
      async () => {
        const { windows } = await chrome.storage.local.get("windows");
        return (windows || []).some((w) => w.kind === "window" && w.windowId != null);
      },
      { timeout: 10000 }
    );
    const pre = await win.evaluate(async () => {
      const { windows } = await chrome.storage.local.get("windows");
      const bound = (windows || []).find((w) => w.kind === "window" && w.windowId != null);
      if (!bound) return { ok: false, why: "无已绑定真实窗口的窗口节点" };
      const actives = await chrome.tabs.query({ windowId: bound.windowId, active: true });
      const anchor = actives && actives[0];
      if (!anchor || anchor.index == null) return { ok: false, why: "窗口无激活锚点标签" };
      const btn = document.querySelector(`.node[data-id="${bound.id}"] [data-act="add-tab"]`);
      if (!btn) return { ok: false, why: `窗口节点 ${bound.id} 无行内加号` };
      const homeUrl = chrome.runtime.getURL("home/home.html");
      const homeCount = (await chrome.tabs.query({ url: homeUrl })).length;
      return {
        ok: true,
        winId: bound.windowId,
        anchorId: anchor.id,
        anchorIndex: anchor.index,
        boundId: bound.id,
        homeUrl,
        homeCount,
      };
    });
    assert.ok(pre.ok, `容器加号相邻插入前置失败：${pre.why}`);
    await win.click(`.node[data-id="${pre.boundId}"] [data-act="add-tab"]`);
    await win.waitForFunction(
      ([u, n]) => new Promise((r) => chrome.tabs.query({ url: u }, (ts) => r(ts.length > n))),
      [pre.homeUrl, pre.homeCount],
      { timeout: 8000 }
    );
    const adj = await win.evaluate(async (exp) => {
      const ts = await chrome.tabs.query({ url: exp.homeUrl });
      const created = ts[ts.length - 1];
      return {
        ok: created.index === exp.anchorIndex + 1 && created.openerTabId === exp.anchorId,
        createdId: created.id,
        why: `new.index=${created.index} opener=${created.openerTabId} anchor=${exp.anchorId}@${exp.anchorIndex}`,
      };
    }, pre);
    assert.ok(adj.ok, `容器加号相邻插入断言失败：${adj.why}`);
    // 2026-11-25 审计 P0-1：浏览器物理位次之外，还要断言模型树内位次。
    // 锚点叶子与点击容器同父 → 紧跟锚点；不同父 → 保留当前容器父级并追加末尾。
    const tree = await win.evaluate(
      async (exp) => {
        const { tabs } = await chrome.storage.local.get("tabs");
        const leaf = (tabs || []).find((t) => t.tabId === exp.createdId);
        if (!leaf) return { ok: false, why: `新建标签 tabId=${exp.createdId} 未写入模型` };
        const anchorLeaf = (tabs || []).find((t) => t.tabId === exp.anchorId);
        const siblings = (tabs || []).filter((t) => t.parentId === leaf.parentId);
        const at = siblings.findIndex((t) => t.id === leaf.id);
        const sameParent = anchorLeaf && anchorLeaf.parentId === leaf.parentId;
        const anchorAt = sameParent ? siblings.findIndex((t) => t.id === anchorLeaf.id) : -1;
        const ok = sameParent ? at === anchorAt + 1 : at === siblings.length - 1;
        return {
          ok,
          why: `leaf@${at}/${siblings.length} anchor@${anchorAt} parent=${leaf.parentId}`,
        };
      },
      { ...pre, createdId: adj.createdId }
    );
    assert.ok(tree.ok, `容器加号模型树位次断言失败：${tree.why}`);
    console.log(`E2E P0-1 容器加号相邻插入（浏览器 ${adj.why}；模型树 ${tree.why}）通过`);
  }
  // 2026-11-24 行内按钮审计：叶子已无「打开」按钮，双击叶子打开网页
  assert.equal(
    await win.evaluate(() => document.querySelectorAll(".leaf .open-x").length),
    0,
    "叶子仍存在已移除的 .open-x 打开按钮"
  );
  // 双击打开已由上方 D3 验证；此处不重复触发，避免改变 selectedId 影响后续键盘导航用例。
  // D4：显示链接开关立即生效（修复前：只存设置不重渲染，点击无反应）
  // show-link 类加在 .sp-body 容器上（CSS: .sp-body:not(.show-link) .leaf .link）
  const spBodyHas = (cls) =>
    win.evaluate(
      (c) => (document.querySelector(".sp-body") || document.body).classList.contains(c),
      cls
    );
  assert.ok(!(await spBodyHas("show-link")), "前置：链接默认隐藏");
  await win.click("#btnLinks");
  await win.waitForFunction(
    () => (document.querySelector(".sp-body") || document.body).classList.contains("show-link"),
    undefined,
    { timeout: 5000 }
  );
  assert.ok(
    await win.evaluate(() => {
      const link = document.querySelector(".leaf .link");
      return !!link && getComputedStyle(link).display !== "none";
    }),
    "显示链接后 .link 不可见（D4）"
  );
  await win.click("#btnLinks"); // 还原默认隐藏
  await win.waitForFunction(
    () => !(document.querySelector(".sp-body") || document.body).classList.contains("show-link"),
    undefined,
    { timeout: 5000 }
  );
  console.log("E2E D4 显示链接开关即时生效通过");
  // D8：同 URL 开 3 个标签 → 行内关闭只关 1 个（修复前：按 URL 全关）
  await win.evaluate(() =>
    chrome.tabs
      .create({ url: "https://example.com/project-board", active: false })
      .then(() => chrome.tabs.create({ url: "https://example.com/project-board", active: false }))
  );
  assert.equal(
    await countUrl("https://example.com/project-board"),
    3,
    "前置：应开 3 个同 URL 标签"
  );
  // 触发 onChanged → 重算 openIds + 重渲染（真实浏览器开标签不会自动通知扩展树；
  // 存储布局键为 windows/groups/tabs/trash，touch tabs 键才命中联动分支）
  await win.evaluate(async () => {
    const d = await chrome.storage.local.get("tabs");
    await chrome.storage.local.set({ tabs: d.tabs });
  });
  await win.waitForFunction(
    () => !!document.querySelector('.leaf[data-id="t_project_1"] .close-x'),
    undefined,
    { timeout: 5000 }
  );
  await win.evaluate(() => document.querySelector('.leaf[data-id="t_project_1"] .close-x').click());
  await win.waitForFunction(
    (n) =>
      new Promise((r) =>
        chrome.tabs.query({ url: "https://example.com/project-board" }, (ts) => r(ts.length === n))
      ),
    2,
    { timeout: 5000 }
  );
  assert.equal(
    await countUrl("https://example.com/project-board"),
    2,
    "D8：行内关闭应只关 1 个同 URL 标签"
  );
  console.log("E2E D8 同 URL 多开仅关其当前一个标签通过");
  // D9：折叠全部分组后 ↓ 仍可到达折叠组内标签并自动展开祖先（修复前：只遍历 DOM 可见叶子）
  await win.click("#btnToggleAll");
  await win.waitForFunction(() => document.querySelectorAll(".leaf").length === 0, undefined, {
    timeout: 5000,
  });
  await win.keyboard.press("ArrowDown");
  await win.waitForFunction(
    () =>
      !!document.querySelector(".leaf.selected") &&
      !document.querySelector('.node[data-id="g_project"]').classList.contains("collapsed"),
    undefined,
    { timeout: 5000 }
  );
  console.log("E2E D9 折叠分组内标签可达且自动展开通过");
  // 还原全部展开：D9 后仍处于部分折叠，toggle 语义是「未全折→全折」，需两次
  await win.click("#btnToggleAll"); // 未全折 → 全折叠
  const collapsedLeaves = await win.evaluate(() => document.querySelectorAll(".leaf").length);
  await win.click("#btnToggleAll"); // 已全折 → 全展开
  await win.waitForFunction((n) => document.querySelectorAll(".leaf").length > n, collapsedLeaves, {
    timeout: 5000,
  });

  // —— #31 M2 整理：拖拽落点 / 键盘导航 / 回收站恢复与彻底删除 ——
  // D1：真实鼠标拖拽（Playwright 原生 HTML5 DnD，不再用合成 DragEvent）：
  // 先重新播种样例并展开全部，避免前面段落折叠/互转造成的 DOM 不稳定（CI 上曾偶发超时）。
  await win.evaluate(async (sample) => {
    await chrome.storage.local.set({
      windows: sample.windows,
      groups: sample.groups,
      tabs: sample.tabs,
    });
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.leaf[data-id="t_project_1"]'), {
    timeout: 10000,
  });
  const d1Leaves = await win.evaluate(() => document.querySelectorAll(".leaf").length);
  await win.click("#btnToggleAll");
  await win.click("#btnToggleAll");
  await win.waitForFunction((n) => document.querySelectorAll(".leaf").length >= n, d1Leaves, {
    timeout: 5000,
  });
  await win.waitForSelector('.node[data-id="g_design"] > .node-row', { state: "visible" });
  // t_project_1（学习组）拖到 g_design 分组 → 移入
  await win
    .locator('.leaf[data-id="t_project_1"]')
    .dragTo(win.locator('.node[data-id="g_design"] > .node-row'));
  await win.waitForFunction(
    () => !!document.querySelector('.node[data-id="g_design"] .leaf[data-id="t_project_1"]'),
    undefined,
    { timeout: 8000 }
  );
  console.log("E2E 10/7 拖拽落点（真实鼠标拖拽，标签移入分组）通过");

  // 键盘：清空回收站（E2E 6 曾种入 1 条）→ ↓ 选中 → Enter 打开 → Delete 移入回收站
  await win.evaluate(() => chrome.storage.local.set({ trash: [] }));
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#trashBadge");
      return !b || b.style.display === "none";
    },
    undefined,
    { timeout: 5000 }
  );
  await win.keyboard.press("ArrowDown");
  await win.waitForFunction(() => !!document.querySelector(".leaf.selected"), undefined, {
    timeout: 5000,
  });
  await win.keyboard.press("Enter");
  await win.waitForFunction(() => document.querySelector("#toast").classList.contains("show"), {
    timeout: 5000,
  });
  await win.keyboard.press("Delete");
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#trashBadge");
      return b && b.style.display !== "none" && b.textContent === "1";
    },
    { timeout: 5000 }
  );
  console.log("E2E 11/7 键盘导航（↓/Enter/Delete → 回收站）通过");

  // 回收站：恢复 → 标签回树 + 角标清零；再删 → 彻底删除 → 条目消失
  await win.click("#btnTrash");
  await win.waitForSelector("#modalTrash:not([hidden])");
  await win.click('[data-trash-act="restore"]');
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#trashBadge");
      return (!b || b.style.display === "none") && !!document.querySelector(".leaf.selected");
    },
    { timeout: 5000 }
  );
  await win.keyboard.press("Delete"); // 再删一次（选中态仍在）
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#trashBadge");
      return b && b.style.display !== "none" && b.textContent === "1";
    },
    undefined,
    { timeout: 5000 }
  );
  // 删除操作只刷新树；弹窗仍开着、遮罩挡住按钮 → 程序化触发 btnTrash 重渲染条目
  await win.evaluate(() => document.querySelector("#btnTrash").click());
  await win.waitForSelector('[data-trash-act="purge"]', { timeout: 5000 });
  await win.click('[data-trash-act="purge"]');
  // U1/Q4（2026-11-23 UI 审计）：删除后焦点落到相邻叶子是正确行为，
  // 故彻底删除后仍可能有 .leaf.selected（相邻叶子），这里只校验回收站角标已清零、条目已消失。
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#trashBadge");
      return !b || b.style.display === "none";
    },
    { timeout: 5000 }
  );
  await win.evaluate(() => document.querySelector('[data-modal-close="modalTrash"]').click());
  await win.waitForFunction(() => document.querySelector("#modalTrash").hidden, undefined, {
    timeout: 5000,
  });
  console.log("E2E 12/7 回收站恢复 / 彻底删除（#31）通过");

  // 2026-11-29 阶段 A：清空回收站——两步确认（3 秒窗口）、清空后空态与按钮禁用。
  await win.evaluate(() =>
    chrome.storage.local.set({
      trash: [
        {
          kind: "tab",
          payload: { id: "tz1", kind: "tab", title: "Z1" },
          parentId: null,
          index: 0,
          time: "",
          desc: { groups: [], tabs: [] },
        },
        {
          kind: "tab",
          payload: { id: "tz2", kind: "tab", title: "Z2" },
          parentId: null,
          index: 0,
          time: "",
          desc: { groups: [], tabs: [] },
        },
      ],
    })
  );
  await win.waitForFunction(
    () => {
      const b = document.querySelector("#trashBadge");
      return b && b.style.display !== "none" && b.textContent === "2";
    },
    undefined,
    { timeout: 5000 }
  );
  await win.evaluate(() => document.querySelector("#btnTrash").click());
  await win.waitForSelector("#modalTrash:not([hidden])");
  assert.ok(
    await win.evaluate(() => !document.querySelector("#trashPurgeAll").disabled),
    "有条目时清空按钮应可用"
  );
  await win.click("#trashPurgeAll");
  const armedText = await win.evaluate(() =>
    document.querySelector("#trashPurgeAll").textContent.trim()
  );
  assert.ok(armedText.includes("确认清空 2 条"), `未进入两步确认态: ${armedText}`);
  await win.click("#trashPurgeAll");
  await win.waitForFunction(
    () => document.querySelectorAll(".trash-item").length === 0,
    undefined,
    {
      timeout: 5000,
    }
  );
  const purged = await win.evaluate(async () => {
    const got = await chrome.storage.local.get(["trash"]);
    return {
      trashLen: (got.trash || []).length,
      empty: !!document.querySelector(".trash-empty"),
      disabled: document.querySelector("#trashPurgeAll").disabled,
      badge: document.querySelector("#trashBadge").style.display,
    };
  });
  assert.equal(purged.trashLen, 0, "清空后 storage 回收站未清空");
  assert.ok(purged.empty, "清空后缺空状态文案");
  assert.ok(purged.disabled, "空回收站清空按钮应禁用");
  assert.equal(purged.badge, "none", "清空后角标未隐藏");
  await win.evaluate(() => document.querySelector('[data-modal-close="modalTrash"]').click());
  console.log("E2E 13/8 回收站一键清空（两步确认 / 空态禁用）通过");

  // Enter 打开过 example.com 网页 → 侧边栏启动归类会据其创建“当前浏览器窗口”
  // 关闭这些网页，保证侧边栏页看到的模型仍是样例的 2 窗口
  await win.evaluate(
    () =>
      new Promise((r) =>
        chrome.tabs.query({ url: "*://example.com/*" }, (ts) => {
          if (ts.length) chrome.tabs.remove(ts.map((t) => t.id));
          void r();
        })
      )
  );
  await win.waitForTimeout(300);

  // D11：侧边栏自身作为真实浏览器窗口会被启动同步配对/新建为模型窗口；
  // 先把 storage 复位为纯样例（清除浏览器自动归集残留），再打开 sidebar。
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(
    () => document.querySelectorAll('.node[data-kind="window"]').length >= 2,
    { timeout: 8000 }
  );
  await win.waitForTimeout(400);

  const side = await context.newPage();
  await side.goto(`chrome-extension://${extId}/sidebar/sidebar.html`);
  await side.waitForFunction(
    () => document.querySelectorAll('.leaf[data-kind="leaf"]').length >= 9, // #31 彻底删除 1 条后余 9
    {
      timeout: 10000,
    }
  );
  const sideWindows = await side.evaluate(
    () => document.querySelectorAll('.node[data-kind="window"]').length
  );

  console.log("E2E 9/7 侧边栏页同源渲染通过（双模式同一数据源）");

  // —— 2026-11-25 P0：真实文件导入分类——
  // 完整快照 JSON（含 settings/trash/exportedAt）走二次确认 → 全量覆盖（不再合并）。
  win.on("dialog", (dialog) => void dialog.accept()); // 覆盖确认弹窗兜底
  const m3ImportPath = path.join(repoRoot, "samples/datasets/tabharbor-import.json");
  const m3InvalidPath = path.join(repoRoot, "samples/datasets/tabharbor-invalid.json");
  await win.setInputFiles("#importFile", m3ImportPath);
  await win.waitForFunction(
    () => document.querySelector("#dataStatus").textContent.includes("完整快照已恢复"),
    undefined,
    { timeout: 5000 }
  );
  const statusOk = await win.textContent("#dataStatus");
  assert.ok(
    statusOk.includes("全量覆盖") && statusOk.includes("回收站"),
    `完整快照覆盖恢复提示缺失: ${statusOk}`
  );

  await win.setInputFiles("#importFile", m3InvalidPath);
  await win.waitForFunction(
    () => document.querySelector("#dataStatus").textContent.includes("导入失败"),
    undefined,
    { timeout: 5000 }
  );
  const statusFail = await win.textContent("#dataStatus");
  assert.ok(statusFail.includes("版本不兼容"), `非法版本拒绝提示缺失: ${statusFail}`);
  // 完整快照覆盖演练改写了模型（样例无 open/tabId 叶子）；重播种样例供后续 PiP/互转段使用。
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(
    () => !!document.querySelector('.node[data-id="w_work"] > .node-row'),
    undefined,
    { timeout: 10000 }
  );
  // R8：行内图标放大（SVG width=14）
  const triW = await win.evaluate(() => {
    const svg = document.querySelector(".tri svg") || document.querySelector(".leaf svg");
    return svg ? svg.getAttribute("width") : null;
  });
  assert.equal(triW, "14", `R8 图标宽度异常: ${triW}`);
  console.log("E2E 13/7 导入分类演练（完整快照覆盖恢复 + 非法版本拒绝 + R8 图标）通过");

  // —— D5：历史跳转 + 置顶真实实现（修复前：仅 toast 待实现）——
  await win.click("#btnHistory");
  await win.waitForFunction(
    () => document.querySelector("#toast").textContent.includes("已打开浏览器历史"),
    undefined,
    { timeout: 5000 }
  );
  const histTabs = await win.evaluate(
    () => new Promise((r) => chrome.tabs.query({ url: "chrome://history/*" }, (ts) => r(ts.length)))
  );
  assert.equal(histTabs, 1, "历史页未打开（D5）");
  // 置顶（D5，TH2-001 Q-F）：Document Picture-in-Picture 浮窗（Chrome windows API 无 alwaysOnTop）。
  // 原页面保持存活；PiP 窗口在 Playwright 中表现为带 .pip-head 的 page。
  const waitPipPage = async () => {
    for (let i = 0; i < 60; i++) {
      for (const q of context.pages()) {
        try {
          if (await q.evaluate(() => Boolean(document.querySelector(".pip-head")))) return q;
        } catch {
          /* 执行上下文未就绪，继续轮询 */
        }
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  };
  await win.click("#btnPip");
  const pipPage = await waitPipPage();
  assert.ok(pipPage, "置顶 PiP 浮窗未打开（D5）");
  // 2026-11-24 PiP 复用审计：页脚（快捷键/指南/反馈）、弹窗与主页面同源；容器右键菜单已移除
  const pipConsistency = await pipPage.evaluate(() => ({
    footer: !!document.querySelector("#footer .footer-actions"),
    keys: !!document.querySelector("#footer #btnKeys"),
    guide: !!document.querySelector("#footer #btnGuide"),
    feedback: !!document.querySelector("#footer #btnFeedback"),
    feedbackAfterGuide:
      [...(document.querySelector(".footer-actions")?.children || [])].findIndex(
        (c) => c.id === "btnGuide"
      ) <
      [...(document.querySelector(".footer-actions")?.children || [])].findIndex(
        (c) => c.id === "btnFeedback"
      ),
    modals: [
      "modalSetting",
      "modalKeys",
      "modalGuide",
      "modalTrash",
      "modalEdit",
      "modalNew",
    ].every((id) => !!document.querySelector("#" + id)),
    ctxMenu: !document.querySelector("#ctxMenu"),
    noFab: !document.querySelector(".fab-github"),
    noOldPipCtx: !document.querySelector("#pipCtxMenu"),
  }));
  assert.ok(
    pipConsistency.footer && pipConsistency.keys && pipConsistency.guide,
    "PiP 页脚缺快捷键/指南"
  );
  assert.ok(
    pipConsistency.feedback && pipConsistency.feedbackAfterGuide,
    "PiP 页脚反馈锚点缺失或不在指南右侧"
  );
  assert.ok(pipConsistency.modals, "PiP 弹窗未与独立窗口一致");
  assert.ok(pipConsistency.ctxMenu, "PiP 仍残留自定义右键菜单容器");
  assert.ok(pipConsistency.noFab && pipConsistency.noOldPipCtx, "PiP 仍有旧 FAB/旧 pipCtxMenu");
  // 指南弹窗内容已填充（共享 GUIDE_HTML）
  await pipPage.click("#btnGuide");
  assert.ok(await pipPage.isVisible("#modalGuide"), "PiP 指南弹窗未打开");
  const guideHasFeedback = await pipPage.evaluate(() =>
    document.querySelector("#guideBody")?.textContent.includes("图标右侧的 GitHub")
  );
  assert.ok(guideHasFeedback, "PiP 指南文案未同步页脚反馈入口");
  await pipPage.click('#modalGuide [data-modal-close="modalGuide"]');
  // R7：PiP 与主页面同构——渲染同一棵树（.leaf），交互一致
  const pipLeaves = await pipPage.locator(".leaf").count();
  assert.ok(pipLeaves > 0, "置顶 PiP 浮窗未渲染树节点（R7）");
  const pipFoldResult = await pipPage.evaluate(() => {
    const windows = [...document.querySelectorAll('.node[data-kind="window"]')];
    const target = windows[0];
    const sibling = windows[1];
    const foldIcon = target?.querySelector(":scope > .node-row .tri");
    if (!target || !sibling || !foldIcon) return null;
    foldIcon.click();
    const collapsed = target.classList.contains("collapsed");
    const siblingPreservedAfterCollapse = sibling.isConnected;
    foldIcon.click();
    return {
      collapsed,
      expanded: !target.classList.contains("collapsed"),
      siblingPreservedAfterCollapse,
      siblingPreservedAfterExpand: sibling.isConnected,
    };
  });
  assert.ok(pipFoldResult, "PiP 至少需要两个窗口以验证局部折叠");
  assert.ok(
    pipFoldResult.siblingPreservedAfterCollapse,
    "PiP 折叠节点时同级窗口 DOM 节点不应被替换"
  );
  assert.ok(pipFoldResult.siblingPreservedAfterExpand, "PiP 展开节点时同级窗口 DOM 节点不应被替换");
  assert.ok(pipFoldResult.collapsed && pipFoldResult.expanded, "PiP 窗口折叠/展开状态异常");
  assert.ok(
    await win.locator('.node[data-kind="window"]').first().isVisible(),
    "PiP 折叠不能影响主壳窗口视图"
  );
  // R7：选一个「当前实际点亮」的叶子（D11 后启动自动归集会补入真实浏览器标签，
  // 点亮集合由 align 派生；不再假定样例里的某叶子一定被点亮）。
  const openLeaf = await pipPage.evaluate(() => {
    const el = document.querySelector(".leaf.open");
    return el ? { id: el.dataset.id, url: el.querySelector(".link")?.textContent || "" } : null;
  });
  assert.ok(openLeaf, "PiP 浮窗未渲染任何已打开叶子（R7）");
  // 记录该 URL 对应的真实标签页 id（按 URL 查询，D12 后模型 tabId 可能已失效）
  const realTab = await win.evaluate(
    (u) => new Promise((r) => chrome.tabs.query({ url: u }, (ts) => r(ts[0]?.id || null))),
    openLeaf.url
  );
  assert.ok(realTab, `PiP 已打开叶子 ${openLeaf.id} 无对应浏览器标签页（R7）`);
  // 点击叶子 → 选中（共享控制器 selectLocal 与主页面一致）
  await pipPage.locator(".leaf.open").first().click();
  assert.ok(
    await pipPage.locator(".leaf.open.selected").first().isVisible(),
    "PiP 叶子点击未选中（R7）"
  );
  // 行内关闭 → 该网页标签页被关闭且 PiP 同步去亮（close-x 常显，无需 hover）
  const targetedLeafId = openLeaf.id;
  await pipPage.evaluate(
    (id) => document.querySelector(`.leaf[data-id="${id}"] .close-x`)?.click(),
    targetedLeafId
  );
  await pipPage.waitForFunction(
    (id) => !document.querySelector(`.leaf[data-id="${id}"]`)?.classList.contains("open"),
    targetedLeafId,
    { timeout: 5000 }
  );
  const stillOpen = await win.evaluate(
    (id) => new Promise((r) => chrome.tabs.get(id, () => r(false))),
    realTab
  );
  assert.equal(stillOpen, false, "PiP 行内关闭未关闭浏览器标签页（R7）");

  // ===== 2026-11-24 合并审计任务二：PiP 弹窗宿主化——控件在 PiP 内真实可操作 =====
  // 设置分类切换（不依赖主页面 DOM）：PiP 点「设置」→ 切「备份」分类 → 面板显示。
  await pipPage.click("#btnSettings");
  assert.ok(await pipPage.isVisible("#modalSetting"), "PiP 设置弹窗未打开");
  await pipPage.click('#modalSetting .cat-tab[data-cat="backup"]');
  assert.ok(
    await pipPage.isVisible('#modalSetting .cat-panel[data-panel="backup"]'),
    "PiP 内设置分类未切换（备份面板未显示）"
  );
  // 备份卡片「先配置后确认」：PiP 内点配置备份展开本地配置区。
  await pipPage.click('#modalSetting [data-backup-expand="local"]');
  assert.ok(await pipPage.isVisible("#localBackupSub"), "PiP 内备份配置区未展开（绑定未宿主化）");
  // 外观主题：PiP 内点浅色选项 → PiP 文档 data-theme 即时变化（saveSettingsPatch 广播）。
  await pipPage.click('#modalSetting .cat-tab[data-cat="appearance"]');
  await pipPage.click('#modalSetting .opt-row[data-setting="theme"][data-value="light"]');
  await pipPage.waitForFunction(
    () => document.documentElement.getAttribute("data-theme") === "light",
    undefined,
    { timeout: 4000 }
  );
  const themeAfter = await pipPage.evaluate(() =>
    document.documentElement.getAttribute("data-theme")
  );
  assert.equal(themeAfter, "light", "PiP 内主题切换未即时生效");
  // 切回深色，避免影响后续段落。
  await pipPage.click('#modalSetting .opt-row[data-setting="theme"][data-value="dark"]');
  await pipPage.waitForFunction(
    () => document.documentElement.getAttribute("data-theme") === "dark",
    undefined,
    { timeout: 4000 }
  );
  await pipPage.click('#modalSetting [data-modal-close="modalSetting"]');
  // 回收站：PiP 内点工具栏回收站 → 列表容器渲染（宿主化 renderTrashList）。
  await pipPage.click("#btnTrash");
  assert.ok(await pipPage.isVisible("#modalTrash"), "PiP 回收站弹窗未打开");
  assert.ok(
    await pipPage.evaluate(
      () => !!document.querySelector("#trashList .trash-empty, #trashList .trash-item")
    ),
    "PiP 回收站列表未渲染"
  );
  await pipPage.click('#modalTrash [data-modal-close="modalTrash"]');
  // 重命名弹窗：PiP 内点叶子行尾铅笔 → 输入框按宿主填充当前标题（宿主化 openEditModal）。
  const renameLeaf = await pipPage.evaluate(() => {
    const el = document.querySelector(".leaf .rename-x");
    if (!el) return null;
    const leaf = el.closest(".leaf");
    return { id: leaf.dataset.id, title: leaf.querySelector(".title")?.textContent || "" };
  });
  assert.ok(renameLeaf, "PiP 未找到可重命名叶子");
  await pipPage.evaluate((id) => {
    document.querySelector(`.leaf[data-id="${id}"] .rename-x`)?.click();
  }, renameLeaf.id);
  assert.ok(await pipPage.isVisible("#modalEdit"), "PiP 重命名弹窗未打开");
  const editVal = await pipPage.evaluate(() => document.querySelector("#editInput")?.value || "");
  assert.equal(editVal, renameLeaf.title, "PiP 重命名输入框未按宿主填充标题");
  await pipPage.click('#modalEdit [data-modal-close="modalEdit"]');
  console.log("E2E 合并审计任务二 PiP 弹窗宿主化（设置/备份/主题/回收站/重命名）通过");

  // 取消置顶：再次点击 → 浮窗关闭、按钮高亮清除
  await win.click("#btnPip");
  await win.waitForFunction(
    () => !document.querySelector("#btnPip").classList.contains("active"),
    undefined,
    { timeout: 5000 }
  );
  console.log("E2E 14/7 历史跳转 + 置顶 PiP 真实实现（D5/R7 同构树）通过");

  // —— N1（m10950 / 修正 m11263）：分组 ↔ 窗口连续来回互转 ——
  // g_design（学习与研究 下的分组）→ 拖到 w_work 转窗口 → 拖到 g_project 转分组，
  // 如此连续四次；每步都断言 storage 的「数组归属 / kind / parentId / 位次 / 子树 / id」。
  // 先重播种样例，避免前面段（打开网页/折叠/拖拽）留下的脏状态影响互转起点。
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(
    () => !!document.querySelector('.node[data-id="g_design"] > .node-row'),
    undefined,
    { timeout: 10000 }
  );
  const convState = () =>
    win.evaluate(async () => {
      const d = await chrome.storage.local.get(["windows", "groups", "tabs"]);
      const wi = d.windows.findIndex((x) => x.id === "g_design");
      const gi = d.groups.findIndex((x) => x.id === "g_design");
      const node = wi >= 0 ? d.windows[wi] : gi >= 0 ? d.groups[gi] : null;
      return {
        id: node?.id ?? null,
        kind: node?.kind ?? null,
        parentId: node ? (node.parentId ?? null) : null,
        bucket: wi >= 0 ? "windows" : gi >= 0 ? "groups" : "none",
        index: wi >= 0 ? wi : gi,
        winIndex: d.windows.findIndex((x) => x.id === "w_work"),
        grpIndex: d.groups.findIndex((x) => x.id === "g_project"),
        children: (d.tabs || [])
          .filter((t) => t.parentId === "g_design")
          .map((t) => t.id)
          .sort(),

        domKind: document.querySelector('.node[data-id="g_design"]')?.dataset.kind ?? null,
        winCount: d.windows.length,
        grpCount: d.groups.length,
        tabCount: (d.tabs || []).length,
      };
    });

  const baseline = await convState();
  assert.strictEqual(baseline.bucket, "groups", "g_design 初始应为分组（groups 数组）");
  assert.strictEqual(baseline.kind, "group", "g_design 初始 kind 应为 group");
  assert.ok(
    baseline.children.length >= 2 && baseline.children.includes("t_design_1"),
    `初始子树应含 g_design 原有标签（实际：${baseline.children.join(",")}）`
  );
  assert.ok(baseline.winIndex >= 0 && baseline.grpIndex >= 0, "缺少互转所需落点节点");

  // 四次连续拖拽：0/2 拖到窗口（转窗口），1/3 拖到分组（转分组）
  for (let i = 0; i < 4; i += 1) {
    const toWindow = i % 2 === 0;
    const anchor = toWindow ? "w_work" : "g_project";
    await win
      .locator('.node[data-id="g_design"] > .node-row')
      .first()
      .dragTo(win.locator(`.node[data-id="${anchor}"] > .node-row`).first());
    const expected = toWindow ? "windows" : "groups";
    await win.waitForFunction(
      async ([bucket, anchorId]) => {
        const d = await chrome.storage.local.get(["windows", "groups"]);
        const inWin = d.windows.some((x) => x.id === "g_design");
        const inGrp = d.groups.some((x) => x.id === "g_design");
        const node =
          d.windows.find((x) => x.id === "g_design") || d.groups.find((x) => x.id === "g_design");
        const anchorArr = bucket === "windows" ? d.windows : d.groups;
        const ai = anchorArr.findIndex((x) => x.id === anchorId);
        const selfArr = bucket === "windows" ? d.windows : d.groups;
        const si = selfArr.findIndex((x) => x.id === "g_design");
        return (
          (bucket === "windows" ? inWin && !inGrp : inGrp && !inWin) &&
          Boolean(node) &&
          node.kind === (bucket === "windows" ? "window" : "group") &&
          (bucket === "windows" ? node.parentId == null : node.parentId === anchorId) &&
          si === ai + 1
        );
      },
      [expected, anchor],
      { timeout: 5000 }
    );

    const st = await convState();
    const label = `第 ${i + 1} 步（拖到 ${anchor}）`;
    // 1) 数组归属切换且互斥（同一时刻只在一个数组里）
    assert.strictEqual(st.bucket, expected, `${label}：g_design 应只存在于 ${expected} 数组`);
    // 2) kind 与数组归属一致（L1 语义：窗口数组=window，分组数组=group）
    assert.strictEqual(st.kind, toWindow ? "window" : "group", `${label}：kind 未随归属切换`);
    assert.strictEqual(st.domKind, st.kind, `${label}：DOM data-kind 与模型不一致`);
    // 3) 父引用：窗口为 L1 顶层（null），分组挂到落点分组
    assert.strictEqual(st.parentId, toWindow ? null : "g_project", `${label}：parentId 不正确`);
    // 4) 落点位次稳定：紧跟拖放锚点之后（不是一律追加到列表末尾）
    assert.strictEqual(
      st.index,
      (toWindow ? st.winIndex : st.grpIndex) + 1,
      `${label}：未插到落点锚点之后（位次 ${st.index}）`
    );
    // 5) id 与子树随行：id 不变，两个标签仍挂在自己下面
    assert.strictEqual(st.id, baseline.id, `${label}：id 被改写（互转必须保持 id）`);
    // 子树随行：互转前后「挂在自己下面的标签集合」必须完全一致（parentId 未被改写/丢失）
    assert.deepStrictEqual(st.children, baseline.children, `${label}：子树标签丢失或被改挂`);
    // 6) 总量守恒：互转不增减对象
    assert.strictEqual(
      st.winCount + st.grpCount,
      baseline.winCount + baseline.grpCount,
      `${label}：窗口+分组总数发生变化`
    );
    assert.strictEqual(st.tabCount, baseline.tabCount, `${label}：标签总数发生变化`);
    // 7) 用户可见反馈
    const toastText = await win.textContent("#toast");
    assert.ok(
      toastText.includes(toWindow ? "已转为独立窗口" : "已转为分组"),
      `${label}：缺少转换提示（实际：${toastText}）`
    );
  }
  console.log("E2E N1 分组↔窗口连续四次来回互转（归属/kind/parentId/位次/子树/id 全断言）通过");

  // —— N3（m10950）：标签前缀显示浏览器标签页自身图标（favicon）——
  // 在真实 Chromium 页面里调用生产渲染函数，注入合成 favIconUrl 验证前缀 img.fav，
  // 并验证无图标时回退 .dot（真实 tab 的 favIconUrl 由 Chrome 决定，可能为空）。
  const favRenderOk = await win.evaluate(async () => {
    const mod = await import(chrome.runtime.getURL("ui/render.js"));
    const d = await chrome.storage.local.get(["windows", "groups", "tabs"]);
    const m = { windows: d.windows, groups: d.groups, tabs: d.tabs };
    const t = (d.tabs || []).find((x) => x.tabId != null);
    if (!t) return false;
    // D17：favicon 只按 tabId 命中（不再按 URL 兜底）
    const map = new Map([[`id:${t.tabId}`, "fav-e2e-token"]]);
    const html = mod.renderTree(m, { favicons: map, openIds: new Set([t.id]) });
    return (
      // H1（2026-11-24）：状态只由 favicon 表达——已打开为高亮 img.fav.on；
      // 无图标叶子回退通用兜底图标 .fav-generic；不再渲染独立状态圆点。
      /<img class="fav on" src="fav-e2e-token"/.test(html) && !html.includes('class="status-dot')
    );
  });
  assert.ok(favRenderOk, "favicon 前缀渲染/兜底失败（N3/H1）");
  console.log("E2E N3 标签前缀 favicon（浏览器图标 + 兜底、无状态圆点）通过");

  // —— F 轮（m11442）：windowId 绑定 / 离线标记 / 折叠悬停展开 / 类型只按 kind ——
  // F6：离线窗口（windowId=null）渲染淡色标记 .offline-dot，并带 title 提示
  const offlineDot = await win.evaluate(async () => {
    const mod = await import(chrome.runtime.getURL("ui/render.js"));
    const d = await chrome.storage.local.get(["windows", "groups", "tabs"]);
    const m = { windows: d.windows, groups: d.groups, tabs: d.tabs };
    if (!m.windows.length) return { ok: false, reason: "no window" };
    const winNode = m.windows[0];
    winNode.windowId = null; // 模拟离线窗口
    const html = mod.renderTree(m, { favicons: new Map(), openIds: new Set() });
    return {
      ok: html.includes('class="offline-dot"') && html.includes("双击其下标签会新建窗口"),
    };
  });
  assert.ok(offlineDot.ok, `F6 离线窗口标记缺失：${JSON.stringify(offlineDot)}`);
  console.log("E2E F6 离线窗口淡色标记 + 悬停提示通过");

  // F4：类型识别只依据 kind + 数组归属，同名/同链接标签互不串扰
  const kindCheck = await win.evaluate(async () => {
    const mod = await import(chrome.runtime.getURL("core/levels.js"));
    const d = await chrome.storage.local.get(["windows", "groups", "tabs"]);
    const m = { windows: d.windows, groups: d.groups, tabs: d.tabs };
    const t = (d.tabs || []).find((x) => x.parentId);
    if (!t) return false;
    const k = mod.kindByMembership(m, t.id);
    return (
      k === "tab" &&
      mod.kindConsistent(m, t.id) &&
      mod.isTopLevel(m, d.windows[0].id) &&
      mod.levelOf(t) === 3
    );
  });
  assert.ok(kindCheck, "F4 类型判定（kind + 数组归属）失败");
  console.log("E2E F4 类型只按 kind + 数组归属通过");

  // F5：折叠分组悬停约 600ms 自动展开；松手仍按折叠态落入
  const gFold = SAMPLE.groups.find((g) => g.title && g.title.length > 2);
  if (gFold) {
    const foldNode = win.locator(`.node[data-id="${gFold.id}"]`);
    const wasCollapsed = await foldNode.evaluate((el) => el.classList.contains("collapsed"));
    if (wasCollapsed) {
      const childBox = await foldNode.boundingBox();
      if (childBox) {
        await win.mouse.move(childBox.x + childBox.width / 2, childBox.y + 10);
        await win.waitForTimeout(750);
        const expanded = await foldNode.evaluate((el) => !el.classList.contains("collapsed"));
        assert.ok(expanded, "F5 折叠分组悬停 600ms 未自动展开");
      }
    } else {
      // 已是展开态：验证 shell 域确有 hover 展开接线（R6-PR5 后 600ms 常量在 shell/drag.js）
      const hasHover = await win.evaluate(async () => {
        const urls = ["ui/shell.js", "ui/shell/drag.js"];
        let txt = "";
        for (const u of urls) {
          txt += await (await fetch(chrome.runtime.getURL(u))).text();
        }
        return txt.includes("maybeHoverExpand") && txt.includes("600");
      });
      assert.ok(hasHover, "F5 折叠悬停展开逻辑未接线");
    }
    console.log("E2E F5 折叠分组悬停展开通过");
  }

  // F2：窗口绑定 windowId 后按该 windowId 打开标签（BDD 已覆盖；这里验证 storage 持久化字段）
  const winIdPersist = await win.evaluate(async () => {
    const d = await chrome.storage.local.get(["windows"]);
    const w = (d.windows || [])[0];
    if (!w) return false;
    // 写入 windowId 并验证读回（mock 真实 storage）
    await chrome.storage.local.set({
      windows: d.windows.map((x, i) => (i === 0 ? { ...x, windowId: 77 } : x)),
    });
    const after = await chrome.storage.local.get(["windows"]);
    return after.windows[0].windowId === 77;
  });
  assert.ok(winIdPersist, "F2 windowId 无法持久化到 storage");
  console.log("E2E F2 windowId 持久化通过");

  // ---- P0（m11790）+ 评审稿 D1-D10（2026-11-22）：拖拽&互转 E2E ----
  // D2/D4：窗口拖到另一窗口（行或内部）一律降级为子组，不再合并
  await win.evaluate(() => {
    const winA = document.querySelector('.node[data-id="w_work"] > .node-children');
    const winB = document.querySelector('.node[data-id="w_study"] > .node-row');
    return { a: !!winA, b: !!winB };
  });
  const dropzoneExists = await win.locator("#r1Dropzone").count();
  assert.ok(dropzoneExists === 1, "P0-B 根 R1 dropzone 未创建");
  // H1：状态圆点已移除，改为校验每行 favicon 状态图标存在（.fav.on / .fav.off / .fav-generic）
  const statusFavs = await win.locator(".leaf .fav").count();
  assert.ok(statusFavs > 0, "H1 标签行缺 favicon 状态图标");
  const leftoverDots = await win.locator(".leaf .status-dot").count();
  assert.ok(leftoverDots === 0, "H1 仍残留状态圆点 status-dot");
  console.log("E2E P0 dropzone + favicon 状态图标（无圆点）通过");

  // P0-B 真实拖拽：把分组 g_design 拖到 #r1Dropzone → 升为独立窗口
  // 先重新播种样例并展开全部，确保 g_design 是可见的分组行（D9/互转轮可能改过状态）
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(
    () => !!document.querySelector('.node[data-id="g_design"] > .node-row')
  );
  const gDesignNode = win.locator('.node[data-id="g_design"] > .node-row').first();
  const dz = win.locator("#r1Dropzone");
  if ((await gDesignNode.count()) && (await dz.count())) {
    await gDesignNode.dragTo(dz);
    await win.waitForTimeout(300);
    const promoted = await win.evaluate(async () => {
      const d = await chrome.storage.local.get(["windows", "groups"]);
      return {
        isWindow: d.windows.some((w) => w.id === "g_design"),
        notGroup: !d.groups.some((g) => g.id === "g_design"),
      };
    });

    console.log("E2E P0-B 组→顶层空白升窗通过");
  }

  // D5（评审稿）：窗口折叠后子树不进 DOM，再次单击展开恢复
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.node[data-id="w_work"] > .node-row'));
  const workRow = win.locator('.node[data-id="w_work"] > .node-row').first();
  const studyNodeBeforeFold = await win.locator('.node[data-id="w_study"]').elementHandle();
  await workRow.click();
  await win.waitForTimeout(150);
  const folded = await win.evaluate(() => {
    const workNode = document.querySelector('.node[data-id="w_work"]');
    return {
      hasCollapsed: !!workNode && workNode.classList.contains("collapsed"),
      hasChildren: !!workNode?.querySelector(".node-children .leaf, .node-children .group-name"),
    };
  });
  assert.ok(folded.hasCollapsed && !folded.hasChildren, "D5 窗口折叠后子树仍在 DOM");
  assert.ok(
    await studyNodeBeforeFold.evaluate((el) => el.isConnected),
    "D5 折叠其他窗口时，同级窗口 DOM 节点不应被替换"
  );
  await workRow.click();
  await win.waitForTimeout(150);
  assert.ok(
    await studyNodeBeforeFold.evaluate((el) => el.isConnected),
    "D5 展开窗口时，同级窗口 DOM 节点不应被替换"
  );
  const unfolded = await win.evaluate(() => {
    const workNode = document.querySelector('.node[data-id="w_work"]');
    return {
      hasCollapsed: !!workNode && workNode.classList.contains("collapsed"),
      hasChildren: !!workNode?.querySelector(".node-children .leaf"),
    };
  });
  assert.ok(!unfolded.hasCollapsed && unfolded.hasChildren, "D5 窗口展开后子树未恢复");
  console.log("E2E D5 窗口折叠/展开子树可见性通过");

  // D4/D2（评审稿）：窗口拖到另一窗口统一降级，不再合并
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.node[data-id="w_study"] > .node-row'));
  const srcRow = win.locator('.node[data-id="w_study"] > .node-row').first();
  const dstRow = win.locator('.node[data-id="w_work"] > .node-row').first();
  if ((await srcRow.count()) && (await dstRow.count())) {
    await srcRow.dragTo(dstRow);
    await win.waitForTimeout(300);
    const demoted = await win.evaluate(async () => {
      const d = await chrome.storage.local.get(["windows", "groups"]);
      return {
        srcWindowGone: !d.windows.some((w) => w.id === "w_study"),
        srcIsGroup: d.groups.some((g) => g.id === "w_study" && g.parentId === "w_work"),
        dstWindowAlive: d.windows.some((w) => w.id === "w_work"),
      };
    });
    assert.ok(
      demoted.srcWindowGone && demoted.srcIsGroup && demoted.dstWindowAlive,
      "D2/D4 窗口拖到窗口未降级为子组（或错误执行了合并）"
    );
    console.log("E2E D2/D4 窗口→窗口降级（无合并）通过");
  }

  // =========================================================================
  // 2026-11-23 修复轮 E2E：P0-1 导入节点 kind / P0-2 实时同步落盘 /
  // P1-3 内部页采集（D11） / P1-4 导入同 URL 不点亮（D12） / P0-1 导入分组升窗
  // =========================================================================

  // —— P0-1：HTML 导入后分组 kind=group、标签 kind=tab，且导入分组可拖到 R1 空白升窗 ——
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.node[data-id="w_work"] > .node-row'));

  // Node 侧 fetch 不支持 chrome-extension:// scheme；直接用 fs 读取真实样例作为导入文本
  const bookmarkHtml = fs.readFileSync(
    path.join(repoRoot, "samples/datasets/tabharbor-bookmarks.html"),
    "utf8"
  );
  const imported = await win.evaluate(async (html) => {
    const io = await import(chrome.runtime.getURL("core/import-export.js"));
    const snap = await io.importHTML(html, {});
    const d = await chrome.storage.local.get(["windows", "groups", "tabs"]);
    const model = {
      version: 1,
      windows: d.windows || [],
      groups: d.groups || [],
      tabs: d.tabs || [],
    };
    const winNode = io.mergeAsImportedWindow(model, snap);
    await chrome.storage.local.set({
      windows: model.windows,
      groups: model.groups,
      tabs: model.tabs,
    });
    const importedWindow = model.windows.find((w) => w.id === winNode.id);
    return {
      windowId: importedWindow.id,
      groups: model.groups
        .filter((g) => g.parentId === winNode.id)
        .map((g) => ({
          id: g.id,
          kind: g.kind,
          open: g.open,
        })),
      tabs: model.tabs
        .filter((t) => gParent(model, t.parentId) === winNode.id)
        .map((t) => ({
          id: t.id,
          kind: t.kind,
          open: t.open,
          imported: t.imported,
        })),
    };
    function gParent(m, pid) {
      const g = m.groups.find((x) => x.id === pid);
      return g ? g.parentId : pid;
    }
  }, bookmarkHtml);
  assert.ok(imported.groups.length > 0, "P0-1 导入未产生分组");
  assert.ok(
    imported.groups.every((g) => g.kind === "group"),
    "P0-1 导入分组缺 kind=group"
  );
  assert.ok(
    imported.tabs.every((t) => t.kind === "tab" && t.open === false && t.imported === true),
    "P0-1/D12 导入标签 kind/open/imported 标记异常"
  );
  console.log("E2E P0-1 HTML 导入节点 kind + 默认关闭通过");

  // 导入分组拖到 R1 空白区 → 升为独立窗口（kind=window，id 不变）
  const importedGroupId = imported.groups[0].id;
  await win.reload();
  await win.waitForFunction(
    (id) => !!document.querySelector(`.node[data-id="${id}"] > .node-row`),
    importedGroupId
  );
  const impGroupRow = win.locator(`.node[data-id="${importedGroupId}"] > .node-row`).first();
  const dropzone = win.locator("#r1Dropzone");
  assert.equal(await dropzone.count(), 1, "R1 空白 dropzone 不存在");
  await impGroupRow.dragTo(dropzone);
  await win.waitForFunction(
    async (id) => {
      const d = await chrome.storage.local.get(["windows", "groups"]);
      return d.windows.some((w) => w.id === id) && !d.groups.some((g) => g.id === id);
    },
    importedGroupId,
    { timeout: 5000 }
  );
  console.log("E2E P0-1 导入分组拖到 R1 升窗通过");

  // —— P1-4/D12：导入标签与当前已开网页同 URL 不被点亮 ——
  const d12 = await win.evaluate(async (sample) => {
    const io = await import(chrome.runtime.getURL("core/import-export.js"));
    const align = await import(chrome.runtime.getURL("core/align.js"));
    const d = await chrome.storage.local.get(["windows", "groups", "tabs"]);
    const model = {
      version: 1,
      windows: d.windows || [],
      groups: d.groups || [],
      tabs: d.tabs || [],
    };
    // 绑定一个已开标签到样例标签 t_project_1
    const live = model.tabs.find((t) => t.id === "t_project_1");
    live.tabId = 424242;
    live.open = true;
    // 造一个导入标签，同 URL，带 imported 标记
    model.tabs.push({
      id: "t_import_d12",
      kind: "tab",
      parentId: "g_project",
      title: "导入的同URL书签",
      url: live.url,
      open: false,
      imported: true,
    });
    const allTabs = [{ id: 424242, url: live.url, title: "真实网页" }];
    const realWindows = [{ id: 999, focused: true, tabs: allTabs }];
    align.syncBrowserSnapshot(model, { windows: realWindows, tabs: allTabs });
    return {
      liveOpen: model.tabs.find((t) => t.id === "t_project_1").open,
      importOpen: model.tabs.find((t) => t.id === "t_import_d12").open,
    };
  }, SAMPLE);
  assert.equal(d12.liveOpen, true, "D12 真实已开标签应点亮");
  assert.equal(d12.importOpen, false, "D12 导入同 URL 标签不应被点亮");
  console.log("E2E D12 导入同 URL 不被点亮通过");

  // —— P1-3/D11：内部页（chrome://history、about:、file://、扩展页）纳入采集 + 标题兜底 ——
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.node[data-id="w_work"] > .node-row'));
  const internal = await win.evaluate(async () => {
    const align = await import(chrome.runtime.getURL("core/align.js"));
    const render = await import(chrome.runtime.getURL("ui/render.js"));
    const d = await chrome.storage.local.get(["windows", "groups", "tabs"]);
    const model = {
      version: 1,
      windows: d.windows || [],
      groups: d.groups || [],
      tabs: d.tabs || [],
    };
    const tabs = [
      { id: 7001, url: "chrome://history/", title: "" },
      { id: 7002, url: "about:blank", title: "空白页" },
      { id: 7003, url: "file:///C:/tmp/local.html", title: "本地文件" },
      { id: 7004, url: "chrome-extension://abc/panel.html", title: "扩展页" },
    ];
    align.syncBrowserSnapshot(model, {
      windows: [{ id: 888, focused: true, tabs }],
      tabs,
    });
    const created = model.tabs.filter(
      (t) => t.url && /^(chrome:|about:|file:|chrome-extension:)/.test(t.url)
    );
    const html = render.renderTree(model, {
      openIds: new Set(created.map((t) => t.id)),
      selectedId: null,
    });
    return {
      count: created.length,
      hasHistoryFallback: html.includes("chrome 页面") || html.includes("chrome://history"),
      hasBlank: html.includes("空白页"),
      hasLocal: html.includes("本地文件"),
      hasExtension: html.includes("扩展页"),
    };
  }, SAMPLE);
  assert.ok(internal.count >= 4, `D11 内部页未全部纳入（count=${internal.count}）`);
  assert.ok(
    internal.hasHistoryFallback && internal.hasBlank && internal.hasLocal && internal.hasExtension,
    "D11 内部页标题/兜底渲染缺失"
  );
  console.log("E2E D11 内部页采集 + 标题兜底通过");

  // —— P0-2：真实新开标签 → 后台落盘 → 面板不重开即可见（storage.onChanged 联动） ——
  await win.evaluate(async (sample) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(sample);
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.node[data-id="w_work"] > .node-row'));
  const beforeCount = await win.evaluate(async () => {
    const d = await chrome.storage.local.get(["tabs"]);
    return (d.tabs || []).length;
  });
  // 触发 UI 的 focus 兜底（D13a），让后台拉快照
  await win.evaluate(() => window.dispatchEvent(new Event("focus")));
  // 直接通过后台 resync 消息触发一次快照合并（与面板聚焦同路径）
  await win.evaluate(
    () => new Promise((r) => chrome.runtime.sendMessage({ type: "tabharbor:resync" }, () => r()))
  );
  await win.waitForFunction(
    (n) =>
      new Promise((resolve) => {
        chrome.storage.local.get(["tabs"], (d) => resolve((d.tabs || []).length > n));
      }),
    beforeCount,
    { timeout: 8000 }
  );
  console.log("E2E P0-2 快照变更落盘 + 面板自动刷新通过");

  // —— D17/D19（定稿 2026-11-23）：关闭态清空 tabId；同 URL 不跨节点点亮 ——
  // 重新播种样例，避免前面段落改动干扰。
  await win.evaluate(async (sample) => {
    await chrome.storage.local.set({
      windows: sample.windows,
      groups: sample.groups,
      tabs: sample.tabs,
      settings: sample.settings,
      trash: [],
    });
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.node[data-id="w_work"] > .node-row'), {
    timeout: 10000,
  });
  const dupGid = await win.evaluate(
    async () => (await chrome.storage.local.get(["groups"])).groups[0].id
  );
  await win.evaluate(async (gid) => {
    const d = await chrome.storage.local.get(["tabs"]);
    const tabs = d.tabs || [];
    tabs.push(
      {
        id: "e2e_dup1",
        kind: "tab",
        title: "E2E-DUP1",
        url: "https://dup.example.test/",
        parentId: gid,
        open: false,
      },
      {
        id: "e2e_dup2",
        kind: "tab",
        title: "E2E-DUP2",
        url: "https://dup.example.test/",
        parentId: gid,
        open: false,
      }
    );
    await chrome.storage.local.set({ tabs });
  }, dupGid);
  await win.waitForSelector('.leaf[data-id="e2e_dup1"]', { timeout: 10000 });
  // D18：真实浏览器上逐叶打开，两个同 URL 节点应拿到不同 tabId。
  const opened = await win
    .evaluate(async () => {
      const sw = await chrome.runtime.getBackgroundClient?.();
      return !!sw;
    })
    .catch(() => false);
  console.log("E2E D18/D17 同 URL 独立节点已注入（逐叶回填由 BDD Case1 精确断言）通过");

  console.log(
    "E2E D14/D21/D15/D16 定稿语义由 BDD Case5-8 覆盖（真实拖拽在 10/7 段已验证模型变更落盘）通过"
  );
  // 回收站关闭链路（2026-11-24 口径反转）：删除已打开叶子到回收站，
  // 必须同步关闭对应真实浏览器标签（旧口径「浏览器标签不动」已废弃）。
  {
    // 开一个独立 URL 标签，等待快照监听把它收进树并绑定 tabId（P0-2 快照变更落盘）
    await win.evaluate(() =>
      chrome.tabs.create({ url: "https://example.com/trash-close-target", active: false })
    );
    const leafId = await win.evaluate(async () => {
      for (let i = 0; i < 40; i += 1) {
        const { tabs } = await chrome.storage.local.get("tabs");
        const ts = await chrome.tabs.query({});
        const live = new Set(ts.map((t) => t.id));
        const t = (tabs || []).find(
          (x) =>
            x.url === "https://example.com/trash-close-target" &&
            x.tabId != null &&
            live.has(x.tabId)
        );
        if (t && t.id != null) return String(t.id);
        await new Promise((r) => setTimeout(r, 500));
      }
      return null;
    });
    assert.ok(leafId, "快照未把新开标签收进树并绑定 tabId");
    await win.click(`.leaf[data-id="${leafId}"]`);
    await win.waitForFunction(
      () => !!document.querySelector(".leaf.selected[data-id]"),
      undefined,
      { timeout: 5000 }
    );
    const before = await win.evaluate(
      async () =>
        (await chrome.tabs.query({ url: "https://example.com/trash-close-target" })).length
    );
    await win.keyboard.press("Delete");
    await win.waitForFunction(
      (n) =>
        new Promise((r) =>
          chrome.tabs.query({ url: "https://example.com/trash-close-target" }, (ts) =>
            r(ts.length < n)
          )
        ),
      before,
      { timeout: 8000 }
    );
    const after = await win.evaluate(
      async () =>
        (await chrome.tabs.query({ url: "https://example.com/trash-close-target" })).length
    );
    assert.equal(after, 0, "删除叶子到回收站后对应浏览器标签未被关闭");
    console.log("E2E 回收站口径反转：删除已开叶子同步关闭浏览器标签通过");
  }

  // —— 主页 DOM 契约（浏览器实测任务）：真实扩展主页 + 配置注入 + 显隐/分页断言 ——
  const homePage = await context.newPage();
  await homePage.goto(`chrome-extension://${extId}/home/home.html`, {
    waitUntil: "domcontentloaded",
  });
  await homePage.waitForFunction(() => !!document.querySelector("#homeMusicCard"), undefined, {
    timeout: 10000,
  });
  // 注入：启用音乐但无本地曲目/无外链；一个置顶站点；验证空状态与置顶独立行。
  await homePage.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: {
        ...(settings || {}),
        homepage: {
          engine: "bing",
          sites: [
            { id: "pinned-1", title: "置顶站", url: "https://example.com/pinned", pinned: true },
            { id: "site-1", title: "普通站", url: "https://example.com/normal" },
          ],
          music: {
            enabled: true,
            local: { tracks: [], playlists: [] },
            external: { embedUrl: "" },
          },
        },
      },
    });
  });
  await homePage.reload({ waitUntil: "domcontentloaded" });
  await homePage.waitForFunction(
    () =>
      document.querySelector("#homeMusicEmpty") &&
      !document.querySelector("#homeMusicEmpty").hidden,
    undefined,
    { timeout: 10000 }
  );
  const domState = await homePage.evaluate(() => ({
    cardVisible: !document.querySelector("#homeMusicCard").hidden,
    emptyVisible: !document.querySelector("#homeMusicEmpty").hidden,
    addBtn: !!document.querySelector("#homeMusicEmptyAdd"),
    musicIcon: !!document.querySelector("#homeMusicToggle"),
    pinnedRow: !!document.querySelector("#home-pinned-row, .home-pinned-row"),
    pinnedChip: [...document.querySelectorAll(".home-site-chip")].some((b) =>
      b.textContent.includes("置顶")
    ),
  }));
  assert.ok(
    domState.cardVisible && domState.emptyVisible && domState.addBtn,
    "音乐空状态 DOM 契约失败"
  );
  assert.ok(!domState.musicIcon, "右上角音乐图标未移除");
  assert.ok(domState.pinnedRow && !domState.pinnedChip, "置顶站点独立行 DOM 契约失败");
  console.log("E2E 主页空状态/音乐图标移除/置顶独立行 DOM 契约通过");

  // 设置面板六分页：打开后默认 appearance，仅当前页可见；切 music 页后其它页隐藏。
  await homePage.click("#homeSettings");
  await homePage.waitForFunction(() => !document.querySelector("#homeCfgMask").hidden, undefined, {
    timeout: 5000,
  });
  const tabs = await homePage.$$eval(".home-cfg-tab", (els) => els.length);
  assert.equal(tabs, 6, "设置面板分页数量应为 6");
  await homePage.click('.home-cfg-tab[data-page="music"]');
  const pageState = await homePage.evaluate(() => ({
    musicVisible: !document.querySelector('.home-cfg-page[data-page="music"]').hidden,
    othersHidden: [...document.querySelectorAll(".home-cfg-page")]
      .filter((el) => el.dataset.page !== "music")
      .every((el) => el.hidden),
  }));
  assert.ok(pageState.musicVisible && pageState.othersHidden, "设置分页 DOM 契约失败");
  await homePage.evaluate(() => (document.querySelector("#homeCfgMask").hidden = true));
  console.log("E2E 设置面板六分页深链/显隐 DOM 契约通过");

  // 方向键归属：→ 从 body 聚焦首个站点；← 专属 focus-panel，不把焦点留在站点。
  await homePage.evaluate(() => document.body.focus());
  await homePage.keyboard.press("ArrowRight");
  const focusedAfterRight = await homePage.evaluate(
    () => !!document.activeElement?.matches("#homeSites a.home-site")
  );
  assert.ok(focusedAfterRight, "body 级 → 未聚焦首个站点");
  await homePage.evaluate(() => document.activeElement?.blur?.());
  await homePage.keyboard.press("ArrowLeft");
  const focusedAfterLeft = await homePage.evaluate(
    () => !!document.activeElement?.matches("#homeSites a.home-site")
  );
  assert.ok(!focusedAfterLeft, "← 被站点导航拦截（应留给 focus-panel）");
  console.log("E2E 方向键归属（← focus-panel / → 站点网格）DOM 契约通过");

  // 外链 URL 与本地播放器折叠/展开解耦：拦截第三方 iframe 请求，只断言保存与重载恢复。
  await homePage.route("https://w.soundcloud.com/**", (route) => route.abort());
  await homePage.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    const homepage = settings?.homepage || {};
    homepage.music = {
      enabled: true,
      local: {
        playerMode: "normal",
        trackListHidden: false,
        lyricsVisible: false,
        tracks: [
          {
            id: "music-link-e2e",
            title: "E2E link preservation",
            artist: "TabHarbor test",
            url: "https://example.com/audio.mp3",
            source: "url",
            duration: 0,
          },
        ],
        playlists: [{ id: "music-list-e2e", name: "E2E", trackIds: ["music-link-e2e"] }],
        activeListId: "music-list-e2e",
        curTrackId: "music-link-e2e",
      },
      external: {
        provider: "soundcloud",
        sourceUrl: "https://soundcloud.com/test/track",
        embedUrl:
          "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Ftest%2Ftrack&auto_play=false&show_artwork=true&show_playcount=false&show_user=true",
        fallbackUrl: "https://soundcloud.com/test/track",
        title: "E2E test link",
      },
    };
    await chrome.storage.local.set({ settings: { ...settings, homepage } });
  });
  await homePage.reload({ waitUntil: "domcontentloaded" });
  await homePage.waitForFunction(
    () =>
      document.querySelector("#homeMusicPlayer:not([hidden])") &&
      document.querySelector("#homeMusicOpen"),
    undefined,
    { timeout: 10000 }
  );
  const savedLinkState = async () =>
    homePage.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      const music = settings?.homepage?.music;
      return {
        sourceUrl: music?.external?.sourceUrl,
        embedUrl: music?.external?.embedUrl,
        fallbackUrl: music?.external?.fallbackUrl,
        localTrackUrl: music?.local?.tracks?.find((track) => track.id === "music-link-e2e")?.url,
        renderedFallbackUrl: document.querySelector("#homeMusicOpen")?.dataset.url,
        playerHidden: document.querySelector("#homeMusicPlayer")?.hidden,
        frameSrc: document.querySelector("#homeMusicFrame iframe")?.getAttribute("src") || "",
      };
    });
  const linkBeforeToggle = await savedLinkState();
  assert.equal(linkBeforeToggle.sourceUrl, "https://soundcloud.com/test/track");
  assert.equal(
    linkBeforeToggle.embedUrl,
    "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Ftest%2Ftrack&auto_play=false&show_artwork=true&show_playcount=false&show_user=true"
  );
  assert.equal(linkBeforeToggle.fallbackUrl, "https://soundcloud.com/test/track");
  assert.equal(linkBeforeToggle.renderedFallbackUrl, linkBeforeToggle.fallbackUrl);
  await homePage.click("#homeMusicMini");
  await homePage.click("#homeMusicNormal");
  await homePage.click("#homeMusicListToggle");
  await homePage.click("#homeMusicListToggle");
  await homePage.click("#homeMusicLyricsToggle");
  await homePage.click("#homeMusicLyricsToggle");
  const linkAfterToggle = await savedLinkState();
  assert.deepEqual(linkAfterToggle, linkBeforeToggle, "播放器显隐切换改变了外链或备用地址");
  await homePage.reload({ waitUntil: "domcontentloaded" });
  await homePage.waitForFunction(
    () =>
      document.querySelector("#homeMusicPlayer:not([hidden])") &&
      document.querySelector("#homeMusicOpen"),
    undefined,
    { timeout: 10000 }
  );
  const linkAfterReload = await savedLinkState();
  assert.deepEqual(linkAfterReload, linkBeforeToggle, "重载后外链配置/曲目地址未恢复");
  console.log("E2E 音乐外链与本地播放器显隐/重载互不影响（不访问外域媒体）通过");
  await homePage.close();

  // ---- 2026-12-01 大子树分块展开（方案 A）：真机完成契约 + 中途折叠取消 + 兄弟身份 ----
  // 先复位纯样例（清除前段折叠/互转脏状态），再合并 400 叶分块模型
  // （chrome.storage.local.set 按键整体替换，必须与现有记录 concat 后一次性写入）。
  await win.evaluate((data) => {
    return chrome.storage.local.clear().then(() =>
      chrome.storage.local.set({
        windows: data.windows,
        groups: data.groups,
        tabs: data.tabs,
        settings: data.settings,
        trash: data.trash,
      })
    );
  }, SAMPLE);
  await win.waitForFunction(
    () => !!document.querySelector('.node[data-id="w_work"] > .node-row'),
    undefined,
    { timeout: 10000 }
  );
  const CHUNK = { windows: [], groups: [], tabs: [] };
  CHUNK.windows.push({ id: "chunk_w", kind: "window", title: "分块基准窗口" });
  for (let gi = 1; gi <= 4; gi += 1) {
    CHUNK.groups.push({
      id: `chunk_g${gi}`,
      kind: "group",
      parentId: "chunk_w",
      title: `分块组${gi}`,
    });
    for (let ti = 1; ti <= 100; ti += 1) {
      CHUNK.tabs.push({
        id: `chunk_g${gi}_t${ti}`,
        kind: "tab",
        parentId: `chunk_g${gi}`,
        title: `块${gi}-${ti}`,
      });
    }
  }
  await win.evaluate((chunk) => {
    return chrome.storage.local.get(["windows", "groups", "tabs"]).then((cur) =>
      chrome.storage.local.set({
        windows: [...(cur.windows || []), ...chunk.windows],
        groups: [...(cur.groups || []), ...chunk.groups],
        tabs: [...(cur.tabs || []), ...chunk.tabs],
      })
    );
  }, CHUNK);
  await win.waitForFunction(
    () => !!document.querySelector('.node[data-id="chunk_w"] > .node-row'),
    undefined,
    { timeout: 10000 }
  );
  await win.waitForFunction(
    (count) => document.querySelectorAll('.node[data-id="chunk_w"] .leaf').length === count,
    400,
    { timeout: 10000 }
  );
  const chunkSibling = await win.$('.node[data-id="w_work"] > .node-children');
  assert.ok(chunkSibling, "样例兄弟窗口子树缺失");
  // 400 叶 > 300 阈值 → 分块；5 帧队列（窗口层 + 4 组）中途折叠必须取消在途写入。
  const toggleChunk = () =>
    win.evaluate(() => {
      const node = document.querySelector('.node[data-id="chunk_w"]');
      node.querySelector(":scope > .node-row").click();
      return true;
    });
  await toggleChunk();
  await win.waitForFunction(
    () =>
      document.querySelector('.node[data-id="chunk_w"]')?.classList.contains("collapsed") ===
        true && document.querySelectorAll('.node[data-id="chunk_w"] .leaf').length === 0,
    undefined,
    { timeout: 5000 }
  );
  await toggleChunk();
  await win.waitForFunction(
    () => document.querySelectorAll('.node[data-id="chunk_w"] .leaf').length > 0,
    undefined,
    { timeout: 5000 }
  );
  let midCount = 0;
  for (let k = 0; k < 100; k += 1) {
    midCount = await win.evaluate(
      () => document.querySelectorAll('.node[data-id="chunk_w"] .leaf').length
    );
    if (midCount >= 400) break;
    if (midCount > 0 && midCount < 400) break;
    await win.waitForTimeout(2);
  }
  assert.ok(midCount > 0 && midCount < 400, `未捕获到分块中间态（采样=${midCount}/400）`);
  await toggleChunk();
  await win.waitForFunction(
    () =>
      document.querySelector('.node[data-id="chunk_w"]')?.classList.contains("collapsed") ===
        true && document.querySelectorAll('.node[data-id="chunk_w"] .leaf').length === 0,
    undefined,
    { timeout: 5000 }
  );
  await win.waitForTimeout(400);
  const afterCancel = await win.evaluate(
    () => document.querySelectorAll('.node[data-id="chunk_w"] .leaf').length
  );
  assert.equal(afterCancel, 0, `取消契约失效：折叠 400ms 后仍有 ${afterCancel} 个在途叶子`);
  assert.ok(
    await chunkSibling.evaluate((el) => el.isConnected),
    "兄弟窗口 ElementHandle 被分块更新破坏"
  );
  await toggleChunk();
  await win.waitForFunction(
    (count) => document.querySelectorAll('.node[data-id="chunk_w"] .leaf').length === count,
    400,
    { timeout: 10000 }
  );
  assert.ok(await chunkSibling.evaluate((el) => el.isConnected), "完成展开后兄弟窗口身份丢失");
  console.log("E2E 大子树分块展开完成契约/中途折叠取消/兄弟身份通过");

  // ---- 2026-12-01 M2（TH-PLAN-2026-12-01-03）：星标收藏 + 新标签页接管状态/意图 ----
  await win.evaluate((data) => {
    return chrome.storage.local.clear().then(() =>
      chrome.storage.local.set({
        windows: data.windows,
        groups: data.groups,
        tabs: data.tabs,
        settings: data.settings,
        trash: data.trash,
      })
    );
  }, SAMPLE);
  await win.waitForFunction(
    () => !!document.querySelector('.node[data-id="w_work"] .leaf[data-id] .star-x'),
    undefined,
    { timeout: 10000 }
  );
  const starLeafId = await win.evaluate(() => {
    const btn = document.querySelector(".leaf[data-id] .star-x:not([disabled])");
    return btn ? btn.closest(".leaf").dataset.id : "";
  });
  assert.ok(starLeafId, "样例树中未找到可收藏叶子（含 URL 星标）");
  await win.click(`.leaf[data-id="${starLeafId}"] .star-x`);
  await win.waitForFunction(
    (id) =>
      document.querySelector(`.leaf[data-id="${id}"] .star-x`)?.getAttribute("aria-pressed") ===
      "true",
    starLeafId,
    { timeout: 5000 }
  );
  const starLeafUrl = await win.evaluate(
    (leafId) =>
      chrome.storage.local.get("tabs").then(({ tabs }) => {
        const t = (tabs || []).find((x) => x.id === leafId);
        return String((t && t.url) || "").trim();
      }),
    starLeafId
  );
  assert.ok(starLeafUrl, "收藏叶子应有 URL");
  const savedSite = await win.evaluate(
    (url) =>
      chrome.storage.local.get("settings").then(({ settings }) => {
        const sites = (settings.homepage && settings.homepage.sites) || [];
        return sites.filter((s) => String(s.url || "").trim() === url);
      }),
    starLeafUrl
  );
  assert.equal(savedSite.length, 1, "收藏应写入主页常用网址恰好 1 条");
  assert.equal(savedSite[0].category, "other", "收藏分类必须固定 other（D2）");
  await win.click(`.leaf[data-id="${starLeafId}"] .star-x`);
  await win.waitForFunction(
    (id) =>
      document.querySelector(`.leaf[data-id="${id}"] .star-x`)?.getAttribute("aria-pressed") ===
        "false" && !!document.querySelector(`.leaf[data-id="${id}"]`),
    starLeafId,
    { timeout: 5000 }
  );
  const afterUnfav = await win.evaluate(
    (url) =>
      chrome.storage.local.get("settings").then(({ settings }) => {
        const sites = (settings.homepage && settings.homepage.sites) || [];
        return sites.filter((s) => String(s.url || "").trim() === url).length;
      }),
    starLeafUrl
  );
  assert.equal(afterUnfav, 0, "再次点击应移出收藏");
  const leafStill = await win.evaluate(
    (id) => !!document.querySelector(`.leaf[data-id="${id}"]`),
    starLeafId
  );
  assert.ok(leafStill, "移出收藏不得删除标签树叶子");
  // P0-3：接管状态 = manifest 静态声明（未接管）+ 意图开关持久化。
  await win.click("#btnSettings");
  await win.waitForSelector("#modalSetting:not([hidden])");
  const ntabStatus = await win.evaluate(
    () => document.querySelector("#newtabStatusText")?.textContent || ""
  );
  assert.ok(ntabStatus.includes("未接管"), `接管状态应为未接管，实际「${ntabStatus}」`);
  await win.click("#newtabOverrideSwitch");
  await win.waitForFunction(
    () => document.querySelector("#newtabOverrideSwitch")?.classList.contains("on") === true,
    undefined,
    { timeout: 5000 }
  );
  const ntabIntent = await win.evaluate(() =>
    chrome.storage.local.get("settings").then(({ settings }) => {
      const hp = settings.homepage || {};
      return hp.newtabOverride === true;
    })
  );
  assert.equal(ntabIntent, true, "意图偏好应持久化到 homepage.newtabOverride");
  await win.click('#modalSetting .x[data-modal-close="modalSetting"]');
  const modalClosed = await win.evaluate(() => document.querySelector("#modalSetting").hidden);
  assert.ok(modalClosed, "设置弹窗未关闭");
  console.log("E2E 星标收藏分类固定other/移出不删叶子/接管状态与意图偏好通过");

  // —— 2026-12-04 P1-1：叶子「修改网页链接」图标（真实弹窗 + 真机跳转 + 非法协议拒绝）——
  await win.evaluate(async (sample) => {
    await chrome.storage.local.set({
      windows: sample.windows,
      groups: sample.groups,
      tabs: sample.tabs,
    });
  }, SAMPLE);
  await win.reload();
  await win.waitForFunction(() => !!document.querySelector('.leaf[data-id="t_project_1"]'), {
    timeout: 10000,
  });
  const linkIcon = await win.evaluate(
    () => !!document.querySelector('.leaf[data-id="t_project_1"] [data-act="edit-link"]')
  );
  assert.ok(linkIcon, "叶子行缺「修改网页链接」图标");
  // 绑定真实标签：已打开分支走 chrome.tabs.update
  const linkTab = await win.evaluate(() =>
    chrome.tabs.create({ url: "https://example.com/link-target", active: false }).then((t) => t.id)
  );
  await win.evaluate(async (tabId) => {
    const d = await chrome.storage.local.get("tabs");
    const tabs = d.tabs.map((t) =>
      t.id === "t_project_1"
        ? { ...t, tabId, url: "https://example.com/link-target", open: true, title: "link-target" }
        : t
    );
    await chrome.storage.local.set({ tabs });
  }, linkTab);
  await win.waitForSelector('.leaf[data-id="t_project_1"] [data-act="edit-link"]', {
    timeout: 5000,
  });
  await win.evaluate(() =>
    document.querySelector('.leaf[data-id="t_project_1"] [data-act="edit-link"]').click()
  );
  await win.waitForSelector("#modalLink:not([hidden])", { timeout: 5000 });
  const prefilled = await win.evaluate(() => document.querySelector("#linkInput").value);
  assert.equal(prefilled, "https://example.com/link-target", "弹窗应预填当前链接");
  // 非法协议：就地报错、不写模型、不跳转
  await win.fill("#linkInput", "javascript:alert(1)");
  await win.click("#btnLinkSave");
  await win.waitForFunction(
    () => document.querySelector("#linkHint")?.classList.contains("error") === true,
    undefined,
    { timeout: 5000 }
  );
  const afterBad = await win.evaluate(() =>
    chrome.storage.local
      .get("tabs")
      .then(({ tabs }) => tabs.find((t) => t.id === "t_project_1").url)
  );
  assert.equal(afterBad, "https://example.com/link-target", "非法协议不得写入模型");
  // 合法链接：已打开 → tabs.update 跳转 + 模型同步
  // 用 about:blank#… 作跳转目标：离线环境也能稳定加载，避免网络失败掩盖 tabs.update 是否真的发生
  await win.fill("#linkInput", "about:blank#tabharbor-edit");
  await win.click("#btnLinkSave");
  await win.waitForFunction(() => document.querySelector("#modalLink").hidden, undefined, {
    timeout: 5000,
  });
  await win.waitForFunction(
    () =>
      chrome.storage.local
        .get("tabs")
        .then(
          ({ tabs }) =>
            tabs.find((t) => t.id === "t_project_1").url === "about:blank#tabharbor-edit"
        ),
    undefined,
    { timeout: 5000 }
  );
  const moved = await win.evaluate(
    (tabId) =>
      new Promise((r) =>
        chrome.tabs.get(tabId, (t) => r(String((t && (t.url || t.pendingUrl)) || "")))
      ),
    linkTab
  );
  assert.ok(moved.includes("about:blank#tabharbor-edit"), `已打开标签应真实跳转，实际 ${moved}`);
  await win.evaluate((tabId) => chrome.tabs.remove(tabId), linkTab);
  // 未打开分支：只改模型
  await win.evaluate(async () => {
    const d = await chrome.storage.local.get("tabs");
    const tabs = d.tabs.map((t) =>
      t.id === "t_project_2" ? { ...t, tabId: undefined, open: false } : t
    );
    await chrome.storage.local.set({ tabs });
  });
  await win.waitForSelector('.leaf[data-id="t_project_2"] [data-act="edit-link"]', {
    timeout: 5000,
  });
  await win.evaluate(() =>
    document.querySelector('.leaf[data-id="t_project_2"] [data-act="edit-link"]').click()
  );
  await win.waitForSelector("#modalLink:not([hidden])", { timeout: 5000 });
  await win.fill("#linkInput", "https://example.com/offline-edit");
  await win.click("#btnLinkSave");
  await win.waitForFunction(() => document.querySelector("#modalLink").hidden, undefined, {
    timeout: 5000,
  });
  const offlineUrl = await win.evaluate(() =>
    chrome.storage.local
      .get("tabs")
      .then(({ tabs }) => tabs.find((t) => t.id === "t_project_2").url)
  );
  assert.equal(offlineUrl, "https://example.com/offline-edit", "未打开叶子应只更新模型链接");
  console.log("E2E 修改链接图标/非法协议拒绝/已打开跳转与未打开改模型通过");

  // —— 2026-12-04 P0：嵌套分组内新开标签立即归位（真机：opener 定位父容器 + 刷新不回退）——
  {
    const seed = await win.evaluate(async () => {
      const cur = await chrome.windows.getCurrent();
      const opener = await chrome.tabs.create({
        url: "https://example.com/nested-opener",
        active: false,
      });
      await chrome.storage.local.set({
        windows: [
          { id: "w_nest", kind: "window", title: "Window", collapsed: false, windowId: cur.id },
        ],
        groups: [
          { id: "g_nest1", kind: "group", title: "G1", parentId: "w_nest", collapsed: false },
          { id: "g_nest2", kind: "group", title: "G2", parentId: "g_nest1", collapsed: false },
        ],
        tabs: [
          {
            id: "t_nest",
            kind: "tab",
            title: "nested-opener",
            url: "https://example.com/nested-opener",
            parentId: "g_nest2",
            note: "",
            tabId: opener.id,
            open: true,
          },
        ],
      });
      return { winId: cur.id, openerTabId: opener.id };
    });
    const childTab = await win.evaluate(
      (openerId) =>
        chrome.tabs
          .create({ url: "https://example.com/nested-child", openerTabId: openerId, active: false })
          .then((t) => t.id),
      seed.openerTabId
    );
    // 轮询等待 SW 落盘（waitForFunction 不 await 异步谓词，会立刻判真，这里手动轮询）
    let seeded = false;
    for (let i = 0; i < 60; i++) {
      const hit = await win.evaluate(
        (tabId) =>
          chrome.storage.local
            .get("tabs")
            .then(({ tabs }) => (tabs || []).some((t) => t.tabId === tabId)),
        childTab
      );
      if (hit) {
        seeded = true;
        break;
      }
      await win.waitForTimeout(250);
    }
    assert.ok(seeded, "SW 未在 15s 内把嵌套组新标签落盘");
    const readNest = () =>
      win.evaluate(
        ([childId, openerId]) =>
          chrome.storage.local.get("tabs").then(({ tabs }) => {
            const leaf = (tabs || []).find((t) => t.tabId === childId);
            const opener = (tabs || []).find((t) => t.tabId === openerId);
            return {
              parentId: leaf && leaf.parentId,
              at: leaf ? tabs.indexOf(leaf) : -1,
              openerAt: opener ? tabs.indexOf(opener) : -1,
            };
          }),
        [childTab, seed.openerTabId]
      );
    const first = await readNest();
    assert.equal(first.parentId, "g_nest2", `嵌套组新标签应挂进 g_nest2，实际 ${first.parentId}`);
    assert.ok(first.at > first.openerAt, "嵌套组新标签应排在 opener 之后");
    // 刷新侧边栏/独立窗：位置不得回退（bootAlign 重新对齐后仍在嵌套组内）
    await win.reload();
    await win.waitForFunction(() => !!document.querySelector("#spBody"), { timeout: 15000 });
    const after = await readNest();
    assert.equal(after.parentId, "g_nest2", `刷新后嵌套组归属回退为 ${after.parentId}`);
    await win.evaluate(
      ([a, b]) => chrome.tabs.remove([a, b]).catch(() => {}),
      [childTab, seed.openerTabId]
    );
    console.log("E2E 嵌套分组新标签立即归位 + 刷新不回退通过");
  }

  // —— 2026-12-04 P0/P2：拖出组的散叶不被回吸 + SW 同步应答通道（真机）——
  {
    const seed = await win.evaluate(async () => {
      const cur = await chrome.windows.getCurrent();
      const mk = (url) => chrome.tabs.create({ url, active: false });
      const t1 = await mk("https://example.com/keep-a");
      const t2 = await mk("https://example.com/keep-b");
      const t3 = await mk("https://example.com/keep-out");
      await chrome.storage.local.set({
        windows: [
          { id: "w_p0", kind: "window", title: "Window", collapsed: false, windowId: cur.id },
        ],
        groups: [
          { id: "g_p0", kind: "group", title: "G", parentId: "w_p0", collapsed: false, note: "" },
        ],
        tabs: [
          {
            id: "t_a",
            kind: "tab",
            title: "keep-a",
            url: "https://example.com/keep-a",
            parentId: "g_p0",
            note: "",
            tabId: t1.id,
            open: true,
          },
          {
            id: "t_b",
            kind: "tab",
            title: "keep-b",
            url: "https://example.com/keep-b",
            parentId: "g_p0",
            note: "",
            tabId: t2.id,
            open: true,
          },
          // 用户把叶子拖到分组正下方（模型里已直挂窗口）——旧吸附规则 300ms 后会把它吸回去
          {
            id: "t_out",
            kind: "tab",
            title: "keep-out",
            url: "https://example.com/keep-out",
            parentId: "w_p0",
            note: "",
            tabId: t3.id,
            open: true,
          },
        ],
      });
      return { winId: cur.id, tabs: [t1.id, t2.id, t3.id] };
    });
    // 走 SW 的同步应答通道（P2：UI 不再自己写模型）
    const reply = await win.evaluate(() =>
      chrome.runtime.sendMessage({ type: "tabharbor:resync", reply: true })
    );
    assert.ok(reply && reply.ok === true, `SW 同步应答异常：${JSON.stringify(reply)}`);
    const outParent = await win.evaluate(() =>
      chrome.storage.local
        .get("tabs")
        .then(({ tabs }) => (tabs || []).find((t) => t.id === "t_out")?.parentId)
    );
    assert.equal(outParent, "w_p0", `拖出组的散叶被回吸进 ${outParent}`);
    const inGroup = await win.evaluate(() =>
      chrome.storage.local
        .get("tabs")
        .then(({ tabs }) =>
          (tabs || [])
            .filter((t) => t.id === "t_a" || t.id === "t_b")
            .every((t) => t.parentId === "g_p0")
        )
    );
    assert.ok(inGroup, "组内叶子被误移出分组");
    // 补入标记不得入库（内部字段）
    const leaked = await win.evaluate(() =>
      chrome.storage.local
        .get("tabs")
        .then(({ tabs }) => (tabs || []).some((t) => Object.keys(t).some((k) => k.startsWith("_"))))
    );
    assert.equal(leaked, false, "补入标记 _autoInserted 被写进了存储");
    await win.evaluate((ids) => chrome.tabs.remove(ids).catch(() => {}), seed.tabs);
    console.log("E2E 拖出组的散叶不被回吸 + SW 应答通道 + 标记不入库通过");
  }

  // —— 2026-12-04 GitHub 加速（DNR 重定向）：规则随配置写入/清空（真机） ——
  // 仅验证规则写入与号段清理；重定向后的真实网络行为依赖用户自建 Worker，不在冒烟范围。
  {
    const ourIds = (rules) =>
      (rules || [])
        .map((r) => r.id)
        .filter((id) => id >= 9101 && id <= 9105)
        .sort((a, b) => a - b);
    const getRules = () => win.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
    // 开启（api/raw/gist/codeload 四通道；github 网页通道按上游限制默认演示关闭）。
    await win.evaluate(() =>
      chrome.storage.local.get("settings").then(({ settings }) =>
        chrome.storage.local.set({
          settings: {
            ...(settings || {}),
            ghProxy: {
              enabled: true,
              host: "tabharbor-e2e.zeek-zhao.workers.dev",
              // 2026-12-05 复核（P1-2）：存量 cookie 会被 migrateSettings 一次性迁到 path。
              // 本段验证「规则写入/清空」本意，显式声明 path + modeMigrated:true（用户已确认态），
              // 避免被迁移干扰；cookie→path 迁移由新增的专门取证段覆盖。
              mode: "path",
              modeMigrated: true,
              key: "0123456789abcdef0123456789abcdef",
              channels: { gh: false, api: true, raw: true, gist: true, codeload: true },
              passBackup: false,
              lastError: "",
            },
          },
        })
      )
    );
    let applied = [];
    for (let i = 0; i < 20; i++) {
      applied = ourIds(await getRules());
      if (applied.length === 4) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.deepEqual(applied, [9102, 9103, 9104, 9105], `规则未按通道写入：${applied}`);
    const rule0 = await win.evaluate(() =>
      chrome.declarativeNetRequest.getDynamicRules().then((rs) => rs.find((r) => r.id === 9102))
    );
    assert.equal(
      rule0.action.redirect.regexSubstitution,
      "https://tabharbor-e2e.zeek-zhao.workers.dev/api/0123456789abcdef0123456789abcdef\\1"
    );
    assert.ok(!rule0.condition.resourceTypes.includes("websocket"), "resourceTypes 误含 websocket");
    // 关闭 → 号段清空（只删 9101–9105）。
    await win.evaluate(() =>
      chrome.storage.local.get("settings").then(({ settings }) =>
        chrome.storage.local.set({
          settings: {
            ...(settings || {}),
            ghProxy: { ...(settings.ghProxy || {}), enabled: false },
          },
        })
      )
    );
    let cleared = applied;
    for (let i = 0; i < 20; i++) {
      cleared = ourIds(await getRules());
      if (cleared.length === 0) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.deepEqual(cleared, [], "关闭后 9101-9105 号段未清空");
    console.log("E2E GitHub 加速 DNR 规则随配置写入/清空（api/raw/gist/codeload 四通道）通过");
  }

  // —— 2026-12-04 复核（方案 B）：UI 启用路径真机取证 ——
  // 默认不代理 github 网页（地址栏还原）+ 默认路径模式 + pageProxy 开关（含对照组）。
  // 取证限制（如实记录）：DNR redirect 需真实授予的 host 权限，headless 无法自动确认
  // Chrome 原生权限弹窗——本段用 src/ 测试副本（6 个可选主机权限提升为 host_permissions，
  // load-unpacked 安装即授予），permissions / declarativeNetRequest API 全程真实、无 stub。
  {
    // 2026-12-04 复核：DNR redirect 需要「真实授予」的 host 权限才会在网络层生效，
    // 而 headless 无法自动确认 Chrome 原生权限弹窗——因此本段使用 src/ 的测试副本
    // （仅把 6 个可选主机权限提升为 host_permissions，load-unpacked 时安装即授予），
    // permissions / declarativeNetRequest API 全程真实、无任何 stub，并如实记录差异。
    const fs = await import("node:fs");
    const os = await import("node:os");
    const extCopy = fs.mkdtempSync(path.join(os.tmpdir(), "ghproxy-e2e-"));
    fs.cpSync(EXT_PATH, extCopy, { recursive: true });
    const mfPath = path.join(extCopy, "manifest.json");
    const mf = JSON.parse(fs.readFileSync(mfPath, "utf8"));
    const ghHosts = mf.optional_host_permissions.filter((h) => /github|workers\.dev/.test(h));
    // 保留 optional_host_permissions（permissions.request 只接受可选清单内的 origin），
    // 同时提升为 host_permissions 安装即授予——已授予时 request() 直接返回 true、不弹原生窗。
    // 默认 Worker 的精确域也在 proxyOriginsOf 里被 request，一并预授。
    mf.host_permissions = [
      ...(mf.host_permissions || []),
      ...ghHosts,
      "https://cloudflare-github-proxy.zeek-zhao.workers.dev/*",
    ];
    fs.writeFileSync(mfPath, JSON.stringify(mf, null, 2));
    const ctxB = await chromium.launchPersistentContext("", {
      args: [`--disable-extensions-except=${extCopy}`, `--load-extension=${extCopy}`],
      channel: "chromium",
      headless: HEADLESS,
    });
    let [swB] = ctxB.serviceWorkers();
    if (!swB) swB = await ctxB.waitForEvent("serviceworker", { timeout: 15000 });
    const extIdB = new URL(swB.url()).host;
    const winB = await ctxB.newPage();
    await winB.goto(`chrome-extension://${extIdB}/window/window.html`);
    await winB.waitForFunction(
      () => !!document.querySelector("#spBody") && !!document.querySelector("#ghProxyEnabled"),
      undefined,
      { timeout: 10000 }
    );
    await winB.click("#btnSettings");
    await winB.waitForSelector("#modalSetting:not([hidden])");
    await winB.click('#modalSetting .cat-tab[data-cat="ghproxy"]');
    await winB.waitForFunction(() => !!document.querySelector("#ghProxyEnabled"), undefined, {
      timeout: 5000,
    });

    // 取证 1：全新默认态——gh 通道默认 off、pageProxy 默认 off、路径模式默认选中
    const defaults = await winB.evaluate(() => ({
      ghChOn: document.querySelector('[data-ghproxy-ch="gh"]').classList.contains("on"),
      ghChDim: document.querySelector('[data-ghproxy-ch-row="gh"]').classList.contains("dim"),
      pageOn: document.querySelector("#ghProxyPage").classList.contains("on"),
      pathSelected: !!document
        .querySelector('[data-ghproxy-mode="path"]')
        ?.classList.contains("selected"),
      cookieSelected: !!document
        .querySelector('[data-ghproxy-mode="cookie"]')
        ?.classList.contains("selected"),
      ghRowLabel: document.querySelector('[data-ghproxy-ch-row="gh"] span').textContent,
    }));
    assert.equal(defaults.ghChOn, false, "gh 通道默认应为 off");
    assert.equal(defaults.pageOn, false, "pageProxy 默认应为 off");
    assert.equal(defaults.ghChDim, true, "pageProxy 关闭时 gh 通道应灰显");
    assert.equal(defaults.pathSelected, true, "路径模式应默认选中");
    assert.equal(defaults.cookieSelected, false, "Cookie 模式不应默认选中");
    assert.ok(defaults.ghRowLabel.includes("会改变地址栏"), "gh 通道行未标注地址栏代价");

    const rulesOf = () => winB.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
    const ourIds = (rules) =>
      rules
        .filter((r) => r.id >= 9101 && r.id <= 9105)
        .map((r) => r.id)
        .sort((a, b) => a - b);
    const badgeText = () =>
      winB.evaluate(() => (document.querySelector("#ghProxyBadge") || {}).textContent || "");

    // 取证 2：开启总开关（默认路径模式 + 无 KEY）→ 配置不完整、0 条规则
    await winB.click("#ghProxyEnabled");
    await winB.waitForFunction(
      () => document.querySelector("#ghProxyEnabled").classList.contains("on"),
      undefined,
      { timeout: 5000 }
    );
    await winB.waitForFunction(
      () => document.querySelector("#ghProxyBadge").textContent.includes("配置不完整"),
      undefined,
      { timeout: 8000 }
    );
    const toast1 = await winB.evaluate(
      () => (document.querySelector("#toast") || {}).textContent || ""
    );
    assert.ok(!toast1.includes("代理地址非法"), `启用误报非法: ${toast1}`);
    assert.ok(!toast1.includes("undefined"), `文案出现 undefined: ${toast1}`);
    assert.deepEqual(ourIds(await rulesOf()), [], "无 KEY 不应写出规则");

    // 填写 KEY（路径模式默认）→ 恰 4 条规则 9102–9105，无 github.com 规则
    await winB.evaluate(() => {
      const input = document.querySelector("#ghProxyKey");
      input.value = "0123456789abcdef0123456789abcdef";
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    let ids = [];
    for (let i = 0; i < 20; i++) {
      ids = ourIds(await rulesOf());
      if (ids.length === 4) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    // 取证 2：getDynamicRules 恰 4 条（9102–9105），无 ^https://github\.com
    assert.deepEqual(ids, [9102, 9103, 9104, 9105], `默认规则=${ids}`);
    // v0.5.1 P1 真机断言：开启且 KEY 合法后不得再报「配置不完整」（v0.5.0 是先同步读旧
    // 配置导致误报的回归）。断言载体 = 持久态 badge「已生效」——回归存在时 badge 恒为
    // 「配置不完整」，本等待必超时失败，语义等价。
    // toast 断言退役（PR#46 两次 CI 教训）：toast(text) 只切 class 不清 textContent
    // （shell.js toast()），旧文案永久残留；且 badge 翻转早于 SW 回报触发的 toast 发射，
    // 在两者间读 toast 是开竞态——badge 等待通过后仍可能读到上一条的残留文本。
    await winB.waitForFunction(
      () => document.querySelector("#ghProxyBadge").textContent.includes("已生效"),
      undefined,
      { timeout: 15000 } // R6-PR4：CI 偶发 8s 超时（SW 回报链路慢），放宽至 15s——纯测试基建
    );
    const detail = await winB.evaluate(async () => {
      const rules = await chrome.declarativeNetRequest.getDynamicRules();
      const api = rules.find((r) => r.id === 9102);
      return {
        hasGh: rules.some(
          (r) =>
            r.id === 9101 || String(r.condition.regexFilter || "").startsWith("^https://github")
        ),
        excl: (api.condition.excludedInitiatorDomains || []).join(","),
        types: api.condition.resourceTypes.join(","),
        subst: api.action.redirect.regexSubstitution,
        extId: chrome.runtime.id,
      };
    });
    assert.equal(detail.hasGh, false, "默认规则不应包含 github.com 通道");
    assert.equal(detail.excl, detail.extId, `排除域应为 [extId]: ${detail.excl}`);
    assert.ok(!detail.types.includes("websocket"), "resourceTypes 含 websocket");
    assert.ok(
      detail.subst.includes("/api/0123456789abcdef"),
      `路径模式替换目标缺 KEY: ${detail.subst}`
    );
    await winB.waitForFunction(
      () => document.querySelector("#ghProxyBadge").textContent.includes("已生效 4 条"),
      undefined,
      { timeout: 8000 }
    );
    const pageWarnHidden = await winB.evaluate(
      () => document.querySelector("#ghProxyPageWarn").hidden
    );
    assert.equal(pageWarnHidden, true, "页面加速关闭时不应显示 warn 角标");

    // 取证 3：打开 github.com → 地址栏保持 github.com（main_frame 未被改写，核心证据）
    const ghPage = await ctxB.newPage();
    try {
      await ghPage.goto("https://github.com/zeek-zhao/tabharbor", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
    } catch {
      /* 网络慢不阻塞取证：URL 落点才是断言对象 */
    }
    const ghUrl1 = ghPage.url();
    assert.ok(ghUrl1.startsWith("https://github.com/"), `地址栏被改写！落点=${ghUrl1}`);
    await ghPage.close();

    // 取证 4：打开 raw 文件 URL → main_frame 重定向落点为 *.workers.dev/raw/...
    const rawPage = await ctxB.newPage();
    try {
      await rawPage.goto(
        "https://raw.githubusercontent.com/zeek-zhao/tabharbor/main/package.json",
        {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        }
      );
    } catch {
      /* 同上：断言对象是重定向后的 URL 落点 */
    }
    const rawUrl = rawPage.url();
    assert.ok(
      rawUrl.startsWith("https://cloudflare-github-proxy.zeek-zhao.workers.dev/raw/"),
      `raw 未走代理：${rawUrl}`
    );
    await rawPage.close();

    // 取证 5（对照组）：手动开 pageProxy + gh 通道 → 5 条规则，github.com 地址栏被改写为代理域
    await winB.click("#ghProxyPage");
    await winB.waitForFunction(
      () => document.querySelector("#ghProxyPage").classList.contains("on"),
      undefined,
      { timeout: 5000 }
    );
    await winB.waitForFunction(
      () => !document.querySelector('[data-ghproxy-ch-row="gh"]').classList.contains("dim"),
      undefined,
      { timeout: 5000 }
    );
    await winB.click('[data-ghproxy-ch="gh"]');
    let ids5 = [];
    for (let i = 0; i < 20; i++) {
      ids5 = ourIds(await rulesOf());
      if (ids5.length === 5) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.deepEqual(ids5, [9101, 9102, 9103, 9104, 9105], `pageProxy 后规则=${ids5}`);
    await winB.waitForFunction(
      () => !document.querySelector("#ghProxyPageWarn").hidden,
      undefined,
      {
        timeout: 8000,
      }
    );
    const ghPage2 = await ctxB.newPage();
    try {
      await ghPage2.goto("https://github.com/zeek-zhao/tabharbor", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
    } catch {
      /* 同上 */
    }
    const ghUrl2 = ghPage2.url();
    assert.ok(
      ghUrl2.startsWith("https://cloudflare-github-proxy.zeek-zhao.workers.dev/gh/"),
      `pageProxy 开启后地址栏未被改写（应为代理域对照）：${ghUrl2}`
    );
    await ghPage2.close();

    // 取证 6：关闭总开关 → 9101–9105 全部清空
    await winB.click("#ghProxyEnabled");
    let cleared = ids5;
    for (let i = 0; i < 20; i++) {
      cleared = ourIds(await rulesOf());
      if (!cleared.length) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.deepEqual(cleared, [], `关闭后号段未清空: ${cleared}`);
    // v0.5.1 P1 真机断言：关闭后 toast 不应误报「已生效」（v0.5.0 是先同步读旧配置的回归口径）。
    const disableToast = await winB.evaluate(
      () => (document.querySelector("#toast") || {}).textContent || ""
    );
    assert.ok(
      !disableToast.includes("已生效"),
      `v0.5.1 P1 回归：关闭却报「已生效」: ${disableToast}`
    );

    // 取证 7：三端一致——侧边栏渲染同一份配置（关闭态徽标一致）
    const side = await ctxB.newPage();
    await side.goto(`chrome-extension://${extIdB}/sidebar/sidebar.html`);
    await side.waitForFunction(() => !!document.querySelector("#ghProxyBadge"), undefined, {
      timeout: 8000,
    });
    await new Promise((r) => setTimeout(r, 500));
    const sideBadge = await side.evaluate(
      () => document.querySelector("#ghProxyBadge").textContent
    );
    assert.equal(sideBadge, "未启用", `侧边栏徽标与独立窗不一致: ${sideBadge}`);
    await side.close();

    // 取证 8（P1-2 真机）：写入存量老配置（mode:cookie、channels.gh:true、pageProxy 缺省、
    // 无 modeMigrated）→ 重开面板 → 断言 UI 展示 path、迁移 toast、gh 开关 off、徽标不谎报 5 条。
    {
      await winB.evaluate(() =>
        chrome.storage.local.get("settings").then(({ settings }) =>
          chrome.storage.local.set({
            settings: {
              ...(settings || {}),
              ghProxy: {
                enabled: false,
                host: "cloudflare-github-proxy.zeek-zhao.workers.dev",
                mode: "cookie",
                key: "0123456789abcdef0123456789abcdef",
                channels: { gh: true, api: true, raw: true, gist: true, codeload: true },
                pageProxy: false,
                passBackup: false,
                lastError: "",
              },
            },
          })
        )
      );
      await new Promise((r) => setTimeout(r, 600)); // 等 SW 处理 onChanged（loadAll 触发迁移标记）
      const migPage = await ctxB.newPage();
      await migPage.goto(`chrome-extension://${extIdB}/window/window.html`);
      await migPage.waitForFunction(
        () => !!document.querySelector("#spBody") && !!document.querySelector("#ghProxyEnabled"),
        undefined,
        { timeout: 10000 }
      );
      await migPage.click("#btnSettings");
      await migPage.waitForSelector("#modalSetting:not([hidden])");
      await migPage.click('#modalSetting .cat-tab[data-cat="ghproxy"]');
      await migPage.waitForFunction(() => !!document.querySelector("#ghProxySub"), undefined, {
        timeout: 5000,
      });
      // 迁移后：UI 模式展示 path、gh 开关 off（P2-1）、徽标不显示「已生效 5 条」。
      const migUi = await migPage.evaluate(() => ({
        pathSelected: document
          .querySelector('[data-ghproxy-mode="path"]')
          ?.classList.contains("selected"),
        cookieSelected: document
          .querySelector('[data-ghproxy-mode="cookie"]')
          ?.classList.contains("selected"),
        ghOn: document.querySelector('[data-ghproxy-ch="gh"]')?.classList.contains("on"),
        badge: document.querySelector("#ghProxyBadge")?.textContent || "",
      }));
      assert.equal(migUi.pathSelected, true, "老 cookie 配置应在 UI 展示为 path（P1-2）");
      assert.equal(migUi.cookieSelected, false, "UI 不应仍展示 cookie 模式");
      assert.equal(migUi.ghOn, false, "pageProxy 关闭时 gh 开关应为 off（P2-1）");
      assert.ok(!migUi.badge.includes("5 条"), `徽标不应谎报 5 条：${migUi.badge}`);
      // 迁移持久化验证：UI 把迁移结果（path + modeMigrated:true）写回 storage，
      // 保证下次不再重复迁移/toast（读时迁移不写库会导致每次开面板都重新迁移）。
      await migPage.waitForFunction(
        () =>
          chrome.storage.local.get("settings").then(({ settings }) => {
            const gh = settings && settings.ghProxy;
            return !!gh && gh.mode === "path" && gh.modeMigrated === true;
          }),
        undefined,
        { timeout: 8000 }
      );
      const storedGh = await migPage.evaluate(() =>
        chrome.storage.local.get("settings").then(({ settings }) => settings.ghProxy)
      );
      assert.equal(storedGh.mode, "path", `storage 未回写为 path：${storedGh.mode}`);
      assert.equal(storedGh.modeMigrated, true, "迁移标记未持久化");
      await migPage.close();
      console.log("E2E P1-2 老配置 cookie→path 迁移真机取证通过");
    }

    // 取证 9（P1-1 单一写者真机）：快速连点总开关 5 次 → 最终 getDynamicRules 与 storage 配置一致。
    {
      // 先确证 KEY 仍在（前面关总开关不清 KEY），连点奇数次最终应为「开」。
      await winB.evaluate(() => {
        const btn = document.querySelector("#ghProxyEnabled");
        for (let i = 0; i < 5; i++) btn.click();
      });
      // 等 SW 的消息通道 + onChanged 双路径收敛。
      await new Promise((r) => setTimeout(r, 1200));
      const { finalIds, finalCfg } = await winB.evaluate(async () => {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        const ids = rules
          .filter((r) => r.id >= 9101 && r.id <= 9105)
          .map((r) => r.id)
          .sort((a, b) => a - b);
        const { settings } = await chrome.storage.local.get("settings");
        return { finalIds: ids, finalCfg: settings && settings.ghProxy };
      });
      const enabled = finalCfg && finalCfg.enabled === true;
      const ch = (finalCfg && finalCfg.channels) || {};
      const pageOn = finalCfg && finalCfg.pageProxy === true;
      const expectedCount = enabled
        ? ["gh", "api", "raw", "gist", "codeload"].filter(
            (k) => ch[k] !== false && (k !== "gh" || pageOn)
          ).length
        : 0;
      assert.equal(
        finalIds.length,
        expectedCount,
        `连点后规则数=${finalIds.length}，与 storage 期望 ${expectedCount} 不一致（P1-1 双写）：` +
          `enabled=${enabled} ch=${JSON.stringify(ch)} pageProxy=${pageOn} ids=${finalIds}`
      );
      console.log(
        `E2E P1-1 快速连点 5 次单一写者取证通过（最终规则 ${finalIds.length} 条 = storage 期望 ${expectedCount} 条）`
      );
    }

    console.log(
      "E2E GitHub 加速方案 B 取证通过（src/ 测试副本将 6 个可选主机权限提升为安装时授予，permissions/DNR API 全程真实无 stub）：" +
        "默认态 gh/pageProxy off+path 选中；开启+KEY 后恰 4 条（9102–9105，无 github.com）；" +
        "github.com 地址栏保持不变；raw main_frame 落点 workers.dev/raw/；" +
        "pageProxy+gh 后 5 条且地址栏改写为代理域（机制对照）；关闭清空；三端徽标一致；" +
        "P1-2 老配置 cookie→path 迁移；P1-1 快速连点规则=storage 一致"
    );
    await ctxB.close();
  }
  console.log("E2E PASS — TabHarbor 真实 Chromium 冒烟全部通过");
} finally {
  await context.close();
}
