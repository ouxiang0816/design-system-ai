/* __STAMP__ */
// __NAME__ 通用交互：按对照表（components/interactions.json，构建时从片段差异算出）切换已有类名。
// 勾选 / 取消、开关、组内单选（单选、页签、分页、菜单）、全选与子项联动（含半选）、展开 / 收起、原生输入框聚焦。
// 只切换类名和 aria 属性，不写样式、不改行内样式。页面用 <script src="…/__FILE__" defer></script> 引入即可。
// 全选：表格表头（th / thead）里的复选自动控制本表各行；其他位置在全选项上加 data-ds-all，
//       控制同一父元素（或最近的 data-ds-group 容器）里的同类复选。原生 checkbox 同样适用。
(function () {
  if (typeof document === "undefined") return;
  var D = __DATA__;
  var KINDS = D.kinds || [], FOCUS = D.focus || [], P = D.prefix || "";
  var DIS = /^(?:is-)?(?:dis|disabled)$|-disabled$/;
  var NATIVE = 'input[type="checkbox"],input[type="radio"]';
  var each = function (list, f) { for (var i = 0; i < list.length; i++) f(list[i], i); };
  var bare = function (c) { return c.indexOf(P) === 0 ? c.slice(P.length) : c; };

  function disabled(el, stop) {
    for (var x = el; x && x.nodeType === 1; x = x.parentElement) {
      if (x.hasAttribute("disabled") || x.getAttribute("aria-disabled") === "true") return true;
      for (var i = 0; i < x.classList.length; i++) if (DIS.test(bare(x.classList[i]))) return true;
      if (x === stop) break;
    }
    return false;
  }
  function has(el, v) {
    if (!v) return false;
    if (v.classes.length) { for (var i = 0; i < v.classes.length; i++) if (!el.classList.contains(v.classes[i])) return false; return true; }
    var n = 0;
    for (var a in v.attrs) { n++; if (el.getAttribute(a) !== v.attrs[a]) return false; }
    return n > 0;
  }
  function get(el, k) { return k.mixed && has(el, k.mixed) ? "mixed" : has(el, k.on) ? "on" : "off"; }
  function set(el, k, st) {
    var v = k[st] || k.off;
    each([k.on, k.off, k.mixed], function (x) { if (x) each(x.classes, function (c) { el.classList.remove(c); }); });
    each(v.classes, function (c) { el.classList.add(c); });
    for (var a in v.attrs) el.setAttribute(a, v.attrs[a]);
    if (typeof v.html === "string") el.innerHTML = v.html;
  }

  // 点击位置 → 对照表条目：取最里层的匹配
  function resolve(node) {
    var best = null;
    each(KINDS, function (k) {
      var it = k.item ? node.closest(k.item) : null, t = null;
      if (it) t = it.matches(k.target) ? it : it.querySelector(k.target);
      if (!t) { it = null; t = node.closest(k.target); }
      if (!t) return;
      var area = it || t;
      if (!best || best.area.contains(area)) best = { k: k, t: t, area: area };
    });
    return best;
  }
  function group(t, sel) {
    for (var p = t.parentElement; p && p !== document.body; p = p.parentElement) if (p.querySelectorAll(sel).length > 1) return p;
    return null;
  }

  // ---- 全选：控件统一成 {el, get, set}
  function ctl(el) {
    if (el.matches(NATIVE)) return { el: el, get: function () { return el.indeterminate ? "mixed" : el.checked ? "on" : "off"; }, set: function (s) { el.checked = s === "on"; el.indeterminate = s === "mixed"; sync(el); } };
    for (var i = 0; i < KINDS.length; i++) if (KINDS[i].mode === "multi" && el.matches(KINDS[i].target)) {
      var k = KINDS[i];
      return { el: el, k: k, get: function () { return get(el, k); }, set: function (s) { set(el, k, s === "mixed" && !k.mixed ? "off" : s); } };
    }
    return null;
  }
  var SEL_ALL = function () { var s = [NATIVE]; each(KINDS, function (k) { if (k.mode === "multi") s.push(k.target); }); return s.join(","); };
  function controls(scope, skip) {
    var out = [];
    each(scope.querySelectorAll(SEL_ALL()), function (e) { if (!(skip && skip(e))) { var c = ctl(e); if (c && !disabled(e, scope)) out.push(c); } });
    return out;
  }
  // 找 el 所在的全选关系：{ all, items }
  function linkOf(el) {
    var table = el.closest("table");
    if (table) {
      var head = function (e) { return !!e.closest("th,thead"); };
      var all = null;
      each(table.querySelectorAll("th,thead"), function (h) { if (!all) { var c = controls(h); if (c.length) all = c[0]; } });
      if (all) return { all: all, items: controls(table, head) };
    }
    for (var p = el; p && p !== document.body; p = p.parentElement) {
      var a = p.hasAttribute("data-ds-all") ? p : null;
      var box = a ? (a.closest("[data-ds-group]") || a.parentElement) : null;
      if (!a) {
        var g = p.parentElement;
        if (!g) break;
        each(g.children, function (ch) { if (!a && ch.hasAttribute("data-ds-all")) a = ch; });
        if (g.hasAttribute("data-ds-group") && !a) a = g.querySelector("[data-ds-all]");
        box = a ? (a.closest("[data-ds-group]") || a.parentElement) : null;
      }
      if (a && box) {
        var ac = a.matches(SEL_ALL()) ? ctl(a) : controls(a)[0];
        if (ac) return { all: ac, items: controls(box, function (e) { return a.contains(e); }) };
      }
    }
    return null;
  }
  function linked(el) {
    var l = linkOf(el);
    if (!l) return;
    if (l.all.el === el) { var s = l.all.get() === "on" ? "on" : "off"; each(l.items, function (c) { c.set(s); }); return; }
    var n = 0;
    each(l.items, function (c) { if (c.get() === "on") n++; });
    l.all.set(n === 0 ? "off" : n === l.items.length ? "on" : "mixed");
  }
  // 原生控件变化后，带状态类的外观元素跟着变
  function sync(input) {
    var r = resolve(input);
    if (r && r.k.mode !== "expand") set(r.t, r.k, input.checked ? "on" : "off");
  }

  // ---- 展开 / 收起：浮层带 hidden 的切换 hidden；不带的从页面暂时取下
  var parked = [];
  function panels(t, k, open) {
    if (!k.panel) return;
    var root = t.closest("[data-ds-component]") || t.parentElement;
    each(k.panel, function (sel) {
      if (open) {
        each(parked, function (x) { if (x.root === root && x.sel === sel && !x.node.isConnected) x.mark.parentNode.replaceChild(x.node, x.mark); });
        each(root.querySelectorAll(sel), function (n) { if (n.hasAttribute("hidden")) { n.removeAttribute("hidden"); n.setAttribute("data-ds-hide", ""); } });
      } else each(root.querySelectorAll(sel), function (n) {
        if (n.hasAttribute("data-ds-hide")) { n.setAttribute("hidden", ""); return; }
        var m = document.createComment("ds-panel"); n.parentNode.replaceChild(m, n); parked.push({ root: root, sel: sel, node: n, mark: m });
      });
    });
  }
  function expand(t, k, open) { set(t, k, open ? "on" : "off"); panels(t, k, open); }

  document.addEventListener("click", function (e) {
    var r = resolve(e.target);
    // 点在展开的浮层外：收起
    each(KINDS, function (k) {
      if (k.mode !== "expand") return;
      each(document.querySelectorAll(k.target), function (t) {
        var root = t.closest("[data-ds-component]") || t.parentElement;
        if (get(t, k) === "on" && !root.contains(e.target)) expand(t, k, false);
      });
    });
    if (!r || disabled(r.t, r.area)) return;
    var k = r.k, t = r.t;
    // 原生 checkbox / radio 由浏览器切换，change 事件里同步
    if (e.target.closest(NATIVE) || (r.area.querySelector && r.area.querySelector(NATIVE))) return;
    if (k.mode === "expand") { if (!(k.panel && e.target.closest(k.panel.join(",")))) expand(t, k, get(t, k) !== "on"); return; }
    // 互斥：对照表里就是单选的（预览里见过一组兄弟项），或者页面把几个独立选项放进了 role="radiogroup" 容器
    // （预览里只画了单个选项时对照表只能推成「切换」，组内只选一个的语义由页面上的 radiogroup 给出，12-21）
    var rg = k.mode === "toggle" ? r.area.closest('[role="radiogroup"]') : null;
    if (k.mode === "single" || rg) {
      var g = rg || group(t, k.target);
      if (g) each(g.querySelectorAll(k.target), function (x) { if (x !== t && get(x, k) !== "off") { set(x, k, "off"); tab(x, false); } });
      set(t, k, "on"); tab(t, true);
      return;
    }
    set(t, k, get(t, k) === "on" ? "off" : "on");
    if (k.mode === "multi") linked(t);
  });
  // 页签：选中项用 aria-controls 指向面板时，显示对应面板
  function tab(t, show) { var id = t.getAttribute("aria-controls"), p = id && document.getElementById(id); if (p) { if (show) p.removeAttribute("hidden"); else p.setAttribute("hidden", ""); } }

  document.addEventListener("change", function (e) {
    var el = e.target;
    if (!el.matches || !el.matches(NATIVE)) return;
    sync(el);
    if (el.type === "radio" && el.name) each(document.querySelectorAll('input[type="radio"][name="' + el.name + '"]'), function (x) { if (x !== el) sync(x); });
    if (el.type === "checkbox") linked(el);
  });

  // 原生输入框聚焦：外观元素加上聚焦态类（来自片段的聚焦态）
  function focus(e, on) {
    var el = e.target;
    if (!el.matches || !el.matches("input,textarea,select")) return;
    each(FOCUS, function (f) { var box = el.closest(f.target); if (box) each(f.classes, function (c) { box.classList.toggle(c, on); }); });
  }
  document.addEventListener("focusin", function (e) { focus(e, true); });
  document.addEventListener("focusout", function (e) { focus(e, false); });
})();
