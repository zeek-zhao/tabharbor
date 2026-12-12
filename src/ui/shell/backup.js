// ============================================================================
// src/ui/shell/backup.js —— 备份/导入导出域（R6-PR5 自 shell.js G1~G6 出仓）
// ----------------------------------------------------------------------------
// 方案书：docs/refactor/2026-12-12_r6-plan.md §1.3（G 区）/ §4 PR-5 / §3.2 pin 随迁。
// 切片对应（原 shell.js 2110 行态）：G1 syncBackupFields(1636-1663)、G2 GitHub 加速
// 面板装配与转发(1665-1676)、G3 refreshBackups(1677-1690)、G5 bindBackupControls
// (1693-2024)、G6 主宿主绑定入口(2025，留薄壳装配段调用)。
// 依赖注入：唯一 import 依赖为 shell/context.js（注册表），core/*、assets/* 为单向
// 公共依赖；宿主换绑键（m/settings）一律经 deps getter 活读 / setter 换绑。
// ============================================================================
import * as store from "../../core/repository.js";
import { createGhProxyPanel } from "../gh-proxy-panel.js";
import * as homepage from "../../core/homepage.js";
import * as io from "../../core/import-export.js";
import { extendShellContext } from "./context.js";

/**
 * 创建备份/导入导出域（R6-PR5：自 shell.js bootShell 闭包下沉，单份实现）。
 *
 * @param {object} deps shell/* 共享上下文注册表（createShellContext 产物）。
 *   消费键：m/settings（可重绑，getter 活读 / setter 换绑）、mainHost、chrome、
 *   toast、say、syncSettingRows/saveSettingsPatch（panels 产物）、refreshOpen/
 *   applyOpenState（tree 产物）。io 为 core 单向公共依赖，模块直接 import。
 * @returns {{syncBackupFields, syncGhProxyFields, refreshGhProxyState,
 *   refreshBackups, bindBackupControls}} 备份域产物（薄壳与 shell/pip.js 装配消费）。
 */
export function createBackup(deps) {
  // chrome 为扩展页全局（原 shell.js 同款读法，注册表不含该键）；toast/say/mainHost 经注册表。
  const { toast, say, mainHost } = deps;
  // ---- 备份与导入导出（D6：原型 opt-row 面板） ----
  const syncBackupFields = (host = mainHost) => {
    deps.syncSettingRows(host); // 备份目标 opt-row 选中态（R7：backupTarget 记录上次目标/定时依赖）
    // U6（2026-11-24 UI 审计）：两张卡片配置区默认折叠，由「配置备份」按钮展开；
    // 这里不再按 backupTarget 抢先展开，避免打开设置时暴露配置/密码框。
    // M8/B5/Q3：Gist 字段（去 repo/branch/path）
    for (const [id, key, fallback] of [
      ["ghToken", "ghToken", ""],
      ["ghGistId", "ghGistId", ""],
      ["ghDesc", "ghDesc", "TabHarbor encrypted backup"],
      ["ghFileName", "ghFileName", "tabharbor-backup.tbh"],
    ]) {
      const field = host.root.querySelector(`#${id}`);
      if (field && host.doc.activeElement !== field) field.value = deps.settings[key] || fallback;
    }
    const frequency = host.root.querySelector("#ghBackupFreq");
    // 2026-11-25 备份重构：定时备份恢复可用（login 派生密码，不落盘）——显示真实配置值。
    if (frequency && host.doc.activeElement !== frequency)
      frequency.value = deps.settings.ghBackupFreq || "off";
    const priv = host.root.querySelector("#ghPrivate");
    if (priv) priv.classList.toggle("on", deps.settings.ghPrivate !== false);
    // 本地加密开关：从备份目标派生（默认明文），并同步密码框显隐。
    const enc = host.root.querySelector("#localEncrypt");
    if (enc) enc.classList.toggle("on", deps.settings.localBackupEncrypted === true);
    const pwdRow = host.root.querySelector("#localPwdRow");
    if (pwdRow) pwdRow.classList.toggle("hidden", deps.settings.localBackupEncrypted !== true);
    // 2026-12-04：GitHub 加速分区与备份卡片同一套同步入口（打开设置 / 设置变更 / PiP 建宿主）。
    syncGhProxyFields(host);
  };

  // ---- GitHub 加速（v0.6.0 §4.2：DOM 逻辑已抽到 gh-proxy-panel.js 工厂）----
  // 纯函数层在 core/gh-proxy.js（BDD 直测）；本模块只装配依赖并持有面板实例。
  // 语义别名链已由 R5-P1 收敛（方案书 §3.2 备注）：saveSettingsPatch 为 panels.js
  // 产物经 ctx 登记，这里直接消费，勿在此重复实现。
  const ghPanel = createGhProxyPanel({
    getSettings: () => deps.settings,
    chrome,
    toast,
    saveSettingsPatch: deps.saveSettingsPatch,
    mainHost,
  });
  const syncGhProxyFields = (host = mainHost) => ghPanel.syncGhProxyFields(host);
  const refreshGhProxyState = (host = mainHost) => ghPanel.refreshGhProxyState(host);
  const bindGhProxyControls = (host) => ghPanel.bindGhProxyControls(host);
  const refreshBackups = async (host = mainHost) => {
    const list = host.root.querySelector("#backupList");
    if (!list) return;
    const backups = await io.getBackupList(chrome);
    list.replaceChildren(
      ...backups.map((item) => {
        const option = host.doc.createElement("option");
        option.value = item.id;
        const kind = item.encrypted === false ? "明文" : "加密";
        option.textContent = `${item.ts} · ${item.count} 条 · ${kind} · ${item.filename}`;
        return option;
      })
    );
  };
  // U6（2026-11-24 UI 审计）：「配置备份」按钮展开对应卡片配置项（先配置、后确认）。
  // 备份与导入导出控件——宿主化，主页面与 PiP 共用同一套绑定（P0-1）。
  const bindBackupControls = (host) => {
    const r = host.root;
    r.querySelectorAll("[data-backup-expand]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.backupExpand === "github" ? "#ghBackupSub" : "#localBackupSub";
        const other = btn.dataset.backupExpand === "github" ? "#localBackupSub" : "#ghBackupSub";
        const sub = r.querySelector(target);
        if (sub) sub.classList.toggle("hidden");
        const sibling = r.querySelector(other);
        if (sibling) sibling.classList.add("hidden");
      });
    });
    // D6：导入入口（自动嗅探）通过隐藏文件输入。
    // 2026-11-25：btnImportLocal / btnImportHtml 复用同一文件输入 + 内容嗅探，
    // 用 data-import 属性标记来源，但后端始终按内容识别，不让用户先选格式。
    r.querySelectorAll("[data-import]").forEach((btn) => {
      btn.addEventListener("click", () => r.querySelector("#importFile")?.click());
    });
    r.querySelector("#btnImportLocal")?.addEventListener("click", () => {
      r.querySelector("#importFile")?.click();
    });
    r.querySelector("#btnImportHtml")?.addEventListener("click", () => {
      r.querySelector("#importFile")?.click();
    });
    // 本地加密开关：切换密码框显隐，并记录偏好（仅开关状态，不存密码）。
    r.querySelector("#localEncrypt")?.addEventListener("click", async (event) => {
      const sw = event.currentTarget;
      sw.classList.toggle("on");
      const on = sw.classList.contains("on");
      const pwdRow = r.querySelector("#localPwdRow");
      if (pwdRow) pwdRow.classList.toggle("hidden", !on);
      try {
        deps.settings = await store.saveSettings({ localBackupEncrypted: on });
        deps.m.settings = deps.settings;
      } catch {
        /* 开关状态仅影响本次会话，不阻断备份 */
      }
    });
    r.querySelector("#importFile")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        // R2（m10454）：导入不做全量替换——解析后的内容合并为单个「导入书签」
        // 新窗口（含内部层级），当前树数据/设置/回收站全部保留；导入的窗口
        // 可整体拖出内容/拖入分组/删除，与普通窗口一致。
        // B3（2026-11-24）：按内容嗅探格式，不按文件后缀——误命名文件也能正确识别。
        let imported;
        const text = await file.text();
        const sniffed = io.sniffImport(text);
        if (sniffed.kind === "linkmap") {
          imported = await io.importLinkMap(sniffed.data);
        } else if (sniffed.kind === "json") {
          // 纯书签树 JSON（无完整快照标记）：容错解析（只需三层树，缺 settings/trash 补空），
          // 合并为「导入书签」窗口，不覆盖设置/回收站。
          imported = await io.parseBookmarkTree(sniffed.data, { settings: deps.settings });
        } else if (sniffed.kind === "full-snapshot") {
          // 2026-11-25 P0：完整明文 JSON 快照 → 结构校验 → 二次确认 → 全量覆盖
          // （树 + 回收站 + 设置 + 主页配置），不再误走合并导入、不再丢失 settings/trash。
          let restored;
          try {
            restored = await io.importJSON(sniffed.data, deps.m);
          } catch (err) {
            say("完整快照校验失败：" + io.describeRestoreError(err));
            return;
          }
          if (
            !window.confirm(
              "这是完整快照（含书签树、回收站、设置和主页配置）。导入将全量覆盖当前数据，是否继续？"
            )
          )
            return;
          await store.saveModel(restored);
          deps.m = restored;
          if (restored.settings) deps.settings = await store.saveSettings(restored.settings);
          await deps.applyOpenState();
          await deps.refreshOpen();
          // v0.5.2（P1）：导出文件自 0.5.2 起剔除 ghToken，恢复后需用户重新填写。
          // say 覆盖 status 文本，提示须合并进同一句，不能分两次调用冲掉主文案。
          const tokenTip1 = !restored.settings?.ghToken
            ? "；Token 未随备份导出，请重新填写 GitHub Token"
            : "";
          say("完整快照已恢复（全量覆盖，含回收站、设置与主页配置）" + tokenTip1);
          return;
        } else if (sniffed.kind === "html") {
          imported = await io.importHTML(text, deps.m);
        } else if (sniffed.kind === "homepage") {
          // M9/Q1：主页配置导入不解释格式、不弹格式选择；只保留一次破坏性覆盖确认，
          // 确认后整体覆盖当前搜索引擎、自定义引擎、常用网址和壁纸配置（不合并）。
          if (
            !window.confirm(
              "导入将整体覆盖当前搜索引擎、自定义引擎、常用网址与壁纸配置，是否继续？"
            )
          )
            return;
          const cfg = homepage.importHomepageConfig(text);
          deps.settings = await store.saveSettings({ homepage: cfg });
          deps.m.settings = deps.settings;
          say("主页配置已导入并整体覆盖");
          return;
        } else if (sniffed.kind === "encrypted-backup") {
          // R1/Q2：通用「导入数据」识别到加密备份 → 先输密码 → 解密校验 → 全量覆盖确认 → 才写库。
          const password = window.prompt("这是加密备份快照。输入备份密码以解密：");
          if (!password) {
            say("已取消导入（密码不能为空）");
            return;
          }
          // 先解密 + validateTree 校验；失败在此抛出，绝不写库（R9 失败原因可理解）
          let restored;
          try {
            restored = await io.restoreSealedSnapshot(text, password, deps.m);
          } catch (err) {
            say("恢复快照失败：" + io.describeRestoreError(err));
            return;
          }
          if (
            !window.confirm(
              "解密校验通过。导入将全量覆盖当前书签树、回收站、设置和主页配置，是否继续？"
            )
          )
            return;
          await store.saveModel(restored);
          deps.m = restored;
          if (restored.settings) deps.settings = await store.saveSettings(restored.settings);
          await deps.applyOpenState();
          await deps.refreshOpen();
          // v0.5.2（P1）：加密备份也剔除了 ghToken，恢复后需用户重新填写（合并进同一句）。
          const tokenTip2 = !restored.settings?.ghToken
            ? "；Token 未随备份导出，请重新填写 GitHub Token"
            : "";
          say("加密备份已恢复（全量覆盖，含主页配置）" + tokenTip2);
          return;
        } else {
          throw new Error("无法识别的导入内容（应为 JSON、HTML 书签、主页配置或加密备份）");
        }
        const win = io.mergeAsImportedWindow(deps.m, imported);
        await store.saveModel(deps.m);
        await deps.refreshOpen();
        const n = imported.tabs.length + imported.groups.length;
        say(`导入完成：「${win.title}」窗口已新增（${n} 个节点）`);
      } catch (error) {
        say("导入失败：" + error.message);
      } finally {
        event.target.value = "";
      }
    });
    // U6/Q3（2026-11-24 UI 审计）：本地备份「先配置后确认」——密码在展开的卡片里填写，
    // 点「本地备份」确认后才执行；密码不落盘、不进文件、不写日志、不做会话暂存。
    r.querySelector("#btnBackupNow")?.addEventListener("click", async () => {
      try {
        const encrypted = r.querySelector("#localEncrypt")?.classList.contains("on") === true;
        const password = r.querySelector("#localBackupPwd")?.value || "";
        if (encrypted && !password) {
          say("请先填写本地备份密码，或关闭加密导出明文快照");
          return;
        }
        // 2026-11-25：本地完整快照，加密可选（明文 .json / 加密 .tbh）。
        const result = await io.exportLocalSnapshot(
          deps.m,
          deps.settings,
          chrome.downloads,
          chrome,
          {
            encrypted,
            password,
          }
        );
        const pwdInput = r.querySelector("#localBackupPwd");
        if (pwdInput) pwdInput.value = ""; // 用完即清，不暂存
        await refreshBackups();
        say(
          encrypted
            ? "已创建加密快照并下载（.tbh，恢复需输入密码）"
            : `已导出明文完整快照：${result.filename}（含敏感标题与网址，请妥善保存）`
        );
      } catch (error) {
        say("备份失败：" + io.describeRestoreError(error));
      }
    });
    // Q3（2026-11-24 UI 审计）：GitHub 备份两步流程第二步——
    // 第一步「保存并校验配置」成功后，才允许单独点「确认备份」上传加密完整包。
    r.querySelector("#btnBackupGithub")?.addEventListener("click", async () => {
      try {
        if (!deps.settings.ghToken) {
          say("请先在配置卡片点击「保存并校验配置」并完成授权");
          return;
        }
        // 2026-11-25：加密密码自动取 GitHub login（GET /user），无需手动填写、不落盘。
        const result = await io.runAutoBackup(chrome, deps.m, deps.settings);
        if (result.gistId && result.gistId !== deps.settings.ghGistId) {
          deps.settings = await store.saveSettings({ ghGistId: result.gistId });
          deps.m.settings = deps.settings;
          syncBackupFields(host);
        }
        say(
          `加密快照已备份到私有 Gist：${result.gistId}（密码由 GitHub 登录名 + 本机随机盐派生，盐未上传）`
        );
        // 首次备份生成了盐：core 层已持久化，这里用真实盐刷新内存 settings，
        // 避免下次「保存并校验配置」写回旧 settings 时把盐覆盖掉。
        if (result?.saltGenerated && result?.salt) {
          deps.settings = await store.saveSettings({ ghBackupSalt: result.salt });
          deps.m.settings = deps.settings;
        }
      } catch (error) {
        say("备份失败：" + io.describeRestoreError(error));
      }
    });
    // 2026-11-25：从 GitHub Gist 恢复——GET Gist → owner.login 解密 → 校验 → 全量覆盖确认。
    r.querySelector("#btnRestoreGithub")?.addEventListener("click", async () => {
      try {
        if (!deps.settings.ghToken || !deps.settings.ghGistId) {
          say("请先完成 Gist 配置（Token 与 Gist ID）");
          return;
        }
        let restored;
        try {
          restored = await io.restoreFromGist(chrome, deps.settings);
        } catch (err) {
          // P2（2026-11-25）：按结构化 code 判断，而非脆弱的中文文案匹配。
          if (err?.code === "legacy-password-required") {
            const old = window.prompt("GitHub 登录名无法解密该 Gist，请输入此备份的旧密码：");
            if (!old) {
              say("已取消恢复");
              return;
            }
            restored = await io.restoreFromGist(chrome, deps.settings, globalThis.fetch, old);
          } else {
            throw err;
          }
        }
        if (
          !window.confirm(
            "解密校验通过。恢复将全量覆盖当前书签树、回收站、设置和主页配置，是否继续？"
          )
        )
          return;
        await store.saveModel(restored);
        deps.m = restored;
        if (restored.settings) deps.settings = await store.saveSettings(restored.settings);
        await deps.applyOpenState();
        await deps.refreshOpen();
        say(
          restored.usedFallback
            ? "已从 Gist 恢复（旧密码兜底，全量覆盖）"
            : "已从 Gist 恢复（全量覆盖）"
        );
      } catch (error) {
        say("从 GitHub 恢复失败：" + io.describeRestoreError(error));
      }
    });
    // Q5：独立明文 HTML 书签导出（不属于加密备份，方便导入其他浏览器）
    r.querySelector("#btnExportBookmarksHtml")?.addEventListener("click", async () => {
      try {
        const result = await io.exportBookmarksHtml(deps.m, chrome.downloads);
        say("明文书签已导出：" + result.filename);
      } catch (error) {
        say("导出失败：" + error.message);
      }
    });
    const saveGitHubSettings = async (patch) => {
      try {
        deps.settings = await store.saveSettings(patch);
        deps.m.settings = deps.settings;
        syncBackupFields();
        say("GitHub 备份设置已保存");
      } catch (error) {
        say("设置保存失败：" + error.message);
      }
    };
    r.querySelector("#ghBackupFreq")?.addEventListener(
      "change",
      (event) => void saveGitHubSettings({ ghBackupFreq: event.target.value })
    );
    r.querySelector("#btnAuthorizeGithub")?.addEventListener("click", async () => {
      try {
        const patch = {
          ghToken: r.querySelector("#ghToken")?.value.trim() || "",
          ghGistId: r.querySelector("#ghGistId")?.value.trim() || "",
          ghDesc: r.querySelector("#ghDesc")?.value.trim() || "TabHarbor encrypted backup",
          ghFileName: r.querySelector("#ghFileName")?.value.trim() || "tabharbor-backup.tbh",
          ghPrivate: r.querySelector("#ghPrivate")
            ? r.querySelector("#ghPrivate").classList.contains("on")
            : true,
          backupTarget: "github",
        };
        if (!patch.ghToken) {
          say("请填写 GitHub 访问令牌（用于创建私有 Gist）");
          return;
        }
        const granted = await chrome.permissions.request({ origins: ["https://api.github.com/*"] });
        if (!granted) {
          say("未授予 GitHub 权限；未开始备份");
          return;
        }
        await saveGitHubSettings(patch);
        // 2026-11-25：第一步只保存并校验配置；加密密码自动取 GitHub login，无需手填。
        // B10/R8：明确提示 Token 明文保存在本机扩展存储。
        say(
          "Gist 配置已保存并校验通过（Token 以明文保存在本机，请勿在公用设备使用）；加密密码自动使用 GitHub 登录名，现在可点「备份到 GitHub」"
        );
      } catch (error) {
        say("GitHub 配置校验失败：" + io.describeRestoreError(error));
      }
    });
    r.querySelector("#btnRestoreBackup")?.addEventListener("click", async () => {
      const backupId = r.querySelector("#backupList")?.value;
      if (!backupId) {
        say("请先选择一个本地快照");
        return;
      }
      if (!window.confirm("恢复会全量替换当前树数据与设置（含主页配置），是否继续？")) return;
      // 2026-11-25：按条目 encrypted 决定是否要密码——明文条目直接恢复，加密条目才提示。
      // 先读列表元信息判断；密码不落盘、不暂存。
      let password = "";
      const meta = (await io.getBackupList(chrome)).find((b) => b.id === backupId);
      if (meta && meta.encrypted !== false) {
        password = window.prompt("该快照为加密备份，请输入密码以解密恢复：") || "";
        if (!password) {
          say("已取消恢复（密码不能为空）");
          return;
        }
      }
      try {
        // B9：restoreBackup 内部先解密 + importJSON/validateTree，失败即抛错、不写库
        const restored = await io.restoreBackup(backupId, deps.m, chrome, password);
        await store.saveModel(restored);
        deps.m = restored;
        if (restored.settings) deps.settings = await store.saveSettings(restored.settings);
        await deps.applyOpenState();
        await deps.refreshOpen();
        say("加密快照已恢复（含主页配置）");
      } catch (error) {
        // R9：区分密码错误 / 文件损坏 / 结构非法 / 版本不兼容，给出可理解原因；失败未写库
        say("恢复失败：" + io.describeRestoreError(error));
      }
    });
    // 2026-12-04：GitHub 加速分区控件与备份卡片同宿主绑定（侧边栏/独立窗/PiP 三端一致）。
    bindGhProxyControls(host);
  };
  return {
    syncBackupFields,
    syncGhProxyFields,
    refreshGhProxyState,
    refreshBackups,
    bindBackupControls,
  };
}

/**
 * 把备份域产物登记进共享注册表（薄壳装配处一行调用；getter 描述符原样保活引用）。
 *
 * @param {object} registry createShellContext 产物。
 * @param {ReturnType<typeof createBackup>} backup 备份域产物。
 */
export function registerBackup(registry, backup) {
  extendShellContext(registry, {
    syncBackupFields: backup.syncBackupFields,
    syncGhProxyFields: backup.syncGhProxyFields,
    refreshGhProxyState: backup.refreshGhProxyState,
    refreshBackups: backup.refreshBackups,
    bindBackupControls: backup.bindBackupControls,
  });
}
