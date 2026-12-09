// 阶段5（预览格人工核对，三种配方通用）：给每个组件拍「默认变体下的各个状态」和「默认状态下的各个变体」，
// 拼成一览图 _trace/state-sheets/sheet-N.png（每行一个组件）。模型必须逐张看：
//   - 变体之间、状态之间应该有区别的地方确实不同（参数没传进去时，图会一样或不对）；
//   - 状态只出现在该出现的地方（一组样例里不是全部一起变）；
//   - 没有被压扁、空白、截断的预览。
// 自动校验（s5 的「变体外观完全一样」、s6_check_preview）发现不了「变了，但变得不对」，所以这一步不能省。
// 组合都打包在组件的预览 html 里，按「<文件>#<组合>」逐个打开，只拍上方预览区（不含切换条）。
// 用法：node s6_state_sheet.js <工作目录>
const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
(async()=>{const W=path.resolve(process.argv[2]),out=path.join(W,'_trace/state-sheets');fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
 const ps=[];(function w(d){for(const f of fs.readdirSync(d)){const x=path.join(d,f);if(fs.statSync(x).isDirectory())w(x);else if(f==='preview.json')ps.push(x)}})(path.join(W,'data/components'));
 const b=await chromium.launch();const p=await b.newPage({viewport:{width:640,height:320}});const rows=[];
 for(const f of ps.sort()){const P=JSON.parse(fs.readFileSync(f));const dir=path.dirname(f);const name=path.relative(path.join(W,'data/components'),dir);
  const parse=k=>Object.fromEntries(k.split('&').map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)]}));const d=Object.fromEntries(Object.entries(P.default).map(([k,v])=>[k,String(v)]));
  const vk=P.variants.map(a=>a.key);const sk=P.keys.filter(k=>!vk.includes(k));
  const pick=Object.keys(P.combos).filter(k=>{const o=parse(k);const dv=vk.filter(x=>o[x]!==d[x]).length,ds=sk.filter(x=>o[x]!==d[x]).length;return dv+ds<=1});
  const shots=[];for(const k of pick.slice(0,10)){await p.goto('about:blank');await p.goto('file://'+path.join(dir,P.combos[k]));await p.waitForTimeout(150);const st=await p.$('#pv-stage');shots.push({k,img:(await (st||p).screenshot()).toString('base64')})}
  rows.push({name,shots})}
 const per=12;for(let i=0;i<rows.length;i+=per){const html=`<body style="margin:0;font:12px sans-serif;background:#fff">${rows.slice(i,i+per).map(r=>`<div style="display:flex;border-bottom:1px solid #999"><div style="width:140px;flex:none;padding:6px;word-break:break-all">${r.name}</div>${r.shots.map(s=>`<div style="width:256px;flex:none;border-left:1px solid #eee"><img src="data:image/png;base64,${s.img}" style="width:256px;height:128px;object-fit:contain;display:block"><div style="padding:2px 4px;color:#666;font-size:10px">${s.k}</div></div>`).join('')}</div>`).join('')}</body>`;
  const q=await b.newPage({viewport:{width:140+256*10,height:400}});await q.setContent(html);await q.screenshot({path:path.join(out,`sheet-${i/per+1}.png`),fullPage:true});await q.close()}
 await b.close();console.log(rows.length,'个组件 →',out)})();
