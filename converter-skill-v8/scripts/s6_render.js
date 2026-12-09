// 阶段6（渲染）：逐个打开预览 html，检查是否空白、是否出现横向溢出、页面是否比组件高（预览格里会出现竖向滚动条）。
// 有预览格的组件只有一个 html（s5b_pack 打包），这里按里面内嵌的组合逐个打开（<文件>#<组合>），每个组合都查。
// 用法：node s6_render.js <工作目录>
const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
(async()=>{const work=process.argv[2],eng=path.join(work,'data');const files=[];
(function w(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);if(fs.statSync(p).isDirectory())w(p);else if(f.endsWith('.html'))files.push(p)}})(eng);
const pages=[];
for(const f of files){const m=/<script type="application\/json" id="pv-data">([\s\S]*?)<\/script>/.exec(fs.readFileSync(f,'utf8'));
 if(!m){pages.push([f,'']);continue}
 const D=JSON.parse(m[1]);
 for(const k of Object.keys(D.combos))pages.push([f,'#'+k.split('&').filter(Boolean).map(x=>{const i=x.indexOf('=');return x.slice(0,i)+'='+encodeURIComponent(x.slice(i+1))}).join('&')]);
 D.usages.forEach((u,i)=>pages.push([f,'#use='+i]))}
const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1000,height:800}});const out=[];
for(const [f,h] of pages){await pg.goto('about:blank');await pg.goto('file://'+path.resolve(f)+h);await pg.waitForTimeout(250);
 const r=await pg.evaluate(()=>{const g=document.querySelector('.pv-gallery,.pv-pattern')||document.body;const box=g.getBoundingClientRect();
  const vis=[...g.querySelectorAll('*')].filter(e=>{const s=getComputedStyle(e),q=e.getBoundingClientRect();return q.width>=1&&q.height>=1&&(q.width>2||q.height>2)&&s.visibility!=='hidden'&&s.display!=='none'}).length;
  /* 单 html 预览格：页面应正好是「预览 + 切换条」的高度；其他组合页：页面应正好是预览的高度 */
  const root=document.querySelector('.pvx-wrap')||g,bd=document.body,tall=g.matches('.pv-combo')&&Math.max(bd.scrollHeight,bd.getBoundingClientRect().height)>root.getBoundingClientRect().height+4;
  return {h:Math.round(box.height),visible:vis,overflowX:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,overflowY:tall}});
 out.push({file:path.relative(eng,f)+h,...r,blank:r.visible<2||r.h<8})}
await b.close();const res={total:out.length,blank:out.filter(x=>x.blank).map(x=>x.file),overflowX:out.filter(x=>x.overflowX).map(x=>x.file),overflowY:out.filter(x=>x.overflowY).map(x=>x.file),items:out};
const cp=path.join(work,'_trace/check.json');const c=JSON.parse(fs.readFileSync(cp));c['预览渲染']=res;fs.writeFileSync(cp,JSON.stringify(c,null,1));
console.log(JSON.stringify({total:res.total,blank:res.blank,overflowX:res.overflowX,overflowY:res.overflowY}))})();
