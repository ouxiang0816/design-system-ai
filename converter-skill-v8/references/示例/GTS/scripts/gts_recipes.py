"""GTS（只有 Markdown 文档）：按组件文档「类型」「交互状态」写 _trace/preview.src/<英文名>.json。
做法：模型按文档重建每个「类型 × 状态」的 HTML（只用源 Token，状态样式见 _trace/preview.css 末尾的补充段），
以 renders[{when, html}] 交给 s5_preview；变体、状态的取值名用文档原词，出处自动对到文档里的那一行。
文档只列了类型、没法逐个画出差别的组件，只重建其中能画清楚的几种，其余写进 note。
用法：python3 -I gts_recipes.py <工作目录> <s3_components_md.py 路径>"""
import json, os, re, sys, glob, itertools
W, S3 = sys.argv[1], sys.argv[2]
src = open(S3).read(); ns = {"re": re}
exec(src[src.index("IC = {"):src.index("PV = {}")], ns)
icon, m_cal, m_msg, m_alt, m_ntf, m_bar, m_ring, m_spin, m_av = (ns[k] for k in ("icon", "m_cal", "m_msg", "m_alt", "m_ntf", "m_bar", "m_ring", "m_spin", "m_av"))
expand = ns["expand"]
DOC = "_src/组件规范/"; PVSRC = open(f"{W}/_trace/previews.src.html").read()
GAL = {k.strip(): b.strip() for k, b in (p.split(" -->", 1) for p in re.split(r"<!-- @", PVSRC)[1:])}
dirs = {json.load(open(p))["title"]: (os.path.relpath(os.path.dirname(p), f"{W}/data/components"), json.load(open(p))["source"]) for p in glob.glob(f"{W}/data/components/*/*/spec.json")}

def sec(srcf, head):
    L = open(f"{W}/_src/{srcf}").read().splitlines(); out = []; on = False
    for l in L:
        if l.startswith("### "): on = l[4:].strip() == head; continue
        if on and l.strip(): out.append(l.strip().lstrip("- ").strip())
    return out
def q_of(srcf, head, word):
    for l in sec(srcf, head):
        if word in l: return l[:40]
    raise SystemExit(f"{srcf} 的「{head}」里没有「{word}」")

# ---------- 片段 ----------
I = lambda n, c="": icon(n, c)
def btn(v):
    s = v["state"]; c = {"hover": "hover", "pressed": "active", "disabled": "disabled", "loading": "disabled" if v["variant"] != "primary" else "hover"}.get(s, "")
    kind = v["variant"]; lab = {"primary": "确定", "secondary": "取消", "text": "查看详情", "error": "删除"}.get(kind, "")
    if kind == "icon": return f'<button class="btn secondary icon {c}">{I("search")}</button>' if s != "loading" else '<button class="btn secondary icon disabled"><span class="spin"></span></button>'
    if s == "loading": return f'<button class="btn {kind} {c}" style="opacity:.8"><span class="spin"></span>{lab}中</button>'
    return f'<button class="btn {kind} {c}">{lab}</button>'
def link(v):
    c = {"hover": "hover", "pressed": "active", "disabled": "disabled", "visited": "visited"}.get(v["state"], "")
    a = f'<span class="lk {c}">查看帮助文档{I("right","s14")}</span>'
    return a if v["variant"] == "standalone" else f'<span>如需了解计费规则，请{a}后再操作。</span>'
def inp(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "focus": "focus", "typing": "focus", "disabled": "disabled", "error": "error"}.get(s, "")
    form = {"basic": "", "fill": "fill", "line": "line", "area": "area"}[k]
    val = '<span class="v">实例-01</span>' if s in ("typing", "filled") else '<span class="ph">请输入实例名称</span>'
    if s == "typing": val = '<span class="v" style="flex:none">实例-01</span><span class="caret" style="margin-left:0"></span><span style="flex:1"></span>'
    h = f'<span class="input {form} {c}">{val}</span>'
    return h + ('<div class="help err" style="margin-top:4px">名称不能为空</div>' if s == "error" else "")
def radio(v):
    on, hv, ds = v["checked"], v["hover"], v["disabled"]
    if v["variant"] == "button":
        cls = lambda x: ("on " if x == 0 and on else "") + ("hov " if x == 0 and hv else "") + ("dis" if ds else "")
        return '<span class="seg">' + "".join(f'<span class="{cls(i)}">{t}</span>' for i, t in enumerate(["按量计费", "包年包月", "竞价实例"])) + "</span>"
    c = ("on " if on else "") + ("hov " if hv else "") + ("dis" if ds else "")
    return f'<span class="opt {"dis" if ds else ""}"><span class="radio {c}"></span>按量计费</span>'
def check(v):
    s, k = v["state"], v["variant"]; c = {"selected": "on", "half": "half", "hover": "hov", "disabled": "dis"}.get(s, "")
    mark = I("check", "s14") if s == "selected" else ""
    box = f'<span class="check {c}">{mark}</span>'
    if k == "boxed": return f'<span class="opt boxed {"on" if s in ("selected","half") else "hov" if s=="hover" else "dis" if s=="disabled" else ""}">{box}自动备份</span>'
    return f'<span class="opt {"dis" if s=="disabled" else ""}">{box}自动备份</span>'
def switch(v):
    on, ds = v["checked"], v["disabled"]; c = ("on " if on else "") + ("dis" if ds else "")
    if v["variant"] == "text": return f'<span class="sw txt {c}">{"开" if on else "关"}<i></i></span>'
    if v["variant"] == "ab": return f'<span class="row g8 {"muted" if ds else ""}"><span>A 模式</span><span class="sw on {"dis" if ds else ""}" style="{"" if on else "justify-content:flex-start"}"><i style="{"" if on else "left:2px;right:auto"}"></i></span><span>B 模式</span></span>'
    return f'<span class="sw {c}"><i></i></span>'
def search(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "active": "focus", "disabled": "disabled"}.get(s, "")
    val = '<span class="v">web-01</span>' if s == "searched" else '<span class="ph">搜索实例名称</span>'
    scope = f'<span class="row g4" style="padding-right:8px;border-right:var(--border-width-normal) solid var(--color-border-separator);white-space:nowrap">全部{I("down","s14")}</span>' if k == "scoped" else ""
    clear = f'<span class="ic">{I("close","s14")}</span>' if s == "searched" else ""
    return f'<span class="input {c}" style="width:280px">{scope}{val}{clear}<span class="ic">{I("search")}</span></span>'
def number(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "click": "focus", "disabled": "disabled"}.get(s, "")
    if k == "stepper": return f'<span class="input {c}" style="width:120px;padding:0"><span class="pg" style="border-right:var(--border-width-normal) solid var(--color-border)">{I("minus","s14")}</span><span class="v" style="text-align:center">4</span><span class="pg" style="border-left:var(--border-width-normal) solid var(--color-border)">{I("plus","s14")}</span></span>'
    return f'<span class="input {c}" style="width:120px;padding-right:0"><span class="v">4</span><span style="display:flex;flex-direction:column;border-left:var(--border-width-normal) solid var(--color-border);height:100%;color:var(--color-icon-secondary)"><span style="flex:1;display:flex;align-items:center;padding:0 4px">{I("up","s14")}</span><span style="flex:1;display:flex;align-items:center;padding:0 4px;border-top:var(--border-width-normal) solid var(--color-border)">{I("down","s14")}</span></span></span>'
def panel(items, sel=None, hov=None, icons=False, sep=False, keys=False):
    out = ""
    for i, t in enumerate(items):
        if sep and i == 2: out += '<div class="sep"></div>'
        c = "sel" if i == sel else "hover" if i == hov else ""
        ic = f'<span class="ic">{I(["copy","refresh","gear","close"][i % 4],"s14")}</span>' if icons else ""
        r = f'<span class="r small">{["Ctrl+C","Ctrl+R","Ctrl+,","Del"][i % 4]}</span>' if keys else ""
        out += f'<div class="item {c}">{ic}{t}{r}</div>'
    return f'<div class="panel">{out}</div>'
def select(v):
    s, k = v["state"], v["variant"]; c = {"open": "focus", "disabled": "disabled"}.get(s, "")
    if k == "multi": val = '<span class="row g4" style="flex:1">' + "".join(f'<span class="tg light" style="height:22px">{t}</span>' for t in ["华北", "华东"]) + "</span>" if s in ("selected", "reopen", "disabled") else '<span class="ph">请选择区域</span>'
    else: val = '<span class="v">华北-北京</span>' if s in ("selected", "reopen") else '<span class="ph">请选择区域</span>'
    trig = f'<span class="input {c}">{val}<span class="ic">{I("up" if s in ("open","reopen") else "down","s14")}</span></span>'
    if s in ("open", "reopen"): return f'<div class="col" style="gap:4px">{trig.replace("input ", "input focus ", 1) if s=="reopen" else trig}{panel(["华北-北京","华东-上海","华南-广州"], sel=0 if s=="reopen" else None, hov=None if s=="reopen" else 1)}</div>'
    return trig
def dropdown(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "disabled": "disabled"}.get(s, "")
    trig = f'<button class="btn secondary {c} {"active" if s=="open" else ""}">更多操作{I("up" if s=="open" else "down","s14")}</button>'
    if s == "open": return f'<div class="col" style="gap:4px;align-items:flex-start">{trig}{panel(["复制","重启","设置","删除"], hov=1, icons=k=="icon", sep=k=="sep")}</div>'
    return trig
def datepick(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "open": "focus", "disabled": "disabled"}.get(s, "")
    if k == "range": val = '<span class="v">2026-11-01</span><span class="muted">至</span><span class="v">2026-11-13</span>' if s == "filled" else '<span class="ph">开始日期</span><span class="muted">至</span><span class="ph">结束日期</span>'
    else: val = '<span class="v">2026-11-13</span>' if s == "filled" else '<span class="ph">请选择日期</span>'
    trig = f'<span class="input {c}" style="width:{280 if k=="range" else 240}px">{val}<span class="ic">{I("cal")}</span></span>'
    return f'<div class="col" style="gap:4px">{trig}{m_cal()}</div>' if s == "open" else trig
def slider(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "drag": "drag", "disabled": "dis"}.get(s, "")
    if k == "range": return f'<div class="sl {c}"><b style="left:20%;right:40%"></b><i style="left:20%"></i><i style="left:60%"></i></div>'
    return f'<div class="sl {c}"><b style="left:0;width:60%"></b><i style="left:60%"></i></div>'
def rate(v):
    s, k = v["state"], v["variant"]; sz = "" if k == "big" else "s14"; n = {"none": 0, "hover": 4, "rated": 3, "readonly": 3}[s]
    stars = "".join(f'<span style="display:flex;color:var({"--color-warning" if i < n else "--color-fill-disabled"});{"opacity:.6" if s=="hover" and i>=3 else ""}">{I("starf", sz)}</span>' for i in range(5))
    return f'<div class="row g4">{stars}<span class="muted {"small" if sz else ""}" style="margin-left:8px">{["未评分","","","3 分 · 一般","4 分 · 满意"][n] if s!="readonly" else "3.0"}</span></div>'
def tag(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "selected": "sel", "disabled": "dis"}.get(s, "")
    if k == "add": return f'<span class="tg add {c}">{I("plus","s14")}添加标签</span>'
    if k == "dot": return f'<span class="tg {c}" style="border-color:{"" if c else "var(--color-border)"}"><span class="dot" style="background:var({"--color-text-disabled" if s=="disabled" else "--color-success"})"></span>运行中</span>'
    return f'<span class="tg {k} {c}">生产环境{I("close","s14") if k=="light" else ""}</span>'
def pagination(v):
    s, k = v["state"], v["variant"]; sm = "sm" if k == "small" else ""
    c = {"hover": "hover", "pressed": "active", "selected": "sel", "disabled": "dis"}.get(s, "")
    cur = 2 if s == "selected" else 1
    items = [f'<span class="pg {sm} {"dis" if cur==1 else ""}">{I("left","s14")}</span>']
    for i in range(1, 6): items.append(f'<span class="pg {sm} {"sel" if i==cur else c if i==2 else ""}">{i}</span>')
    items.append(f'<span class="pg {sm}">{I("right","s14")}</span>')
    tail = '<span class="muted small" style="margin-left:8px">共 50 条</span><span class="input" style="width:100px;height:24px"><span class="v small">10 条/页</span><span class="ic">' + I("down", "s14") + "</span></span>" if k == "full" else ""
    return f'<div class="row g4">{"".join(items)}{tail}</div>'
def tabs(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "pressed": "active", "disabled": "dis"}.get(s, "")
    names = ["概览", "监控", "日志", "设置"]
    if k == "seg": return '<span class="seg">' + "".join(f'<span class="{"on" if (i==1 if s=="selected" else i==0) else ("hov" if c=="hover" else "dis" if c=="dis" else "") if i==1 else ""}">{t}</span>' for i, t in enumerate(names)) + "</span>"
    cls = lambda i: "sel" if (i == 1 if s == "selected" else i == 0) else (c if i == 1 else "")
    tb = "".join(f'<span class="tb {cls(i)}">{t}</span>' for i, t in enumerate(names))
    if k == "card": return f'<div class="tbc">{tb}</div>'
    return f'<div style="border-bottom:var(--border-width-normal) solid var(--color-border-separator)">{tb}</div>'
def topnav(v):
    s = v["state"]; c = {"hover": "hover", "selected": "sel", "disabled": "dis"}.get(s, "")
    it = "".join(f'<span class="nv {"on" if i==0 and s!="selected" else c if i==1 else ""}" style="{"color:var(--color-brand)" if i==1 and s=="selected" else ""}">{t}</span>' for i, t in enumerate(["总览", "资源", "监控", "费用"]))
    return f'<div class="row g4" style="height:48px;padding:0 16px;background:var(--color-bg-2);box-shadow:var(--shadow-1);width:520px;flex-wrap:nowrap"><b style="margin-right:24px">控制台</b>{it}</div>'
def sidenav(v):
    s, k = v["state"], v["variant"]
    if k == "collapsed":
        return '<div class="col" style="gap:4px;width:56px;padding:8px;background:var(--color-bg-2);box-shadow:var(--shadow-1)">' + "".join(f'<span class="nv {"hover" if i==1 and s=="hover" else "sel" if i==0 and s!="hover" else ""}" style="justify-content:center;padding:0">{I(n)}</span>' for i, n in enumerate(["home", "folder", "gear"])) + "</div>"
    exp = s in ("expanded", "subsel")
    rows = [f'<span class="nv">{I("home")}总览</span>', f'<span class="nv {"hover" if s=="hover" else ""}">{I("folder")}资源管理<span style="margin-left:auto;display:flex">{I("up" if exp else "down","s14")}</span></span>']
    if exp: rows += [f'<span class="nv {"sel" if s=="subsel" and i==0 else ""}" style="padding-left:36px">{t}</span>' for i, t in enumerate(["云服务器", "云硬盘"])]
    rows.append(f'<span class="nv">{I("gear")}设置</span>')
    return f'<div class="col" style="gap:4px;width:200px;padding:8px;background:var(--color-bg-2);box-shadow:var(--shadow-1)">{"".join(rows)}</div>'
def anchor(v):
    s = v["state"]; c = {"hover": "hover", "pressed": "active", "selected": "sel"}.get(s, "")
    it = "".join(f'<span class="row" style="height:28px;padding-left:12px;margin-left:-2px;border-left:2px solid {"var(--color-brand)" if (i==1 if s=="selected" else i==0) else "transparent"};color:{"var(--color-brand)" if (i==1 if s=="selected" else i==0) else "var(--color-link-hover)" if i==1 and c=="hover" else "var(--color-link-active)" if i==1 and c=="active" else "inherit"}">{t}</span>' for i, t in enumerate(["基本信息", "网络配置", "存储", "标签"]))
    return f'<div class="col" style="gap:0;border-left:2px solid var(--color-border-separator)">{it}</div>'
def crumbs(v):
    s = v["state"]; c = {"hover": "hover", "pressed": "active"}.get(s, "")
    sep = f'<span class="muted" style="display:flex">{I("right","s14")}</span>'
    return f'<div class="row g8"><span class="lk {c}" style="color:{"" if c else "var(--color-text-secondary)"}">云服务器</span>{sep}<span class="muted">实例列表</span>{sep}<span>web-01</span></div>'
def backtop(v):
    s = v["state"]; bg = {"hover": "var(--color-brand-hover)", "pressed": "var(--color-brand-active)"}.get(s, "var(--color-brand)")
    return f'<span style="width:40px;height:40px;border-radius:var(--radius-size-full);background:{bg};color:var(--color-text-inverse);display:flex;align-items:center;justify-content:center;box-shadow:var(--shadow-3)">{I("up")}</span>'
def card(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "selected": "sel"}.get(s, "")
    if k == "data": body = '<div class="muted" style="margin-bottom:8px">在线实例</div><div class="bold" style="font-size:var(--font-size-big1);line-height:var(--font-line-height-big1)">1,284</div>'
    else: body = f'<div class="row g8 bold" style="margin-bottom:20px"><span style="color:var(--color-brand);display:flex">{I("folder")}</span>资源概况</div><div class="muted">本月新增实例 12 台，释放 3 台。</div>'
    return f'<div class="cd {c}">{body}</div>'
TONE = {"info": "info", "success": "success", "warning": "warning", "error": "error"}
def message(v):
    t = {"info": "配置已同步", "success": "保存成功", "warning": "配额即将用完", "error": "删除失败，请重试"}[v["state"]]
    return m_msg(v["state"], t, "1" if v["variant"] == "global" else "")
def alert(v):
    s = v["state"]; t = {"info": "系统将于今晚 22:00 维护", "success": "实例创建成功", "warning": "磁盘使用率超过 80%", "error": "实例启动失败"}[s]
    return f'<div style="width:420px">{m_alt(s, t, "维护期间控制台只读，业务不受影响。" if v["variant"]=="desc" else "")}</div>'
def notify(v):
    s = v["state"]; t = {"info": "版本更新", "success": "备份完成", "warning": "证书即将到期", "error": "任务失败"}[s]
    return m_ntf(s, t, "点击查看详情。")
def progress(v):
    s, k = v["state"], v["variant"]; st, p = {"idle": ("none", 0), "loading": ("info", 45), "done": ("success", 100), "abnormal": ("warning", 70), "failed": ("error", 70)}[s]
    lab = {"idle": "等待上传", "loading": "上传中", "done": "上传完成", "abnormal": "网络波动，重试中", "failed": "上传失败"}[s]
    if k == "ring": return m_ring(st, p)
    return f'<div class="st-{st}" style="width:280px"><div class="row small" style="justify-content:space-between;margin-bottom:8px"><span>{lab}</span><span class="muted">{p}%</span></div><div style="height:6px;border-radius:var(--radius-size-full);background:var(--color-fill)"><div style="width:{p}%;height:100%;border-radius:var(--radius-size-full);background:var(--st)"></div></div></div>'
def steps(v):
    s, k = v["state"], v["variant"]
    def node(i, st):
        bg, fg, bd, ic = {"done": ("none", "var(--color-brand)", "var(--color-brand)", I("check", "s14")), "doing": ("var(--color-brand)", "var(--color-text-inverse)", "var(--color-brand)", str(i)),
                          "todo": ("none", "var(--color-text-secondary)", "var(--color-border)", str(i)), "error": ("none", "var(--color-error)", "var(--color-error)", I("close", "s14"))}[st]
        return f'<span style="width:24px;height:24px;border-radius:var(--radius-size-full);border:var(--border-width-normal) solid {bd};background:{bg};color:{fg};display:flex;align-items:center;justify-content:center;flex:none">{ic}</span>'
    sts = ["done", s, "todo"]; names = ["填写信息", "确认配置", "完成"]
    if k == "vertical": return '<div class="col" style="gap:16px">' + "".join(f'<span class="row g8">{node(i+1, x)}<span style="{"color:var(--color-error)" if x=="error" else "font-weight:var(--font-weight-bold)" if x=="doing" else "color:var(--color-text-secondary)" if x=="todo" else ""}">{n}</span></span>' for i, (x, n) in enumerate(zip(sts, names))) + "</div>"
    parts = []
    for i, (x, n) in enumerate(zip(sts, names)):
        if i: parts.append(f'<span style="width:60px;height:1px;background:{"var(--color-brand)" if sts[i-1]=="done" and x!="todo" else "var(--color-border)"}"></span>')
        parts.append(f'<span class="row g8" style="flex-wrap:nowrap">{node(i+1, x)}<span style="{"color:var(--color-error)" if x=="error" else "font-weight:var(--font-weight-bold)" if x=="doing" else "color:var(--color-text-secondary)" if x=="todo" else ""}">{n}</span></span>')
    return f'<div class="row g8" style="flex-wrap:nowrap">{"".join(parts)}</div>'
def timeline(v):
    s = v["state"]; col = {"default": "--color-brand", "success": "--color-success", "failed": "--color-error", "doing": "--color-info", "disabled": "--color-text-disabled"}[s]
    lab = {"default": "", "success": "成功", "failed": "失败", "doing": "进行中", "disabled": "已取消"}[s]
    row = lambda c, t, d, l="": f'<div style="display:flex;gap:12px"><span style="width:10px;height:10px;margin-top:6px;border-radius:var(--radius-size-full);background:var({c});flex:none"></span><div><div class="small muted">{d}{f"<span style=margin-left:12px;color:var({c})>{l}</span>" if l else ""}</div><div style="{"color:var(--color-text-disabled)" if s=="disabled" and c==col else ""}">{t}</div></div></div>'
    return f'<div class="col" style="gap:16px">{row(col, "部署新版本", "11-13 10:20", lab)}{row("--color-border", "创建实例", "11-12 09:00")}</div>'
def scorecard(v):
    s, k = v["state"], v["variant"]; ch = {"up": ("--color-success", "↑ 12.5%"), "flat": ("--color-text-secondary", "— 0.0%"), "down": ("--color-error", "↓ 3.2%")}[s]
    trend = f'<span style="color:var({ch[0]})">{ch[1]}</span><span class="muted">较上周</span>'
    if k == "horizontal": return f'<div class="row" style="gap:24px;width:360px;padding:20px;border-radius:var(--radius-size-medium);box-shadow:var(--shadow-1);background:var(--color-bg-2);flex-wrap:nowrap"><span class="muted">在线实例</span><span class="bold" style="font-size:var(--font-size-big1);line-height:var(--font-line-height-big1)">1,284</span><span class="row g8">{trend}</span></div>'
    return f'<div style="width:240px;padding:20px;border-radius:var(--radius-size-medium);box-shadow:var(--shadow-1);background:var(--color-bg-2)"><div class="muted" style="margin-bottom:8px">在线实例</div><div class="bold" style="font-size:var(--font-size-big1);line-height:var(--font-line-height-big1)">1,284</div><div class="sep" style="margin:16px 0"></div><div class="row" style="gap:12px">{trend}</div></div>'
def loading(v):
    s, k = v["state"], v["variant"]
    if k == "button":
        return {"loading": '<button class="btn primary" style="opacity:.8"><span class="spin"></span>提交中</button>', "done": '<button class="btn primary">提交</button>', "failed": f'<span class="row g8"><button class="btn primary">重新提交</button><span style="color:var(--color-error)" class="small">提交失败</span></span>'}[s]
    inner = {"loading": f'{m_spin(32)}<span class="muted">加载中…</span>', "done": '<span>共 4 台实例</span>', "failed": f'<span style="color:var(--color-error);display:flex">{I("err")}</span><span>加载失败，<span class="lk">重试</span></span>'}[s]
    return f'<div style="width:280px;height:120px;border-radius:var(--radius-size-medium);background:var(--color-fill);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px">{inner}</div>'
def collapse(v):
    s, k = v["state"], v["variant"]; open_ = s == "expanded"
    head = lambda t, o: f'<div style="height:32px;padding:0 16px;display:flex;align-items:center;gap:8px;{"background:var(--color-fill)" if k=="fill" else ""}">{I("down" if o else "right","s14")}<span class="bold">{t}</span></div>'
    body = '<div style="padding:8px 16px 12px 38px" class="muted">实例 ID、名称、所属区域等信息。</div>' if open_ else ""
    gap = '<div class="sep subtle"></div>' if k == "line" else '<div style="height:4px"></div>'
    return f'<div style="width:360px">{head("基本信息", open_)}{body}{gap}{head("网络配置", False)}</div>'
def tree(v):
    s, k = v["state"], v["variant"]; c = {"hover": "hover", "selected": "sel"}.get(s, "")
    guide = "border-left:var(--border-width-normal) solid var(--color-border-separator);margin-left:15px;" if k == "guide" else "margin-left:16px;"
    return f'<div class="col" style="gap:0;width:240px"><div class="item" style="padding:0 8px">{I("down","s14")}华北</div><div class="item {c}" style="padding:0 8px 0 22px;{guide}">{I("right","s14")}北京</div><div class="item" style="padding:0 8px 0 22px;{guide}">{I("right","s14")}天津</div><div class="item" style="padding:0 8px">{I("right","s14")}华东</div></div>'
def table(v):
    s, k = v["state"], v["variant"]
    cell = "padding:5px 12px;white-space:nowrap"; g = "display:grid;grid-template-columns:40px 1.2fr 1fr 1fr"
    h = f'<div style="{g};background:var(--color-table-header)"><span style="{cell}"><span class="check"></span></span>' + "".join(f'<span class="bold" style="{cell}">{c}</span>' for c in ["名称", "状态", "规格"]) + "</div>"
    rows = ""
    for i, (n, st, sp) in enumerate([("web-01", "运行中", "4 核 8 GB"), ("db-02", "已停止", "8 核 16 GB"), ("cache-03", "运行中", "2 核 4 GB")]):
        bg = "var(--color-hover)" if i == 1 and s == "hover" else "var(--color-select)" if i == 1 and s == "selected" else "var(--color-table-zebra)" if k == "zebra" and i % 2 else "transparent"
        on = i == 1 and s == "selected"
        rows += f'<div style="{g};background:{bg};border-bottom:var(--border-width-normal) solid var(--color-border-separator-subtle)"><span style="{cell}"><span class="check {"on" if on else ""}">{I("check","s14") if on else ""}</span></span><span style="{cell}">{n}</span><span style="{cell}" class="row g4"><span class="dot" style="background:var({"--color-success" if st=="运行中" else "--color-none"})"></span>{st}</span><span style="{cell}">{sp}</span></div>'
    return f'<div style="width:480px">{h}{rows}</div>'
def ctxmenu(v):
    s, k = v["state"], v["variant"]
    return panel(["复制", "刷新", "设置", "删除"], sel=1 if s == "selected" else None, hov=1 if s == "hover" else None, keys=k == "keys")
def avatar(v):
    k = v["variant"]
    if k == "icon": return f'<span class="row g16">' + "".join(f'<span style="width:{n}px;height:{n}px;border-radius:var(--radius-size-full);background:var(--color-fill);color:var(--color-icon-secondary);display:flex;align-items:center;justify-content:center">{I("user","" if n<40 else "s24")}</span>' for n in (24, 32, 40)) + "</span>"
    return '<span class="row g16">' + "".join(m_av(n) for n in (24, 32, 40)) + "</span>"
def badge(v):
    k = v["variant"]; target = f'<span style="position:relative;display:inline-flex;width:32px;height:32px;border-radius:var(--radius-size-normal);background:var(--color-fill);align-items:center;justify-content:center;color:var(--color-icon-secondary)">{I("bell")}'
    mark = '<span style="position:absolute;top:-6px;right:-10px;min-width:16px;height:16px;padding:0 4px;border-radius:var(--radius-size-full);background:var(--color-error);color:var(--color-text-inverse);font-size:var(--font-size-small);line-height:16px;text-align:center">12</span>' if k == "number" else '<span style="position:absolute;top:-3px;right:-3px;width:8px;height:8px;border-radius:var(--radius-size-full);background:var(--color-error)"></span>'
    return target + mark + "</span>"
def form(v):
    s, k = v["state"], v["variant"]
    def field(lab, val, err=False):
        if s == "readonly": ctl = f'<span>{val or "—"}</span>'
        else: ctl = f'<span class="input {"disabled" if s=="disabled" else "error" if err else ""}" style="width:240px">{f"<span class=v>{val}</span>" if val else "<span class=ph>请输入</span>"}</span>'
        e = '<span class="help err">名称不能为空</span>' if err else ""
        lab_ = f'<span style="{"width:80px;flex:none;text-align:right;padding-top:5px" if k=="lr" else ""}">{lab}</span>'
        return f'<div class="{"row g16" if k=="lr" else "col"}" style="{"align-items:flex-start;flex-wrap:nowrap" if k=="lr" else "gap:8px"}">{lab_}<div class="col" style="gap:4px">{ctl}{e}</div></div>'
    return f'<div class="col" style="gap:16px">{field("<span style=color:var(--color-error)>*</span> 名称", "" if s=="error" else "web-01", s=="error")}{field("规格", "4 核 8 GB")}</div>'
def upload(v):
    s, k = v["state"], v["variant"]
    if s == "pending": item = ""
    else:
        tail = {"uploading": '<span class="small muted">60%</span>', "success": f'<span style="color:var(--color-success);display:flex">{I("ok")}</span>', "failed": f'<span style="color:var(--color-error);display:flex">{I("err")}</span>'}[s]
        bar = '<div style="height:2px;margin-top:4px;background:var(--color-fill);border-radius:var(--radius-size-full)"><div style="width:60%;height:100%;background:var(--color-info);border-radius:var(--radius-size-full)"></div></div>' if s == "uploading" else ""
        item = f'<div style="width:280px"><div class="row g8" style="{"color:var(--color-error)" if s=="failed" else ""}">{I("file")}<span style="flex:1">package.zip</span>{tail}</div>{bar}</div>'
    if k == "drag": trig = f'<div style="width:320px;border:var(--border-width-normal) dashed var(--color-border);border-radius:var(--radius-size-normal);background:var(--color-fill);padding:24px;display:flex;flex-direction:column;align-items:center;gap:8px"><span style="color:var(--color-icon-secondary)">{I("upload","s24")}</span><span>将文件拖到此处，或 <span class="lk">点击上传</span></span></div>'
    else: trig = f'<button class="btn secondary">{I("upload")}上传文件</button>'
    return f'<div class="col" style="gap:8px;align-items:flex-start">{trig}<span class="help">支持 .zip，单个不超过 50 MB</span>{item}</div>'
def calendar(v):
    s = v["state"]; c = {"hover": "hover", "today": "today", "selected": "sel", "disabled": "dis"}.get(s, "")
    head = "".join(f'<span class="day small muted">{w}</span>' for w in "日一二三四五六")
    days = "".join(f'<span class="day {c if d==13 else ""}">{d}</span>' for d in range(8, 22))
    return f'<div class="panel" style="padding:12px;width:auto"><div class="row" style="justify-content:space-between;margin-bottom:8px">{I("left","s14")}<b>2026 年 11 月</b>{I("right","s14")}</div><div style="display:grid;grid-template-columns:repeat(7,32px);gap:2px">{head}{days}</div></div>'
def cascader(v):
    s = v["state"]; c = {"hover": "hover", "open": "focus", "disabled": "disabled"}.get(s, "")
    val = '<span class="v">华北 / 北京 / 可用区 1</span>' if s == "selected" else '<span class="ph">请选择可用区</span>'
    trig = f'<span class="input {c}" style="width:280px">{val}<span class="ic">{I("up" if s=="open" else "down","s14")}</span></span>'
    if s == "open":
        col = lambda xs, sel: f'<div class="panel" style="min-width:120px;box-shadow:none;border-right:var(--border-width-normal) solid var(--color-border-separator);border-radius:0">' + "".join(f'<div class="item {"sel" if i==sel else ""}">{x}{"<span class=r>" + I("right","s14") + "</span>" if xs is not Z else ""}</div>' for i, x in enumerate(xs)) + "</div>"
        return f'<div class="col" style="gap:4px">{trig}<div class="panel" style="display:flex;padding:0;width:max-content">{col(["华北","华东"],0)}{col(["北京","天津"],0)}{col(Z,None)}</div></div>'
    return trig
Z = ["可用区 1", "可用区 2"]

# ---------- 组件表：中文名 → (类型[(值,文档原词)], 状态, 片段函数, 说明) ----------
# 状态写法：[(值,文档原词)] 为单选；{"toggles":[(键,文档原词)]} 为可叠加的开关
T = {
 "按钮": ([("primary", "主要按钮"), ("secondary", "次要按钮"), ("text", "文本按钮"), ("icon", "图标按钮"), ("error", "告警按钮")], [("default", "默认"), ("hover", "悬停"), ("pressed", "按下"), ("disabled", "禁用"), ("loading", "加载状态")], btn, "文档列的圆角按钮（幽灵、主题）未给出外观参数，没有重建。"),
 "文字链接": ([("standalone", "独立链接"), ("inline", "内嵌链接")], [("default", "默认"), ("hover", "悬停"), ("pressed", "点击"), ("disabled", "禁用"), ("visited", "已访问")], link, None),
 "输入框": ([("basic", "基础"), ("fill", "填充"), ("line", "下划线"), ("area", "多行文本框")], [("default", "默认"), ("hover", "悬停"), ("focus", "激活"), ("typing", "输入中"), ("filled", "已输入"), ("disabled", "禁用"), ("error", "错误")], inp, "组合输入框没有重建。"),
 "单选框": ([("basic", "基础单选"), ("button", "按钮单选")], {"off": "未选", "toggles": [("checked", "选中"), ("hover", "悬停"), ("disabled", "禁用")]}, radio, "标签单选、分段单选没有重建。"),
 "多选框": ([("basic", "基础"), ("boxed", "带边框多选")], [("default", "未选"), ("selected", "选中"), ("half", "半选"), ("hover", "悬停"), ("disabled", "禁用")], check, "父子级、按钮多选、分段多选没有重建。"),
 "开关": ([("basic", "基础"), ("text", "带文字"), ("ab", "A／B 模式开关")], {"off": "关闭", "toggles": [("checked", "开启"), ("disabled", "禁用")]}, switch, None),
 "搜索框": ([("basic", "基础搜索"), ("scoped", "带范围筛选搜索")], [("default", "默认"), ("hover", "悬停"), ("active", "激活"), ("searched", "已搜索"), ("disabled", "禁用")], search, None),
 "数字输入框": ([("buttons", "加减按钮型"), ("stepper", "紧凑步进型")], [("default", "默认"), ("hover", "悬停"), ("click", "点击"), ("disabled", "禁用")], number, None),
 "选择器": ([("single", "单选"), ("multi", "多选")], [("default", "未选"), ("open", "展开"), ("selected", "选中"), ("reopen", "再次展开保留选择"), ("disabled", "禁用")], select, "分组、搜索、下拉按钮形态没有重建。"),
 "下拉菜单": ([("text", "普通文本"), ("icon", "带图标"), ("sep", "带分割线")], [("default", "默认"), ("hover", "悬停"), ("open", "点击展开"), ("disabled", "禁用")], dropdown, "双层、带快捷键、分组下拉菜单没有重建。"),
 "日期选择器": ([("single", "单日期"), ("range", "日期范围")], [("default", "默认"), ("hover", "悬停"), ("open", "面板打开"), ("filled", "已选／已输入"), ("disabled", "禁用")], datepick, "年份、月份、多日期等类型没有重建。"),
 "滑块": ([("continuous", "连续"), ("range", "范围滑块")], [("default", "默认"), ("hover", "悬停"), ("drag", "拖动"), ("disabled", "禁用")], slider, None),
 "评分": ([("big", "大尺寸"), ("small", "小尺寸")], [("none", "未评分"), ("hover", "悬停预览"), ("rated", "已评分"), ("readonly", "只读")], rate, None),
 "标签": ([("light", "浅底标签"), ("solid", "实底标签"), ("dot", "状态圆点标签"), ("add", "添加标签")], [("default", "默认"), ("hover", "悬停"), ("selected", "选中"), ("disabled", "禁用")], tag, None),
 "分页": ([("full", "完整分页"), ("small", "小分页")], [("default", "默认"), ("hover", "悬停"), ("pressed", "按下"), ("selected", "选中"), ("disabled", "禁用")], pagination, None),
 "页签": ([("normal", "普通页签"), ("card", "卡片内／外选项卡页签"), ("seg", "分段按钮")], [("default", "默认"), ("hover", "悬停"), ("pressed", "按下"), ("selected", "选中"), ("disabled", "禁用")], tabs, None),
 "顶部导航": (None, [("default", "默认"), ("hover", "悬停"), ("selected", "选中"), ("disabled", "禁用")], topnav, None),
 "侧边栏导航": ([("expanded", "展开侧栏"), ("collapsed", "收起侧栏")], [("default", "默认"), ("hover", "悬停"), ("expanded", "菜单展开"), ("subsel", "二级菜单选中")], sidenav, None),
 "锚点导航": (None, [("default", "默认"), ("hover", "悬停"), ("pressed", "按下"), ("selected", "选中")], anchor, None),
 "面包屑": (None, [("default", "默认"), ("hover", "悬停"), ("pressed", "按下")], crumbs, None),
 "回到顶部": (None, [("default", "正常"), ("hover", "悬停"), ("pressed", "按下")], backtop, None),
 "卡片": ([("text", "文字"), ("data", "数据")], [("default", "默认"), ("hover", "悬停"), ("selected", "选中")], card, "图文、图表、导航、选择卡片没有单独重建。"),
 "消息": ([("global", "全局消息"), ("embedded", "嵌入式消息")], [("info", "提示"), ("success", "成功"), ("warning", "警告"), ("error", "错误")], message, None),
 "警告": ([("basic", "基础警告"), ("desc", "带辅助说明警告")], [("info", "提示 Information"), ("success", "成功 Success"), ("warning", "警告 Warning"), ("error", "错误 Error")], alert, "居中警告没有重建。"),
 "通知": (None, [("info", "提示"), ("success", "成功"), ("warning", "警告"), ("error", "错误")], notify, None),
 "进度条": ([("line", "线性进度条"), ("ring", "环形进度条")], [("idle", "未加载"), ("loading", "加载中"), ("done", "加载完成"), ("abnormal", "加载异常"), ("failed", "加载失败")], progress, None),
 "步骤条": ([("basic", "基本步骤条"), ("vertical", "竖式步骤条")], [("doing", "进行中"), ("done", "已完成"), ("todo", "未开始"), ("error", "步骤异常")], steps, "状态作用在第二个步骤上。其余类型没有重建。"),
 "时间轴": (None, [("default", "默认"), ("success", "成功"), ("failed", "失败"), ("doing", "进行中"), ("disabled", "禁用")], timeline, "状态作用在最新的节点上。"),
 "记分卡": ([("basic", "基础记分卡"), ("horizontal", "横版记分卡")], [("up", "数据增加"), ("flat", "持平"), ("down", "减少")], scorecard, None),
 "加载": ([("local", "二级局部加载"), ("button", "按钮加载")], [("loading", "加载中"), ("done", "完成"), ("failed", "失败")], loading, "一级页面加载、进度加载没有单独重建（进度加载见进度条）。"),
 "折叠面板": ([("line", "分割线型"), ("fill", "填充型")], [("expanded", "展开"), ("collapsed", "收起")], collapse, None),
 "树形": ([("guide", "带引导线"), ("noguide", "不带引导线")], [("default", "默认"), ("hover", "悬停"), ("selected", "选中")], tree, "状态作用在「北京」节点上。"),
 "表格": ([("basic", "基础表格"), ("zebra", "斑马纹表格")], [("default", "默认"), ("hover", "行悬停"), ("selected", "行选中")], table, "状态作用在第二行。"),
 "右键快捷菜单": ([("plain", "普通菜单"), ("keys", "带快捷键菜单")], [("default", "默认"), ("hover", "悬停"), ("selected", "选中")], ctxmenu, None),
 "头像": ([("text", "字符头像"), ("icon", "图标头像")], None, avatar, "图片头像需要图片素材，没有重建。"),
 "徽标": ([("number", "数字徽标"), ("dot", "圆点徽标")], None, badge, None),
 "表单": ([("tb", "上下布局"), ("lr", "左右布局")], [("editable", "可编辑"), ("readonly", "只读"), ("disabled", "禁用"), ("error", "校验错误")], form, None),
 "上传": ([("button", "按钮上传"), ("drag", "拖放上传")], [("pending", "待上传"), ("uploading", "上传中"), ("success", "成功"), ("failed", "失败")], upload, None),
 "日历": (None, [("default", "默认"), ("hover", "悬停"), ("today", "当天"), ("selected", "选中"), ("disabled", "禁用")], calendar, "状态作用在 13 日。"),
 "级联选择器": (None, [("default", "默认"), ("hover", "悬停"), ("open", "展开"), ("selected", "选中"), ("disabled", "禁用")], cascader, None),
}
EXCL = {"单选框": [({"hover": True, "disabled": True}, "禁用的选项不响应悬停", "禁用")],
        "开关": [],
        "侧边栏导航": [({"variant": "collapsed", "state": ["expanded", "subsel"]}, "收起的侧栏不展开二级菜单", "侧栏展开／收起")]}

# 只在部分状态下才看得出差别的类型：用 only 限定（理由写进报告）
ONLY = {"下拉菜单": ([{"variant": "text"}, {"state": "open"}], "带图标、带分割线只体现在展开后的菜单里，收起时和普通文本一样", "类型", "普通文本"),
        "选择器": ([{"variant": "single"}, {"state": ["open", "selected", "reopen", "disabled"]}], "多选和单选在未选时外观一样，只在展开和选中后有区别", "类型", "单选")}
os.makedirs(f"{W}/_trace/preview.src", exist_ok=True); n = 0
for zh, (comp, srcf) in sorted(dirs.items()):
    name = comp.split("/")[-1]; P = {"component": comp, "default": {}}
    if zh not in T:
        if zh in GAL:
            P["html"] = expand(GAL[zh]); P["note"] = "源文档没有可逐个切换的类型和交互状态（或是浮层、滚动类，静态预览无法逐个展示），按重建的整体样例显示。"
            P["_gal"] = True
        else: continue
    else:
        V, S, fn, note = T[zh]; axes = []
        if V:
            P["variants"] = [{"key": "variant", "label": "类型", "f": srcf, "q": q_of(srcf, "类型", V[0][1][:2]), "options": [{"value": a, "label": b} for a, b in V]}]
            P["default"]["variant"] = V[0][0]; axes.append(("variant", [a for a, _ in V]))
        if isinstance(S, dict):
            P["states"] = {"mode": "toggles", "offLabel": S.get("off"), "items": [{"key": k, "label": l, "f": srcf, "q": q_of(srcf, "交互状态", l)} for k, l in S["toggles"]]}
            for k, _ in S["toggles"]: P["default"][k] = False; axes.append((k, [False, True]))
        elif S:
            P["states"] = {"mode": "single", "key": "state", "label": "状态", "f": srcf, "q": q_of(srcf, "交互状态", S[0][1][:2]), "options": [{"value": a, "label": b} for a, b in S]}
            P["default"]["state"] = S[0][0]; axes.append(("state", [a for a, _ in S]))
        P["renders"] = []
        for combo in itertools.product(*[vs for _, vs in axes]):
            v = dict(zip([k for k, _ in axes], combo)); P["renders"].append({"when": v, "html": fn(v)})
        P["html"] = P["renders"][0]["html"]
        if note: P["note"] = note
        for when, why, word in EXCL.get(zh, []):
            P.setdefault("exclude", []).append({"when": when, "why": why, "from": {"f": srcf, "q": q_of(srcf, "交互状态" if word != "侧栏展开／收起" else "交互状态", word)}})
    if zh in ONLY:
        w, why, h, word = ONLY[zh]; P["only"] = {"when": w, "why": why, "from": {"f": srcf, "q": q_of(srcf, h, word)}}
    P.pop("_gal", None)
    json.dump(P, open(f"{W}/_trace/preview.src/{name}.json", "w"), ensure_ascii=False, indent=1); n += 1
print(n, "份；只按整体样例显示：", [z for z in dirs if z not in T])
