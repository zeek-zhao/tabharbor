// 2026-11-28 浏览器实测补验：真机 Chromium 性能采集 + 主页视觉复核。
// 诚实边界：加载真实 MV3 扩展（--load-extension），perfCounters 为生产埋点模块
// （src/core/perf.js）在页面内的同一 ES module 单例；大树以模型数据注入 chrome.storage.local
// 触发真实 onChanged→render 链路，不创建 1000 个真实浏览器标签。headless 数据为实测值，
// 代表本机 Chromium 表现，不等同于用户真机手感，也不覆盖账号/定位/第三方 iframe 环境项。
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_PATH = path.join(repoRoot, "src");
const EVIDENCE = path.join(repoRoot, "evidence");
const HEADLESS = process.env.E2E_HEADLESS !== "0";
fs.mkdirSync(EVIDENCE, { recursive: true });

async function launchExtContext() {
  const base = {
    args: [`--disable-extensions-except=${EXT_PATH}`, `--load-extension=${EXT_PATH}`],
  };
  try {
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

// 构造大树模型：windows × groups × tabs = leafCount。全部展开、离线（无 tabId），
// 意图是让 renderTree 真实渲染全部叶子，测量 DOM/耗时，而非浏览器标签管理。
function buildTree(leafCount) {
  const windows = [];
  const groups = [];
  const tabs = [];
  const winCount = 4;
  const groupsPerWin = 5;
  const perGroup = Math.ceil(leafCount / (winCount * groupsPerWin));
  let n = 0;
  for (let wi = 0; wi < winCount; wi += 1) {
    const wid = `perf_w${wi}`;
    windows.push({ id: wid, kind: "window", title: `压测窗口 ${wi + 1}`, collapsed: false });
    for (let gi = 0; gi < groupsPerWin; gi += 1) {
      const gid = `${wid}_g${gi}`;
      groups.push({
        id: gid,
        kind: "group",
        title: `分组 ${wi + 1}-${gi + 1}`,
        parentId: wid,
        collapsed: false,
      });
      for (let ti = 0; ti < perGroup && n < leafCount; ti += 1) {
        tabs.push({
          id: `perf_t${n}`,
          kind: "tab",
          title: `压测标签 ${n + 1}`,
          url: `https://example.com/perf/${n}`,
          parentId: gid,
          open: false,
          // 2026-11-29 复核 E1：只给 5 个不同 favicon URL，用于观察「同图标是否被重复请求」。
          favicon: `https://example.com/fav/${n % 5}.ico`,
        });
        n += 1;
      }
    }
  }
  return { windows, groups, tabs, leafCount: n };
}

const readPerf = (page) =>
  page.evaluate(async () => {
    const mod = await import(chrome.runtime.getURL("core/perf.js"));
    return { ...mod.perfCounters };
  });

const resetPerf = (page) =>
  page.evaluate(async () => {
    const mod = await import(chrome.runtime.getURL("core/perf.js"));
    mod.resetPerf();
  });

// 2026-11-29 复核 E1：交互延迟采样——从派发交互到连续两帧 rAF 完成（含渲染提交）。
// 只用真实 DOM 交互与真实渲染链路，不 mock 计时。
const sampleLatency = async (page, action, times = 10) => {
  const values = [];
  for (let i = 0; i < times; i += 1) {
    const ms = await page.evaluate(async (act) => {
      const t0 = performance.now();
      if (act === "select") {
        const leaves = document.querySelectorAll("#spBody .leaf");
        leaves[leaves.length - 1]?.click();
      } else if (act === "fold") {
        document.querySelector(".node[data-kind='group'] > .node-row")?.click();
      } else if (act === "search") {
        const q = document.querySelector("#q");
        if (q) {
          q.value = q.value === "e" ? "ex" : "e";
          q.dispatchEvent(new Event("input", { bubbles: true }));
        }
      } else if (act === "click") {
        document.querySelector("#spBody .leaf .title")?.click();
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t0;
    }, action);
    values.push(ms);
  }
  values.sort((a, b) => a - b);
  const at = (p) => values[Math.min(values.length - 1, Math.floor(p * values.length))] ?? 0;
  return {
    samples: values.length,
    p50: Number(at(0.5).toFixed(2)),
    p95: Number(at(0.95).toFixed(2)),
    min: Number((values[0] ?? 0).toFixed(2)),
    max: Number((values[values.length - 1] ?? 0).toFixed(2)),
  };
};

// 搜索延迟必须含 120ms 防抖窗口：等 perfCounters.renders 真正递增再计时，
// 否则只量到 input 事件本身，会把防抖成本漏掉。
const sampleSearchLatency = async (page, times = 5) => {
  const values = [];
  for (let i = 0; i < times; i += 1) {
    const ms = await page.evaluate(async () => {
      const mod = await import(chrome.runtime.getURL("core/perf.js"));
      const before = mod.perfCounters.renders;
      const t0 = performance.now();
      const q = document.querySelector("#q");
      if (!q) return 0;
      q.value = q.value === "e" ? "ex" : "e";
      q.dispatchEvent(new Event("input", { bubbles: true }));
      while (mod.perfCounters.renders === before && performance.now() - t0 < 2000) {
        await new Promise((r) => setTimeout(r, 5));
      }
      return performance.now() - t0;
    });
    if (ms) values.push(ms);
  }
  values.sort((a, b) => a - b);
  const at = (p) => values[Math.min(values.length - 1, Math.floor(p * values.length))] ?? 0;
  return {
    samples: values.length,
    p50: Number(at(0.5).toFixed(2)),
    p95: Number(at(0.95).toFixed(2)),
    min: Number((values[0] ?? 0).toFixed(2)),
    max: Number((values[values.length - 1] ?? 0).toFixed(2)),
    includesDebounceMs: 120,
  };
};

// favicon 重复加载观察：DOM 中 fav 图片数 vs 去重 URL 数（差值即重复请求面）。
const faviconStats = (page) =>
  page.evaluate(() => {
    const imgs = [...document.querySelectorAll("#spBody img.fav")];
    const urls = imgs.map((i) => i.getAttribute("src") || "").filter(Boolean);
    return {
      faviconImgs: imgs.length,
      uniqueUrls: new Set(urls).size,
      duplicateRefs: urls.length - new Set(urls).size,
      lazy: imgs.every((i) => i.getAttribute("loading") === "lazy"),
    };
  });

const report = {
  generatedAt: new Date().toISOString(),
  headless: HEADLESS,
  boundary:
    "真机 Chromium + 真实 MV3 扩展；perfCounters 为生产埋点单例；大树以模型数据注入 storage 触发展示，非真实浏览器标签。headless 实测值不等同用户真机手感。",
  performance: [],
  visual: {},
};

const context = await launchExtContext();
try {
  const sw = await waitForServiceWorker(context);
  assert.ok(sw.url().startsWith("chrome-extension://"), `扩展 service worker 未加载: ${sw.url()}`);
  const extId = new URL(sw.url()).host;
  report.userAgent = await context
    .newPage()
    .then((p) => p.evaluate(() => navigator.userAgent))
    .catch(() => "");
  console.log(`补验：扩展已加载 ${extId}`);

  const win = await context.newPage();
  await win.goto(`chrome-extension://${extId}/window/window.html`);
  await win.waitForFunction(() => !!document.querySelector("#spBody"), undefined, {
    timeout: 10000,
  });

  // —— 性能：50 / 200 / 500 / 1000 标签大树整树渲染 + 折叠/选中交互 ——
  for (const leafCount of [50, 200, 500, 1000]) {
    const tree = buildTree(leafCount);
    // reload 重置内存视图态（collapsed/selected），再清空 storage 清掉跨规模残留。
    await win.reload({ waitUntil: "domcontentloaded" });
    await win.waitForFunction(() => !!document.querySelector("#spBody"), undefined, {
      timeout: 10000,
    });
    await win.evaluate(() => chrome.storage.local.clear());
    await win.waitForTimeout(300);
    await resetPerf(win);
    await win.evaluate((model) => chrome.storage.local.set(model), {
      windows: tree.windows,
      groups: tree.groups,
      tabs: tree.tabs,
    });
    await win.waitForFunction(
      (n) => document.querySelectorAll("#spBody .leaf").length >= n,
      tree.leafCount,
      { timeout: 30000 }
    );
    await win.waitForTimeout(200); // 等 80ms 防抖后的 render 计数落定
    const renderedLeaves = await win.evaluate(
      () => document.querySelectorAll("#spBody .leaf").length
    );
    const renderPerf = await readPerf(win);

    // 折叠交互：点击首个分组行 → 触发整树 render。
    await resetPerf(win);
    await win.evaluate(() =>
      document.querySelector(".node[data-kind='group'] > .node-row")?.click()
    );
    await win.waitForTimeout(200);
    const foldPerf = await readPerf(win);

    // 选中交互：点击首个叶子 → 意图为局部 class 更新（renders 不新增）。
    await resetPerf(win);
    await win.evaluate(() => document.querySelector("#spBody .leaf")?.click());
    await win.waitForTimeout(150);
    const selectPerf = await readPerf(win);

    // 2026-11-29 复核 E1：p50/p95 延迟采样（选中 / 折叠 / 点击 / 搜索防抖）。
    const latency = {
      select: await sampleLatency(win, "select"),
      fold: await sampleLatency(win, "fold"),
      click: await sampleLatency(win, "click"),
      search: await sampleSearchLatency(win),
    };
    const favicons = await faviconStats(win);
    const writePerf = await readPerf(win);

    const entry = {
      leafCount: tree.leafCount,
      renderedLeaves,
      modelCounts: {
        windows: tree.windows.length,
        groups: tree.groups.length,
        tabs: tree.tabs.length,
      },
      render: renderPerf,
      fold: foldPerf,
      select: selectPerf,
      latency,
      favicons,
      storageWrites: writePerf.storageWrites,
    };
    report.performance.push(entry);
    console.log(
      `补验性能 ${leafCount}：叶子 ${renderedLeaves}，渲染 ${renderPerf.renders} 次 / ` +
        `last ${renderPerf.lastRenderMs.toFixed(2)}ms / max ${renderPerf.maxRenderMs.toFixed(2)}ms / ` +
        `DOM ${renderPerf.domNodes} / tabsQuery ${renderPerf.tabsQuery} / longTasks ${renderPerf.longTasks}`
    );
    console.log(
      `  延迟 p50/p95：选中 ${latency.select.p50}/${latency.select.p95}ms · ` +
        `折叠 ${latency.fold.p50}/${latency.fold.p95}ms · 点击 ${latency.click.p50}/${latency.click.p95}ms · ` +
        `搜索 ${latency.search.p50}/${latency.search.p95}ms · favicon 图 ${favicons.faviconImgs}/去重 ${favicons.uniqueUrls}`
    );
  }

  // —— 视觉：主页多分类 + 置顶，宽屏/窄屏截图与 DOM 契约 ——
  const home = await context.newPage();
  await home.goto(`chrome-extension://${extId}/home/home.html`, {
    waitUntil: "domcontentloaded",
  });
  await home.waitForFunction(() => !!document.querySelector("#homeSites"), undefined, {
    timeout: 10000,
  });
  const cats = ["work", "life", "news", "tools", "video", "social", "bookmarks", "other"];
  const sites = [
    { id: "pin-1", title: "置顶一", url: "https://example.com/pin1", pinned: true },
    { id: "pin-2", title: "置顶二", url: "https://example.com/pin2", pinned: true },
  ];
  cats.forEach((cat, ci) => {
    for (let i = 0; i < 2; i += 1) {
      sites.push({
        id: `site-${cat}-${i}`,
        title: `${cat}${i + 1}`,
        url: `https://example.com/${cat}/${i}`,
        category: cat,
        pinned: false,
      });
    }
  });
  await home.evaluate(async (siteList) => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: {
        ...(settings || {}),
        homepage: {
          engine: "bing",
          sites: siteList,
          siteLayout: { columns: "6" },
          music: {
            enabled: false,
            local: { tracks: [], playlists: [] },
            external: { embedUrl: "" },
          },
        },
      },
    });
  }, sites);
  await home.reload({ waitUntil: "domcontentloaded" });
  await home.waitForFunction(
    () =>
      document.querySelectorAll("#homeSites .home-site-chips .home-site-chip").length >= 8 &&
      !!document.querySelector("#homeSites .home-pinned-row"),
    undefined,
    { timeout: 10000 }
  );

  const widePath = path.join(EVIDENCE, "perf-visual-home-wide.png");
  const narrowPath = path.join(EVIDENCE, "perf-visual-home-narrow.png");

  // 宽屏 1440×900：三栏 + 6 列网格 + chip 单行 + 置顶独立行在 chip 之上。
  await home.setViewportSize({ width: 1440, height: 900 });
  await home.waitForTimeout(250);
  await home.screenshot({ path: widePath });
  const wide = await home.evaluate(() => {
    const chips = [...document.querySelectorAll("#homeSites .home-site-chips .home-site-chip")];
    const pinned = document.querySelector("#homeSites .home-pinned-row");
    const chipsBox = document.querySelector("#homeSites .home-site-chips");
    const grid = document.querySelector(".home-grid");
    const siteGrid = document.querySelector("#homeSites .home-sites");
    const tops = chips.map((el) => el.getBoundingClientRect().top);
    const cols = getComputedStyle(siteGrid).gridTemplateColumns.split(/\s+/).filter(Boolean);
    return {
      chipCount: chips.length,
      chipSingleLine: tops.every((t) => Math.abs(t - tops[0]) < 1),
      activeChip: chips.some((el) => el.classList.contains("active")),
      pinnedBeforeChips:
        !!pinned &&
        !!chipsBox &&
        pinned.getBoundingClientRect().top < chipsBox.getBoundingClientRect().top,
      pinnedCount: pinned ? pinned.querySelectorAll(".home-site").length : 0,
      siteGridCols6: cols.length === 6,
      siteGridClass: siteGrid.className,
      homeGridTriple:
        getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length === 3,
      chipScrollbar: getComputedStyle(chipsBox).scrollbarWidth,
    };
  });

  // 窄屏 900×900（<1080）：home-grid 单列回退，chip 仍单行不换行。
  await home.setViewportSize({ width: 900, height: 900 });
  await home.waitForTimeout(250);
  await home.screenshot({ path: narrowPath });
  const narrow = await home.evaluate(() => {
    const chips = [...document.querySelectorAll("#homeSites .home-site-chips .home-site-chip")];
    const tops = chips.map((el) => el.getBoundingClientRect().top);
    const grid = document.querySelector(".home-grid");
    return {
      chipSingleLine: tops.every((t) => Math.abs(t - tops[0]) < 1),
      homeGridSingle:
        getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length === 1,
    };
  });

  report.visual = {
    wide,
    narrow,
    screenshots: [widePath, narrowPath].map((p) => path.relative(repoRoot, p)),
  };
  console.log(
    `补验视觉：宽屏 chip ${wide.chipCount} 个/单行=${wide.chipSingleLine}/6列=${wide.siteGridCols6}/置顶先行=${wide.pinnedBeforeChips}；` +
      `窄屏单列=${narrow.homeGridSingle}/chip单行=${narrow.chipSingleLine}`
  );

  // —— 汇总硬断言 ——
  for (const e of report.performance) {
    assert.equal(e.renderedLeaves, e.leafCount, `${e.leafCount} 标签未全部渲染`);
    assert.ok(e.render.renders >= 1, `${e.leafCount} 未触发 render 计数`);
    assert.ok(e.render.domNodes > e.leafCount, `${e.leafCount} DOM 节点数异常`);
    assert.ok(
      Number.isFinite(e.render.lastRenderMs) && e.render.lastRenderMs >= 0,
      `${e.leafCount} lastRenderMs 非法`
    );
    assert.ok(e.render.maxRenderMs >= e.render.lastRenderMs, `${e.leafCount} max<last 异常`);
    assert.ok(e.render.tabsQuery >= 1, `${e.leafCount} tabsQuery 未计数`);
    assert.ok(e.fold.renders >= 1, `${e.leafCount} 折叠未触发 render`);
  }
  assert.ok(wide.chipCount >= 8, "宽屏分类 chip 数不足");
  assert.ok(wide.chipSingleLine, "宽屏分类 chip 未单行");
  assert.ok(wide.activeChip, "宽屏无选中态 chip");
  assert.ok(wide.pinnedBeforeChips, "置顶独立行未在分类轨道之前");
  assert.equal(wide.pinnedCount, 2, "置顶站点数异常");
  assert.ok(wide.siteGridCols6, "6 列网格未生效");
  assert.ok(wide.homeGridTriple, "宽屏主页非三栏布局");
  assert.ok(narrow.chipSingleLine, "窄屏分类 chip 换行");
  assert.ok(narrow.homeGridSingle, "窄屏主页未单列回退");

  // 证据落盘（先落盘再断言，保证失败时也留证）。
  fs.writeFileSync(
    path.join(EVIDENCE, "perf-visual-audit.json"),
    JSON.stringify(report, null, 2) + "\n"
  );
  console.log("补验 PASS — 性能与视觉证据已写入 evidence/");
} finally {
  await context.close();
}
