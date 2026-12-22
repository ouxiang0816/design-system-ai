#!/usr/bin/env node
// __NAME__ 原型自检：node scripts/check.mjs <页面.html> [更多页面…]
// 由 octo-ds-kit __KIT__ 构建生成，内置本版本的类名清单、Token 清单和 Pixso 关联清单。
// 错误（必须修）：写死颜色、引用不存在的 Token、不存在的 __PREFIX__ 类名、没有引入 tokens.css / __CSS__、
//                 改动或丢失 Pixso 关联属性、用了已改名的旧 Token / 旧类名、用了已停用的组件
//                 不存在的 lay- 积木类名、用了积木却没引入 layout.css
//                 表单输入类组件里没有原生 input / textarea / select（片段只是外观的设计系统）、用了可交互组件却没引入交互脚本
//                 排版（用无界面浏览器打开页面量）：元素超出父元素、同层元素重叠、页面横向滚动、文字被裁掉
// 提醒（建议修）：给选项（带文字的整个复选 / 单选 / 开关）加悬停底色、定格展示类、页面私有类没用 page- 前缀、写死字体、写死字号、根元素没有 __ROOT__、排版检查跳过
// 环境变量：DS_KIT_CHROMIUM 指定浏览器；DS_CHECK_LAYOUT=0 关掉排版检查
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DATA = __DATA__;
const PFX = DATA.prefix, ROOT = DATA.rootClass, CSS = DATA.cssFile;
const RENAMED = DATA.renamed ?? { tokens: {}, classes: {} }, DEPRECATED = DATA.deprecated ?? {};
const tokens = new Set([...DATA.tokens, ...DATA.localVars]), classes = new Set(DATA.classes), FROZEN = new Set(DATA.frozen);
const LAYOUT = new Set(DATA.layoutClasses ?? []);
const INTERACT = DATA.interact ?? { file: "", compounds: [] }, INPUTS = DATA.inputs ?? [], OPTION_ITEMS = DATA.optionItems ?? [];
// 本包自己的片段页、骨架（发布前自检）不查交互脚本和原生输入：那是给生成出来的页面的要求
const real = (p) => { try { return realpathSync(p); } catch { return path.resolve(p); } };
const PKG = real(path.dirname(path.dirname(fileURLToPath(import.meta.url)))) + path.sep;
/** 从 at 处的开始标签起，取到配对的结束标签（同名标签计数） */
const elementAt = (html, at) => {
  const tag = /^<([a-zA-Z][\w-]*)/.exec(html.slice(at))?.[1];
  if (!tag) return "";
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = at;
  let depth = 0;
  for (let m; (m = re.exec(html)); ) {
    if (m[1]) depth--; else if (!/\/>$/.test(m[0])) depth++;
    if (depth === 0) return html.slice(at, m.index + m[0].length);
  }
  return html.slice(at);
};
const unescapeHtml = (s) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const classesOf = (css) => {
  const out = new Set();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)) {
    if (/^\s*@/.test(m[1])) continue;
    for (const c of m[1].matchAll(/\.([A-Za-z_][\w-]*)/g)) out.add(c[1]);
  }
  return out;
};
const COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\s*\(/g;
const NAMED = /(?:^|[\s:;,(])(red|blue|green|black|white|gray|grey|orange|yellow|purple|pink)(?=[\s;,)!]|$)/gi;

const dropFallbacks = (text, known) => {
  let out = "", i = 0;
  for (const m of text.matchAll(/var\(\s*--([\w-]+)\s*,/g)) {
    if (m.index < i || !known(m[1])) continue;
    let depth = 1, j = m.index + m[0].length;
    for (; j < text.length && depth > 0; j++) depth += text[j] === "(" ? 1 : text[j] === ")" ? -1 : 0;
    out += text.slice(i, m.index) + `var(--${m[1]})`;
    i = j;
  }
  return out + text.slice(i);
};

let failed = 0;
for (const file of process.argv.slice(2)) {
  const src = readFileSync(file, "utf8");
  const errors = [], warns = [];
  const lineOf = (i) => src.slice(0, i).split("\n").length;
  const chunks = [], blocks = [];
  for (const m of src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) { chunks.push({ text: m[1], at: m.index }); blocks.push(m[1]); }
  for (const m of src.matchAll(/\sstyle="([^"]*)"/g)) chunks.push({ text: unescapeHtml(m[1]), at: m.index });
  const local = classesOf(blocks.join("\n"));
  const localVars = new Set();
  for (const c of chunks) for (const m of c.text.matchAll(/--([\w-]+)\s*:/g)) localVars.add(m[1]);
  for (const c of chunks) {
    const t = c.text.replace(/\/\*[\s\S]*?\*\//g, "");
    // var(--已有 Token, 兜底值)：兜底值用不到，不算写死（不存在的 Token 下面另报）
    const noVars = dropFallbacks(t.replace(/--[\w-]+\s*:[^;]*;?/g, ""), (n) => tokens.has(n) || localVars.has(n));
    for (const m of noVars.matchAll(COLOR)) errors.push(`第 ${lineOf(c.at)} 行 写死颜色 ${m[0]}…，改用颜色 Token`);
    for (const m of noVars.matchAll(NAMED)) errors.push(`第 ${lineOf(c.at)} 行 写死颜色 ${m[1]}，改用颜色 Token`);
    for (const m of t.matchAll(/var\(--([\w-]+)/g))
      if (RENAMED.tokens[m[1]]) errors.push(`第 ${lineOf(c.at)} 行 Token --${m[1]} 已改名为 --${RENAMED.tokens[m[1]]}，请用新名`);
      else if (!tokens.has(m[1]) && !localVars.has(m[1])) errors.push(`第 ${lineOf(c.at)} 行 不存在的 Token --${m[1]}`);
    if (/font-family\s*:(?![^;]*var\()/.test(t)) warns.push(`第 ${lineOf(c.at)} 行 写死字体，改用字体 Token`);
    for (const m of t.matchAll(/font-size\s*:\s*(\d+)px/g)) warns.push(`第 ${lineOf(c.at)} 行 写死字号 ${m[1]}px，改用字号 Token`);
  }
  // 源组件库自带的彩色图形（data-ds-source 标记的 <svg>）原样保留，不查颜色
  const art = src.replace(/<svg\b[^>]*\sdata-ds-source[\s\S]*?<\/svg>/g, (m) => m.replace(/[^\n]/g, " "));
  for (const m of art.matchAll(/\s(?:fill|stroke|color|bgcolor|stop-color)="(#[0-9a-fA-F]{3,8}|rgba?\([^"]*\))"/g))
    errors.push(`第 ${lineOf(m.index)} 行 属性里写死颜色 ${m[1]}`);
  const bodyAt = Math.max(0, src.search(/<body/));
  const body = src.slice(bodyAt);
  let usesLayout = false;
  for (const m of body.matchAll(/\sclass="([^"]*)"/g)) {
    const at = lineOf(bodyAt + m.index);
    for (const c of m[1].split(/\s+/).filter(Boolean).map(unescapeHtml)) {
      if (c.startsWith("lay-")) {
        usesLayout = true;
        if (!LAYOUT.has(c) && !local.has(c)) errors.push(`第 ${at} 行 不存在的排版积木 ${c}（积木见 SKILL.md「排版积木」；页面私有类用 page- 前缀）`);
        continue;
      }
      if (!c.startsWith(PFX)) {
        if (local.has(c)) { if (!c.startsWith("page-")) warns.push(`第 ${at} 行 页面私有类 ${c} 建议加 page- 前缀`); }
        // 源组件库编译好的样式（如 Tailwind）：页面没有 Tailwind 编译，只有已编译的类会生效
        else if (DATA.vendored && !classes.has(c)) errors.push(`第 ${at} 行 类名 ${c} 不在 ${CSS} 里（页面没有 Tailwind 编译，不要新写工具类；需要新样式写 page- 私有类）`);
        continue;
      }
      if (RENAMED.classes[c]) errors.push(`第 ${at} 行 类名 ${c} 已改名为 ${RENAMED.classes[c]}，请用新名（用 scripts/ds.mjs snippet 重新取片段）`);
      else if (DEPRECATED[c]) errors.push(`第 ${at} 行 组件 ${DEPRECATED[c]}（${c}）已停用，请换成组件目录里的其他组件`);
      else if (!classes.has(c)) errors.push(`第 ${at} 行 不存在的类名 ${c}（页面私有类请换前缀，如 page-）`);
      else if (FROZEN.has(c)) warns.push(`第 ${at} 行 ${c} 是预览定格类，真实页面交互态由 CSS 处理`);
    }
  }
  if (!/tokens\.css/.test(src)) errors.push("没有引入 tokens/tokens.css");
  if (!src.includes(CSS)) errors.push(`没有引入 components/${CSS}`);
  if (usesLayout && !/layout\.css/.test(src)) errors.push("用了 lay- 排版积木，但没有引入 layout.css（从本包 layout/layout.css 复制到样式目录，并在 <head> 里引入）");
  if (!new RegExp(`class="[^"]*(?<![\\w-])${ROOT}(?![\\w-])`).test(src)) warns.push(`根元素没有 ${ROOT} 类`);
  // Pixso 关联：组件根元素（带组件归属类）必须原样保留 data-ds-component 和 data-pixso-*
  for (const [id, mp] of Object.entries(DATA.mappings)) {
    const tags = [...body.matchAll(/<[a-zA-Z][^>]*>/g)].map((m) => m[0]);
    const has = (t, c) => { const m = /\sclass="([^"]*)"/.exec(t); return !!c && !!m && m[1].split(/\s+/).includes(c); };
    const roots = tags.filter((t) => has(t, mp.rootClass));
    // identity class: every element carrying it is this component (unless it is another component's root)
    const idLost = tags.filter((t) => has(t, mp.identityClass) && !/\sdata-ds-component="/.test(t)).length;
    if (idLost) errors.push(`页面有 ${idLost} 处带 ${mp.identityClass} 的元素（即 ${mp.name}）没有 Pixso 关联属性：用「node scripts/ds.mjs snippet ${mp.folder}」 取片段，复制根元素属性（data-ds-component 和 data-pixso-*）加上`);
    for (const t of tags.filter((t) => t.includes(`data-ds-component="${id}"`)))
      if (!t.includes(`data-pixso-node-id="${mp.nodeId}"`) || !t.includes(`data-pixso-file-key="${mp.fileKey}"`))
        errors.push(`${mp.name} 的 Pixso 关联属性被改动了：用「node scripts/ds.mjs snippet ${mp.folder}」 重新取片段，复制根元素的属性`);
    const lost = roots.filter((t) => !t.includes(`data-ds-component="${id}"`)).length;
    if (lost) errors.push(`页面有 ${lost} 处 ${mp.name}（根类 ${mp.rootClass}）丢了 Pixso 关联：用「node scripts/ds.mjs snippet ${mp.folder}」 取完整片段，不要自己重写外层`);
  }
  // 交互与表单输入（只查生成的页面）
  if (!real(file).startsWith(PKG)) {
    const tagsWithClass = [...body.matchAll(/<[a-zA-Z][^>]*\sclass="([^"]*)"[^>]*>/g)].map((m) => ({ at: bodyAt + m.index, cls: m[1].split(/\s+/) }));
    const usesInteract = INTERACT.compounds.some((cs) => tagsWithClass.some((t) => cs.every((c) => t.cls.includes(c))));
    if (usesInteract && INTERACT.file && !src.includes(INTERACT.file))
      errors.push(`页面用了可交互组件，但没有引入交互脚本：在 <head> 里加 <script src="<样式目录>/${INTERACT.file}" defer></script>（从本包 components/${INTERACT.file} 复制到样式目录），勾选、开关、页签等才能点`);
    // 12-21：别的组件片段里自带的输入框外观（如分页里的「10 条/页」选择器）是那个组件的一部分，照片段原样放，不要求放原生控件
    const owners = [...body.matchAll(/<[a-zA-Z][^>]*\sdata-ds-component="([^"]+)"[^>]*>/g)].map((m) => {
      const at = bodyAt + m.index
      return { id: m[1], at, end: at + elementAt(src, at).length }
    })
    for (const inp of INPUTS)
      for (const t of tagsWithClass.filter((t) => t.cls.includes(inp.root)))
        if (!owners.some((o) => o.id !== inp.component && o.at < t.at && t.at < o.end) && !/<(input|textarea|select)\b/i.test(elementAt(src, t.at)))
          errors.push(`第 ${lineOf(t.at)} 行 ${inp.name}（${inp.root}）里没有原生 input / textarea / select，表单不能输入：在输入框外观里放 <input placeholder="…">（多行用 <textarea>），替换显示占位文字的 <span>`);
  }
  // 选项悬停：样式加在整个选项（点击区域）上会整行变灰，应只加在指示器上
  for (const b of blocks) for (const m of b.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!/background|box-shadow/.test(m[2])) continue;
    for (const one of m[1].split(",")) {
      const last = one.trim().split(/\s*[\s>+~]\s*/).pop() ?? "";
      if (!/:hover|:active/.test(last)) continue;
      const cls = [...last.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((x) => x[1]);
      const hit = OPTION_ITEMS.find((it) => it.every((c) => cls.includes(c)));
      if (hit) warns.push(`${one.trim()} 给整个选项（.${hit.join(".")}）加了悬停 / 按下底色，放在栅格里会整行变灰：去掉，选项的悬停只作用于指示器（样式文件已经补好）`);
    }
  }
  const lay = layoutCheck(file, src);
  if (lay.skipped) warns.push(`排版检查跳过：${lay.skipped}`);
  errors.push(...lay.errors);
  const uniq = (a) => [...new Set(a)];
  console.log(`\n${file}\n  错误 ${uniq(errors).length} 个，提醒 ${uniq(warns).length} 个`);
  for (const e of uniq(errors).slice(0, 40)) console.log("  ✗ " + e);
  for (const w of uniq(warns).slice(0, 20)) console.log("  ! " + w);
  if (errors.length) failed++;
}
process.exit(failed ? 1 : 0);

// ---------------------------------------------------------------- 排版检查
// 用无界面浏览器打开页面（不装任何依赖：直接用浏览器的 --dump-dom），在两种宽度下量排版，问题算错误。
function findBrowser() {
  const env = process.env.DS_KIT_CHROMIUM;
  if (env && existsSync(env)) return env;
  const home = os.homedir();
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(home,
    process.platform === "darwin" ? "Library/Caches/ms-playwright" : process.platform === "win32" ? "AppData/Local/ms-playwright" : ".cache/ms-playwright");
  if (existsSync(cache)) {
    const dirs = readdirSync(cache).filter((d) => /^chromium(_headless_shell)?-\d+$/.test(d)).sort((a, b) => Number(b.split("-").pop()) - Number(a.split("-").pop()));
    for (const d of dirs) for (const rel of [
      "chrome-headless-shell-mac-arm64/chrome-headless-shell", "chrome-headless-shell-mac-x64/chrome-headless-shell",
      "chrome-headless-shell-linux64/chrome-headless-shell", "chrome-headless-shell-win64/chrome-headless-shell.exe",
      "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium", "chrome-mac/Chromium.app/Contents/MacOS/Chromium", "chrome-linux/chrome", "chrome-win/chrome.exe",
    ]) { const p = path.join(cache, d, rel); if (existsSync(p)) return p; }
  }
  const pf = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
  const sys = {
    darwin: ["Google Chrome.app/Contents/MacOS/Google Chrome", "Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "Chromium.app/Contents/MacOS/Chromium"]
      .flatMap((a) => ["/Applications/" + a, path.join(home, "Applications", a)]),
    linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"],
    win32: pf.flatMap((b) => [path.join(b, "Google/Chrome/Application/chrome.exe"), path.join(b, "Microsoft/Edge/Application/msedge.exe")]),
  }[process.platform] ?? [];
  return sys.find((p) => existsSync(p));
}

// 在页面里运行：量完把结果写进 <script id="__ds_layout__">，--dump-dom 时一起带出来
function measureScript() { return String.raw`(function(){
function run(){
  var out={overflow:[],overlap:[],hscroll:0,clip:[]};
  var seg=function(x){return x.tagName.toLowerCase()+(x.classList&&x.classList.length?'.'+Array.prototype.slice.call(x.classList,0,3).join('.'):'')};
  var label=function(e){var p=[],x=e;for(var i=0;i<3&&x&&x!==document.body;i++){p.unshift(seg(x));x=x.parentElement}return p.join(' > ')};
  var text=function(e){return (e.textContent||'').trim().replace(/\s+/g,' ').slice(0,20)};
  var info=function(e){var cs=getComputedStyle(e);if(cs.display==='none'||cs.display==='contents'||cs.visibility==='hidden')return null;var r=e.getBoundingClientRect();if(r.width<1&&r.height<1)return null;return {cs:cs,r:r}};
  var flow=function(cs){return cs.position!=='absolute'&&cs.position!=='fixed'&&cs.float==='none'&&cs.transform==='none'&&cs.display.indexOf('inline')!==0};
  var ownText=function(e){for(var n=e.firstChild;n;n=n.nextSibling)if(n.nodeType===3&&n.nodeValue.trim())return true;return false};
  var all=document.body.querySelectorAll('*');
  for(var i=0;i<all.length;i++){
    var e=all[i];if(e instanceof SVGElement&&e.tagName.toLowerCase()!=='svg')continue;if(/^(script|style|template|br|option)$/i.test(e.tagName))continue;
    var a=info(e);if(!a)continue;
    var p=e.parentElement;
    if(p&&p!==document.body&&p!==document.documentElement&&flow(a.cs)){
      var b=info(p);
      if(b&&b.cs.overflowX==='visible'&&b.cs.overflowY==='visible'){
        var d={'底部':a.r.bottom-b.r.bottom,'右侧':a.r.right-b.r.right,'左侧':b.r.left-a.r.left,'顶部':b.r.top-a.r.top},side=null,px=2;
        for(var k in d)if(d[k]>px){px=d[k];side=k}
        if(side)out.overflow.push({el:label(e),text:text(e),parent:label(p),side:side,px:Math.round(px)});
      }
    }
    if(e.children.length>1&&e.children.length<=200){
      var kids=[];for(var j=0;j<e.children.length;j++){var c=e.children[j],ci=info(c);if(ci&&flow(ci.cs))kids.push([c,ci.r])}
      for(var x=0;x<kids.length;x++)for(var y=x+1;y<kids.length;y++){
        var r1=kids[x][1],r2=kids[y][1],w=Math.min(r1.right,r2.right)-Math.max(r1.left,r2.left),h=Math.min(r1.bottom,r2.bottom)-Math.max(r1.top,r2.top);
        if(w>2&&h>2)out.overlap.push({a:label(kids[x][0]),b:label(kids[y][0]),px:Math.round(Math.min(w,h))});
      }
    }
    if(ownText(e)){
      var cs=a.cs;
      if((cs.overflowX==='hidden'||cs.overflowX==='clip')&&cs.textOverflow!=='ellipsis'&&e.scrollWidth>e.clientWidth+1)out.clip.push({el:label(e),text:text(e),dir:'右侧',px:e.scrollWidth-e.clientWidth});
      else if((cs.overflowY==='hidden'||cs.overflowY==='clip')&&(cs.webkitLineClamp==='none'||!cs.webkitLineClamp)&&e.scrollHeight>e.clientHeight+2)out.clip.push({el:label(e),text:text(e),dir:'底部',px:e.scrollHeight-e.clientHeight});
    }
  }
  out.hscroll=Math.max(0,Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-window.innerWidth);
  var s=document.createElement('script');s.type='application/json';s.id='__ds_layout__';s.textContent=JSON.stringify(out);document.body.appendChild(s);
}
if(document.readyState==='complete')setTimeout(run,100);else addEventListener('load',function(){setTimeout(run,100)});
})();`; }

function layoutCheck(file, src) {
  if (process.env.DS_CHECK_LAYOUT === "0") return { errors: [], skipped: "已用 DS_CHECK_LAYOUT=0 关掉" };
  const browser = findBrowser();
  if (!browser) return { errors: [], skipped: "没找到浏览器（Chrome / Edge / Chromium），排版没有检查；可用环境变量 DS_KIT_CHROMIUM 指定" };
  const dir = mkdtempSync(path.join(os.tmpdir(), "ds-layout-"));
  try {
    const base = pathToFileURL(path.dirname(path.resolve(file)) + path.sep).href;
    let html = /<base\s/i.test(src) ? src : src.replace(/<head([^>]*)>/i, `<head$1><base href="${base}">`);
    const tag = `<script>${measureScript()}</script>`;
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, tag + "</body>") : html + tag;
    const page = path.join(dir, "page.html");
    writeFileSync(page, html);
    const found = new Map();
    for (const [w, h] of [[1440, 900], [1920, 1080]]) {
      const r = spawnSync(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
        `--user-data-dir=${path.join(dir, "profile")}`, `--window-size=${w},${h}`, "--virtual-time-budget=3000", "--dump-dom", pathToFileURL(page).href],
        { encoding: "utf8", timeout: 30000, maxBuffer: 64 * 1024 * 1024 });
      const m = /<script type="application\/json" id="__ds_layout__">([\s\S]*?)<\/script>/.exec(r.stdout ?? "");
      if (!m) return { errors: [], skipped: `浏览器没有返回结果（${browser}）` };
      const o = JSON.parse(m[1]);
      const seen = new Map();
      const add = (key, msg) => { seen.set(key, (seen.get(key) ?? 0) + 1); const v = found.get(key) ?? { msg, widths: [], n: 0 }; if (!v.widths.includes(w)) v.widths.push(w); v.n = Math.max(v.n, seen.get(key)); found.set(key, v); };
      for (const x of o.overflow) add(`o|${x.el}|${x.side}`, `${x.el}${x.text ? `（「${x.text}」）` : ""} 超出父元素 ${x.parent} 的${x.side} ${x.px}px。常见原因：它或父元素写了固定高度 / height:100%（加上内边距会撑出去）、固定宽度或负边距；排列改用 lay- 积木`);
      for (const x of o.overlap) add(`v|${x.a}|${x.b}`, `${x.a} 和 ${x.b} 重叠 ${x.px}px。检查这两块的高度、外边距和定位`);
      for (const x of o.clip) add(`c|${x.el}|${x.dir}`, `${x.el}（「${x.text}」）的文字在${x.dir}被裁掉 ${x.px}px，没有省略号。放得下就去掉固定尺寸，放不下用 lay-ellipsis`);
      if (o.hscroll > 2) add("h", `页面内容比窗口宽，宽 ${w} 时多出 ${o.hscroll}px（会出现横向滚动条，或被裁掉看不到）。找出撑宽页面的元素：表格包一层 lay-scroll-x，固定宽度改成随容器`);
    }
    const errors = [...found.values()].slice(0, 12).map((v) => `排版：${v.msg}（${v.n > 1 ? `同样的有 ${v.n} 处，` : ""}窗口宽 ${v.widths.join("、")}）`);
    if (found.size > 12) errors.push(`排版：还有 ${found.size - 12} 处，先修上面的再跑`);
    return { errors };
  } catch (e) {
    return { errors: [], skipped: `浏览器运行出错：${String(e && e.message || e).slice(0, 120)}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
