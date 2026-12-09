/* 设计系统预览网站：打开时从 data/ 读取全部内容（不内嵌数据）。改了 data/ 里的文件，刷新页面即可看到变化。 */
(async function(){
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

/* ---- 读取 data/ ---- */
const get=p=>fetch(encodeURI(p),{cache:"no-store"}).then(r=>{if(!r.ok)throw new Error(`读取 ${p} 失败（${r.status}）`);return r});
const json=p=>get(p).then(r=>r.text()).then(t=>{try{return JSON.parse(t)}catch(e){throw new Error(`${p} 不是合法的 JSON：${e.message}`)}});
/* 组件 / Pattern：按 index.json 列出的顺序逐个读 spec.json（浏览器不能直接列目录） */
async function list(sub){let ix;try{ix=await json(`data/${sub}/index.json`)}catch(e){if(sub==="patterns")return{groups:[],items:[]};throw e}
 const names=ix.shortNames||{};
 const bad=[];const items=(await Promise.all(ix.items.map(async p=>{let s;try{s=await json(`data/${sub}/${p}`);if(!s||!s.name)throw new Error("缺少 name 字段")}catch(e){bad.push(`${p}（${e.message}）`);return null}const dir=p.replace(/spec\.json$/,""),f=(s.preview||{}).file;
  const m=(s.preview||{}).matrix;
  return {name:s.name,key:dir.replace(/\/$/,""),slug:dir.replace(/\/$/,"").split("/").pop(),title:s.title,group:s.group,zh:names[s.name]||s.title,preview:f?`data/${sub}/${dir}${f}`:null,matrix:m?`data/${sub}/${dir}${m}`:null}}))).filter(Boolean);
 /* 没有预览的条目不上网站，只在转化报告里列出 */
 const shown=items.filter(x=>x.preview||x.matrix);return {groups:ix.groups||[],items:shown,hidden:items.length-shown.length,bad}}
let D;
/* 各份数据分开读：哪一份坏了只影响用到它的栏目，其他栏目照常显示 */
{const st=p=>p.then(v=>({v}),e=>({e}));
 const [tk,dm,cp,pt]=await Promise.all([st(json("data/token.json")),st(get("data/design.md").then(r=>r.text())),st(list("components")),st(list("patterns"))]);
 const allBad=tk.e&&dm.e&&cp.e;
 if(!allBad)D={...window.SITE,designMd:dm.v,tokens:tk.v||{},components:cp.v?cp.v.items:[],patterns:pt.v?pt.v.items:[],groups:cp.v?cp.v.groups:[],hiddenPats:pt.v?pt.v.hidden:0,hiddenComps:cp.v?cp.v.hidden:0,
  bad:{components:cp.v?cp.v.bad:[],patterns:pt.v?pt.v.bad:[]},err:{tokens:tk.e&&tk.e.message,design:dm.e&&dm.e.message,components:cp.e&&cp.e.message,patterns:pt.e&&pt.e.message}};
 else{const e=tk.e;const file=location.protocol==="file:";
 $("#app").innerHTML=`<div class="ds-fail"><b>${file?"请双击「预览.command」打开本网站":"数据读取失败"}</b><p>${file?"直接双击 index.html 打开时，浏览器不允许页面读取本地的 data 文件夹。请双击同目录下的 <code>预览.command</code>，它会在本机启动预览并自动打开浏览器。":esc(e.message)}</p></div>`;return}}
const T=D.tokens;

/* ---- v6：嵌入 Octo 时的管理模式（地址形如 /ws/<id>/index.html#token=…）。独立打开时 EMB 为 null，网站行为不变 ---- */
const EMB=(()=>{const m=location.hash.match(/token=([\w-]+)/),id=(location.pathname.match(/\/ws\/([^/]+)\//)||[])[1];return m&&id?{token:m[1],id:decodeURIComponent(id)}:null})();
const api=(p,body,method)=>fetch(p.startsWith("/api/")?p:`/api/ws/${encodeURIComponent(EMB.id)}${p}`,{method:method||(body?"POST":"GET"),cache:"no-store",headers:{"x-dsm-token":EMB.token,"content-type":"application/json"},body:body?JSON.stringify(body):undefined})
 .then(async r=>{const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||`请求失败（${r.status}）`);return j});
const M=EMB?{editing:false,state:null,draft:{}}:null;
if(EMB){try{M.state=await api("/state");M.draft={...M.state.mappings}}catch(e){M.error=e.message;M.state={name:D.name,mappings:{},publishedMappings:{},revision:0}}}

/* ---- 组件预览里的 Token 变量：按 token.json 生成并注入每个预览 iframe，改 token.json 后预览同步变化 ---- */
const LIVE=(()=>{const v=new Map(),put=(n,x,force)=>{if(!n||x==null||x==="")return;n=n.startsWith("--")?n:"--"+n;if(force||!v.has(n))v.set(n,x)};
 ["color","spacing","radius","shadow","other","typography"].forEach(c=>{const gs=(T[c]||{}).groups;if(Array.isArray(gs))gs.forEach(g=>{if(!g||g.variantOf||!Array.isArray(g.tokens))return;
  g.tokens.forEach(t=>{if(t.kind==="usage"||t.series||typeof t.value!=="string")return;(t.names||[t.token]).forEach(n=>put(n,t.value,true))})})});
 try{((T.typography||{}).families||[]).forEach(f=>put(f.token,f.stack,true))}catch(e){}
 /* 文字样式的 fontSize / lineHeight / fontWeight 对应的变量（已由上面的 Token 定义的不重复） */
 try{((T.typography||{}).groups||[]).forEach(g=>(g.tokens||[]).forEach(t=>{if(t.refs)["fontSize","lineHeight","fontWeight"].forEach(k=>put(t.refs[k],t[k]))}))}catch(e){}
 return `:root{${[...v].map(([n,x])=>`${n}:${x}`).join(";")}}`})();
function live(f){try{const d=f.contentDocument;if(!d||!d.head||d.getElementById("ds-live-tokens"))return;const s=d.createElement("style");s.id="ds-live-tokens";s.textContent=LIVE;d.head.appendChild(s)}catch(e){}}
const icon=(n,c="")=>`<span class="ic ${c}">${ICONS[n]||""}</span>`;
const SECTIONS=[["overview","概览","sec-overview"],["color","颜色","sec-color"],["typography","字体","sec-type"],["spacing","间距","sec-spacing"],["radius","圆角","sec-radius"],["shadow","阴影","sec-shadow"],["components","组件","sec-component"],["patterns","Pattern","grid"]];
const ui={sc:{}};
const px=v=>{const m=/^(-?[\d.]+)px$/.exec(v||"");return m?Number(m[1]):null};
function isLight(v){let r,g,b,a=1;if(/^#/.test(v)){const h=v.length===4?v.replace(/#(.)(.)(.)/,"#$1$1$2$2$3$3"):v;[r,g,b]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));if(h.length===9)a=parseInt(h.slice(7,9),16)/255}else if(v==="transparent"){return true}else{const m=v.match(/[\d.]+/g)||[255,255,255];[r,g,b]=m.map(Number);a=m[3]!=null?Number(m[3]):1}return(0.299*r+0.587*g+0.114*b)*a+255*(1-a)>170}
function shell(key,title,desc,tools){const s=SECTIONS.find(x=>x[0]===key);return `<div class="sec-label">${s[1]}</div><div class="sec-head"><div><div class="sec-title">${esc(title)}</div>${desc?`<div class="sec-desc">${desc}</div>`:""}</div>${tools?`<div class="sec-tools">${tools}</div>`:""}</div><div class="sec-divider"></div>`}
const n=c=>T[c].groups.reduce((a,g)=>a+g.tokens.length,0);
const desc=t=>t.desc?esc(t.desc):`<span class="unsaid">源规范未说明</span>`;

/* 概览：Design.md 纯 md 预览 */
function md(src){const out=[];let ul=false;const inl=s=>esc(s).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/`([^`]+)`/g,"<code>$1</code>");
 src.split("\n").forEach(l=>{if(/^- /.test(l)){if(!ul){out.push("<ul>");ul=true}out.push(`<li>${inl(l.slice(2))}</li>`);return}if(ul){out.push("</ul>");ul=false}
 if(/^# /.test(l))out.push(`<h1 class="sec-title">${inl(l.slice(2))}</h1>`);else if(/^## /.test(l))out.push(`<h2>${inl(l.slice(3))}</h2>`);else if(/^### /.test(l))out.push(`<h3>${inl(l.slice(4))}</h3>`);else if(l.trim())out.push(`<p>${inl(l)}</p>`)});
 if(ul)out.push("</ul>");return out.join("")}
function rOverview(box){box.innerHTML=`<div class="sec-label">概览</div><article class="overview-prose overview-markdown">${md(D.designMd.replace(/^---[\s\S]*?---\n/,""))}</article>`}

/* 颜色 */
function rColor(box){const sw=t=>{const v=t.value,light=isLight(v),alpha=/^#[0-9a-f]{8}$/i.test(v)||v==="transparent"||/^rgba\(.*,\s*0?\.\d+\)$/.test(v),shown=t.raw||v;
 return `<div class="swatch" data-copy="${esc(v)}"><div class="chip-c ${light?"light-c":""} ${alpha?"checker":""}" ${alpha?"":`style="background:${v}"`}>${alpha?`<span class="fill" style="background:${v}"></span>`:""}<span style="color:${light?"rgba(0,0,0,.7)":"#fff"}">${esc(shown.toUpperCase())}</span><span class="copy" style="color:${light?"rgba(0,0,0,.6)":"#fff"}">${ICONS.copy}</span></div><div class="info"><div class="nm" title="${esc(t.name)}">${esc(t.name.replace(/^color-/,""))}</div><div class="tk" title="${esc(t.token)}">${esc(t.name===t.token&&t.desc?t.desc:t.token)}</div></div></div>`};
 const pal=T.color.groups.filter(g=>g.kind==="palette"),sem=T.color.groups.filter(g=>g.kind!=="palette"),c=gs=>gs.reduce((a,g)=>a+g.tokens.length,0);
 const subs=ts=>{const ks=[...new Set(ts.map(t=>t.subgroup||""))];return ks.length<2?`<div class="swatches">${ts.map(sw).join("")}</div>`:ks.map(k=>`<div class="sw-sub">${esc(k)}</div><div class="swatches">${ts.filter(t=>(t.subgroup||"")===k).map(sw).join("")}</div>`).join("")};
 box.innerHTML=shell("color","颜色",(pal.length?`${n("color")} 个颜色 token：${pal.length} 组基础色阶 + ${c(sem)} 个语义色。`:`${n("color")} 个颜色 token，分 ${sem.length} 组，按源规范的章节排列。`))+T.color.groups.map(g=>`<div class="sub-block"><div class="sub-title">${esc(g.label)}<small>${g.tokens.length} 个${g.kind==="palette"?" · 基础色阶":""}</small></div>${subs(g.tokens)}</div>`).join("")}

/* 页签（Demo seg-sm 样式），页签 = 源章节 */
function tabs(key,gs){if(gs.length<2)return"";const cur=ui.sc[key]||0;return `<div class="seg-sm scene-tabs" data-sc="${key}">${gs.map((g,i)=>`<button class="${i===cur?"on":""}" data-i="${i}" title="源章节：${esc(g.heading)}">${esc(g.tab)}</button>`).join("")}</div>`}
function spRows(list){const max=Math.max(...list.map(t=>px(t.value)||0),1);
 return `<div class="sp-list">${list.map(t=>{const v=px(t.value);return `<div class="sp-row" data-copy="${esc(t.value)}"><span class="nm">${esc(t.name)}</span><span class="vl">${esc(t.value)}</span><span class="bar">${v==null?"":`<i style="width:${Math.max(4,v/max*100)}%;max-width:${Math.max(4,v*2)}px"></i>`}</span><span class="ds" title="${esc((t.ref?"引用 "+t.ref.replace(/^--/,"")+" · ":"")+(t.desc||""))}">${t.desc?esc(t.desc):t.ref?"引用 "+esc(t.ref.replace(/^--/,"")):t.alt?esc(t.alt.label+" "+t.alt.value):`<span class="unsaid">源规范未说明</span>`}</span></div>`}).join("")}</div>`}

/* 字体 */
const isStyles=g=>g.kind==="styles"||g.heading==="Semantic Type Styles",isWeights=g=>g.kind==="weights"||g.heading==="Font Weight Tokens";
function rType(box){const ty=T.typography,gs=ty.groups,cur=ui.sc.typography??Math.max(0,gs.findIndex(isStyles));ui.sc.typography=cur;
 const wg=gs.find(isWeights),weights=wg?wg.tokens.map(t=>t.value):[];
 const fams=ty.families.some(f=>f.names)?ty.families.map(f=>({stack:f.stack,fn:f.name,fw:`${f.desc||""}${f.desc?" · ":""}${f.raw||f.stack}`})):[...new Set(ty.families.flatMap(f=>(f.stack||"").split(",").map(x=>x.trim().replace(/"/g,"")).filter(x=>/HarmonyOS/.test(x))))].map(f=>({stack:`'${f}'`,fn:f,fw:weights.length?"字重 "+weights.join(" / "):"字重见层级定义"}));
 const g=gs[cur],sample=D.sample,styles=gs.find(isStyles);
 const body=isStyles(g)?`<div class="type-table">${g.tokens.map(s=>`<div class="type-row" data-copy="${esc(s.name)}"><div><div class="tn">${esc(s.name)}</div><div class="tv">${[s.category,s.desc].filter(Boolean).map(esc).join(" · ")||'<span class="unsaid">源规范未说明</span>'}</div></div><div class="tv">${esc(s.fontSize)} / ${esc(s.lineHeight)}${s.fontWeight?" · "+esc(s.fontWeight):""}${s.refs&&s.refs.lineHeight&&!/^--/.test(s.refs.lineHeight)?`<br>${esc(s.refs.lineHeight)}`:""}</div><div class="sample" style="font-size:${Math.min(px(s.fontSize),56)}px;line-height:${Math.min(px(s.lineHeight),66)}px;font-weight:${s.fontWeight||400};font-family:${esc(ty.families[0]&&ty.families[0].names?ty.families[0].stack:"var(--font-sans)")},var(--font)">${esc(sample)}</div>${icon("copy")}</div>`).join("")}</div>`:spRows(g.tokens);
 box.innerHTML=shell("typography","字体",`${styles?styles.tokens.length+" 级文字样式，":""}字体家族 ${ty.families.some(f=>f.names)?fams.length+" 个":esc((fams[0]||{}).fn||"")}。`)+
 `<div class="sub-block"><div class="sub-title">字体家族</div><div class="fam-row">${fams.map(f=>`<div class="fam"><div class="aa" style="font-family:${esc(f.stack)},var(--font)">Aa</div><div><div class="fn">${esc(f.fn)}</div><div class="fw">${esc(f.fw)}</div></div></div>`).join("")}</div></div>`+
 `<div class="sub-block"><div class="sub-title">字号层级<small>${g.tokens.length} 个 · 源章节 ${esc(g.heading)}</small></div>${tabs("typography",gs)}${body}</div>`}

function rScale(key,title){return box=>{const gs=T[key].groups,cur=ui.sc[key]||0,g=gs[cur];
 if(!g){box.innerHTML=shell(key,title,`<span class="unsaid">源规范没有提供${title} Token，本栏为空。</span>`);return}
 const body=key==="radius"?`<div class="rad-grid">${g.tokens.map(t=>{const v=px(t.value);return `<div class="rad" data-copy="${esc(t.value)}"><div class="demo" style="border-radius:${Math.min(v||0,44)}px"></div><div class="nm">${esc(t.name)}</div><div class="vl">${v>=999?"完全圆角":esc(t.value)}${t.desc?" · "+esc(t.desc):t.ref?" · 引用 "+esc(t.ref.replace(/^--/,"")):""}</div></div>`}).join("")}</div>`:spRows(g.tokens);
 box.innerHTML=shell(key,title,gs.map(x=>`${esc(x.tab)} ${x.tokens.length} 个`).join("，")+"。")+`<div class="sub-block">${tabs(key,gs)}${body}</div>`}}

/* 阴影 */
function rShadow(box){const ts=T.shadow.groups[0].tokens;box.innerHTML=shell("shadow","阴影",`${ts.length} 级投影 token。`)+`<div class="sp-list">${ts.map(t=>`<div class="sp-row sh-row" data-copy="box-shadow: ${esc(t.value)};"><span class="sh-demo"><i style="box-shadow:${t.value}"></i></span><span class="nm">${esc(t.name)}</span><span class="vl sh-val">${esc(t.value)}</span><span class="ds" title="${esc(t.desc)}">${t.level?esc(t.level)+" · ":""}${desc(t)}</span></div>`).join("")}</div>`}

/* 组件 / Pattern：Demo 的分类表格（名称 | 预览） */
const groupsOf=list=>[...new Set(list.map(x=>x.group))].map(g=>({g,items:list.filter(x=>x.group===g)}));
/* 源规范没给分类时 spec.group 为空（目录直接是 <英文名>/），网站上不显示分类这一层 */
const isFlat=list=>list.length>0&&list.every(x=>!x.group);
const nameHtml=x=>`<span class="component-name-cn">${esc(x.zh)}</span><span class="component-name-en">${esc(x.name)}</span>`;
function rList(key,title,list,descText){return box=>{
 box.innerHTML=shell(key,title,descText,key==="components"?`<label class="dl-search">${icon("search")}<input placeholder="搜索组件名称" data-cq></label>`:"")+groupsOf(list).map(({g,items})=>`<div class="as-cat ct-cat" data-cgrp="${esc(g)}">${isFlat(list)?"":`<button type="button" class="as-cat-h ct-group-toggle" aria-expanded="true"><span>${esc(g)}</span><span class="category-chevron">${icon("chev-down")}</span></button>`}<div class="ct-table"><div class="ct-row ct-th"><div>名称</div><div>预览</div>${M&&key==="components"?"<div>设计组件</div>":""}</div>${items.map(x=>`<div class="ct-row cp-block" id="${key}-${esc(x.slug)}" data-key="${esc(x.key)}" data-q="${esc((x.zh+" "+x.name).toLowerCase())}"><div class="ct-name"><div class="nm">${nameHtml(x)}</div></div><div class="ct-preview">${x.preview?`<iframe class="cp-frame" src="${esc(x.preview)}" title="${esc(x.zh)}" loading="lazy"></iframe>`:`<div class="ct-empty">暂无预览：本次未生成，原因见转化报告</div>`}</div>${M&&key==="components"?`<div class="ct-mapcol" data-map="${esc(x.key)}">${mapCell(x.key)}</div>`:""}</div>`).join("")}</div></div>`).join("");
 box.addEventListener("click",e=>{const t=e.target.closest(".ct-group-toggle");if(!t)return;const o=t.getAttribute("aria-expanded")==="true";t.setAttribute("aria-expanded",String(!o));t.nextElementSibling.hidden=o});
 const q=$("[data-cq]",box);if(q)q.oninput=()=>{const v=q.value.trim().toLowerCase();$$(".cp-block",box).forEach(r=>r.hidden=!!v&&!r.dataset.q.includes(v));$$("[data-cgrp]",box).forEach(c=>c.hidden=!$(".cp-block:not([hidden])",c))}}}
/* 预览格：每个组件只有一个预览 html（转化 skill 的 s5b_pack 打包），预览和变体、状态切换条都在里面，单元格直接加载它。 */
/* 预览 iframe 高度：预览页通过 postMessage 上报（file:// 下也可用） */
/* 兜底（预览页里的 vh_guard.js 是主防护）：同一个 iframe 连续 8 次上报都比上次高，或超过 8000px，
   判定为高度和 iframe 互相撑高（源样式用了 vh 高度），停止跟随变高并在控制台报出；变矮照常跟随。 */
const PV_MAX=8000,PV_GROW=8;
addEventListener("message",e=>{const h=e.data&&e.data.pvHeight;if(!h)return;$$(".cp-frame").forEach(f=>{if(f.contentWindow!==e.source)return;
 const cur=parseFloat(f.style.height)||0;f._pvGrow=h>cur?(f._pvGrow||0)+1:0;
 if(f._pvStop||(h>cur&&(f._pvGrow>PV_GROW||h>PV_MAX))){if(!f._pvStop){f._pvStop=1;console.warn("预览高度持续增高，已停止跟随（多半是源样式用了 vh 高度）：",f.getAttribute("src")||f,h)}if(h<cur)f.style.height=h+"px";return}
 f.style.height=h+"px"})});

const pHid=()=>D.hiddenPats?`另有 ${D.hiddenPats} 个没有生成预览，不在这里展示，原因见转化报告。`:"";
const R={overview:rOverview,color:rColor,typography:rType,spacing:rScale("spacing","间距"),radius:rScale("radius","圆角"),shadow:rShadow,
 components:rList("components","组件",D.components,(isFlat(D.components)?`${D.components.length} 个组件；源规范没有给组件分类，按英文名排列。`:`${D.components.length} 个组件，按源规范的 ${D.groups.length} 个分类排列。`)+(D.hiddenComps?`另有 ${D.hiddenComps} 个组件没有生成预览，不在这里展示，原因见转化报告。`:"")),
 patterns:D.patterns.length?rList("patterns","Pattern",D.patterns,(isFlat(D.patterns)?`${D.patterns.length} 个页面模式；源规范没有给 Pattern 分类。${pHid()}`:`${D.patterns.length} 个页面模式，按源规范的 ${new Set(D.patterns.map(x=>x.group)).size} 个分类排列。${pHid()}`)):box=>{box.innerHTML=shell("patterns","Pattern",D.hiddenPats?`<span class="unsaid">源规范有 ${D.hiddenPats} 个 Pattern，但本次都没有生成预览，原因见转化报告。</span>`:`<span class="unsaid">源规范没有提供 Pattern（页面模式），本栏为空。</span>`)}};

/* 外壳：Demo 详情页（头部 + 左侧导航 + 连续滚动的栏目卡片） */
const navTree=(key,list)=>isFlat(list)?`<div class="dsd-sub">${list.map(x=>`<button data-jump="${key}-${esc(x.slug)}" title="${esc(x.zh+" "+x.name)}">${esc(x.zh)} ${esc(x.name)}</button>`).join("")}</div>`:`<div class="dsd-sub">${groupsOf(list).map(({g,items})=>`<div class="nav-category"><button class="sub-h" data-ccat aria-expanded="true"><span>${esc(g)}</span><span class="category-chevron">${icon("chev-down")}</span></button><div class="nav-category-items">${items.map(x=>`<button class="sub-l2" data-jump="${key}-${esc(x.slug)}" title="${esc(x.zh+" "+x.name)}">${esc(x.zh)} ${esc(x.name)}</button>`).join("")}</div></div>`).join("")}</div>`;
if(M)$("#app").classList.add("emb");
$("#app").innerHTML=`${M?`<div class="dsd-head" data-head></div><div class="edit-bar" data-editbar hidden></div>`:""}<div class="dsd-body"><nav class="dsd-nav">${SECTIONS.map(([k,l,ic])=>k==="components"||k==="patterns"?`<div class="nav-grp ${k==="components"?"open":""}"><button data-sec="${k}">${icon(ic)}${l}<span class="chev" data-toggle-sub>${icon("chev-down")}</span></button>${navTree(k,k==="components"?D.components:D.patterns)}</div>`:`<button data-sec="${k}">${icon(ic)}${l}</button>`).join("")}</nav>
 <div class="dsd-main" data-sec-main>${SECTIONS.map(([k])=>`<section class="sec-card" id="sec-${k}"></section>`).join("")}</div></div>`;
const main=$("[data-sec-main]");
/* 每个栏目单独渲染：数据有问题的栏目显示原因，不影响其他栏目 */
const TOKEN_KEYS={color:"color",typography:"typography",spacing:"spacing",radius:"radius",shadow:"shadow"};
function why(k){const E=D.err;if(k==="overview")return E.design&&`data/design.md 读取失败：${E.design}`;
 if(k==="components"||k==="patterns")return E[k]&&`data/${k}/index.json 读取失败：${E[k]}`;
 const c=TOKEN_KEYS[k];if(!c)return null;if(E.tokens)return `data/token.json 读取失败：${E.tokens}`;
 const x=T[c];if(!x||typeof x!=="object")return `token.json 里没有「${c}」这一部分`;
 if(!Array.isArray(x.groups))return `token.json 里「${c}」缺少 groups 字段${x.group!==undefined?"（现在写成了 group）":""}`;
 const i=x.groups.findIndex(g=>!g||!Array.isArray(g.tokens));if(i>=0)return `token.json 里「${c}」的第 ${i+1} 组缺少 tokens 字段${x.groups[i]&&x.groups[i].token!==undefined?"（现在写成了 token）":""}`;
 return null}
function draw(k){const box=$("#sec-"+k);if(!box)return;const s=SECTIONS.find(x=>x[0]===k);const fail=m=>{box.innerHTML=shell(k,s[1],"")+`<div class="ct-empty ds-sec-fail"><b>这一栏的数据无法解析，暂不显示</b><span>${esc(m)}</span><span>其他栏目不受影响；改好数据后刷新页面即可。</span></div>`};
 const m=why(k);if(m)return fail(m);try{R[k](box)}catch(e){console.error(k,e);fail(`渲染时出错：${e.message}`)}
 const b=(D.bad||{})[k];if(b&&b.length){const w=document.createElement("div");w.className="ct-empty ds-sec-fail";w.innerHTML=`<b>另有 ${b.length} 个条目的 spec.json 读不出来，未显示</b>${b.map(x=>`<span>${esc(x)}</span>`).join("")}`;box.appendChild(w)}}
SECTIONS.forEach(([k])=>draw(k));
main.addEventListener("click",e=>{const b=e.target.closest("[data-sc] [data-i]");if(b){const k=b.parentNode.dataset.sc;ui.sc[k]=Number(b.dataset.i);draw(k)}
 const c=e.target.closest("[data-copy]");if(c&&navigator.clipboard)navigator.clipboard.writeText(c.dataset.copy).catch(()=>{})});
const off=el=>el.getBoundingClientRect().top-main.getBoundingClientRect().top+main.scrollTop;
function setNav(k){$$(".dsd-nav [data-sec]").forEach(b=>b.classList.toggle("on",b.dataset.sec===k))}
function go(k,smooth){const c=$("#sec-"+k);if(!c)return;setNav(k);main.dataset.lock=1;main.scrollTo({top:off(c),behavior:smooth?"smooth":"auto"});clearTimeout(main._u);main._u=setTimeout(()=>delete main.dataset.lock,smooth?700:50);try{history.replaceState(null,"","#"+k)}catch(e){}}
$(".dsd-nav").onclick=e=>{const t=e.target.closest("[data-toggle-sub]");if(t){t.closest(".nav-grp").classList.toggle("open");return}
 const cc=e.target.closest("[data-ccat]");if(cc){const o=cc.getAttribute("aria-expanded")==="true";cc.setAttribute("aria-expanded",String(!o));cc.nextElementSibling.hidden=o;return}
 const j=e.target.closest("[data-jump]");if(j){const r=document.getElementById(j.dataset.jump);$$(".dsd-sub button").forEach(b=>b.classList.toggle("on",b===j));setNav(null);if(r){main.dataset.lock=1;main.scrollTo({top:off(r)-24,behavior:"smooth"});setTimeout(()=>delete main.dataset.lock,700)}return}
 const b=e.target.closest("[data-sec]");if(b){if(b.closest(".nav-grp"))b.closest(".nav-grp").classList.add("open");go(b.dataset.sec,true)}};
main.onscroll=()=>{if(main.dataset.lock)return;const top=main.scrollTop+80;let cur=SECTIONS[0][0];SECTIONS.forEach(([k])=>{if(off($("#sec-"+k))<=top)cur=k});setNav(cur)};
$$(".cp-frame").forEach(f=>{f.addEventListener("load",()=>live(f));live(f)});
const h=location.hash.slice(1);go(SECTIONS.some(s=>s[0]===h)?h:"overview",false);

/* ======================= v6：管理模式 ======================= */
function cur(){return M.editing?M.draft:M.state.mappings}
function same(a,b){return JSON.stringify(a||null)===JSON.stringify(b||null)}
/* 函数声明会提升：组件表在本段代码执行前就会渲染，不能用 const */
function typeLabel(t){return {COMPONENT_SET:"组件集",COMPONENT:"组件",INSTANCE:"组件实例"}[t]||t}
function mapCell(k){const mp=cur()[k],pub=(M.state.publishedMappings||{})[k];
 const tag=M.editing&&!same(mp,M.state.mappings[k])?`<span class="ct-map-tag new">本次修改</span>`:!same(mp,pub)?`<span class="ct-map-tag">未发布</span>`:"";
 if(!mp)return `${tag}<span class="ct-map-none">${pub&&tag?"已解除关联":"未关联设计组件"}</span>`;
 return `<a class="ct-map-name" href="${esc(mp.url)}" target="_blank" rel="noreferrer">${esc(mp.designName)}</a><span class="ct-map-sub">${[mp.library,typeLabel(mp.nodeType),mp.variantCount?mp.variantCount+" 个变体":""].filter(Boolean).map(esc).join(" · ")}</span>${tag}<div class="ct-map-preview">${mp.previewUrl?`<img src="${esc(mp.previewUrl)}" alt="${esc(mp.designName)}的设计组件预览">`:`<span class="ct-map-none">没有预览图</span>`}</div>`}
function refreshMaps(){$$("[data-map]").forEach(c=>c.innerHTML=mapCell(c.dataset.map))}
function toast(t){const d=document.createElement("div");d.className="toast-lite";d.textContent=t;document.body.appendChild(d);setTimeout(()=>d.remove(),2600)}
function modal({title,body,foot,wide,onClose}){const el=document.createElement("div");el.className="mask";
 el.innerHTML=`<div class="modal ${wide?"wide":""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><h3>${esc(title)}</h3><button class="x" data-x aria-label="关闭">${icon("close")}</button></div><div class="modal-body">${body}</div><div class="modal-foot">${foot}</div></div>`;
 document.body.appendChild(el);const close=()=>{el.remove();onClose&&onClose()};$("[data-x]",el).onclick=close;return {el,close,body:$(".modal-body",el)}}
function changes(from,to){const keys=[...new Set([...Object.keys(from),...Object.keys(to)])].filter(k=>!same(from[k],to[k]));
 const label=k=>{const x=D.components.find(c=>c.key===k);return x?`${x.zh} ${x.name}`:k};
 return keys.map(k=>({k,label:label(k),kind:!to[k]?"解除关联":!from[k]?"新增关联":"更换关联",to:to[k]}))}

function renderHead(){const s=M.state,n=Object.keys(cur()).length,dirty=!same(s.mappings,s.publishedMappings);
 $("[data-head]").innerHTML=`<div class="crumb"><button type="button" class="back" data-back aria-label="返回设计系统列表">${icon("chevron-left")}</button><button type="button" class="crumb-link" data-back>设计系统</button><span>/</span><span class="cur">${esc(s.name||D.name)}</span></div>
 <div class="dsd-title"><span class="ds-logo" style="background:${esc(D.logo)}">${icon("ds-logo")}</span><div><div class="dsd-name">${esc(s.name||D.name)}</div>
 <div class="dsd-meta">${esc(s.author||"")}${s.author?'<span class="bar"></span>':""}已关联设计组件 ${n} 个<span class="bar"></span>${s.version?`Agent 使用 V${s.version}`:"尚未发布到 Agent"}</div></div></div>
 <div class="dsd-actions">${M.editing?`<span class="ver-chip editing">编辑中</span><button class="btn btn-ghost" data-act="cancel">取消</button><button class="btn btn-primary" data-act="done">${icon("check")}完成</button>`
 :`${dirty?`<span class="ver-chip dirty">有未发布的修改</span>`:s.version?`<span class="ver-chip">V${s.version} · 已发布</span>`:""}<button class="btn btn-ghost" data-act="edit">${icon("edit")}编辑</button><button class="btn btn-primary" data-act="publish" title="${dirty?"发布未发布的修改":"没有新的修改时，可重新发布以按最新导出规则重新生成 Agent 包"}">${dirty||!s.version?"发布":"重新发布"}</button>`}</div>`;
 const bar=$("[data-editbar]");bar.hidden=!M.editing&&!M.error;
 bar.innerHTML=M.error?`<b>管理服务不可用</b>${esc(M.error)}`:`<b>编辑模式</b>在「组件」栏点击「编辑」关联 Pixso 设计组件。点「完成」保存到设计系统草稿；发布后，Agent 生成原型时才会带上这些关联。`}
function setEditing(on){M.editing=on;$("#app").classList.toggle("editing",on);
 $$("#sec-components .ct-table").forEach(t=>t.classList.toggle("has-row-actions",on));
 $$("#sec-components .ct-row").forEach(r=>{const a=$(".ct-actions",r);if(a)a.remove();if(!on)return;
  const d=document.createElement("div");d.className="ct-actions";d.innerHTML=r.classList.contains("ct-th")?"操作":`<button class="cmp-edit" data-link="${esc(r.dataset.key)}">编辑</button>`;r.appendChild(d)});
 renderHead();refreshMaps()}

async function pixsoStatus(){try{return (await api("/api/pixso/status")).status}catch(e){return "disconnected"}}
function openEditor(k){const x=D.components.find(c=>c.key===k);if(!x)return;const old=M.draft[k];
 let url=old?old.url:"",fresh=null,busy=false,err="",seq=0,poll;
 const m=modal({title:"编辑组件",wide:true,onClose:()=>{seq++;clearInterval(poll)},
  body:`<div class="px-conn" data-conn>正在检查 Pixso 连接…</div><div class="ed-fields"><label>中文名称<input readonly value="${esc(x.zh)}"></label><label>英文名称<input readonly value="${esc(x.name)}"></label>
  <label class="full">设计组件链接<div class="link-ctl"><input data-url type="url" value="${esc(url)}" placeholder="粘贴 Pixso 组件、组件集或组件实例的链接（含 item-id）"><button class="btn btn-ghost" data-resolve>关联</button></div></label></div>
  <p class="ed-feedback" data-fb aria-live="polite"></p>
  <div class="cmp2"><section><div class="cmp2-h"><small>原型组件</small><b>${esc(x.zh)} ${esc(x.name)}</b><div class="cmp2-tags"><span>当前设计系统</span></div></div><div class="cmp2-stage">${x.preview?`<iframe data-proto title="原型组件预览" src="${esc(x.preview)}"></iframe>`:`<div class="cmp2-empty">没有原型预览</div>`}</div><div class="cmp2-meta">${esc(x.group||"")}</div></section>
  <section><div class="cmp2-h"><small>设计组件</small><b data-dname></b><div class="cmp2-tags" data-dtags></div></div><div class="cmp2-stage" data-dstage></div><div class="cmp2-meta" data-dmeta></div></section></div>`,
  foot:`<span class="foot-note">保存后进入编辑内容，点页面「完成」保存到设计系统</span><button class="btn btn-ghost" data-no>取消</button><button class="btn btn-primary" data-save disabled>保存</button>`});
 const el=m.el,inp=$("[data-url]",el),f=$("[data-proto]",el);if(f)f.addEventListener("load",()=>live(f));
 const draw=()=>{const v=inp.value.trim(),unlink=!!old&&!v,shown=fresh||(!busy&&!err&&v===(old&&old.url)?old:null);
  $("[data-fb]",el).className="ed-feedback"+(err?" error":"");$("[data-fb]",el).textContent=err||(busy?"正在从 Pixso 云端读取组件…":fresh?"已读取设计组件，确认无误后点「保存」。":unlink?"链接已清空，保存后解除关联。":v&&!shown?"点击「关联」读取设计组件。":"");
  $("[data-resolve]",el).disabled=!v||busy;$("[data-resolve]",el).innerHTML=busy?'<span class="spin"></span> 读取中':shown||err?"重新关联":"关联";
  $("[data-dname]",el).textContent=busy?"正在读取…":shown?shown.designName:v?"待关联":"未关联";
  $("[data-dtags]",el).innerHTML=shown?`${shown.library?`<span>${esc(shown.library)}</span>`:""}<span class="ok">${fresh?"已读取":"已关联"}</span>`:"";
  $("[data-dstage]",el).innerHTML=shown&&shown.previewUrl?`<img src="${esc(shown.previewUrl)}" alt="${esc(shown.designName)}">`:`<div class="cmp2-empty">${busy?'<span class="spin"></span>':v?"点击「关联」查看设计组件预览":"未关联设计组件"}</div>`;
  $("[data-dmeta]",el).textContent=shown?[typeLabel(shown.nodeType),shown.width&&`${Math.round(shown.width)}×${Math.round(shown.height)}`,shown.variantCount&&`${shown.variantCount} 个变体`,`节点 ${shown.nodeId}`].filter(Boolean).join(" · "):"";
  $("[data-save]",el).disabled=busy||!(fresh&&fresh.url===v||fresh&&v===fresh.input||unlink);$("[data-save]",el).textContent=unlink?"解除关联":"保存"};
 const conn=async()=>{const st=await pixsoStatus(),c=$("[data-conn]",el);if(!c)return st;
  c.className="px-conn"+(st==="connected"?" ok":"");c.innerHTML=st==="connected"?"已连接 Pixso 账号，可从云端读取组件。":`${st==="authorizing"?"正在等待浏览器中的 Pixso 授权…":"尚未连接 Pixso 账号，读取组件前需要先授权。"}<button class="btn btn-ghost" data-connect>${st==="authorizing"?"重新打开授权页":"连接 Pixso"}</button>`;
  const b=$("[data-connect]",c);if(b)b.onclick=async()=>{b.disabled=true;try{await api("/api/pixso/connect",{});clearInterval(poll);poll=setInterval(async()=>{if(await conn()==="connected")clearInterval(poll)},2000)}catch(e){err=e.message;draw()}finally{b.disabled=false}};return st};
 const resolve=async()=>{const v=inp.value.trim(),my=++seq;busy=true;err="";fresh=null;draw();
  try{const r=await api("/api/pixso/resolve",{url:v});if(my!==seq)return;fresh={...r.mapping,input:v}}catch(e){if(my!==seq)return;err=e.message;conn()}finally{if(my===seq){busy=false;draw()}}};
 inp.addEventListener("input",()=>{seq++;busy=false;fresh=null;err="";draw()});
 inp.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing&&inp.value.trim())resolve()});
 $("[data-resolve]",el).onclick=resolve;$("[data-no]",el).onclick=m.close;
 $("[data-save]",el).onclick=()=>{const v=inp.value.trim();if(old&&!v)delete M.draft[k];else if(fresh){const {input,...mp}=fresh;M.draft[k]=mp}m.close();refreshMaps();renderHead()};
 conn();draw();inp.focus()}

async function done(){const b=$('[data-act="done"]');b.disabled=true;
 try{M.state=await api("/state",{mappings:M.draft,expectedRevision:M.state.revision},"PUT");M.draft={...M.state.mappings};setEditing(false);toast("已保存到设计系统草稿")}
 catch(e){b.disabled=false;toast(e.message)}}
function cancel(){if(changes(M.state.mappings,M.draft).length&&!confirm("放弃本次编辑的修改？"))return;M.draft={...M.state.mappings};setEditing(false)}
function publish(){const list=changes(M.state.publishedMappings||{},M.state.mappings);
 const m=modal({title:"发布设计系统",body:`<p style="color:var(--text-2);font-size:13px;line-height:1.8">发布后会重新生成 Agent 版设计系统包并安装到 Octo，新建的会话生成原型时使用新版本。${M.state.version?`当前 Agent 使用 V${M.state.version}，本次发布为 V${M.state.version+1}。`:"这是首次发布，版本为 V1。"}</p>
  ${list.length?`<ul class="pub-list">${list.map(c=>`<li>${esc(c.kind)}：<b>${esc(c.label)}</b>${c.to?` → ${esc(c.to.designName)}`:""}</li>`).join("")}</ul>`:`<p style="font-size:13px;color:var(--text-3)">设计组件关联没有变化。</p>`}
  <input class="pub-note" data-note maxlength="200" placeholder="发布说明（选填）"><div class="pub-steps" data-steps hidden></div>`,
  foot:`<button class="btn btn-ghost" data-no>取消</button><button class="btn btn-primary" data-ok>发布</button>`});
 $("[data-no]",m.el).onclick=m.close;
 $("[data-ok]",m.el).onclick=async()=>{const ok=$("[data-ok]",m.el),steps=$("[data-steps]",m.el);ok.disabled=true;$("[data-no]",m.el).disabled=true;ok.innerHTML='<span class="spin"></span> 发布中';steps.hidden=false;steps.className="pub-steps";steps.textContent="正在生成 Agent 版设计系统包并校验…";
  try{const r=await api("/publish",{note:$("[data-note]",m.el).value.trim(),expectedRevision:M.state.revision});M.state=r.state;M.draft={...M.state.mappings};steps.textContent=r.steps.join("\n");ok.textContent="完成";ok.disabled=false;ok.onclick=m.close;renderHead();refreshMaps();toast(`已发布 V${M.state.version}`)}
  catch(e){steps.className="pub-steps error";steps.textContent=e.message;ok.textContent="重试";ok.disabled=false;$("[data-no]",m.el).disabled=false}}}

if(M){
 /* 嵌在 Octo（跨域 iframe）里时，Electron 不会触发子 iframe 的 loading="lazy"，预览格永远不加载。
    改为以网站自己的滚动容器为基准做懒加载：进入可视范围（含前后 800px）才设置 src。 */
 const lazy=$$(".cp-frame[loading=lazy]");
 const io=window.IntersectionObserver?new IntersectionObserver(es=>es.forEach(e=>{if(!e.isIntersecting)return;const f=e.target;io.unobserve(f);if(f.dataset.src){f.src=f.dataset.src;delete f.dataset.src}}),{root:main,rootMargin:"800px 0px"}):null;
 lazy.forEach(f=>{f.removeAttribute("loading");if(!io)return;f.dataset.src=f.getAttribute("src");f.removeAttribute("src");io.observe(f)});
 renderHead();
 $("[data-head]").addEventListener("click",e=>{if(e.target.closest("[data-back]"))return parent.postMessage({type:"dsm:back"},"*");
  const a=e.target.closest("[data-act]");if(!a||a.disabled)return;({edit:()=>setEditing(true),cancel,done,publish})[a.dataset.act]()});
 $("#sec-components").addEventListener("click",e=>{const b=e.target.closest("[data-link]");if(b&&M.editing)openEditor(b.dataset.link)})}
})();
