"""阶段3（Markdown 版）：组件文档 → data/components/<分组>/<英文名>/{中文-English.html, spec.json}
spec.json 由脚本逐节读取组件 md（用途/结构/类型/规则/交互状态/视觉参数/不要），每条带出处；
英文名取自组件索引；预览来自 _trace/previews.src.html（模型按文档重建，只用源 Token）。
组件索引两种写法都认：[中文 English](<分组/文件.md>)（GTS）、[English 中文](./文件.md)（ICT）。
plan.componentGroups 为空 = 源规范没有给组件分类：group 为 null，按索引顺序读，目录直接是 <英文名>/。
plan.missingFields（可选）：按 spec 字段统计「源文档缺少的小节」（各组件小标题不统一时用）；不写则按 componentSections 的小标题统计。
plan.previewNote（可选）：写进 spec.preview.note 的说明（如「示意预览」）。
用法：python3 -I s3_components_md.py <工作目录>"""
import sys, json, re, pathlib, shutil
work = pathlib.Path(sys.argv[1]); TR = work / "_trace"
plan = json.load(open(TR / "plan.json")); inv = json.load(open(TR / "inventory.json")); ROOT = work / inv["root"]
OUT = work / "data"; DEF = set(json.load(open(TR / "defined.tokens.json")))
SRCS = {}
def cite(f, line):
    sid = f"c{len(SRCS) + 1}"
    SRCS[sid] = {"file": f, "line": line, "quote": (ROOT / f).read_text().splitlines()[line - 1].strip()}
    return [sid]
# 英文名：组件索引 [中文 English](<分组/文件.md>) 或 [English 中文](./文件.md)
EN = {}
for i, l in enumerate((ROOT / plan["componentIndex"]).read_text().splitlines(), 1):
    for zh, en, p in re.findall(r"\[(\S+)\s+([A-Za-z]+)\]\(<([^>]+\.md)>\)", l):
        EN[p] = (zh, en, i)
    for en, zh, p in re.findall(r"\[([A-Za-z][A-Za-z ]*?)\s+([^\x00-\x7f]\S*)\]\(\./([\w-]+\.md)\)", l):
        EN[p] = (zh, en, i)
FLAT = not plan["componentGroups"]
# 预览片段与宏
IC = {"search": "M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM20 20l-4.5-4.5", "more": "M5 12h.5M12 12h.5M19 12h.5", "right": "M9 6l6 6-6 6", "left": "M15 6l-6 6 6 6",
      "up": "M6 15l6-6 6 6", "down": "M6 9l6 6 6-6", "close": "M6 6l12 12M18 6L6 18", "check": "M5 12l5 5 9-10", "plus": "M12 5v14M5 12h14", "minus": "M5 12h14",
      "cal": "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", "clock": "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2", "upload": "M12 16V4M7 9l5-5 5 5M4 20h16",
      "file": "M6 3h8l4 4v14H6zM14 3v4h4", "ok": "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8 12l3 3 5-6", "err": "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9 9l6 6M15 9l-6 6",
      "warn": "M12 4l9 16H3zM12 10v4M12 17v.5", "info": "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.5",
      "starf": "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z", "bell": "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4",
      "home": "M4 11l8-7 8 7v9H4z", "folder": "M3 6h7l2 2h9v11H3z", "gear": "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3",
      "user": "M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM4 20c1.5-4 4.5-6 8-6s6.5 2 8 6", "copy": "M8 8h12v12H8zM4 4h12v4", "refresh": "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"}
def icon(n, c=""):
    fill = ' style="fill:currentColor;stroke:none"' if n == "starf" else ""
    return f'<svg class="i {c}" viewBox="0 0 24 24"{fill}><path d="{IC[n]}"/></svg>'
STI = {"error": "err", "alert": "warn", "warning": "warn", "success": "ok", "info": "info", "none": "info"}
def m_cal():
    days = "".join(f'<span style="height:28px;display:flex;align-items:center;justify-content:center;border-radius:var(--radius-size-normal);{s}">{d}</span>'
                   for d, s in [(x, "background:var(--color-brand);color:var(--color-text-inverse)" if x == 13 else ("color:var(--color-text-placeholder)" if x > 30 else "")) for x in range(1, 36)] for d in [d if d <= 30 else d - 30])
    head = "".join(f'<span class="small muted" style="text-align:center">{w}</span>' for w in "日一二三四五六")
    return f'<div class="panel" style="padding:12px;width:260px"><div class="row" style="justify-content:space-between;margin-bottom:8px">{icon("left","s14")}<b>2026 年 11 月</b>{icon("right","s14")}</div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px">{head}{days}</div></div>'
def m_calgrid():
    out = "".join(f'<span class="small muted" style="padding:4px 8px;border-bottom:var(--border-width-normal) solid var(--color-border-separator)">{w}</span>' for w in "日一二三四五六")
    for d in range(1, 22):
        today = d == 13
        ev = '<span class="small" style="display:block;margin-top:2px;padding:0 4px;border-radius:var(--radius-size-small);background:var(--color-select);color:var(--color-text-on);white-space:nowrap;overflow:hidden">版本评审</span>' if d in (5, 13) else ""
        num = f'<span style="display:inline-flex;width:22px;height:22px;align-items:center;justify-content:center;border-radius:var(--radius-size-full);background:var(--color-brand);color:var(--color-text-inverse)">{d}</span>' if today else str(d)
        out += f'<div style="min-height:50px;padding:4px 8px;border-bottom:var(--border-width-normal) solid var(--color-border-separator-subtle);min-width:0">{num}{ev}</div>'
    return out
def m_tlist(title, marks):
    rows = "".join(f'<div class="item" style="padding:0 12px"><span class="check {"on" if m == "on" else ""}">{icon("check","s14") if m == "on" else ""}</span>选项 {k + 1}</div>' for k, m in enumerate(marks.split(",")))
    return f'<div style="width:200px;border:var(--border-width-normal) solid var(--color-border-separator);border-radius:var(--radius-size-medium);box-shadow:var(--shadow-6);background:var(--color-bg-4)"><div class="row" style="justify-content:space-between;padding:8px 12px;border-bottom:var(--border-width-normal) solid var(--color-border-separator-subtle)"><span>{title.split(" ")[0]}</span><span class="small muted">{title.split(" ")[1]}</span></div><div style="padding:4px 0;min-height:136px">{rows}</div></div>'
def m_li(t, s):
    return f'<div class="row" style="padding:10px 0;flex-wrap:nowrap"><span style="width:36px;height:36px;border-radius:var(--radius-size-normal);background:var(--color-fill);color:var(--color-icon-secondary);display:flex;align-items:center;justify-content:center">{icon("folder")}</span><span style="flex:1;min-width:0"><div>{t}</div><div class="small muted">{s}</div></span><button class="btn secondary sm">详情</button></div>'
def m_av(n): return f'<span style="width:{n}px;height:{n}px;border-radius:var(--radius-size-full);background:var(--brand-30);color:var(--color-text-inverse);display:flex;align-items:center;justify-content:center;font-size:{max(12, int(n) // 3)}px">张</span>'
def m_tl(date, hh, mm, title, st, label):
    return f'<div class="st-{st}" style="display:flex;gap:12px"><span style="width:12px;height:12px;margin-top:5px;border-radius:var(--radius-size-full);background:var(--st);flex:none"></span><div><div class="row small muted" style="gap:4px">{date}<span>{hh}:{mm}</span><span style="margin-left:12px;color:var(--st)">{label}</span></div><div style="margin-top:4px">{title}</div></div></div>'
def m_tag(st, t): return f'<span class="st-{st}" style="height:24px;padding:0 8px;border-radius:var(--radius-size-normal);background:var(--st-bg);color:var(--color-text-primary);display:inline-flex;align-items:center;gap:4px"><span class="st-ic">{icon(STI[st],"s14")}</span>{t}</span>'
def m_msg(st, t, sh=""):
    shadow = "box-shadow:var(--shadow-3);" if sh else ""
    return f'<div class="st-{st}" style="display:inline-flex;align-items:center;gap:8px;padding:8px 16px;border-radius:var(--radius-size-normal);background:var(--st-bg);{shadow}color:var(--color-text-primary)"><span class="st-ic">{icon(STI[st])}</span>{t}</div>'
def m_ntf(st, t, d): return f'<div class="st-{st}" style="width:300px;max-width:100%;display:flex;gap:8px;padding:16px;border-radius:var(--radius-size-normal);background:var(--st-bg);box-shadow:var(--shadow-3)"><span class="st-ic">{icon(STI[st])}</span><div style="flex:1"><div class="bold">{t}</div><div style="margin-top:8px">{d}</div></div><span style="color:var(--color-icon-secondary);display:flex">{icon("close","s14")}</span></div>'
def m_alt(st, t, d): return f'<div class="st-{st}" style="display:flex;gap:8px;padding:16px;border-radius:var(--radius-size-normal);background:var(--st-bg)"><span class="st-ic">{icon(STI[st])}</span><div style="flex:1"><div class="{"bold" if d else ""}">{t}</div>{f"<div style=margin-top:4px>{d}</div>" if d else ""}</div><span style="color:var(--color-icon-secondary);display:flex">{icon("close","s14")}</span></div>'
def m_spin(n, inv=""):
    c = "var(--color-text-inverse)" if inv else "var(--color-brand)"
    return f'<svg width="{n}" height="{n}" viewBox="0 0 24 24" style="flex:none"><circle cx="12" cy="12" r="9" fill="none" stroke="var(--color-fill)" stroke-width="2.5"/><path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="{c}" stroke-width="2.5" stroke-linecap="round"/></svg>'
def m_bar(st, p): return f'<div class="st-{st}"><div class="row small" style="justify-content:space-between;margin-bottom:8px"><span>任务 {st}</span><span class="muted">{p}%</span></div><div style="height:6px;border-radius:var(--radius-size-full);background:var(--color-fill)"><div style="width:{p}%;height:100%;border-radius:var(--radius-size-full);background:var(--st)"></div></div></div>'
def m_ring(st, p):
    c = 2 * 3.1416 * 20
    return f'<div class="st-{st}" style="position:relative;width:56px;height:56px"><svg width="56" height="56" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="none" stroke="var(--color-fill)" stroke-width="4"/><circle cx="24" cy="24" r="20" fill="none" stroke="var(--st)" stroke-width="4" stroke-linecap="round" stroke-dasharray="{c * int(p) / 100:.1f} {c:.1f}" transform="rotate(-90 24 24)"/></svg><span class="small" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">{p}%</span></div>'
def m_sw(t): return f'<span style="width:20px;height:20px;border-radius:var(--radius-size-small);background:var(--{t})"></span>'
def m_table():
    cols = ["名称", "状态", "规格", "操作"]
    rows = [("web-01", "运行中", "4 核 8 GB", ""), ("db-02", "已停止", "8 核 16 GB", "background:var(--color-table-zebra)"),
            ("cache-03", "运行中", "2 核 4 GB", "background:var(--color-hover)"), ("job-04", "运行中", "4 核 8 GB", "background:var(--color-select)")]
    cell = "padding:5px 12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"
    g = "display:grid;grid-template-columns:40px minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)"
    h = f'<div style="{g};background:var(--color-table-header)"><span style="{cell}"><span class="check half"></span></span>' + "".join(f'<span class="bold" style="{cell}">{c}</span>' for c in cols) + "</div>"
    b = "".join(f'<div style="{g};{bg};border-bottom:var(--border-width-normal) solid var(--color-border-separator-subtle)"><span style="{cell}"><span class="check {"on" if "select" in bg else ""}">{icon("check","s14") if "select" in bg else ""}</span></span><span style="{cell}">{n}</span><span style="{cell}" class="row g4"><span class="dot" style="background:var({"--color-success" if s == "运行中" else "--color-none"})"></span>{s}</span><span style="{cell}">{sp}</span><span style="{cell};color:var(--color-brand)">详情　更多</span></div>' for n, s, sp, bg in rows)
    return h + b
def expand(s):
    def rep(m):
        k, *a = m.group(1).split(":")
        if k == "i": return icon(*a)
        return {"cal": m_cal, "calgrid": m_calgrid, "tlist": m_tlist, "li": m_li, "av": m_av, "tl": m_tl, "tag": m_tag, "msg": m_msg, "ntf": m_ntf,
                "alt": m_alt, "spin": m_spin, "bar": m_bar, "ring": m_ring, "sw": m_sw, "table": m_table}[k](*a)
    return re.sub(r"\{\{([^}]+)\}\}", rep, s)
PV = {}
for part in re.split(r"<!-- @", (TR / "previews.src.html").read_text())[1:]:
    k, body = part.split(" -->", 1); PV[k.strip()] = expand(body.strip())
PVCSS = (TR / "preview.css").read_text()
UP = "../../" if FLAT else "../../../"
def wrap(frag, title):
    return f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title><link rel="stylesheet" href="{UP}token.css"><link rel="stylesheet" href="{UP}preview.css"></head><body><div class="pv-gallery">{frag}</div></body></html>'
OUT.mkdir(exist_ok=True); shutil.copy(TR / "preview.css", OUT / "preview.css")
shutil.rmtree(OUT / "components", ignore_errors=True)
# spec.json
SEC = plan["componentSections"]; specs, used_en = [], {}
safe = lambda s: re.sub(r'[\\/:*?"<>|：\s]+', "", s)
for g in ([None] if FLAT else plan["componentGroups"]):
    for p in ([ROOT / plan["componentDir"] / k for k in EN] if FLAT else sorted((ROOT / plan["componentDir"] / g).glob("*.md"))):
        rel = str(p.relative_to(ROOT)); key = str(p.relative_to(ROOT / plan["componentDir"]))
        zh, en, iline = EN[key]; L = p.read_text().splitlines()
        spec = {"name": en, "title": zh, "group": g, "source": rel, "src": cite(rel, 1) + cite(plan["componentIndex"], iline)}
        cur = None; body = {}
        for i, l in enumerate(L, 1):
            m = re.match(r"^###\s+(.*)", l)
            if m: cur = SEC.get(m.group(1).strip()); body.setdefault(cur, []); continue
            if cur and l.strip():
                text = re.sub(r"^-\s+", "", l.strip())
                it = {"text": text, "src": cite(rel, i)}
                toks = [b for b in re.findall(r"`([^`]+)`", text) if b in DEF]
                if toks: it["tokens"] = toks
                body[cur].append(it)
        spec["summary"] = " ".join(x["text"] for x in body.get("summary", []))
        spec["summarySrc"] = [s for x in body.get("summary", []) for s in x["src"]]
        for k in ("parts", "variants", "states", "visual"): spec[k] = body.get(k, [])
        spec["rules"] = {"use": body.get("use", []), "dont": body.get("dont", [])}
        spec["tokens"] = {"used": sorted({t for x in spec["visual"] for t in x.get("tokens", [])})}
        MF = plan.get("missingFields")
        missing = [zh_ for k, zh_ in MF.items() if k not in body] if MF else [k for k, v in SEC.items() if v not in body]
        if missing: spec["notInSource"] = missing   # 源文档没有这些小节
        folder = safe(en) if en not in used_en else f"{safe(en)}-{zh}"; used_en.setdefault(en, zh)
        dst = (OUT / "components" / folder) if FLAT else (OUT / "components" / g / folder); dst.mkdir(parents=True, exist_ok=True)
        fname = f"{safe(zh)}-{safe(en)}.html"
        if zh in PV:
            (dst / fname).write_text(wrap(PV[zh], f"{zh} {en}"))
            cls = set(re.findall(r'class="([^"]+)"', PV[zh])); cls = {c for x in cls for c in x.split()}
            css_t = [t for sel, body in re.findall(r"([^{}]+)\{([^}]*)\}", PVCSS) if set(re.findall(r"\.([\w-]+)", sel)) & cls for t in re.findall(r"var\(--([a-z0-9-]+)\)", body)]
            pv_tokens = sorted(set(re.findall(r"var\(--([a-z0-9-]+)\)", PV[zh])) | set(css_t))
            spec["preview"] = {"file": fname, "method": "model-rebuild", "note": plan.get("previewNote") or "模型按本组件文档的结构、类型和视觉参数重建；只引用源 Token，文档未给参数的部位用通用 Token。", "tokens": pv_tokens}
        else:
            spec["preview"] = {"file": None, "method": "none"}
        json.dump(spec, open(dst / "spec.json", "w"), ensure_ascii=False, indent=1); specs.append(spec)
json.dump(SRCS, open(TR / "sources.assets.json", "w"), ensure_ascii=False, indent=0)
print(len(specs), "components;", "无预览:", [s["title"] for s in specs if not s["preview"]["file"]], "未用到的预览片段:", sorted(set(PV) - {s["title"] for s in specs}),
      "英文名重复:", {e: z for e, z in used_en.items() if sum(1 for s in specs if s["name"] == e) > 1}, "出处:", len(SRCS))
