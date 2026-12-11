// R1（2026-12-11）三宿主 HTML 去重：模板以 ES Module 字符串承载（C11 主动出站红线：运行时不 fetch 任何资源）。
// 内容 = 原独立 HTML 的可解析片段，由 shell.js 经 template 元素装配。
export const PANEL_HTML = `<div id="panelRoot" hidden>
  <div id="titlebar" class="titlebar">
    <div class="brand"><span class="logo-mark"></span><span class="name">TabHarbor</span></div>
    <button id="btnClose" class="tbtn" data-label="关闭侧边栏" data-act="close" title="关闭侧边栏">
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      >
        <path d="M6 6l12 12M18 6 6 18"></path>
      </svg>
    </button>
  </div>
  <div id="searchbar" class="searchbar">
    <div class="search-box"><input id="q" type="text" placeholder="输入搜索关键词…" /></div>
    <button id="btnSettings" class="tbtn" data-label="设置" data-act="settings" title="设置">
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="12" cy="12" r="3"></circle>
        <path
          d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.08a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.08A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.9 4.6a1.7 1.7 0 0 0 1.56-1.03V3a2 2 0 1 1 4 0v.08a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 8.9v.08a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.08A1.7 1.7 0 0 0 19.4 15Z"
        ></path>
      </svg>
    </button>
  </div>
  <div id="quickbar" class="quickbar">
    <button
      id="btnLocate"
      class="tbtn"
      data-label="定位当前标签"
      data-act="locate"
      title="定位当前标签"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      >
        <circle cx="12" cy="12" r="7"></circle>
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path>
        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"></circle>
      </svg>
    </button>
    <button
      id="btnHome"
      class="tbtn"
      data-label="在选中窗口新建主页标签"
      data-act="home"
      title="新建主页标签（按当前选中位置加入所属窗口）"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M3 11.5 12 4l9 7.5"></path>
        <path d="M5.5 10v9.5h13V10"></path>
        <path d="M10 19.5V14h4v5.5"></path>
      </svg>
    </button>
    <button
      id="btnToggleAll"
      class="tbtn"
      data-label="展开 / 收起（自动切换）"
      data-act="toggle-all"
      title="展开 / 收起（自动切换）"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M6 9l6 6 6-6"></path>
      </svg>
    </button>
    <button
      id="btnLinks"
      class="tbtn"
      data-label="显示链接（默认关闭）"
      data-act="links"
      title="显示链接（默认关闭）"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"></path>
        <path d="M14 11a5 5 0 0 0-7.1-.1l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1"></path>
      </svg>
    </button>
    <button
      id="btnOpenOnly"
      class="tbtn"
      data-label="只看已打开"
      data-act="open-only"
      aria-pressed="false"
      title="只看已打开网页"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"></path>
        <circle cx="12" cy="12" r="3"></circle>
      </svg>
    </button>
    <button
      id="btnOpenMode"
      class="tbtn"
      data-label="前后台打开"
      data-act="open-mode"
      aria-pressed="false"
      title="后台打开：关（点击切到后台）"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M7 17 17 7M17 7H9m8 0v8"></path>
      </svg>
    </button>
    <button
      id="btnResync"
      class="tbtn"
      data-label="刷新同步"
      data-act="refresh-sync"
      title="手动刷新：与浏览器窗口/标签重新同步"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6"></path>
      </svg>
    </button>
    <button id="btnTrash" class="tbtn" data-label="回收站" data-act="trash" title="回收站">
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"></path></svg
      ><span id="trashBadge" class="badge" style="display: none">0</span>
    </button>
    <button
      id="btnHistory"
      class="tbtn"
      data-label="浏览器历史"
      data-act="history"
      title="浏览器历史"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="12" cy="12" r="9"></circle>
        <path d="M12 7v5l3 2"></path>
      </svg>
    </button>
    <button
      id="btnFullscreen"
      class="tbtn"
      data-label="全屏卡片视图待实现"
      data-act="fullscreen"
      disabled=""
      title="全屏卡片视图待实现"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"></path>
      </svg>
    </button>
    <button
      id="btnTheme"
      class="tbtn"
      data-label="黑白主题切换"
      data-act="theme"
      title="黑白主题切换"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="12" cy="12" r="9"></circle>
        <path d="M12 3a9 9 0 0 1 0 18V3Z" fill="currentColor" stroke="none"></path>
      </svg>
    </button>
  </div>
  <div id="spBody" class="sp-body"></div>
  <div id="footer" class="footer">
    <span id="stats" class="stats"></span>
    <span id="footerVersion" class="ver" title="扩展版本"></span>
    <span class="footer-actions"
      ><button id="btnKeys" class="fbtn" data-label="快捷键表" title="快捷键表">
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="2" y="5" width="20" height="14" rx="2"></rect>
          <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h8"></path>
        </svg></button
      ><button id="btnGuide" class="fbtn" data-label="快速上手指南" title="快速上手指南">
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M9.5 9a2.6 2.6 0 1 1 4.2 2c-.9.7-1.7 1.2-1.7 2.6M12 17h.01"></path>
        </svg></button
      ><a
        id="btnFeedback"
        class="fbtn feedback-link"
        href="https://github.com/zeek-zhao/tabharbor/issues"
        target="_blank"
        rel="noreferrer"
        title="GitHub 反馈"
        aria-label="GitHub 反馈"
        ><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          <path
            d="M12 .3a12 12 0 0 0-3.79 23.4c.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.5 5.93.43.37.82 1.1.82 2.22v3.29c0 .32.21.7.83.58A12 12 0 0 0 12 .3z"
          ></path></svg></a
    ></span>
  </div>

  <div id="modalSetting" class="mask" hidden="">
    <div class="modal">
      <header>
        <h3>设置</h3>
        <button class="x tbtn" data-modal-close="modalSetting" type="button">✕</button>
      </header>
      <div class="content">
        <div class="cat-bar">
          <button class="cat-tab active" data-cat="appearance" type="button">外观</button>
          <button class="cat-tab" data-cat="keymap" type="button">快捷键</button>
          <button class="cat-tab" data-cat="backup" type="button">备份</button>
          <button class="cat-tab" data-cat="ghproxy" type="button">GitHub 加速</button>
          <button class="cat-tab" data-cat="copy" type="button">复制</button>
        </div>
        <div class="cat-panel" data-panel="appearance">
          <div class="sec-title">主题</div>
          <div class="opt-row" data-setting="theme" data-value="dark">
            <span class="radio"></span>
            <div>
              <div class="t">深色（默认）</div>
              <div class="d">深色背景，适合长时间整理标签时使用</div>
            </div>
          </div>
          <div class="opt-row" data-setting="theme" data-value="light">
            <span class="radio"></span>
            <div>
              <div class="t">浅色</div>
              <div class="d">浅色背景，白天或强光环境下更清晰</div>
            </div>
          </div>
          <div class="sec-title" style="margin-top: 14px">打开方式</div>
          <div class="opt-row" data-setting="startup" data-value="window">
            <span class="radio"></span>
            <div>
              <div class="t">独立窗口</div>
              <div class="d">打开为独立浮动窗口，可置顶悬浮在其他窗口之上</div>
            </div>
          </div>
          <div class="opt-row" data-setting="startup" data-value="side">
            <span class="radio"></span>
            <div>
              <div class="t">侧边栏</div>
              <div class="d">依附浏览器侧边展示，无独立窗口置顶能力</div>
            </div>
          </div>
          <div class="sec-title" style="margin-top: 14px">窗口位置</div>
          <div class="switch-row">
            <div>
              <div class="t">在上次位置打开</div>
              <div class="d">开启后每次唤起窗口沿用上次的屏幕位置与尺寸，默认启用</div>
            </div>
            <button class="switch" id="lastPosSwitch" type="button"></button>
          </div>
          <div class="sec-title" style="margin-top: 14px">扩展内部主页</div>
          <div class="opt-row" id="homeCfgEntry">
            <div>
              <div class="t">打开主页并配置</div>
              <div class="d">设置搜索引擎、管理常用网址；新建标签默认打开此主页</div>
            </div>
          </div>
          <div class="switch-row" id="newtabStatusRow">
            <div>
              <div class="t">新标签页接管状态</div>
              <div class="d" id="newtabStatusText">检测中…</div>
            </div>
          </div>
          <div class="plain-block">
            <div class="t">新标签页接管指引（三步）</div>
            <div class="d">
              ① 在 manifest.json 声明 chrome_url_overrides.newtab 指向 home/home.html；②
              在扩展管理页点击「重新加载」重载扩展；③
              打开新标签页验证是否接管。注意：隐身窗口与企业策略可能限制新标签页接管或扩展页面显示，状态会如实呈现，不静默降级。
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px">
              <button class="btn" id="newtabOpenExtensions" type="button">打开扩展管理页</button>
              <button class="btn" id="newtabOpenHome" type="button">打开插件主页</button>
              <button class="btn" id="newtabOpenTest" type="button">打开新标签页测试</button>
              <button class="btn" id="newtabRedetect" type="button">重新检测</button>
            </div>
          </div>
          <div class="switch-row">
            <div>
              <div class="t">网页打开方式</div>
              <div class="d" id="openModeStatusText">前台打开（网页获得焦点）</div>
            </div>
            <button class="switch" id="openModeToggle" type="button"></button>
          </div>
          <div class="switch-row">
            <div>
              <div class="t">我希望接管新标签页（意图记录）</div>
              <div class="d">
                Chrome MV3 的 chrome_url_overrides.newtab 为 manifest
                静态声明，运行时无法动态开关；此偏好仅作意图记录，实际生效需在 manifest
                声明并重载扩展。
              </div>
            </div>
            <button class="switch" id="newtabOverrideSwitch" type="button"></button>
          </div>
        </div>
        <div class="cat-panel" data-panel="keymap" hidden="">
          <div class="sec-title">面板快捷键（可录制）</div>
          <div id="keymapList" class="keymap-list"></div>
          <button id="keymapReset" class="btn" type="button" style="margin-top: 8px">
            恢复默认快捷键
          </button>
          <div class="d" style="margin-top: 4px">
            点击「录制」后按下新键；与其他动作冲突时会提示。此处仅对扩展面板生效；浏览器全局命令请在
            Chrome 快捷键页（chrome://extensions/shortcuts）单独管理。
          </div>
        </div>
        <div class="cat-panel" data-panel="backup" hidden="">
          <div class="sec-title">备份</div>
          <!-- 2026-11-25 备份三分类：本地文件 / GitHub Gist / 书签 HTML 三张卡片——
                 侧边栏、独立窗口、PiP 克隆共用同一套按钮 ID（三端结构一致）。 -->
          <div class="backup-card">
            <div class="opt-row" data-setting="backup" data-value="local">
              <span class="radio"></span>
              <div>
                <div class="t">本地文件</div>
                <div class="d">
                  导出完整快照（书签树+回收站+设置+主页配置）到本机文件。加密可选；明文 .json
                  含敏感标题与网址，请妥善保存。
                </div>
              </div>
              <span class="ops"
                ><button class="mini-btn" data-backup-expand="local" type="button">
                  配置备份
                </button></span
              >
            </div>
            <div class="sub-block hidden" id="localBackupSub">
              <div class="switch-row">
                <div>
                  <div class="t">加密本地文件</div>
                  <div class="d">关闭导出明文 .json（无需密码）；开启导出 .tbh 加密信封</div>
                </div>
                <button class="switch" id="localEncrypt" type="button"></button>
              </div>
              <div class="field-row hidden" id="localPwdRow">
                <label for="localBackupPwd">本地备份密码</label>
                <input
                  class="edit-input"
                  id="localBackupPwd"
                  type="password"
                  autocomplete="new-password"
                  placeholder="输入本地备份密码"
                />
              </div>
              <p>密码不保存、不写入文件、不写日志；恢复加密文件时需再次输入。</p>
              <div class="modal-actions">
                <button class="btn primary" id="btnBackupNow" type="button">导出本地</button>
                <button class="btn" id="btnImportLocal" type="button">从本地导入</button>
              </div>
              <div class="sec-title" style="margin-top: 14px">本机快照历史（最多保留 20 份）</div>
              <div class="field-row">
                <label for="backupList">快照</label>
                <select class="edit-input" id="backupList"></select>
              </div>
              <div class="modal-actions">
                <button class="btn" id="btnRestoreBackup" type="button">恢复快照</button>
              </div>
            </div>
          </div>
          <div class="backup-card" style="margin-top: 12px">
            <div class="opt-row" data-setting="backup" data-value="github">
              <span class="radio"></span>
              <div>
                <div class="t">GitHub Gist</div>
                <div class="d">
                  完整快照加密后上传私有 Gist，加密密码自动使用当前 GitHub 登录名，无需手动填写
                </div>
              </div>
              <span class="ops"
                ><button class="mini-btn" data-backup-expand="github" type="button">
                  配置备份
                </button></span
              >
            </div>
            <div class="sub-block hidden" id="ghBackupSub">
              <div class="sec-title">GitHub 私有 Gist 配置</div>
              <div class="field-row">
                <label for="ghToken">访问令牌</label>
                <input
                  class="edit-input"
                  id="ghToken"
                  type="password"
                  autocomplete="new-password"
                  placeholder="Personal Access Token（gist 权限）"
                />
              </div>
              <div class="field-row">
                <label for="ghGistId">Gist ID</label>
                <input
                  class="edit-input"
                  id="ghGistId"
                  type="text"
                  placeholder="留空则新建私有 Gist"
                />
              </div>
              <div class="field-row">
                <label for="ghDesc">Gist 描述</label>
                <input
                  class="edit-input"
                  id="ghDesc"
                  type="text"
                  placeholder="TabHarbor encrypted backup"
                />
              </div>
              <div class="field-row">
                <label for="ghFileName">文件名</label>
                <input
                  class="edit-input"
                  id="ghFileName"
                  type="text"
                  placeholder="tabharbor-backup.tbh"
                />
              </div>
              <div class="switch-row">
                <div>
                  <div class="t">私有 Gist</div>
                  <div class="d">关闭后 Gist 将公开可见，请勿用于敏感书签</div>
                </div>
                <button class="switch on" id="ghPrivate" type="button"></button>
              </div>
              <div class="field-row">
                <label for="ghBackupFreq">定时备份</label>
                <select class="edit-input" id="ghBackupFreq">
                  <option value="off">关闭</option>
                  <option value="every10m">每 10 分钟</option>
                  <option value="every30m">每 30 分钟</option>
                  <option value="hourly">每小时</option>
                  <option value="daily">每天</option>
                </select>
              </div>
              <p>加密密码：当前 GitHub 登录名（GET /user 自动获取，不保存、不写日志）。</p>
              <p>
                GitHub 登录名不是强密码；请保持 Gist 私有、Token 仅申请 gist
                权限、勿在公用设备使用；敏感书签建议同时保留本地加密备份。恢复时全量覆盖当前树、回收站、设置与主页配置。
              </p>
              <p>Token 以明文保存在本机扩展存储，请勿在公用设备使用。</p>
              <div class="modal-actions" style="margin-top: 10px">
                <button class="btn" id="btnAuthorizeGithub" type="button">保存并校验</button>
                <button class="btn primary" id="btnBackupGithub" type="button">
                  备份到 GitHub
                </button>
                <button class="btn" id="btnRestoreGithub" type="button">从 GitHub 恢复</button>
              </div>
            </div>
          </div>
          <div class="backup-card" style="margin-top: 12px">
            <div class="opt-row">
              <div>
                <div class="t">书签 HTML</div>
                <div class="d">
                  标准 Netscape 书签文件，只交换文件夹与书签层级；不加密，不含设置、回收站与主页配置
                </div>
              </div>
              <span class="ops"
                ><button class="mini-btn" id="btnExportBookmarksHtml" type="button">
                  导出书签
                </button>
                <button class="mini-btn" id="btnImportHtml" type="button">导入书签</button></span
              >
            </div>
          </div>
          <div class="sec-title" style="margin-top: 18px">通用导入</div>
          <div class="plain-block">
            <div class="opt-row">
              <div>
                <div class="t">导入数据（自动识别）</div>
                <div class="d">
                  放入文件后按内容识别 JSON 快照 / HTML 书签 / 主页配置 / 加密备份，无需选格式
                </div>
              </div>
              <span class="ops"
                ><button class="mini-btn" data-import="auto" type="button">导入数据</button></span
              >
            </div>
          </div>
          <input id="importFile" type="file" hidden="" accept=".json,.html,.htm,.tbh" />
        </div>
        <div class="cat-panel" data-panel="ghproxy" hidden="">
          <div class="sec-title" style="margin-top: 18px">GitHub 加速（可选）</div>
          <div class="backup-card">
            <div class="switch-row">
              <div>
                <div class="t">启用 GitHub 加速</div>
                <div class="d">
                  把 github / api / raw / gist / codeload 五个域的请求在网络层重定向到你自建的
                  Cloudflare Worker；只改请求落点，不改页面内容、不读浏览记录
                </div>
              </div>
              <button class="switch" id="ghProxyEnabled" type="button"></button>
            </div>
            <div class="sub-block" id="ghProxySub">
              <div class="field-row">
                <label for="ghProxyHost">代理地址</label>
                <input
                  class="edit-input"
                  id="ghProxyHost"
                  type="text"
                  spellcheck="false"
                  placeholder="xxx.workers.dev"
                />
                <button class="mini-btn" id="ghProxyResetHost" type="button">默认</button>
              </div>
              <div class="sec-title">鉴权模式</div>
              <div class="opt-row" data-ghproxy-mode="cookie">
                <span class="radio"></span>
                <div>
                  <div class="t">Cookie 模式</div>
                  <div class="d">
                    先点「打开认证页」一次，之后重定向地址不含 KEY；浏览器第三方 Cookie
                    策略可能拦截，导致部分资源 401
                  </div>
                </div>
              </div>
              <div class="opt-row" data-ghproxy-mode="path">
                <span class="radio"></span>
                <div>
                  <div class="t">路径模式（推荐）</div>
                  <div class="d">
                    重定向地址带 /&lt;KEY&gt;/，与命令行 git 一致；KEY 会出现在地址栏与历史记录
                  </div>
                </div>
              </div>
              <div class="field-row">
                <label for="ghProxyKey">PROXY_KEY</label>
                <input
                  class="edit-input"
                  id="ghProxyKey"
                  type="password"
                  autocomplete="new-password"
                  placeholder="32 位十六进制密钥"
                />
                <button class="mini-btn" id="ghProxyAuth" type="button">打开认证页</button>
              </div>
              <p>KEY 只保存在本机扩展存储：不进备份导出、不写日志、不上传任何服务器。</p>
              <div class="switch-row">
                <div>
                  <div class="t">页面加速（实验）</div>
                  <div class="d">
                    代理 github.com 网页本身：地址栏会变成代理域名，GitHub 登录态可能失效，
                    页面内请求可能被 CORS 拦截；仅用于临时打开页面，默认关闭
                  </div>
                </div>
                <button class="switch" id="ghProxyPage" type="button"></button>
              </div>
              <div class="sec-title">重定向通道</div>
              <div class="ghproxy-channels">
                <div class="ghproxy-ch" data-ghproxy-ch-row="gh">
                  <span title="开启后地址栏会显示代理域名，GitHub 登录态可能失效，仅用于打开页面"
                    >github 网页（实验 · 会改变地址栏）</span
                  ><button class="switch" data-ghproxy-ch="gh" type="button"></button>
                </div>
                <div class="ghproxy-ch">
                  <span>api</span
                  ><button class="switch on" data-ghproxy-ch="api" type="button"></button>
                </div>
                <div class="ghproxy-ch">
                  <span>raw</span
                  ><button class="switch on" data-ghproxy-ch="raw" type="button"></button>
                </div>
                <div class="ghproxy-ch">
                  <span>gist</span
                  ><button class="switch on" data-ghproxy-ch="gist" type="button"></button>
                </div>
                <div class="ghproxy-ch">
                  <span>codeload</span
                  ><button class="switch on" data-ghproxy-ch="codeload" type="button"></button>
                </div>
              </div>
              <p>
                github 网页通道需先开启「页面加速（实验）」：Worker 出口 IP 访问网页可能被上游限流，
                其余四个通道不受影响
              </p>
              <div class="switch-row">
                <div>
                  <div class="t">备份请求也走代理</div>
                  <div class="d">
                    默认关闭：GitHub 备份的 Token 不经代理（本扩展自身请求被排除）；开启后备份 API
                    请求同样转发到 Worker
                  </div>
                </div>
                <button class="switch" id="ghProxyPassBackup" type="button"></button>
              </div>
              <div class="ghproxy-status">
                <span class="ghproxy-badge" id="ghProxyBadge">未启用</span>
                <span class="ghproxy-badge warn" id="ghProxyPageWarn" hidden=""
                  >页面加速中 · 地址栏为代理域名</span
                >
                <button class="mini-btn" id="ghProxyRetry" type="button">重新应用</button>
              </div>
              <p class="ghproxy-error" id="ghProxyError" hidden=""></p>
              <p>
                若曾安装独立版 GitHub Proxy
                Redirector，请先卸载再启用本功能，避免规则叠加导致路径双写。
              </p>
            </div>
          </div>
        </div>
        <div class="cat-panel" data-panel="copy" hidden="">
          <div class="sec-title">复制内容（默认）</div>
          <div class="opt-row" data-defcopy="content" data-value="url">
            <span class="radio"></span>
            <div><div class="t">仅 URL</div></div>
          </div>
          <div class="opt-row" data-defcopy="content" data-value="both">
            <span class="radio"></span>
            <div><div class="t">标题 + URL</div></div>
          </div>
          <div class="sec-title" style="margin-top: 14px">输出格式（默认）</div>
          <div class="opt-row" data-defcopy="format" data-value="md">
            <span class="radio"></span>
            <div>
              <div class="t">Markdown</div>
              <div class="d">如 [标题](URL)</div>
            </div>
          </div>
          <div class="opt-row" data-defcopy="format" data-value="txt">
            <span class="radio"></span>
            <div>
              <div class="t">纯文本 TXT</div>
              <div class="d">标题与 URL 分行排列</div>
            </div>
          </div>
        </div>
        <div
          class="settings-reset"
          style="margin-top: 18px; border-top: 1px solid var(--bd); padding-top: 14px"
        >
          <div class="sec-title">恢复默认设置</div>
          <div class="d" style="margin: 6px 0 10px">
            将主题、打开方式、复制格式、备份目标、快捷键与 GitHub 加速配置恢复为出厂默认；保留
            GitHub Token、Gist 标识、盐与主页数据。
          </div>
          <button class="mini-btn danger" id="btnResetDefaults" type="button">恢复默认设置</button>
        </div>
        <p id="dataStatus" role="status" aria-live="polite"></p>
      </div>
    </div>
  </div>
  <div id="modalTrash" class="mask" hidden="">
    <div class="modal wide">
      <header>
        <button id="trashPurgeAll" class="mini-btn danger" type="button" disabled="">
          清空回收站
        </button>
        <h3>回收站</h3>
        <button class="x tbtn" data-modal-close="modalTrash" type="button">✕</button>
      </header>
      <div class="content" id="trashList"></div>
      <footer class="trash-foot"></footer>
    </div>
  </div>
  <div id="modalKeys" class="mask" hidden="">
    <div class="modal">
      <header>
        <h3>快捷键表</h3>
        <button class="x tbtn" data-modal-close="modalKeys" type="button">✕</button>
      </header>
      <div class="content" id="keysList"></div>
    </div>
  </div>
  <div id="modalGuide" class="mask" hidden="">
    <div class="modal">
      <header>
        <h3>快速上手指南</h3>
        <button class="x tbtn" data-modal-close="modalGuide" type="button">✕</button>
      </header>
      <div class="content guide" id="guideBody"></div>
    </div>
  </div>
  <div id="modalEdit" class="mask" hidden="">
    <div class="modal narrow">
      <header>
        <h3>编辑名称</h3>
        <button class="x tbtn" data-modal-close="modalEdit" type="button">✕</button>
      </header>
      <div class="content">
        <input class="edit-input" id="editInput" type="text" />
        <div class="modal-actions">
          <button class="btn" data-modal-close="modalEdit" type="button">取消</button
          ><button class="btn primary" id="btnEditSave" type="button">保存</button>
        </div>
      </div>
    </div>
  </div>
  <div id="modalLink" class="mask" hidden="">
    <div class="modal narrow">
      <header>
        <h3>修改网页链接</h3>
        <button class="x tbtn" data-modal-close="modalLink" type="button">✕</button>
      </header>
      <div class="content">
        <input
          class="edit-input"
          id="linkInput"
          type="text"
          spellcheck="false"
          placeholder="输入或粘贴链接地址（示例 example.com/page）"
        />
        <div class="modal-hint" id="linkHint">已打开标签会跳转到新地址；未打开标签只更新链接。</div>
        <div class="modal-actions">
          <button class="btn" data-modal-close="modalLink" type="button">取消</button
          ><button class="btn primary" id="btnLinkSave" type="button">保存</button>
        </div>
      </div>
    </div>
  </div>
  <div id="modalNew" class="mask" hidden="">
    <div class="modal narrow">
      <header>
        <h3 id="newTitle">新建</h3>
        <button class="x tbtn" data-modal-close="modalNew" type="button">✕</button>
      </header>
      <div class="content">
        <input class="edit-input" id="newInput" type="text" placeholder="输入名称或备注" />
        <div class="modal-actions">
          <button class="btn" data-modal-close="modalNew" type="button">取消</button
          ><button class="btn primary" id="btnNewSave" type="button">确定</button>
        </div>
      </div>
    </div>
  </div>
  <div id="toast" class="toast"></div>
</div>`;
