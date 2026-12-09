// 阶段3c：预览打包。让每个组件 / Pattern 只有一个可单独打开的预览 html，网站单元格直接加载它。
//  - 有预览格的组件（spec.preview.matrix）：把 preview.json 和 combos/*.html 的全部组合片段、变体 / 状态切换条
//    打包进 spec.preview.file 这一个 html（覆盖原来的整张预览），删掉 combos/；preview.json 保留给校验和报告，
//    其中 combos 改成「<文件>#<组合>」，用法示例改成「<文件>#use=N」。
//  - 其他预览 html（没有预览格的组件、Pattern）：原样保留，只把样式内联。
//  - 样式：data/token.css、data/preview.css 仍是唯一源头，打包时只内联这个 html 实际用到的规则和变量
//    （<style data-from="…/preview.css">），所以 html 不依赖外部样式、可以直接双击打开。
//    手改了 token.css / preview.css 后重跑本脚本即可（会从 html 里内嵌的组合重新内联，不需要 combos/）。
//    改 token.json 不用重跑：网站加载预览时按 token.json 注入变量。
// 用法：node s5b_pack.js <工作目录>
const fs=require('fs'),path=require('path'),{chromium}=require('playwright');
const W=path.resolve(process.argv[2]),DATA=path.join(W,'data');
const SHEETS=['token.css','preview.css'].filter(f=>fs.existsSync(path.join(DATA,f)));
/* 预览格框架的隔离（预览格契约 F2，工具包 ds-kit check-frame 检查）：网站框架稳定，设计系统只是数据。
   设计系统样式里的全局重置、html/body 的边距底色、div 的布局不能改变预览格本身：框架自己的元素用 id 选择器 + !important 固定，
   切换条在 shadow DOM 里，宿主元素用行内 all:initial 挡住外部样式。见 references/失败案例.md 案例 11、13 */
const ISOLATE='html,body{margin:0!important;padding:0!important;border:0!important;background:transparent!important;min-height:0!important;height:auto!important}'
 +'body>.pvx-wrap{display:block!important;box-sizing:border-box!important;margin:0!important;border:0!important;background:transparent!important;padding:16px 20px 18px!important}'
 +'#pv-stage{display:flex!important;flex-direction:row!important;justify-content:center!important;align-items:center!important;box-sizing:border-box!important;min-height:120px!important;padding:24px!important;margin:0 0 14px!important;border:0!important;background:transparent!important;overflow-x:auto!important}'
 +'#pv-stage>.pv-host{display:block!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important}';
const RUNTIME=fs.readFileSync(path.join(__dirname,'site/vh_guard.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'site/preview_runtime.js'),'utf8');  // vh_guard：防止 vh 高度和 iframe 自适应互相撑高
const BARCSS=fs.readFileSync(path.join(__dirname,'site/preview_bar.css'),'utf8');

/* ---------- 相对地址换算：内容从 fromDir 挪到 toDir 时，相对地址要跟着改 ---------- */
const isRel=u=>u&&!/^(data:|#|[a-z][a-z0-9+.-]*:|\/|\{|\$)/i.test(u.trim());
const rebase=(u,fromDir,toDir)=>isRel(u)?path.relative(toDir,path.resolve(fromDir,u.trim())).split(path.sep).join('/')||'.':u;
const rebaseCss=(css,fromDir,toDir)=>css.replace(/url\(\s*(['"]|&quot;)?([^'")&]+)\1\s*\)/g,(m,q,u)=>`url(${q||''}${rebase(u,fromDir,toDir)}${q||''})`);
const rebaseHtml=(h,fromDir,toDir)=>rebaseCss(h.replace(/(\s(?:src|href|xlink:href|poster)=")([^"]*)"/g,(m,a,u)=>`${a}${rebase(u,fromDir,toDir)}"`),fromDir,toDir);
const fullCss=(f,dir)=>rebaseCss(fs.readFileSync(path.join(DATA,f),'utf8'),DATA,dir);
const relSheet=(f,dir)=>path.relative(dir,path.join(DATA,f)).split(path.sep).join('/');

/* ---------- 裁剪：只留命中元素的规则和用到的变量 ----------
   规则文本一律取源文件原文（不用浏览器 CSSOM 的 cssText：带 var() 的简写属性后面再跟单独的属性时，
   cssText 会把它序列化成空值，例如 padding-top: ;），浏览器只负责判断选择器有没有命中元素。 */
/* 把一段 CSS 切成顶层块：{pre, body, raw}；pre 为空表示块外的注释、空白 */
function blocks(css){const out=[];let i=0,start=0;const n=css.length;
 while(i<n){const c=css[i];
  if(c==='/'&&css[i+1]==='*'){const e=css.indexOf('*/',i+2);i=e<0?n:e+2;continue}
  if(c==='"'||c==="'"){i++;while(i<n&&css[i]!==c){if(css[i]==='\\')i++;i++}i++;continue}
  if(c===';'&&css.slice(start,i).trim().startsWith('@')){out.push({pre:css.slice(start,i+1).trim(),body:null});i++;start=i;continue}   // @import / @charset
  if(c==='{'){let d=1,k=i+1;
   while(k<n&&d){const ch=css[k];
    if(ch==='/'&&css[k+1]==='*'){const e=css.indexOf('*/',k+2);k=e<0?n:e+2;continue}
    if(ch==='"'||ch==="'"){k++;while(k<n&&css[k]!==ch){if(css[k]==='\\')k++;k++}k++;continue}
    if(ch==='{')d++;else if(ch==='}')d--;k++}
   out.push({pre:css.slice(start,i).replace(/\/\*[\s\S]*?\*\//g,'').trim(),body:css.slice(i+1,k-1)});i=k;start=k;continue}
  i++}
 return out}
/* 声明按顶层分号切开（值里的括号、引号、data: 地址里的分号不切） */
function decls(body){const out=[];let d=0,q=null,cur='';
 for(let i=0;i<body.length;i++){const c=body[i];
  if(q){cur+=c;if(c==='\\'){cur+=body[++i]||''}else if(c===q)q=null;continue}
  if(c==='"'||c==="'"){q=c;cur+=c;continue}
  if(c==='/'&&body[i+1]==='*'){const e=body.indexOf('*/',i+2);i=e<0?body.length:e+1;continue}
  if(c==='(')d++;if(c===')')d--;
  if(c===';'&&!d){if(cur.trim())out.push(cur.trim());cur='';continue}cur+=c}
 if(cur.trim())out.push(cur.trim());return out}
const NEST=/^@(media|supports|layer|container|document|scope)\b/i;
const isRootSel=s=>s.split(',').every(x=>/^(:root|html)$/.test(x.trim()));
/* 收集全部选择器（含 @media 等里面的），交给浏览器判断命中 */
function selectors(css,acc){for(const b of blocks(css)){if(b.body===null||!b.pre)continue;if(b.pre.startsWith('@')){if(NEST.test(b.pre))selectors(b.body,acc)}else acc.add(b.pre)}return acc}
async function prune(pg,file,sheets){
 await pg.goto('file://'+file);await pg.waitForTimeout(80);
 const all=new Set();for(const css of Object.values(sheets))selectors(css,all);
 const sels=[...all];
 const hits=await pg.evaluate(sels=>{
  const DYN=/::?(hover|focus-within|focus-visible|focus|active|visited|target|before|after|placeholder|selection|first-letter|first-line|marker|backdrop|file-selector-button|-webkit-[a-z-]+|-moz-[a-z-]+|-ms-[a-z-]+)(\([^()]*\))?/g;
  const split=s=>{const a=[];let d=0,c='';for(const ch of s){if('(['.includes(ch))d++;if(')]'.includes(ch))d--;if(ch===','&&!d){a.push(c);c=''}else c+=ch}a.push(c);return a};
  return sels.map(sel=>split(sel).some(s=>{s=s.replace(DYN,'').trim()||'*';try{return !!document.querySelector(s)}catch(e){return true}}))},sels);
 const HIT=new Set(sels.filter((s,i)=>hits[i]));
 const html=fs.readFileSync(file,'utf8').replace(/<style data-from[\s\S]*?<\/style>/g,'');
 const used=new Set(),grab=t=>{for(const m of t.matchAll(/var\(\s*(--[\w-]+)/g))used.add(m[1])};grab(html);
 const rootDecl=new Map(),keyframes=[];
 function walk(css,depth){const kept=[];
  for(const b of blocks(css)){
   if(b.body===null){kept.push(b.pre);continue}
   if(!b.pre)continue;
   if(b.pre.startsWith('@')){
    if(/^@(-[a-z]+-)?keyframes\s/i.test(b.pre)){keyframes.push({name:b.pre.split(/\s+/)[1],text:b.pre+'{'+b.body+'}'});continue}
    if(NEST.test(b.pre)){const t=walk(b.body,depth+1);if(t)kept.push(b.pre+'{'+t+'}');continue}
    kept.push(b.pre+'{'+b.body+'}');continue}   // @font-face、@property、@page 等原样保留
   const ds=decls(b.body);
   if(!depth&&isRootSel(b.pre)&&ds.length&&ds.every(d=>d.startsWith('--'))){for(const d of ds){const i=d.indexOf(':');rootDecl.set(d.slice(0,i).trim(),d.slice(i+1).trim())}continue}
   if(HIT.has(b.pre)){const t=b.pre+'{'+b.body+'}';kept.push(t);grab(t)}}
  return kept.join('\n')}
 const out={};for(const [k,css] of Object.entries(sheets))out[k]=walk(css,0);
 let grew=true;while(grew){grew=false;for(const v of [...used]){const x=rootDecl.get(v);if(x)for(const m of x.matchAll(/var\(\s*(--[\w-]+)/g))if(!used.has(m[1])){used.add(m[1]);grew=true}}}
 const keptText=Object.values(out).join('\n');
 const kf=keyframes.filter(k=>new RegExp('animation(-name)?\\s*:[^;}]*\\b'+k.name.replace(/[-]/g,'\\-')+'\\b').test(keptText)).map(k=>k.text);
 const firstKey=Object.keys(out)[Object.keys(out).length-1];if(kf.length)out[firstKey]+='\n'+kf.join('\n');
 const vars=[...rootDecl].filter(([k])=>used.has(k));
 return {sheets:out,vars:vars.map(([k,v])=>`${k}:${v}`).join(';'),nVars:vars.length,nAll:rootDecl.size}}

const styleTags=(dir,r)=>SHEETS.map((f,i)=>`<style data-from="${relSheet(f,dir)}">${i===0&&r.vars?`:root{${r.vars}}\n`:''}${r.sheets[relSheet(f,dir)]||''}</style>`).join('');
const fullSheets=dir=>Object.fromEntries(SHEETS.map(f=>[relSheet(f,dir),fullCss(f,dir)]));
/* 把 html 里对 token.css / preview.css 的引用（<link> 或上次内联的 <style data-from>）换成 tags */
function swapSheets(h,dir,tags){let first=true;const put=()=>{const t=first?tags:'';first=false;return t};
 const names=SHEETS.map(f=>relSheet(f,dir));
 h=h.replace(/<link\b[^>]*href="([^"]+)"[^>]*>|<style data-from="([^"]+)">[\s\S]*?<\/style>/g,(m,u1,u2)=>(u1?/stylesheet/.test(m)&&names.includes(u1):names.includes(u2))?put():m);
 if(first)h=h.replace(/<head>/,'<head>'+put());return h}

/* ---------- 预览格组件：读出全部组合片段 ---------- */
function fragments(dir,P,file){
 const html=fs.existsSync(path.join(dir,file))?fs.readFileSync(path.join(dir,file),'utf8'):'';
 const m=/<script type="application\/json" id="pv-data">([\s\S]*?)<\/script>/.exec(html);
 const packed=Object.values(P.combos).every(f=>f.split('#')[0]===file);   // preview.json 已指向打包后的 html：从内嵌的组合重来；s5 刚重新出图时用新的 combos/
 if(packed){if(!m)throw new Error('preview.json 已是打包格式，但 '+file+' 里没有内嵌组合，请重跑 s5_preview');const d=JSON.parse(m[1]);return {combos:d.combos,usages:d.usages,frameCss:d.frameCss||''}}
 const one=f=>{const p=path.join(dir,f.split('#')[0]),h=fs.readFileSync(p,'utf8');
  const x=/<div class="pv-host ?([^"]*)">([\s\S]*)<\/div><\/div><script>/.exec(h);if(!x)throw new Error('读不出组合片段 '+p);
  return {cls:x[1].trim(),html:rebaseHtml(x[2],path.dirname(p),dir),css:[...h.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(y=>y[1]).join('\n')}};
 const combos={};let frameCss='';for(const [k,f] of Object.entries(P.combos)){const o=one(f);frameCss=frameCss||o.css;combos[k]={cls:o.cls,html:o.html}}
 const usages=(P.usages||[]).map(u=>{const o=one(u.file);return {label:u.label,cls:o.cls,html:o.html}});
 return {combos,usages,frameCss}}
const enc=k=>k.split('&').filter(Boolean).map(x=>{const i=x.indexOf('=');return x.slice(0,i)+'='+encodeURIComponent(x.slice(i+1))}).join('&');

(async()=>{
 const b=await chromium.launch(),pg=await b.newPage({viewport:{width:1000,height:700}});
 const rep={matrix:0,plain:0,before:0,after:0,items:[]};
 const specs=[];(function w(d){if(!fs.existsSync(d))return;for(const f of fs.readdirSync(d)){const x=path.join(d,f);if(fs.statSync(x).isDirectory())w(x);else if(f==='spec.json')specs.push(x)}})(path.join(DATA,'components'));
 (function w(d){if(!fs.existsSync(d))return;for(const f of fs.readdirSync(d)){const x=path.join(d,f);if(fs.statSync(x).isDirectory())w(x);else if(f==='spec.json')specs.push(x)}})(path.join(DATA,'patterns'));
 for(const sp of specs.sort()){
  const dir=path.dirname(sp),S=JSON.parse(fs.readFileSync(sp,'utf8')),pv=S.preview||{};if(!pv.file)continue;
  const out=path.join(dir,pv.file),probe=path.join(dir,'.__pack_probe.html'),rel=path.relative(DATA,out);
  try{
  if(pv.matrix&&fs.existsSync(path.join(dir,pv.matrix))){
   const P=JSON.parse(fs.readFileSync(path.join(dir,pv.matrix),'utf8'));
   const F=fragments(dir,P,pv.file);
   const all=[...Object.values(F.combos),...F.usages];
   rep.before+=SHEETS.reduce((n,f)=>n+fs.statSync(path.join(DATA,f)).size,0)*all.length;
   fs.writeFileSync(probe,`<!doctype html><html><head><meta charset="utf-8"></head><body><div class="pv-gallery pv-combo">${all.map(c=>`<div class="pv-host ${c.cls}">${c.html}</div>`).join('')}</div><div class="pvx-bar"></div></body></html>`);
   const r=await prune(pg,probe,fullSheets(dir));
   const data={keys:P.keys,default:P.default,variants:P.variants,states:P.states||null,omitted:P.omitted||{},combos:F.combos,usages:F.usages,frameCss:F.frameCss};
   const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${S.title||''} ${S.name||''}</title>
${styleTags(dir,r)}
<style data-pv="frame">${F.frameCss}</style>
<style data-pv="bar">${BARCSS}</style>
<style data-pv="isolate">${ISOLATE}</style>
</head><body><div class="pvx-wrap"><div class="pv-gallery pv-combo" id="pv-stage"><div class="pv-host"></div></div><div id="pv-bar" style="all:initial;display:block"></div></div>
<script type="application/json" id="pv-data">${JSON.stringify(data).replace(/</g,'\\u003c')}</script>
<script>${RUNTIME}</script>
</body></html>`;
   fs.writeFileSync(out,html);
   P.combos=Object.fromEntries(Object.keys(P.combos).map(k=>[k,pv.file+(k?'#'+enc(k):'')]));
   P.usages=(P.usages||[]).map((u,i)=>({...u,file:pv.file+'#use='+i}));
   fs.writeFileSync(path.join(dir,pv.matrix),JSON.stringify(P,null,1));
   fs.rmSync(path.join(dir,'combos'),{recursive:true,force:true});
   rep.matrix++;rep.after+=html.length;rep.items.push({file:rel,kb:+(html.length/1024).toFixed(1),vars:`${r.nVars}/${r.nAll}`,combos:Object.keys(F.combos).length});
  }else if(fs.existsSync(out)){
   const src=fs.readFileSync(out,'utf8');
   fs.writeFileSync(probe,swapSheets(src,dir,''));
   const r=await prune(pg,probe,fullSheets(dir));
   const html=swapSheets(src,dir,styleTags(dir,r));fs.writeFileSync(out,html);
   rep.plain++;rep.before+=src.length+SHEETS.reduce((n,f)=>n+fs.statSync(path.join(DATA,f)).size,0);rep.after+=html.length;rep.items.push({file:rel,kb:+(html.length/1024).toFixed(1),vars:`${r.nVars}/${r.nAll}`});
  }
  }finally{fs.rmSync(probe,{force:true})}
 }
 await b.close();
 fs.writeFileSync(path.join(W,'_trace/pack.report.json'),JSON.stringify(rep,null,1));
 console.log(`预览打包：预览格组件 ${rep.matrix} 个、其他预览 ${rep.plain} 个；加载样式总量 ${(rep.before/1048576).toFixed(1)} MB → ${(rep.after/1048576).toFixed(1)} MB`);
})().catch(e=>{console.error(e);process.exit(1)});
