// 能源规范专用：用源包自带的 Storybook（storybook-static）渲染每个 story，抓取 #storybook-root 的 DOM。
// 用法：node capture_stories.js <工作目录> <Storybook地址> [只抓这些 story id，逗号分隔]
// 输出：_trace/captured/<story id>.html（DOM 片段）与 _trace/captured/index.json（尺寸、是否空白）
const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
(async()=>{const [work,base,only]=process.argv.slice(2);const out=path.join(work,'_trace/captured');fs.mkdirSync(out,{recursive:true});
const I=JSON.parse(fs.readFileSync(path.join(work,'_trace/storybook-index.json')));
let ids=Object.values(I.entries).filter(e=>e.type==='story').map(e=>e.id);if(only)ids=only.split(',');
const b=await chromium.launch();const res={};
for(const id of ids){const e=I.entries[id];const wide=/^(区块|页面)\//.test(e.title);
 const pg=await b.newPage({viewport:{width:wide?1920:1000,height:900}});const errs=[];pg.on('pageerror',x=>errs.push(x.message));
 await pg.goto(`${base}/iframe.html?viewMode=story&id=${encodeURIComponent(id)}`);
 try{await pg.waitForFunction(()=>{const r=document.querySelector('#storybook-root');return r&&r.children.length>0},null,{timeout:15000})}catch(x){}
 await pg.waitForTimeout(600);
 const r=await pg.evaluate(()=>{const r=document.querySelector('#storybook-root');if(!r)return null;const q=r.getBoundingClientRect();return {html:r.innerHTML,w:Math.round(r.scrollWidth),h:Math.round(q.height)}});
 if(r){fs.writeFileSync(path.join(out,id+'.html'),r.html);res[id]={title:e.title,name:e.name,w:r.w,h:r.h,bytes:r.html.length,errors:errs}}
 else res[id]={title:e.title,name:e.name,error:'no root',errors:errs};
 await pg.close()}
fs.writeFileSync(path.join(out,'index.json'),JSON.stringify(res,null,1));
console.log(Object.keys(res).length,'stories captured');await b.close()})();
