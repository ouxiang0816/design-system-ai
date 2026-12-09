"""ICT（只有使用规则、没有组件参数）：按用户选择「用 Token 画示意预览」，写
  _trace/preview.css          示意预览的样式（颜色、圆角、阴影、间距、字号只引用源 Token；源规范给了数值的直接用）
  _trace/previews.src.html    每个组件的整体样例（s3_components_ict 包成独立 html）
  _trace/preview.src/<英文名>.json  预览格配置（变体、状态的取值用组件文档原词，每个轴带出处）
源规范给了的尺寸（accessibility_responsive.md「Desktop 密度映射」1681-1920px 一列、组件文档里的 rem 值、foundations.md 圆角等级）照用；
没给的（按钮内边距、开关大小、各状态的配色等）是推定的，写在下面 GUESS 里，plan.notes 原样收录进转化报告。
用法：python3 -I ict_recipes.py <工作目录>"""
import json, os, re, sys, itertools
W = sys.argv[1]; INV = json.load(open(f"{W}/_trace/inventory.json")); ROOT = f"{W}/{INV['root']}"
# 预览格出处 f 相对 _src/（s5_preview、s6_check_preview 都从 _src/ 找文件），所以带上源包根目录名
PRE = INV["root"].split("/", 1)[1] + "/" if "/" in INV["root"] else ""
C = PRE + "references/components/"
def q(f, s):
    L = open(f"{W}/_src/{f}", encoding="utf-8").read()
    if s not in L: raise SystemExit(f"{f} 里没有「{s}」")
    return s

GUESS = [
 "按钮：lg 用「大按钮高度」2.25rem（36px），md 用「小按钮高度」2rem（32px），源规范没写这两个名字和 lg / md 的对应关系，是推定的；sm 源规范没给高度，推定 24px。按钮左右内边距用 gutter（16px）、图标与文字间距用 inline（8px）也是推定。",
 "按钮配色：filled + primary 用 primary / on-primary，danger 用 error / on-error，default 用 surface-variant / on-surface；outlined 用对应颜色的描边和文字；text、link 只有文字色。禁用态整体降低不透明度、加载态加转圈图标。这些都是按 Token 语义推定的，源规范没给按钮的状态配色。",
 "输入框：高度 2rem（32px）、外壳 border-base、圆角 4px 来自源规范；悬停边框加深为 on-surface-variant、禁用底色 surface、只读用 border-divider 边框，是推定的；聚焦用 border-selected、错误用 border-error 有源规范依据（「品牌焦点样式」「错误边框」），成功 / 警告边框用 success / warning 是推定。",
 "开关：圆角用 foundations.md 的 999px，尺寸 28×16、开为 primary、关为 surface-dim 是推定的。复选框、单选框 16px 大小和选中配色是推定的。",
 "页签、分页、侧边导航、顶部导航的选中样式（primary 文字、primary-container 底色、2px 指示条）是推定的；侧边导航宽度 15.5rem / 3rem、顶部导航高度 3rem 来自源规范。",
 "标签高 24px、分类标签用 accent-1 一组颜色、可选标签的选中样式是推定的；状态标签用语义 container / on-container 有源规范依据。",
 "公告提示（Alert）用语义 container 底色和 on-container 文字有源规范依据；圆角 4px、内边距 stack（12px）是推定的。",
 "抽屉、对话框的遮罩颜色（inverse-surface 半透明）、抽屉阴影 shadow-lg 是推定的；对话框用 shadow-modal、圆角 rounded-overlay、按钮靠右来自源规范。",
 "表格表头底色 surface-variant、行高 40px 是推定的；表格放在 surface-container-highest 容器里、内容 text-md、分割线 border-divider、行内操作用 link 按钮来自源规范。",
 "徽标的红底白字（error / on-error）、圆点 8px 是推定的；99+ 写法来自源规范。时间轴节点的颜色（已完成 success、进行中 primary、未开始 on-surface-variant）是推定的。",
]

CSS = r"""
/* ICT 示意预览：颜色、圆角、阴影、间距、字号只引用源 Token（data/token.css）；源规范没给的尺寸是推定值，见转化报告「说明」 */
html,body{margin:0;background:#fff}
.pv-gallery{padding:24px;display:flex;flex-direction:column;gap:24px;align-items:flex-start;font-family:"HarmonyOS Sans SC",sans-serif;font-size:var(--text-md);line-height:1.5;color:var(--on-surface)}
.pv-item{display:flex;flex-direction:column;gap:8px}
.pv-item>.cap{font-size:var(--text-sm);color:var(--on-surface-variant)}
.row{display:flex;align-items:center;gap:var(--inline);flex-wrap:wrap}
.col{display:flex;flex-direction:column;gap:var(--stack)}
.muted{color:var(--on-surface-variant)}
.sm{font-size:var(--text-sm)}
.i{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.i.s14{width:14px;height:14px}.i.s20{width:20px;height:20px}
.spin{width:14px;height:14px;border-radius:999px;border:2px solid currentColor;border-right-color:transparent;display:inline-block;animation:sp 1s linear infinite}
@keyframes sp{to{transform:rotate(360deg)}}

/* 按钮 */
.btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:var(--inline);height:32px;padding:0 var(--gutter);border-radius:var(--rounded-action);border:1px solid transparent;font:inherit;font-size:var(--text-md);white-space:nowrap;cursor:pointer;background:transparent;color:var(--on-surface)}
.btn.lg{height:36px}.btn.sm{height:24px;padding:0 var(--inline);font-size:var(--text-sm)}
.btn.filled.default{background:var(--surface-variant);color:var(--on-surface)}
.btn.filled.primary{background:var(--primary);color:var(--on-primary)}
.btn.filled.danger{background:var(--error);color:var(--on-error)}
.btn.outlined.default{border-color:var(--border-base);color:var(--on-surface)}
.btn.outlined.primary{border-color:var(--primary);color:var(--primary)}
.btn.outlined.danger{border-color:var(--error);color:var(--error)}
.btn.text.primary,.btn.link.primary,.btn.icon.primary{color:var(--primary)}
.btn.text.danger,.btn.link.danger,.btn.icon.danger{color:var(--error)}
.btn.link{padding:0;height:auto;border:0}
.btn.icon{width:32px;padding:0}.btn.icon.lg{width:36px}.btn.icon.sm{width:24px}
.btn.dis{opacity:.4;cursor:not-allowed}

/* 输入框 */
.input{box-sizing:border-box;display:flex;align-items:center;gap:var(--inline);width:280px;height:32px;padding:0 var(--stack);border:1px solid var(--border-base);border-radius:var(--rounded-md);background:var(--surface-container-highest);color:var(--on-surface)}
.input .ph{color:var(--on-surface-variant);flex:1}.input .v{flex:1}.input .unit,.input .cnt{color:var(--on-surface-variant);font-size:var(--text-sm)}
.input.area{height:88px;align-items:flex-start;padding:6px var(--stack);position:relative}.input.area .cnt{position:absolute;right:var(--stack);bottom:6px}
.input.hov{border-color:var(--on-surface-variant)}
.input.focus{border-color:var(--border-selected)}
.input.dis{background:var(--surface);color:var(--on-surface-variant);cursor:not-allowed}
.input.ro{border-color:var(--border-divider);background:var(--surface-container-highest)}
.input.err{border-color:var(--border-error)}
.input.ok{border-color:var(--success)}.input.warn{border-color:var(--warning)}
.help{font-size:var(--text-sm);color:var(--on-surface-variant);margin-top:4px}
.help.err{color:var(--error)}.help.ok{color:var(--success)}.help.warn{color:var(--on-surface)}
.lbl{font-size:var(--text-md);margin-bottom:4px}.req{color:var(--error);margin-right:2px}

/* 链接 */
.lk{display:inline-flex;align-items:center;gap:4px;color:var(--primary);cursor:pointer}
.lk.hov{color:var(--primary-fixed-dim);text-decoration:underline}
.lk.dis{color:var(--on-surface-variant);opacity:.6;cursor:not-allowed}

/* 容器 */
.surface{background:var(--surface-container-highest);border-radius:var(--rounded-container);box-shadow:var(--shadow-card)}
.canvas{background:var(--surface-container-lowest);padding:var(--gutter)}

/* 顶部导航 */
.hnav{box-sizing:border-box;display:flex;align-items:center;gap:var(--inset);height:3rem;width:760px;padding:0 var(--inset);background:var(--surface-container-highest);box-shadow:var(--shadow-sm)}
.hnav .brand{display:flex;align-items:center;gap:var(--inline);font-size:var(--text-lg);font-weight:500}
.hnav .logo{width:24px;height:24px;border-radius:var(--rounded-md);background:var(--primary)}
.hnav .it{height:3rem;display:flex;align-items:center;color:var(--on-surface);box-sizing:border-box;border-bottom:2px solid transparent;border-top:2px solid transparent}
.hnav .it.on{color:var(--primary);font-weight:500;border-bottom-color:var(--primary)}
.hnav .sp{flex:1}
.av{width:28px;height:28px;border-radius:999px;background:var(--primary-container);color:var(--primary);display:flex;align-items:center;justify-content:center;font-size:var(--text-sm)}

/* 侧边导航 */
.snav{box-sizing:border-box;width:15.5rem;padding:var(--inline);background:var(--surface-container-highest);box-shadow:var(--shadow-sm);display:flex;flex-direction:column;gap:4px}
.snav.fold{width:3rem;padding:var(--inline) 4px}
.snav .grp{font-size:var(--text-sm);color:var(--on-surface-variant);padding:var(--inline) var(--stack) 4px}
.snav .it{display:flex;align-items:center;gap:var(--inline);height:40px;padding:0 var(--stack);border-radius:var(--rounded-md);color:var(--on-surface);white-space:nowrap}
.snav .it.sub{padding-left:40px}
.snav.fold .it{justify-content:center;padding:0}
.snav .it.on{background:var(--primary-container);color:var(--primary);font-weight:500}

/* 面包屑 */
.crumb{display:flex;align-items:center;gap:var(--inline);color:var(--on-surface-variant)}
.crumb .cur{color:var(--on-surface)}

/* 页签 */
.tabs{display:flex;gap:var(--inset);border-bottom:1px solid var(--border-divider)}
.tabs .t{padding:var(--inline) 0;margin-bottom:-1px;border-bottom:2px solid transparent;color:var(--on-surface);cursor:pointer}
.tabs .t.on{color:var(--primary);border-bottom-color:var(--primary);font-weight:500}
.seg{display:inline-flex;padding:2px;gap:2px;background:var(--surface-variant);border-radius:var(--rounded-md)}
.seg .t{padding:4px var(--gutter);border-radius:var(--rounded-sm);color:var(--on-surface);cursor:pointer}
.seg .t.on{background:var(--surface-container-highest);color:var(--primary);font-weight:500;box-shadow:var(--shadow-sm)}
.ctabs{display:flex;gap:2px}
.ctabs .t{padding:var(--inline) var(--gutter);background:var(--surface-variant);border-radius:var(--rounded-md) var(--rounded-md) 0 0;color:var(--on-surface);cursor:pointer}
.ctabs .t.on{background:var(--surface-container-highest);color:var(--primary);font-weight:500}
.ctabs-body{background:var(--surface-container-highest);padding:var(--gutter);border-radius:0 var(--rounded-md) var(--rounded-md) var(--rounded-md);width:360px}
.t.hov{color:var(--primary-fixed-dim)}
.t.dis{color:var(--on-surface-variant);opacity:.5;cursor:not-allowed}

/* 分页 */
.pg{display:flex;align-items:center;gap:4px}
.pg .p{min-width:32px;height:32px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:var(--rounded-md);color:var(--on-surface)}
.pg .p.on{background:var(--primary-container);color:var(--primary);font-weight:500}
.pg .p.dis{color:var(--on-surface-variant);opacity:.5}
.sel{box-sizing:border-box;display:inline-flex;align-items:center;gap:4px;height:32px;padding:0 var(--inline) 0 var(--stack);border:1px solid var(--border-base);border-radius:var(--rounded-md)}
.jump{box-sizing:border-box;width:48px;height:32px;border:1px solid var(--border-base);border-radius:var(--rounded-md);display:inline-flex;align-items:center;justify-content:center}

/* 单选 / 复选 / 开关 / 计数器 */
.opt{display:inline-flex;align-items:center;gap:var(--inline);cursor:pointer}
.radio{box-sizing:border-box;width:16px;height:16px;border-radius:999px;border:1px solid var(--border-base);background:var(--surface-container-highest);flex:none}
.radio.on{border:5px solid var(--primary)}
.check{box-sizing:border-box;width:16px;height:16px;border-radius:var(--rounded-sm);border:1px solid var(--border-base);background:var(--surface-container-highest);display:flex;align-items:center;justify-content:center;color:var(--on-primary);flex:none}
.check.on,.check.half{background:var(--primary);border-color:var(--primary)}
.check.half::after{content:"";width:8px;height:2px;background:var(--on-primary)}
.optdesc{display:flex;gap:var(--inline);align-items:flex-start}.optdesc .d{font-size:var(--text-sm);color:var(--on-surface-variant)}
.sw{box-sizing:border-box;width:28px;height:16px;border-radius:999px;background:var(--surface-dim);position:relative;flex:none;display:inline-block}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:999px;background:var(--surface-container-highest)}
.sw.on{background:var(--primary)}.sw.on::after{left:14px}
.sw.ld{opacity:.6}
.num{box-sizing:border-box;display:inline-flex;align-items:center;height:32px;border:1px solid var(--border-base);border-radius:var(--rounded-md)}
.num .b{width:32px;height:30px;display:flex;align-items:center;justify-content:center;color:var(--on-surface)}
.num .b.dis{color:var(--on-surface-variant);opacity:.4}
.num .v{min-width:64px;text-align:center;border-left:1px solid var(--border-base);border-right:1px solid var(--border-base);line-height:30px}

/* 表格 */
.tbl{width:640px;padding:var(--gutter)}
.tbl table{width:100%;border-collapse:collapse;font-size:var(--text-md)}
.tbl th{text-align:left;font-weight:500;background:var(--surface-variant);height:40px;padding:0 var(--stack)}
.tbl td{height:40px;padding:0 var(--stack);border-bottom:1px solid var(--border-divider)}

/* 卡片 */
.card{box-sizing:border-box;width:300px;padding:var(--inset)}
.card .h{font-size:var(--text-lg);font-weight:500;margin-bottom:var(--stack)}
.kpi{font-size:var(--text-4xl);font-weight:500;line-height:1.4}
.card .ft{display:flex;justify-content:flex-end;margin-top:var(--gutter);padding-top:var(--stack);border-top:1px solid var(--border-divider)}
.card .inner{background:var(--surface-variant);border-radius:var(--rounded-md);padding:var(--stack)}

/* 浮层 */
.stage{position:relative;width:520px;height:300px;background:var(--surface-container-lowest);overflow:hidden;border-radius:var(--rounded-md)}
.mask{position:absolute;inset:0;background:var(--inverse-surface);opacity:.3}
.drawer{position:absolute;background:var(--surface-container-highest);box-shadow:var(--shadow-lg);display:flex;flex-direction:column}
.drawer.right{top:0;right:0;bottom:0;width:260px}.drawer.bottom{left:0;right:0;bottom:0;height:150px}
.ov-h{display:flex;align-items:center;justify-content:space-between;padding:var(--gutter) var(--inset);font-size:var(--text-lg);font-weight:500}
.ov-b{flex:1;padding:0 var(--inset);color:var(--on-surface-variant)}
.ov-f{display:flex;justify-content:flex-end;gap:var(--inline);padding:var(--gutter) var(--inset)}
.dialog{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:360px;background:var(--surface-container-highest);border-radius:var(--rounded-overlay);box-shadow:var(--shadow-modal)}

/* 公告提示 */
.alert{box-sizing:border-box;display:flex;align-items:flex-start;gap:var(--inline);width:440px;padding:var(--stack) var(--gutter);border-radius:var(--rounded-md)}
.alert .x{margin-left:auto;color:var(--on-surface-variant)}
.alert.info{background:var(--info-container);color:var(--on-info-container)}.alert.info .ic{color:var(--info)}
.alert.success{background:var(--success-container);color:var(--on-success-container)}.alert.success .ic{color:var(--success)}
.alert.warning{background:var(--warning-container);color:var(--on-warning-container)}.alert.warning .ic{color:var(--warning)}
.alert.critical{background:var(--critical-container);color:var(--on-critical-container)}.alert.critical .ic{color:var(--critical)}
.alert.error{background:var(--error-container);color:var(--on-error-container)}.alert.error .ic{color:var(--error)}

/* 标签 / 徽标 */
.tag{box-sizing:border-box;display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 var(--inline);border-radius:var(--rounded-badge);font-size:var(--text-sm);border:1px solid transparent}
.tag.st{background:var(--success-container);color:var(--on-success-container)}
.tag.st.err{background:var(--error-container);color:var(--on-error-container)}
.tag.cat{background:var(--accent-1-container);color:var(--on-accent-1-container)}
.tag.sel{border-color:var(--border-base);color:var(--on-surface);cursor:pointer}
.tag.sel.on{border-color:var(--border-selected);background:var(--primary-container);color:var(--primary)}
.tag.cls{background:var(--surface-variant);color:var(--on-surface)}
.anchor{position:relative;display:inline-flex;color:var(--on-surface)}
.badge{position:absolute;top:-6px;left:12px;box-sizing:border-box;height:16px;min-width:16px;padding:0 4px;border-radius:999px;background:var(--error);color:var(--on-error);font-size:var(--text-sm);line-height:16px;text-align:center}
.badge.dot{top:-2px;left:14px;min-width:8px;width:8px;height:8px;padding:0}

/* 时间轴 */
.tl{display:flex;flex-direction:column;width:360px}
.tl .ev{display:flex;gap:var(--stack)}
.tl .rail{display:flex;flex-direction:column;align-items:center}
.tl .dot{width:10px;height:10px;border-radius:999px;margin-top:6px;flex:none}
.tl .line{flex:1;width:1px;background:var(--border-divider);margin:4px 0}
.tl .body{padding-bottom:var(--gutter)}
.tl .tm{font-size:var(--text-sm);color:var(--on-surface-variant)}
.dot.done{background:var(--success)}.dot.doing{background:var(--primary)}.dot.todo{background:var(--surface-dim)}
.ev.todo .tt{color:var(--on-surface-variant)}

/* 表单 */
.form{width:420px;padding:var(--inset)}
.form .fh{font-size:var(--text-lg);font-weight:500;margin-bottom:var(--gutter)}
.form .fld{margin-bottom:var(--stack)}
.form .input{width:100%}
"""

IC = {"search": "M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM20 20l-4.5-4.5", "close": "M6 6l12 12M18 6L6 18", "check": "M5 12l5 5 9-10",
      "plus": "M12 5v14M5 12h14", "minus": "M5 12h14", "left": "M15 6l-6 6 6 6", "right": "M9 6l6 6-6 6", "down": "M6 9l6 6 6-6",
      "info": "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.5", "ok": "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8 12l3 3 5-6",
      "err": "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9 9l6 6M15 9l-6 6", "warn": "M12 4l9 16H3zM12 10v4M12 17v.5",
      "bell": "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4", "home": "M4 11l8-7 8 7v9H4z", "server": "M4 4h16v6H4zM4 14h16v6H4zM8 7h.5M8 17h.5",
      "chart": "M4 20V10M10 20V4M16 20v-7M22 20H2", "gear": "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3",
      "refresh": "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5", "download": "M12 4v12M7 11l5 5 5-5M4 20h16", "ext": "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
      "lock": "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3", "eye": "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z"}
def I(n, c=""): return f'<svg class="i {c}" viewBox="0 0 24 24"><path d="{IC[n]}"/></svg>'

# ---------- 片段 ----------
def button(v):
    t, c, s, st = v["types"], v["color"], v["size"], v["state"]
    cls = f'btn {t} {c} {"" if s == "md" else s} {"dis" if st in ("disabled", "loading") else ""}'
    lab = {"default": "刷新", "primary": "新建任务", "danger": "删除规则"}[c]
    if t == "icon": inner = '<span class="spin"></span>' if st == "loading" else I({"default": "refresh", "primary": "plus", "danger": "close"}[c])
    else: inner = ('<span class="spin"></span>' if st == "loading" else "") + lab
    return f'<button class="{cls}" aria-label="{lab}">{inner}</button>'
def inp(v):
    k, st = v["kind"], v["state"]
    cls = {"default": "", "hover": "hov", "focus": "focus", "disabled": "dis", "readonly": "ro", "error": "err", "success": "ok", "warning": "warn"}[st]
    val = '<span class="v">10.0.0.1</span>' if st in ("readonly", "error", "success", "warning") else '<span class="ph">请输入管理 IP</span>'
    if k == "affix": body = I("server") + val + '<span class="unit">端口 22</span>'
    elif k == "area": body = ('<span class="v">核心机房 A 区</span>' if st in ("readonly", "error", "success", "warning") else '<span class="ph">请输入备注</span>') + '<span class="cnt">0/200</span>'
    elif k == "count": body = val + '<span class="cnt">0/64</span>'
    else: body = val
    help_ = {"error": '<div class="help err">IP 地址格式不正确，请输入如 10.0.0.1 的地址</div>', "success": '<div class="help ok">地址可用</div>', "warning": '<div class="help warn">该地址已被其他设备使用</div>'}.get(st, "")
    return f'<div><div class="lbl"><span class="req">*</span>管理 IP</div><div class="input {"area" if k == "area" else ""} {cls}">{body}</div>{help_}</div>'
def search(v):
    st = v["state"]
    val = '<span class="v">server-01</span><span class="muted" style="display:flex">' + I("close", "s14") + "</span>" if st == "typed" else '<span class="ph">搜索设备名称</span>'
    return f'<div class="input" style="width:280px">{I("search")}{val}</div>'
def link(v):
    k, st = v["kind"], v["state"]; c = {"default": "", "hover": "hov", "disabled": "dis"}[st]
    return f'<span class="lk {c}">{I("download", "s14") if k == "icon" else ""}下载巡检报告</span>'
def hnav(v):
    its = "".join(f'<span class="it {"on" if i == 0 else ""}">{t}</span>' for i, t in enumerate(["总览", "资源", "告警", "运维"]))
    return f'<div class="hnav"><span class="brand"><span class="logo"></span>ICT 运维平台</span>{its}<span class="sp"></span>{I("search")}{I("bell")}<span class="av">张</span></div>'
def snav(v):
    fold = v["kind"] == "fold"
    its = [("home", "工作台", ""), ("server", "资源管理", "on"), ("chart", "监控分析", ""), ("gear", "系统配置", "")]
    if fold: body = "".join(f'<span class="it {o}" title="{t}">{I(i)}</span>' for i, t, o in its)
    else: body = '<span class="grp">运维</span>' + "".join(f'<span class="it {o}">{I(i)}{t}</span>' for i, t, o in its)
    return f'<div class="canvas" style="height:260px;display:flex"><div class="snav {"fold" if fold else ""}">{body}</div></div>'
def crumb(v):
    return f'<div class="crumb"><span>资源管理</span><span>/</span><span>服务器</span><span>/</span><span class="cur">server-01</span></div>'
def tabs(v):
    k, st = v["kind"], v["state"]; names = ["概览", "性能", "告警", "日志"]
    def c(i): return ("on " if i == 0 else "") + ("hov " if st == "hover" and i == 1 else "") + ("dis" if st == "disabled" and i == 3 else "")
    ts = "".join(f'<span class="t {c(i)}">{t}</span>' for i, t in enumerate(names))
    if k == "line": return f'<div class="tabs" style="width:360px">{ts}</div>'
    if k == "seg": return f'<div class="seg">{"".join(f"<span class={chr(34)}t {c(i)}{chr(34)}>{t}</span>" for i, t in enumerate(["列表", "拓扑", "地图", "机柜"]))}</div>'
    return f'<div class="canvas"><div class="ctabs">{ts}</div><div class="ctabs-body muted">CPU 使用率 42%</div></div>'
def pagination(v):
    ps = "".join(f'<span class="p {"on" if p == "1" else ""}">{p}</span>' for p in ["1", "2", "3", "4", "5", "…", "50"])
    return f'<div class="row" style="gap:var(--gutter)"><span class="muted">共 500 条</span><span class="sel">10 条/页{I("down","s14")}</span><div class="pg"><span class="p dis">{I("left")}</span>{ps}<span class="p">{I("right")}</span></div><span class="row" style="gap:4px">跳至<span class="jump">5</span>页</span></div>'
def form(v):
    return ('<div class="surface form"><div class="fh">新建巡检任务</div>'
            '<div class="fld"><div class="lbl"><span class="req">*</span>任务名称</div><div class="input"><span class="v">机房 A 每日巡检</span><span class="cnt">8/64</span></div></div>'
            '<div class="fld"><div class="lbl"><span class="req">*</span>巡检对象</div><div class="input err"><span class="ph">请选择设备</span></div><div class="help err">请至少选择一台设备</div></div>'
            '<div class="fld"><div class="lbl">备注</div><div class="input"><span class="ph">请输入备注</span></div><div class="help">只对本任务生效</div></div>'
            f'<div class="row" style="justify-content:flex-end;margin-top:var(--gutter)">{button({"types":"outlined","color":"default","size":"md","state":"default"}).replace("刷新","取消")}{button({"types":"filled","color":"primary","size":"md","state":"default"}).replace("新建任务","保存")}</div></div>')
def radio(v):
    k = v["kind"]
    if k == "seg": return '<span class="seg"><span class="t on">按设备</span><span class="t">按机房</span><span class="t">按业务</span></span>'
    if k == "desc": return ('<div class="col"><span class="optdesc"><span class="radio on"></span><span><div>立即执行</div><div class="d">保存后马上开始巡检</div></span></span>'
                            '<span class="optdesc"><span class="radio"></span><span><div>定时执行</div><div class="d">按设定的时间周期执行</div></span></span></div>')
    return '<div class="row" style="gap:var(--inset)"><span class="opt"><span class="radio on"></span>IPv4</span><span class="opt"><span class="radio"></span>IPv6</span></div>'
def checkbox(v):
    k = v["kind"]; ck = lambda c: f'<span class="check {c}">{I("check","s14") if c == "on" else ""}</span>'
    if k == "single": return f'<span class="opt">{ck("on")}我已了解变更影响</span>'
    if k == "group": return f'<div class="row" style="gap:var(--inset)"><span class="opt">{ck("on")}CPU</span><span class="opt">{ck("on")}内存</span><span class="opt">{ck("")}磁盘</span></div>'
    return (f'<div class="col" style="gap:var(--inline)"><span class="opt">{ck("half")}全部机房</span>'
            f'<span class="opt" style="padding-left:24px">{ck("on")}机房 A</span><span class="opt" style="padding-left:24px">{ck("")}机房 B</span></div>')
def switch(v):
    st = v["state"]
    s = {"off": "", "on": "on", "loading": "on ld"}[st]
    return f'<span class="opt"><span class="sw {s}"></span>{"<span class=spin style=width:12px;height:12px></span>" if st == "loading" else ""}自动告警</span>'
def numeric(v):
    mn = v["state"] == "min"
    return f'<span class="row"><span class="num"><span class="b {"dis" if mn else ""}">{I("minus")}</span><span class="v">{"1" if mn else "3"}</span><span class="b">{I("plus")}</span></span><span class="muted">次</span></span>'
def table(v):
    rows = [("server-01", "运行中", "10.0.0.1"), ("server-02", "异常", "10.0.0.2"), ("server-03", "运行中", "10.0.0.3")]
    tr = "".join(f'<tr><td>{a}</td><td><span class="tag st {"err" if b == "异常" else ""}">{b}</span></td><td>{c}</td><td><span class="row">{button({"types":"link","color":"primary","size":"md","state":"default"}).replace("新建任务","详情")}{button({"types":"link","color":"primary","size":"md","state":"default"}).replace("新建任务","重启")}</span></td></tr>' for a, b, c in rows)
    return (f'<div class="canvas"><div class="surface tbl"><div class="row" style="justify-content:space-between;margin-bottom:var(--stack)">{search({"state":"default"})}{button({"types":"filled","color":"primary","size":"md","state":"default"})}</div>'
            f'<table><tr><th>设备名称</th><th>状态</th><th>管理 IP</th><th>操作</th></tr>{tr}</table>'
            f'<div class="row" style="justify-content:flex-end;margin-top:var(--stack)"><div class="pg"><span class="p dis">{I("left")}</span><span class="p on">1</span><span class="p">2</span><span class="p">{I("right")}</span></div></div></div></div>')
def card(v):
    if v["kind"] == "kpi":
        return '<div class="canvas"><div class="surface card"><div class="h">在线设备</div><div class="row" style="align-items:baseline"><span class="kpi">1,284</span><span class="muted">台</span></div><div class="inner sm muted" style="margin-top:var(--stack)">较昨日 +12 台</div></div></div>'
    return f'<div class="canvas"><div class="surface card"><div class="h">机房 A 概况</div><div class="muted">共 3 个机柜、126 台设备，最近一次巡检于 08:00 完成，未发现异常。</div><div class="ft">{button({"types":"text","color":"primary","size":"md","state":"default"}).replace("新建任务","查看详情")}</div></div></div>'
def drawer(v):
    k = v["kind"]
    foot = f'<div class="ov-f">{button({"types":"outlined","color":"default","size":"md","state":"default"}).replace("刷新","取消")}{button({"types":"filled","color":"primary","size":"md","state":"default"}).replace("新建任务","保存")}</div>'
    return f'<div class="stage"><div class="mask"></div><div class="drawer {k}"><div class="ov-h">设备详情<span class="muted" style="display:flex">{I("close")}</span></div><div class="ov-b">server-01 · 10.0.0.1</div>{foot}</div></div>'
def dialog(v):
    k = v["kind"]
    title, body, ok = {"confirm": ("停用巡检任务？", "停用后将不再按周期执行巡检。", ("filled", "primary", "停用任务")),
                       "info": ("巡检已完成", "共检查 126 台设备，未发现异常。", ("filled", "primary", "知道了")),
                       "form": ("重命名设备", '<div class="lbl"><span class="req">*</span>设备名称</div><div class="input" style="width:100%"><span class="v">server-01</span></div>', ("filled", "primary", "保存")),
                       "danger": ("删除告警规则？", "删除后无法恢复，相关告警将不再产生。", ("filled", "danger", "删除规则"))}[k]
    cancel = "" if k == "info" else button({"types":"outlined","color":"default","size":"md","state":"default"}).replace("刷新","取消")
    okb = button({"types": ok[0], "color": ok[1], "size": "md", "state": "default"}).replace({"primary": "新建任务", "danger": "删除规则"}[ok[1]], ok[2])
    return f'<div class="stage"><div class="mask"></div><div class="dialog"><div class="ov-h">{title}<span class="muted" style="display:flex">{I("close")}</span></div><div class="ov-b" style="color:var(--on-surface)">{body}</div><div class="ov-f">{cancel}{okb}</div></div></div>'
def alert(v):
    k = v["kind"]; ic = {"info": "info", "success": "ok", "warning": "warn", "critical": "warn", "error": "err"}[k]
    txt = {"info": "系统将于今晚 22:00 进行升级，届时部分功能不可用。", "success": "配置已下发到 126 台设备。", "warning": "3 台设备证书将在 7 天内过期。",
           "critical": "机房 A 温度持续偏高，请尽快处理。", "error": "配置下发失败，请检查设备连接后重试。"}[k]
    return f'<div class="alert {k}"><span class="ic" style="display:flex">{I(ic)}</span><span>{txt}</span><span class="x" style="display:flex">{I("close","s14")}</span></div>'
def tag(v):
    k = v["kind"]
    if k == "status": return '<div class="row"><span class="tag st">已启用</span><span class="tag st err">异常</span></div>'
    if k == "cat": return '<div class="row"><span class="tag cat">核心网</span><span class="tag cat">生产环境</span></div>'
    if k == "select": return '<div class="row"><span class="tag sel on">全部</span><span class="tag sel">在线</span><span class="tag sel">离线</span></div>'
    return f'<div class="row"><span class="tag cls">机房 A{I("close","s14")}</span><span class="tag cls">状态：异常{I("close","s14")}</span></div>'
def badge(v):
    return f'<span class="anchor">{I("bell","s20")}<span class="badge {"dot" if v["kind"] == "dot" else ""}">{"" if v["kind"] == "dot" else "99+"}</span></span>'
def timeline(v):
    ev = [("done", "2026-11-17 08:00", "提交变更申请"), ("done", "2026-11-17 09:30", "审批通过"), ("doing", "2026-11-17 10:15", "配置下发中"), ("todo", "", "验证与关闭")]
    out = ""
    for i, (s, t, ti) in enumerate(ev):
        out += f'<div class="ev {s}"><div class="rail"><span class="dot {s}"></span>{"<span class=line></span>" if i < len(ev) - 1 else ""}</div><div class="body"><div class="tt">{ti}</div><div class="tm">{t or "未开始"}</div></div></div>'
    return f'<div class="tl">{out}</div>'

# ---------- 配置：变体 / 状态的取值用文档原词 ----------
def ax(key, label, f, quote, opts): return {"key": key, "label": label, "f": f, "q": q(f, quote), "options": [{"value": a, "label": b} for a, b in opts]}
def st(f, quote, opts): return {"mode": "single", "key": "state", "label": "状态", "f": f, "q": q(f, quote), "options": [{"value": a, "label": b} for a, b in opts]}
B, IN, LK = C + "button.md", C + "input.md", C + "link.md"
R = {
 "Button": ("按钮", button, [ax("types", "类型", B, "`types`: `filled | outlined | text | link | icon`", [("filled", "filled"), ("outlined", "outlined"), ("text", "text"), ("link", "link"), ("icon", "icon")]),
                            ax("color", "颜色", B, "`color`: `default | primary | danger`", [("primary", "primary"), ("default", "default"), ("danger", "danger")]),
                            ax("size", "尺寸", B, "`size`: `lg | md | sm`", [("md", "md"), ("lg", "lg"), ("sm", "sm")])],
            {"mode": "single", "key": "state", "label": "状态", "f": B, "q": [q(B, "`disabled`: boolean"), q(B, "`loading`: boolean")], "options": [{"value": "default", "label": "默认"}, {"value": "disabled", "label": "disabled"}, {"value": "loading", "label": "loading"}]}, None),
 "Input": ("输入框", inp, [ax("kind", "常见用法", IN, "基础输入：", [("basic", "基础输入"), ("affix", "前缀/后缀输入"), ("area", "文本域"), ("count", "带计数输入")])],
           st(IN, "默认态：中性边框", [("default", "默认态"), ("hover", "悬停态"), ("focus", "聚焦态"), ("disabled", "禁用态"), ("readonly", "只读态"), ("error", "错误态"), ("success", "成功态"), ("warning", "警告态")]), None),
 "Search": ("搜索框", search, [], st(C + "search.md", "输入后显示清除按钮", [("default", "默认"), ("typed", "输入后")]), "建议列表、范围选择、筛选选择是展开或组合后的形态，静态示意没有画。"),
 "Link": ("文字链接", link, [ax("kind", "类型", LK, "纯文字链接", [("text", "纯文字链接"), ("icon", "图标 + 文字链接")])],
          st(LK, "Hover 可出现下划线或更深品牌色", [("default", "默认态"), ("hover", "Hover"), ("disabled", "Disabled")]), "Visited 源规范只说「仅在访问历史有实际价值时使用」，没给外观，没有画。"),
 "HeaderNavigation": ("顶部导航", hnav, [], None, None),
 "SideNavigation": ("侧边导航", snav, [ax("kind", "宽度", C + "side_navigation.md", "默认宽度", [("open", "默认宽度"), ("fold", "折叠宽度")])], None, None),
 "Breadcrumb": ("面包屑", crumb, [], None, "深层级折叠 / 下拉没有画。"),
 "Tabs": ("页签", tabs, [ax("kind", "类型", C + "tabs.md", "Line Tabs：标准内容分区", [("line", "Line Tabs"), ("seg", "Button/Segmented Tabs"), ("card", "Card/Container Tabs")])],
          st(C + "tabs.md", "Hover、disabled、overflow 状态明确", [("default", "默认"), ("hover", "Hover"), ("disabled", "disabled")]), "Hover 作用在第二个页签上，disabled 作用在最后一个页签上；overflow 需要页签放不下时才出现，没有画。"),
 "Pagination": ("分页器", pagination, [], None, None),
 "Form": ("表单", form, [], None, None),
 "Radio": ("单选框", radio, [ax("kind", "类型", C + "radio.md", "基础单选", [("basic", "基础单选"), ("desc", "带描述单选"), ("seg", "分段/按钮式单选")])], None, None),
 "Checkbox": ("复选框", checkbox, [ax("kind", "类型", C + "checkbox.md", "父子层级复选", [("single", "单个复选"), ("group", "复选组"), ("tree", "父子层级复选")])], None, "半选态画在父子层级复选里（部分子项选中时父项半选）。"),
 "Switch": ("开关", switch, [], st(C + "switch.md", "异步切换需要 loading 或反馈", [("off", "off"), ("on", "on"), ("loading", "loading")]), None),
 "Numeric": ("计数器", numeric, [], st(C + "numeric.md", "达到 min/max 时禁用对应按钮", [("default", "默认"), ("min", "达到 min")]), None),
 "Table": ("表格", table, [], None, None),
 "Card": ("卡片", card, [ax("kind", "类型", C + "card.md", "KPI Card 用于少量关键指标", [("kpi", "KPI Card"), ("info", "信息 Card")])], None, None),
 "Drawer": ("抽屉", drawer, [ax("kind", "位置", C + "drawer.md", "右侧 Drawer：", [("right", "右侧 Drawer"), ("bottom", "底部 Drawer")])], None, None),
 "Dialog": ("对话框", dialog, [ax("kind", "类型", C + "dialog.md", "确认对话框", [("confirm", "确认对话框"), ("info", "信息对话框"), ("form", "表单对话框"), ("danger", "破坏性确认")])], None, "短流程/进度对话框没有画。"),
 "Alert": ("公告提示", alert, [ax("kind", "类型", C + "alert.md", "Critical/Risk", [("info", "Info"), ("success", "Success"), ("warning", "Warning"), ("critical", "Critical/Risk"), ("error", "Error")])], None, None),
 "Tag": ("标签", tag, [ax("kind", "类型", C + "tag.md", "可选择/筛选标签", [("status", "状态标签"), ("cat", "分类标签"), ("select", "可选择/筛选标签"), ("close", "可关闭标签")])], None, None),
 "Badge": ("徽标", badge, [ax("kind", "类型", C + "badge.md", "Dot badge：", [("number", "Number badge"), ("dot", "Dot badge")])], None, None),
 "Timeline": ("时间轴", timeline, [], None, None),
}
os.makedirs(f"{W}/_trace/preview.src", exist_ok=True)
for f in os.listdir(f"{W}/_trace/preview.src"): os.remove(f"{W}/_trace/preview.src/{f}")
gal = []
for name, (zh, fn, V, S, note) in R.items():
    P = {"component": name, "default": {}}
    axes = []
    for a in V: P["default"][a["key"]] = a["options"][0]["value"]; axes.append((a["key"], [o["value"] for o in a["options"]]))
    if V: P["variants"] = V
    if S: P["states"] = S; P["default"]["state"] = S["options"][0]["value"]; axes.append(("state", [o["value"] for o in S["options"]]))
    P["renders"] = [{"when": dict(zip([k for k, _ in axes], c)), "html": fn(dict(zip([k for k, _ in axes], c)))} for c in itertools.product(*[vs for _, vs in axes])]
    if not axes: P["renders"] = [{"html": fn({})}]
    P["html"] = P["renders"][0]["html"]
    if note: P["note"] = note
    if name == "Button":   # link 形态没有尺寸差别（无内边距、无高度）；源规范：sm 仅限表格内部、表格内文字操作用 link
        P["only"] = {"when": [{"types": ["filled", "outlined", "text", "icon"]}, {"types": "link", "size": "md"}], "why": "link 形态没有高度和内边距，三个尺寸外观一样，只保留 md",
                     "from": {"f": B, "q": q(B, "`link`：表格内文字操作必须使用。")}}
    json.dump(P, open(f"{W}/_trace/preview.src/{name}.json", "w"), ensure_ascii=False, indent=1)
    gal.append(f"<!-- @{zh} -->\n<div class=\"pv-item\">{P['html']}</div>")
open(f"{W}/_trace/previews.src.html", "w").write("\n".join(gal) + "\n")
open(f"{W}/_trace/preview.css", "w").write(CSS.lstrip())
plan = json.load(open(f"{W}/_trace/plan.json")); plan["guesses"] = GUESS
json.dump(plan, open(f"{W}/_trace/plan.json", "w"), ensure_ascii=False, indent=1)
print(len(R), "份预览配置；没有预览：Charts（图表由图表组件按数据生成，源规范没有图表外观，不画）")
