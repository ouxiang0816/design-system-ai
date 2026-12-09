// 阶段3b：组件预览格（变体 / 预览 / 状态）。三种配方共用。
// 输入：_trace/preview.src/<英文名>.json（模型写，格式见 references/组件与预览.md「预览格」）与 plan.preview
// 输出：data/components/<分组>/<英文名>/preview.json + combos/*.html（每个"变体 + 状态"组合一份可单独打开的片段，中间产物）
//       结束时自动运行 s5b_pack.js：把组合打包进组件的预览 html，删掉 combos/
//       data/preview.css 末尾追加「交互状态定格」规则；_trace/preview.report.json
// 交互状态（悬停、聚焦、按下）：把源样式里的 :hover 等改写成属性选择器 [data-pv-hover] 等，再给组件的主控件（第一个可交互元素）
//   及它到组件根节点的祖先链加上这个属性，相当于把鼠标停在 / 焦点落在这个控件上。
// 规则：只生成源规范定义过的组合；外观和默认状态完全一样的状态视为源样式未定义，去掉并记录原因；
//       没有内容的组合和取值都不出现在 preview.json 里（只记在 omitted）。
// 用法：node s5_preview.js <工作目录> [Storybook 地址（能源配方）]
const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url'),{chromium}=require('playwright');
const W=path.resolve(process.argv[2]),SB=process.argv[3],DATA=path.join(W,'data'),SRC=path.join(W,'_src');
const plan=JSON.parse(fs.readFileSync(path.join(W,'_trace/plan.json'))),PV=plan.preview||{};
const ROOT=path.join(SRC,PV.root||'');
const MAXC=PV.maxCombos||64;

/* ---------- 交互状态定格：把源样式的 :hover 等规则复制一份，伪类换成 [data-pv-<状态>] 属性 ---------- */
const PSEUDO={hover:[':hover'],focus:[':focus-visible',':focus-within',':focus'],active:[':active']};
function rules(css){const out=[];let i=0;while(i<css.length){const j=css.indexOf('{',i);if(j<0)break;let d=1,k=j+1;while(k<css.length&&d){if(css[k]==='{')d++;else if(css[k]==='}')d--;k++}out.push([css.slice(i,j).trim(),css.slice(j+1,k-1)]);i=k}return out}
function splitSel(s){const a=[];let d=0,c='';for(const ch of s){if('(['.includes(ch))d++;if(')]'.includes(ch))d--;if(ch===','&&!d){a.push(c);c=''}else c+=ch}a.push(c);return a.map(x=>x.trim()).filter(Boolean)}
function force(css){const add=[];for(const [sel,body] of rules(css)){
  if(sel.startsWith('@')){if(/^@(media|supports|layer)/.test(sel)){const f=force(body);if(f)add.push(sel+'{'+f+'}')}continue}
  const sels=sel.replace(/\/\*[\s\S]*?\*\//g,'');
  for(const [st,ps] of Object.entries(PSEUDO)){const news=[];
   for(const s of splitSel(sels)){let t=s,hit=false;for(const p of ps){const re=new RegExp('(?<!\\\\)'+p.replace(/[-]/g,'\\-')+'(?![\\w-])','g');if(re.test(t)){hit=true;t=t.replace(re,'[data-pv-'+st+']')}}
    if(hit)news.push(t)}
   if(news.length)add.push(news.join(',')+'{'+body+'}')}}
 return add.join('\n')}
const MARK='/* ==== 预览格：交互状态定格（s5_preview 由源样式的 :hover / :focus / :active 规则复制生成） ==== */';
const pcss=path.join(DATA,'preview.css');let base=fs.readFileSync(pcss,'utf8');base=base.split('\n'+MARK)[0];
const forced=force(base);fs.writeFileSync(pcss,base+'\n'+MARK+'\n'+forced+'\n');

/* ---------- 出处：q 必须能在源文件里逐字找到 ---------- */
const bad=[];
function cite(o,where){if(!o||!o.q)return null;const f=path.join(SRC,o.f||'');if(!o.f||!fs.existsSync(f)){bad.push(`${where}：出处文件不存在 ${o.f}`);return null}
 const L=fs.readFileSync(f,'utf8').split('\n'),qs=[].concat(o.q);const lines=[];
 for(const q of qs){const n=L.findIndex(l=>l.includes(q));if(n<0)bad.push(`${where}：在 ${o.f} 里找不到「${q}」`);else lines.push(n+1)}
 return lines.length?`${o.f}:${lines.join(',')}`:null}

/* ---------- 组合 ---------- */
const keyOf=(v,keys)=>keys.map(k=>`${k}=${v[k]}`).join('&');
function enumerate(P){const axes=[...(P.variants||[]).map(a=>[a.key,a.options.map(o=>o.value)])];
 const S=P.states;if(S&&S.mode==='single')axes.push([S.key,S.options.map(o=>o.value)]);
 if(S&&S.mode==='toggles')S.items.forEach(t=>axes.push([t.key,[false,true]]));
 let all=[{}];for(const [k,vs] of axes){const n=[];for(const c of all)for(const v of vs)n.push({...c,[k]:v});all=n}
 return {axes,all}}
const match=(w,v)=>Object.entries(w).every(([k,x])=>[].concat(x).includes(v[k]));
function stateOf(P,v){const S=P.states;if(!S)return [];if(S.mode==='single')return [v[S.key]];return S.items.filter(t=>v[t.key]).map(t=>t.key)}
const FORCE={hover:'hover',hovered:'hover',focus:'focus',focused:'focus','focus-visible':'focus',typing:'focus',pressed:'active',active:'active',click:'active',clicked:'active'};

(async()=>{
 // 源渲染模块：具名导出合并进作用域；每个模块另按所在目录名放进 C（如 C['switch'].render），避免同名导出互相覆盖
 const M={C:{}};const mods=[];for(const m of PV.modules||[]){if(m.includes('*')){const [a,b]=m.split('*');const d=path.join(ROOT,a);for(const x of fs.readdirSync(d).sort())if(fs.existsSync(path.join(d,x,b)))mods.push(a+x+b)}else mods.push(m)}
 for(const m of mods){const mod=await import(pathToFileURL(path.join(ROOT,m)).href);M.C[path.basename(path.dirname(m))]=mod;for(const [k,x] of Object.entries(mod))if(!['default','render','componentId'].includes(k)&&!(k in M))M[k]=x}
 const evalJs=(js,v)=>Function('M','v','with(M){return ('+js+')}')(M,v);
 const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1000,height:700}});
 const tokenCss=fs.readFileSync(path.join(DATA,'token.css'),'utf8'),prevCss=fs.readFileSync(pcss,'utf8');
 await pg.setContent(`<style>${tokenCss}</style><style>${prevCss}</style><style>${PV.frameCss||''}</style><div style="display:flex;justify-content:center"><div id="host"></div></div><div id="wide" style="width:640px"></div>`);
 // Storybook：打开 story 后通过预览通道 updateStoryArgs 传参（原样传 JS 值，字符串、中文、数字都不会被 URL 参数校验丢掉）
 async function story(id,args){const p=await b.newPage({viewport:{width:1000,height:700}});
  await p.goto(`${SB}/iframe.html?viewMode=story&id=${encodeURIComponent(id)}`);
  const ready=()=>p.waitForFunction(()=>{const r=document.querySelector('#storybook-root');return r&&r.children.length>0},null,{timeout:15000});await ready();
  if(args&&Object.keys(args).length){await p.evaluate(([id,a])=>new Promise(res=>{const ch=window.__STORYBOOK_ADDONS_CHANNEL__||(window.__STORYBOOK_PREVIEW__&&window.__STORYBOOK_PREVIEW__.channel);
    // 改参数后再强制重新挂载：defaultValue、defaultOpen、defaultExpanded 这类只在挂载时生效的参数才会用上
    let n=0;const done=()=>{if(++n<2)return;ch.off('storyRendered',done);res()};ch.on('storyRendered',done);
    ch.emit('updateStoryArgs',{storyId:id,updatedArgs:a});setTimeout(()=>ch.emit('forceRemount',{storyId:id}),300);setTimeout(res,4000)}),[id,args]);await ready()}
  await p.waitForTimeout(250);const h=await p.evaluate(()=>document.querySelector('#storybook-root').innerHTML);await p.close();return h}
 async function render(P,r,v){let h;
  if(r.story)h=await story(r.story,typeof r.args==='string'?evalJs(r.args,v):r.args);
  else if(r.js)h=String(evalJs(r.js,v));else if(r.html!=null)h=r.html;else throw new Error('没有渲染方式');
  return h}
 // 在浏览器里套上状态（data-state、定格类），并取外观签名，用来判断"和默认状态是否一样"
 async function finish(h,P,v){const st=stateOf(P,v),cls=[...new Set(st.map(s=>FORCE[s]).filter(Boolean))].map(s=>'pv-force-'+s);
  // 默认状态不改 data-state，保留渲染函数自己写的值（如变体带来的 selected、error）
  const attr=P.stateAttr&&P.states&&P.states.mode==='single'&&v[P.states.key]!==P.default[P.states.key]?v[P.states.key]:null;
  const dis=P.disabledAttr&&st.includes('disabled');
  return pg.evaluate(([h,cls,attr,dis])=>{const host=document.getElementById('host');host.className='';host.innerHTML=h;
   const roots=[...host.querySelectorAll('[data-component]')].filter(e=>!e.parentElement.closest('#host [data-component]'));
   // 同一个父节点下并排的多个同类组件（侧边栏的几个导航项、列表里的几张卡片）是"一组样例"：状态只加在其中一个上，
   // 选第一个本身是默认状态的（不去改渲染函数已经设成选中 / 错误的那个），其余保持原样作对照
   const grp=new Map();roots.forEach(e=>{const k=e.parentElement;(grp.get(k)||grp.set(k,[]).get(k)).push(e)});
   const pick=[...grp.values()].map(g=>g.length<2?g[0]:(g.find(e=>!e.dataset.state||e.dataset.state==='default')||g[0]));
   const R=roots.length?pick:[...host.children];
   // 交互状态落在"组件的主控件"上：组件里第一个可交互元素（输入框、按钮、链接……）及它到组件根节点的整条祖先链，
   // 和真实把鼠标停在 / 焦点落在这个控件上时浏览器的行为一致（:hover、:focus-within 都会沿祖先链生效）
   for(const c of cls){const s=c.replace('pv-force-','');R.forEach(e=>{const f=e.matches('input,button,a,select,textarea,[tabindex]')?e:e.querySelector('input:not([type=hidden]),button,a[href],select,textarea,[tabindex]');
     for(let x=f||e;x;x=x===e?null:x.parentElement)x.setAttribute('data-pv-'+s,'');e.setAttribute('data-pv-'+s,'')})}
   if(dis)R.forEach(r=>[r,...r.querySelectorAll('*')].filter(e=>e.matches('input,button,select,textarea')).forEach(e=>{e.disabled=true;e.setAttribute('disabled','')}));
   if(attr&&roots.length)R.forEach(e=>e.setAttribute('data-state',attr));
   const P=['backgroundColor','backgroundImage','borderTopColor','borderBottomColor','borderLeftColor','borderRightColor','color','outlineStyle','outlineColor','boxShadow','opacity','transform','width','height','filter','textDecorationLine','visibility','display','fill','stroke'];
   const H=host.getBoundingClientRect();const sig=[...host.querySelectorAll('*')].map(e=>{const s=getComputedStyle(e),a=getComputedStyle(e,'::after'),bf=getComputedStyle(e,'::before');return P.map(k=>s[k]).join('|')+'#'+[a,bf].map(x=>x.content+x.backgroundColor+x.transform+x.boxShadow+x.borderTopColor).join('|')+'#'+(e.checked?1:0)+'#'+(r=>[r.x-H.x,r.y-H.y,r.width,r.height].map(Math.round).join(','))(e.getBoundingClientRect())}).join('\n')+'\n'+host.innerText;
   const vis=[...host.querySelectorAll('*')].filter(e=>{const q=e.getBoundingClientRect();return q.width>=1&&q.height>=1&&(q.width>2||q.height>2)}).length;
   // 有些组件（进度条、滑动条、分割线、抽屉）本身没有固有宽度，居中收缩时会被压扁：放进 640px 宽的容器里比一比，
   // 没有文字的元素被明显拉宽、或者宽度几乎为 0（内容全是绝对定位）的，就让它占满宽度
   const wide=document.getElementById('wide');wide.innerHTML=host.innerHTML;const A=[...host.querySelectorAll('*')],B=[...wide.querySelectorAll('*')];
   const stretch=A.some((e,i)=>{const a=e.getBoundingClientRect().width,b=B[i]?B[i].getBoundingClientRect().width:0;return a<80&&b>a*3+40&&(a<4||!e.textContent.trim())});wide.innerHTML='';
   return {html:host.innerHTML,sig,vis,stretch}},[h,cls,attr,dis])}
 const page=(h,cls,depth)=>{const up='../'.repeat(depth);return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="${up}token.css"><link rel="stylesheet" href="${up}preview.css"><style>html,body{margin:0;background:transparent;min-height:0!important;height:auto!important}.pv-gallery.pv-combo{box-sizing:border-box;min-height:120px;padding:24px;display:flex;justify-content:center;align-items:center;overflow-x:auto}.pv-combo>.pv-host{min-width:0;max-width:100%}.pv-combo>.pv-host.pv-stretch{flex:1 1 auto;width:100%}${PV.frameCss||''}</style></head><body><div class="pv-gallery pv-combo"><div class="pv-host ${cls}">${h}</div></div><script>/* 按内容宽度排版的组件（表格、顶部导航）在窄框里会被挤得逐字换行或超出：这时按它的自然宽度排版，再整体缩小到放得下 */(function(){var g=document.querySelector('.pv-combo'),h=g&&g.querySelector('.pv-host');if(!h)return;function fit(){h.style.zoom='';h.style.width='';h.style.flex='';h.style.maxWidth='';var a=g.clientWidth-48,h1=h.getBoundingClientRect().height,sw=h.scrollWidth;h.style.flex='none';h.style.maxWidth='none';h.style.width='max-content';var r=h.getBoundingClientRect();if((h1>r.height*1.5+20||sw>a+2)&&r.width>a){h.style.width=r.width+'px';h.style.zoom=a/r.width}else{h.style.width='';h.style.flex='';h.style.maxWidth=''}}addEventListener('load',fit);addEventListener('resize',fit);fit()})();</script></body></html>`};

 const SD=path.join(W,'_trace/preview.src');const files=fs.existsSync(SD)?fs.readdirSync(SD).filter(f=>f.endsWith('.json')).sort():[];
 const report={components:{},bad};
 for(const f of files){const P=JSON.parse(fs.readFileSync(path.join(SD,f)));const dir=path.join(DATA,'components',P.component);
  if(!fs.existsSync(path.join(dir,'spec.json'))){bad.push(`${f}：找不到组件目录 ${P.component}`);continue}
  const depth=P.component.split('/').length+2;
  fs.rmSync(path.join(dir,'combos'),{recursive:true,force:true});fs.mkdirSync(path.join(dir,'combos'),{recursive:true});
  const {axes,all}=enumerate(P);const keys=axes.map(a=>a[0]);const omitted={};
  // 1) 源规范定义了哪些组合
  let cand=all;
  if(P.only){const from=cite(P.only.from,f+' only');cand=all.filter(v=>{const ok=P.only.when.some(w=>match(w,v));if(!ok)omitted[keyOf(v,keys)]={why:P.only.why,src:from};return ok})}
  (P.exclude||[]).forEach((x,i)=>{const from=cite(x.from,f+' exclude');cand=cand.filter(v=>{if(match(x.when,v)){omitted[keyOf(v,keys)]={why:x.why,src:from};return false}return true})});
  // 2) 太多时只保留默认值 + 每次改一项
  if(cand.length>MAXC&&!P.only){const d=P.default;cand=cand.filter(v=>{const diff=keys.filter(k=>v[k]!==d[k]).length;if(diff<=1)return true;omitted[keyOf(v,keys)]={why:'组合太多，只生成默认值和每次改一项的组合',src:null};return false})}
  // 3) 逐个渲染
  const done={},sigs={};
  for(const v of cand){const r=(P.renders||[]).find(x=>!x.when||match(x.when,v))||P;
   try{const h=await render(P,r,v);const o=await finish(h,P,v);done[keyOf(v,keys)]={v,...o,cls:[...new Set(stateOf(P,v).map(s=>FORCE[s]).filter(Boolean))].map(s=>'pv-force-'+s).join(' ')}}
   catch(e){omitted[keyOf(v,keys)]={why:'渲染失败：'+e.message,src:null}}}
  // 4) 和同一变体的默认状态外观完全一样的状态 → 源样式没给它定义外观
  const S=P.states,stKeys=S?(S.mode==='single'?[S.key]:S.items.map(t=>t.key)):[];
  for(const [k,c] of Object.entries(done)){const isDef=stKeys.every(s=>c.v[s]===P.default[s]);if(isDef||!stKeys.length)continue;
   const dv={...c.v};stKeys.forEach(s=>dv[s]=P.default[s]);const dk=keyOf(dv,keys);
   if(done[dk]&&done[dk].sig===c.sig){omitted[k]={why:'把整个组件设为这个状态后，外观和默认状态完全一样（源样式没有给组件整体定义这个状态的外观）',src:null};delete done[k]}
   else if(c.vis<1&&!c.stretch){omitted[k]={why:'渲染结果为空',src:null};delete done[k]}}
  // 4b) 同一状态下，只改一个变体取值、外观却完全一样：多半是预览配置写错（参数没传对），记进报告让模型回头检查
  const same=[];for(const a of (P.variants||[]))for(const [k,c] of Object.entries(done)){for(const o of a.options){if(o.value===c.v[a.key])continue;const k2=keyOf({...c.v,[a.key]:o.value},keys);
    if(!(k2>k&&done[k2]&&done[k2].sig===c.sig))continue;
    const isDef=stKeys.every(s=>c.v[s]===P.default[s]);const l1=a.options.find(x=>x.value===c.v[a.key]).label;
    if(isDef)same.push(`${a.label}：${l1} = ${o.label}（${k}）`);
    else{const drop=c.v[a.key]===P.default[a.key]?k2:k,keep=drop===k?k2:k;if(!done[drop])continue;omitted[drop]={why:`外观和 ${keep} 完全一样，不重复显示`,src:null};delete done[drop]}}}
  if(same.length)bad.push(`${f}：变体取值不同但外观完全一样，检查预览配置 → ${same.slice(0,3).join('；')}${same.length>3?' 等 '+same.length+' 处':''}`);
  // 5) 写文件；没有任何组合用到的取值从控件里去掉
  const combos={};let n=0;for(const [k,c] of Object.entries(done)){const fn=`combos/${String(++n).padStart(3,'0')}.html`;fs.writeFileSync(path.join(dir,fn),page(c.html,c.stretch?'pv-stretch':'',depth));combos[k]=fn}
  const used=(k,val)=>Object.keys(done).some(x=>done[x].v[k]===val);
  const variants=(P.variants||[]).map(a=>({key:a.key,label:a.label,src:cite(a,f+' '+a.label),options:a.options.filter(o=>used(a.key,o.value)).map(o=>({value:o.value,label:o.label}))})).filter(a=>a.options.length);
  let states=null;if(S){if(S.mode==='single')states={mode:'single',key:S.key,label:S.label,src:cite(S,f+' 状态'),options:S.options.filter(o=>used(S.key,o.value)).map(o=>({value:o.value,label:o.label}))};
   else states={mode:'toggles',items:S.items.filter(t=>used(t.key,true)).map(t=>({key:t.key,label:t.label,src:cite(t,f+' '+t.label)}))};
   if((states.options||states.items).length<(S.mode==='single'?2:1))states=null}
  const usages=[];for(const [i,u] of (P.usages||[]).entries()){try{const h=await render(P,u,{});const fn=`combos/usage-${i+1}.html`;fs.writeFileSync(path.join(dir,fn),page(h,'',depth));usages.push({label:u.label,file:fn,src:cite(u,f+' '+u.label)})}catch(e){bad.push(`${f} 用法示例 ${u.label} 渲染失败：${e.message}`)}}
  let def=P.default;if(!combos[keyOf(def,keys)]){const first=Object.keys(done)[0];def=first?done[first].v:def}
  let outKeys=keys,outCombos=combos,outDef=def;
  // 可叠加的状态（toggles，如「选中」「禁用」可同时成立）在网站上按单选显示：每个实际出现的叠加组合是一个选项，
  // 标签用源规范原词连接（如「选中 · 禁用」），全不选时用 offLabel（如「未选」「关闭」），没有就写「默认」
  if(S&&S.mode==='toggles'){const tk=S.items.map(t=>t.key),vk=keys.filter(k=>!tk.includes(k));
   const sv=v=>tk.filter(k=>v[k]).join('+')||'default';
   const sl=x=>x==='default'?(S.offLabel||'默认'):x.split('+').map(k=>S.items.find(t=>t.key===k).label).join(' · ');
   const conv=v=>{const o={};vk.forEach(k=>o[k]=v[k]);o.state=sv(v);return o};
   outKeys=[...vk,'state'];outCombos={};for(const [k,c] of Object.entries(done))outCombos[keyOf(conv(c.v),outKeys)]=combos[k];
   const ord=x=>x==='default'?-1:x.split('+').length*100+tk.indexOf(x.split('+')[0]);
   const vals=[...new Set(Object.values(done).map(c=>sv(c.v)))].sort((a,b)=>ord(a)-ord(b));
   const src=[...new Set(S.items.map(t=>cite(t,f+' '+t.label)).filter(Boolean))].join('；')||null;
   states=vals.length>1?{mode:'single',key:'state',label:S.label||'状态',src,options:vals.map(x=>({value:x,label:sl(x)}))}:null;outDef=conv(def)}
  const out={keys:outKeys,default:outDef,variants,states,usages,combos:outCombos,omitted,method:PV.method||null,note:P.note||null};
  fs.writeFileSync(path.join(dir,'preview.json'),JSON.stringify(out,null,1));
  const sp=JSON.parse(fs.readFileSync(path.join(dir,'spec.json')));sp.preview=Object.assign(sp.preview||{},{matrix:Object.keys(combos).length?'preview.json':null});
  fs.writeFileSync(path.join(dir,'spec.json'),JSON.stringify(sp,null,1));
  report.components[P.component]={combos:Object.keys(combos).length,omitted:Object.keys(omitted).length,usages:usages.length,variants:variants.map(a=>a.label),states:states?(states.options||states.items).map(o=>o.label):[]};
  process.stdout.write('.')}
 await b.close();fs.writeFileSync(path.join(W,'_trace/preview.report.json'),JSON.stringify(report,null,1));
 const t=Object.values(report.components);console.log(`\n预览格 ${t.length} 个组件，组合 ${t.reduce((a,x)=>a+x.combos,0)} 个，去掉 ${t.reduce((a,x)=>a+x.omitted,0)} 个；出处问题 ${bad.length} 条`);bad.forEach(x=>console.log(' -',x));
 /* 打包：每个组件只留一个预览 html（组合、切换条、按需内联的样式都在里面），删掉 combos/ */
 require('child_process').execFileSync('node',[path.join(__dirname,'s5b_pack.js'),W],{stdio:'inherit'})})();
