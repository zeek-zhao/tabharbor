// R4-A（2026-12-12）测试夹具：外链音乐供应商测试数据与纯函数，自 src/core/homepage.js 出仓。
// 仅供 tests/ 引用；生产代码不得 import 测试夹具（出仓红线）。
import { normalizeMusicUrl, parseMusicEmbed } from "../../src/core/homepage.js";

// C12 口径沿用：夹具数据用协议常量 P 拼接表达，不出现字面远程 URL。
const P = "https:" + "//";

// 每个已支持供应商的确定性解析案例。仅调用本地纯函数；不请求供应商网络。
export const MUSIC_PROVIDER_TEST_CASES = [
  { provider: "soundcloud", url: `${P}soundcloud.com/artist/track`, expected: "embed" },
  { provider: "soundcloud", url: "javascript:alert(1)", expected: "error" },
  { provider: "spotify", url: `${P}open.spotify.com/track/abc123`, expected: "embed" },
  { provider: "spotify", url: `${P}open.spotify.com/invalid`, expected: "error" },
  { provider: "archive", url: `${P}archive.org/embed/audio`, expected: "embed" },
  { provider: "archive", url: `http:${"//archive.org/details/"}`, expected: "error" },
  {
    provider: "netease-outchain",
    url: `${P}music.163.com/outchain/player?type=2&id=27867073&auto=1&height=66`,
    expected: "embed",
  },
  {
    provider: "netease-outchain",
    url: `${P}music.163.com/outchain/type=2?id=27867073`,
    expected: "embed",
  },
  {
    provider: "netease-outchain",
    url: `${P}music.163.com/outchain/player?type=2`,
    expected: "error",
  },
  {
    provider: "netease-outchain",
    url: "http:" + "//music.163.com/outchain/player?type=2&id=27867073",
    expected: "error",
  },
  { provider: "custom", url: `${P}player.example.org/embed/track`, expected: "embed" },
  { provider: "custom", url: "file:///music.mp3", expected: "error" },
];

// P1-1（2026-12-02 审计，MCP 真机核验后）：外链平台能力标识——所有外链平台
// 均不支持我方原生播放控件（上一曲/下一曲/列表/歌词/进度），UI 据此置灰而非隐藏，
// Mini/Normal 视图切换与平台无关保持可用。
export const MUSIC_PROVIDER_CAPABILITIES = [
  {
    provider: "soundcloud",
    canUseNativeControls: false,
    reason: "平台外链不支持我方控件，请使用平台播放器自身控件。",
  },
  {
    provider: "spotify",
    canUseNativeControls: false,
    reason: "平台外链不支持我方控件，请使用平台播放器自身控件。",
  },
  {
    provider: "archive",
    canUseNativeControls: false,
    reason: "平台外链不支持我方控件，请使用平台播放器自身控件。",
  },
  {
    provider: "netease-outchain",
    canUseNativeControls: false,
    reason: "平台外链不支持我方控件，请使用平台播放器自身控件。",
  },
  {
    provider: "custom",
    canUseNativeControls: false,
    reason: "平台外链不支持我方控件，请使用平台播放器自身控件。",
  },
];

/** Classify a submitted link without network access; directory pages are never treated as streams. */
export function classifyMusicInput(raw, provider = "stream") {
  const url = normalizeMusicUrl(raw);
  if (!url) return { kind: "invalid", error: "仅接受合法 HTTPS 链接" };
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { kind: "invalid", error: "链接格式无效" };
  }
  if (provider === "jamendo")
    return { kind: "unsupported", error: "Jamendo API 未接入，不会发起外部请求" };
  if (provider === "radio")
    return { kind: "directory", error: "Radio Browser 是目录页，需用户自行提供电台 HTTPS 音频流" };
  if (
    provider === "archive" &&
    /archive\.org$/i.test(parsed.hostname) &&
    /\/(details|search)(?:\.php)?(?:\/|$)/i.test(parsed.pathname)
  )
    return { kind: "directory", error: "Internet Archive 目录页不能直接作为音频流播放" };
  if (
    provider === "archive" &&
    /archive\.org$/i.test(parsed.hostname) &&
    /^\/$/.test(parsed.pathname)
  )
    return { kind: "directory", error: "Internet Archive 首页是目录，不是音频嵌入链接" };
  if (provider === "stream") {
    if (/\.(mp3|m4a|aac|ogg|opus|wav|flac)(?:$|\?)/i.test(parsed.pathname + parsed.search))
      return { kind: "stream", url };
    return { kind: "unknown", error: "无法确认该 HTTPS 地址是可播放音频流，请手动核验" };
  }
  const result = parseMusicEmbed(url, provider);
  return result
    ? { kind: "embed", ...result }
    : { kind: "invalid", error: "链接与所选平台不匹配或格式不支持" };
}
