/* 视口高度防护（s5b_pack 打进组件预览 html，s7_site 打进 Pattern 预览 html；上报高度前调用）。
   预览 html 放在网站的 iframe 里，iframe 高度 = 预览页上报的内容高度。源样式里 height / min-height 用了 vh
   （如页面模板根节点的最小高度设成 100 vh）时，内容高度跟着 iframe 高度走：iframe 变高 → 100vh 变大 → 内容变高 →
   再上报更高……无限增高（v3 鸿蒙 ServiceSearchTemplate 等三个模板因此涨到 5 万多 px）。
   在 iframe 里 vh 没有意义，这里把用 vh 的 height / min-height 改成 auto，内容回到自身高度。单独打开预览 html 时不处理。 */
window.__pvVhGuard=function(){
 if(window.parent===window)return;
 var VH=/(^|[^a-z-])(\d*\.?\d+)(d|s|l)?vh\b/i,P=['height','min-height'],out=[],sig=document.styleSheets.length+':'+document.querySelectorAll('[style*="vh"]').length;
 if(window.__pvVhSig===sig)return;window.__pvVhSig=sig;
 function walk(rs){if(!rs)return;for(var i=0;i<rs.length;i++){var r=rs[i];
  if(r.selectorText&&r.style){for(var j=0;j<P.length;j++){var v=r.style.getPropertyValue(P[j]);if(v&&VH.test(v))out.push(r.selectorText+'{'+P[j]+':auto!important}')}}
  if(r.cssRules)walk(r.cssRules)}}  /* @media / @layer / @supports / 嵌套规则 */
 for(var k=0;k<document.styleSheets.length;k++){var s=document.styleSheets[k];if(s.ownerNode&&s.ownerNode.id==='pv-vh-guard')continue;try{walk(s.cssRules)}catch(e){}}
 [].forEach.call(document.querySelectorAll('[style*="vh"]'),function(el){P.forEach(function(p){var v=el.style.getPropertyValue(p);if(v&&VH.test(v))el.style.setProperty(p,'auto','important')})});
 var st=document.getElementById('pv-vh-guard');
 if(!out.length){if(st)st.textContent='';return}
 if(!st){st=document.createElement('style');st.id='pv-vh-guard';document.head.appendChild(st)}
 st.textContent=out.join('\n');window.__pvVhSig=document.styleSheets.length+':'+document.querySelectorAll('[style*="vh"]').length;
};
