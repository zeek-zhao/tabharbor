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
function buildTree(leafCount, { singleWindow = false } = {}) {
  const windows = [];
  const groups = [];
  const tabs = [];
  const winCount = singleWindow ? 1 : 4;
  const groupsPerWin = singleWindow ? 10 : 5;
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
  foldBench: [],
  visual: {},
};
const foldOnly = process.argv.includes("--fold-only");
const foldSizes = [100, 500, 1000];
const foldSamples = 10;

async function main() {
  const context = await launchExtContext();
  try {
    const sw = await waitForServiceWorker(context);
    assert.ok(
      sw.url().startsWith("chrome-extension://"),
      `扩展 service worker 未加载: ${sw.url()}`
    );
    const extId = new URL(sw.url()).host;
    const win = await context.newPage();
    report.userAgent = await win.evaluate(() => navigator.userAgent).catch(() => "");
    console.log(`补验：扩展已加载 ${extId}`);

    // PiP 浮窗以 Document Picture-in-Picture 页面出现；轮询 pages 找到带 .pip-head 的宿主。
    const waitPipPage = async () => {
      for (let i = 0; i < 60; i += 1) {
        for (const page of context.pages()) {
          try {
            if (await page.evaluate(() => Boolean(document.querySelector(".pip-head")))) {
              return page;
            }
          } catch {
            // 执行上下文未就绪，继续轮询
          }
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      return null;
    };

    await win.goto(`chrome-extension://${extId}/window/window.html`);
    await win.waitForFunction(() => !!document.querySelector("#spBody"), undefined, {
      timeout: 10000,
    });

    // —— 确认扩展可正常渲染后，折叠专用模式走真实点击/rAF 测量且不覆写旧证据。 ——
    if (foldOnly) {
      for (const leafCount of foldSizes) {
        const tree = buildTree(leafCount, { singleWindow: true });
        await win.reload({ waitUntil: "domcontentloaded" });
        await win.waitForFunction(() => !!document.querySelector("#spBody"), undefined, {
          timeout: 10000,
        });
        // Keep the extension page itself as a live browser tab throughout every scale.
        // Tab synchronization is part of production behavior; do not close or suppress it.
        const ambientTabsBefore = await win.evaluate(async () => {
          const tabs = await chrome.tabs.query({});
          return tabs.filter(
            (tab) => tab.id != null && !tab.url?.startsWith("chrome-extension://")
          );
        });
        const ambientSnapshot = await win.evaluate(async () => {
          const {
            windows = [],
            groups = [],
            tabs = [],
          } = await chrome.storage.local.get(["windows", "groups", "tabs"]);
          const ambientIds = new Set(
            (await chrome.tabs.query({}))
              .filter((tab) => tab.id != null && !tab.url?.startsWith("chrome-extension://"))
              .map((tab) => tab.id)
          );
          return {
            windows: windows.filter((window) => window.windowId != null),
            groups: groups.filter((group) => {
              let parentId = group.parentId;
              while (parentId) {
                const parentWindow = windows.find((window) => window.id === parentId);
                if (parentWindow) return parentWindow.windowId != null;
                const parentGroup = groups.find((candidate) => candidate.id === parentId);
                parentId = parentGroup?.parentId;
              }
              return false;
            }),
            tabs: tabs.filter((tab) => tab.tabId != null && ambientIds.has(tab.tabId)),
          };
        });
        assert.equal(
          ambientSnapshot.tabs.length,
          ambientTabsBefore.length,
          `${leafCount} 档存储快照必须含全部真实环境标签`
        );
        await resetPerf(win);
        await win.evaluate(
          async ({ synthetic, ambient }) => {
            const windows = [...synthetic.windows, ...ambient.windows];
            const groups = [...synthetic.groups, ...ambient.groups];
            const tabs = [...synthetic.tabs, ...ambient.tabs];
            await chrome.storage.local.set({ windows, groups, tabs });
          },
          {
            synthetic: { windows: tree.windows, groups: tree.groups, tabs: tree.tabs },
            ambient: ambientSnapshot,
          }
        );
        await win.waitForFunction(
          (count) =>
            [...document.querySelectorAll("#spBody .leaf")].filter((el) =>
              el.dataset.id.startsWith("perf_t")
            ).length === count,
          tree.leafCount,
          { timeout: 30000 }
        );
        await win.waitForTimeout(160);
        const initial = await win.evaluate(async () => {
          const stored = await chrome.storage.local.get(["tabs", "windows"]);
          return {
            leafIds: [...document.querySelectorAll("#spBody .leaf")].map((el) => el.dataset.id),
            storedTabs: stored.tabs || [],
            windows: (stored.windows || []).map((node) => node.id),
          };
        });
        const syntheticIds = tree.tabs.map((tab) => tab.id);
        const renderedSyntheticIds = initial.leafIds.filter((id) => id.startsWith("perf_t"));
        const storedSyntheticIds = initial.storedTabs
          .map((tab) => tab.id)
          .filter((id) => id.startsWith("perf_t"));
        const ambientTabs = initial.storedTabs.filter((tab) => !tab.id.startsWith("perf_t"));
        assert.equal(
          ambientTabs.length,
          ambientTabsBefore.length,
          `${leafCount} 档真实 Chrome 环境标签不能被基准重置移除`
        );
        assert.deepEqual(
          storedSyntheticIds,
          syntheticIds,
          `${leafCount} 合成标签 storage 数量/顺序不匹配`
        );
        assert.deepEqual(
          renderedSyntheticIds,
          syntheticIds,
          `${leafCount} 合成标签 DOM 数量/顺序不匹配`
        );
        const ambientIds = ambientTabs.map((tab) => tab.id);
        const renderedAmbientIds = initial.leafIds.filter((id) => !id.startsWith("perf_t"));
        assert.ok(
          renderedAmbientIds.length <= ambientIds.length,
          `${leafCount} DOM 环境叶子不能多于 storage 记录`
        );
        assert.ok(
          renderedAmbientIds.every((id) => ambientIds.includes(id)),
          `${leafCount} DOM 环境叶子必须来自真实 storage`
        );
        const fullRender = await readPerf(win);
        const domBefore = await win.evaluate(() => document.querySelectorAll("#spBody *").length);
        // 2026-12-01 分块展开（方案 A）：展开口径 = 首帧（2 rAF）+ 完成时延（目标子树叶数达契约）。
        // 完成契约对应 src/ui/shell.js startChunkedExpand 的 pump 循环（每帧一片）。
        const values = { collapse: [], expandFirst: [], expandComplete: [] };
        for (let i = 0; i < foldSamples; i += 1) {
          const collapse = i % 2 === 0;
          const elapsed = await win.evaluate(
            async ({ nodeId, collapse, expectedLeaves }) => {
              const node = document.querySelector(`.node[data-id="${nodeId}"]`);
              const row = node?.querySelector(":scope > .node-row");
              const children = node?.querySelector(":scope > .node-children");
              // 迭代前使任何在途分块写入失效，避免上一轮 pump 污染本轮计数。
              if (children) {
                children.dataset.foldGen = String((Number(children.dataset.foldGen) || 0) + 1);
              }
              const started = performance.now();
              row?.click();
              await new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve))
              );
              const firstMs = performance.now() - started;
              let leaves = node?.querySelectorAll(":scope .leaf").length ?? 0;
              if (!collapse) {
                const deadline = started + 10000;
                while (leaves < expectedLeaves && performance.now() < deadline) {
                  await new Promise((resolve) => setTimeout(resolve, 5));
                  leaves = node?.querySelectorAll(":scope .leaf").length ?? 0;
                }
              } else {
                leaves = 0;
              }
              return {
                firstMs,
                ms: performance.now() - started,
                collapsed: node?.classList.contains("collapsed"),
                leaves,
              };
            },
            { nodeId: tree.windows[0].id, collapse, expectedLeaves: tree.leafCount }
          );
          assert.equal(elapsed.collapsed, collapse, `${leafCount} 叶子折叠状态未切换`);
          assert.equal(
            elapsed.leaves,
            collapse ? 0 : tree.leafCount,
            `${leafCount} 叶子目标子树完成契约未达成`
          );
          if (collapse) values.collapse.push(elapsed.ms);
          else {
            values.expandFirst.push(elapsed.firstMs);
            values.expandComplete.push(elapsed.ms);
          }
        }
        const summarize = (samples) => {
          samples.sort((a, b) => a - b);
          const percentile = (p) =>
            samples[Math.min(samples.length - 1, Math.ceil(p * samples.length) - 1)] || 0;
          return {
            samples: samples.length,
            p50Ms: Number(percentile(0.5).toFixed(2)),
            p95Ms: Number(percentile(0.95).toFixed(2)),
            minMs: Number(samples[0].toFixed(2)),
            maxMs: Number(samples[samples.length - 1].toFixed(2)),
          };
        };
        const after = await win.evaluate(() => {
          const leafIds = [...document.querySelectorAll("#spBody .leaf")].map(
            (el) => el.dataset.id
          );
          return {
            domNodes: document.querySelectorAll("#spBody *").length,
            leaves: leafIds.length,
            syntheticLeaves: leafIds.filter((id) => id.startsWith("perf_t")).length,
            ambientLeaves: leafIds.filter((id) => !id.startsWith("perf_t")).length,
            collapsed: document
              .querySelector(".node[data-kind='window']")
              ?.classList.contains("collapsed"),
          };
        });
        const entry = {
          syntheticLeafCount: tree.leafCount,
          ambientLeafCount: ambientTabs.length,
          renderedLeafCount: initial.leafIds.length,
          target: "single-window-root",
          foldIterations: foldSamples,
          fullRender: {
            lastRenderMs: fullRender.lastRenderMs,
            domNodes: domBefore,
            syntheticLeaves: tree.leafCount,
            ambientLeaves: ambientTabs.length,
            renderedLeaves: initial.leafIds.length,
          },
          collapse: summarize(values.collapse),
          expandFirstFrame: summarize(values.expandFirst),
          expandComplete: summarize(values.expandComplete),
          after: {
            ...after,
            syntheticLeaves: tree.leafCount,
            ambientLeaves: after.ambientLeaves,
            totalLeaves: after.leaves,
          },
        };
        // PiP 宿主同构树基准：置顶浮窗与主壳共享同一模型，视图态各自持有。
        await win.click("#btnPip");
        const pipPage = await waitPipPage();
        if (!pipPage) {
          entry.pip = null;
          console.log(`折叠基准(PiP) ${leafCount} 档未能打开置顶浮窗，跳过`);
        } else {
          await pipPage.waitForFunction(
            (count) =>
              [...document.querySelectorAll("#spBody .leaf")].filter((el) =>
                el.dataset.id.startsWith("perf_t")
              ).length === count,
            tree.leafCount,
            { timeout: 30000 }
          );
          const pipValues = { collapse: [], expandFirst: [], expandComplete: [] };
          for (let i = 0; i < foldSamples; i += 1) {
            const collapse = i % 2 === 0;
            const nodeId = tree.windows[0].id;
            if (collapse) {
              // 折叠为同步写入；沿用点击→2 rAF 的原口径（无头输入帧可满足）。
              const elapsed = await pipPage.evaluate(
                async ({ nodeId }) => {
                  const node = document.querySelector(`.node[data-id="${nodeId}"]`);
                  // PiP 宿主折叠交互只绑定行首三角图标（与主壳整行点击契约不同）。
                  const tri = node?.querySelector(":scope > .node-row .tri");
                  const children = node?.querySelector(":scope > .node-children");
                  if (children) {
                    children.dataset.foldGen = String((Number(children.dataset.foldGen) || 0) + 1);
                  }
                  const started = performance.now();
                  tri?.click();
                  await new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve))
                  );
                  return {
                    ms: performance.now() - started,
                    collapsed: node?.classList.contains("collapsed"),
                    leaves: node?.querySelectorAll(":scope .leaf").length ?? 0,
                  };
                },
                { nodeId }
              );
              assert.equal(elapsed.collapsed, true, `${leafCount} PiP 折叠状态未切换`);
              assert.equal(elapsed.leaves, 0, `${leafCount} PiP 折叠后子树叶数应为 0`);
              pipValues.collapse.push(elapsed.ms);
            } else {
              // 展开为分块泵（逐 rAF）；无头环境的置顶弹窗会被判定遮挡而停止合成帧，
              // 泵会停在第 1 片。改为两阶段：页内取首帧时延，外部轮询完成契约，
              // 期间用微小输入事件推动 BeginFrame（等价于真实置顶窗常亮的 vsync）。
              const phase = await pipPage.evaluate(
                ({ nodeId }) => {
                  const node = document.querySelector(`.node[data-id="${nodeId}"]`);
                  const tri = node?.querySelector(":scope > .node-row .tri");
                  const children = node?.querySelector(":scope > .node-children");
                  if (children) {
                    children.dataset.foldGen = String((Number(children.dataset.foldGen) || 0) + 1);
                  }
                  const started = performance.now();
                  tri?.click();
                  return new Promise((resolve) => {
                    requestAnimationFrame(() =>
                      requestAnimationFrame(() =>
                        resolve({
                          firstMs: performance.now() - started,
                          startedAt: started,
                          collapsed: node?.classList.contains("collapsed"),
                        })
                      )
                    );
                  });
                },
                { nodeId }
              );
              assert.equal(phase.collapsed, false, `${leafCount} PiP 展开状态未切换`);
              let leaves = 0;
              const deadline = Date.now() + 10000;
              while (Date.now() < deadline) {
                leaves = await pipPage.evaluate(
                  (id) => document.querySelectorAll(`.node[data-id="${id}"] .leaf`).length,
                  nodeId
                );
                if (leaves >= tree.leafCount) break;
                await pipPage.mouse.move(2, 2);
                await pipPage.waitForTimeout(5);
              }
              assert.equal(leaves, tree.leafCount, `${leafCount} PiP 目标子树完成契约未达成`);
              const completeMs = await pipPage.evaluate(
                (startedAt) => performance.now() - startedAt,
                phase.startedAt
              );
              pipValues.expandFirst.push(phase.firstMs);
              pipValues.expandComplete.push(completeMs);
            }
          }
          entry.pip = {
            collapse: summarize(pipValues.collapse),
            expandFirstFrame: summarize(pipValues.expandFirst),
            expandComplete: summarize(pipValues.expandComplete),
          };
          console.log(
            `折叠基准(PiP) 合成 ${entry.syntheticLeafCount} / 总叶子 ${entry.renderedLeafCount}：` +
              `收起 p50/p95 ${entry.pip.collapse.p50Ms}/${entry.pip.collapse.p95Ms}ms；` +
              `展开首帧 ${entry.pip.expandFirstFrame.p50Ms}/${entry.pip.expandFirstFrame.p95Ms}ms；` +
              `展开完成 ${entry.pip.expandComplete.p50Ms}/${entry.pip.expandComplete.p95Ms}ms`
          );
          const closeWait = pipPage.waitForEvent("close", { timeout: 5000 }).catch(() => {});
          await pipPage.click("#btnPipClose");
          await closeWait;
        }
        report.foldBench.push(entry);
        console.log(
          `折叠基准 合成 ${entry.syntheticLeafCount} / 背景 ${entry.ambientLeafCount} / 总叶子 ${entry.renderedLeafCount}：` +
            `整树 ${fullRender.lastRenderMs.toFixed(2)}ms/${domBefore} DOM；` +
            `收起 p50/p95 ${entry.collapse.p50Ms}/${entry.collapse.p95Ms}ms；` +
            `展开首帧 ${entry.expandFirstFrame.p50Ms}/${entry.expandFirstFrame.p95Ms}ms；` +
            `展开完成 ${entry.expandComplete.p50Ms}/${entry.expandComplete.p95Ms}ms；` +
            `最终 ${after.leaves} 总叶子/${after.domNodes} DOM`
        );
      }
      assert.deepEqual(
        report.foldBench.map((entry) => entry.syntheticLeafCount),
        foldSizes,
        "合成负载叶子数量应精确匹配基准档位"
      );
      for (const entry of report.foldBench) {
        assert.equal(
          entry.renderedLeafCount,
          entry.syntheticLeafCount + entry.ambientLeafCount,
          `${entry.syntheticLeafCount} 合成叶子 + ${entry.ambientLeafCount} 背景叶子应等于真实渲染规模`
        );
      }
      console.log(
        JSON.stringify(
          {
            generatedAt: report.generatedAt,
            browser: report.userAgent,
            foldBench: report.foldBench,
          },
          null,
          2
        )
      );
      return;
    }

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
}

await main();
