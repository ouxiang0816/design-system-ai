"""阶段6：通用校验。不管源规范怎么写、提取脚本怎么写，只看产出（data/）、出处（_trace/sources.*.json）和源文件，结果写入 _trace/check.json。
  1 出处真实   每条出处的原文确实在源文件那一行
  2 Token 覆盖 按 plan.tokenInventory 独立扫描源文件得到「源规范里有哪些 Token」，和 token.json 对照：遗漏必须为 0
  3 分组有据   每个带 heading 的分组，出处行里确实有这个标题
  4 引用可解析 ref、spec.json 用到的 Token、预览里的 var(--x) 都有定义
  5 值一致     Token 的值（或换算前的 raw、或引用的 Token）出现在出处行；值经过 var() 引用解析或拆在表格多列里时，按引用链或逐个数字核对
  6 结构完整   plan.componentInventory 列出的组件 / 页面都有 spec.json；预览文件都在
  7 说明可读   spec.json 的说明和预览里不能夹带开发核对信息（Pixso 节点号、NOT_DEFINED、DEC 编号等）
  8 只取组件本身 源包展示页 / 文档站外壳的样式和外框不进预览（plan.demoCss）；html/body 的页面外观规则要么排除，要么在 plan.pageStyleKeep 说明
用法：python3 -I s6_check.py <工作目录>"""
import sys, json, re, pathlib, glob
W = pathlib.Path(sys.argv[1]); ENG = W / "data"; TR = W / "_trace"
inv = json.load(open(TR / "inventory.json")); ROOT = W / inv["root"]; plan = json.load(open(TR / "plan.json"))
S = {}
for p in sorted(TR.glob("sources.*.json")): S.update(json.load(open(p)))
json.dump(S, open(TR / "sources.json", "w"), ensure_ascii=False, indent=0)
T = json.load(open(ENG / "token.json")); R = {}
CATS = ("color", "typography", "spacing", "radius", "shadow", "other")
_L = {}
def L(f):
    if f not in _L:
        p = ROOT / f
        if not p.exists(): p = W / "_src" / f
        _L[f] = p.read_text(errors="ignore").splitlines() if p.exists() else None
    return _L[f]
def line(sid):
    s = S.get(sid); ls = L(s["file"]) if s else None
    return ls[s["line"] - 1] if ls and 0 < s["line"] <= len(ls) else ""
bare = lambda n: n[2:] if n and n.startswith("--") else n

# 1 出处真实
bad = [k for k, v in S.items() if not L(v["file"]) or v["line"] > len(L(v["file"])) or v["quote"] not in L(v["file"])[v["line"] - 1]]
R["出处真实"] = {"total": len(S), "fail": len(bad), "examples": bad[:10]}

# 2 Token 覆盖
TOK = {}   # 名称（去掉 --）→ (类别, 分组, token 条目)
for c in CATS:
    for g in T[c]["groups"]:
        for t in g["tokens"]:
            for n in (t.get("names") or [t.get("token")]):
                if n: TOK.setdefault(bare(n), []).append((c, g.get("variantOf") or g["label"], t))
            for n in (t.get("refs") or {}).values():
                if n and re.fullmatch(r"-{0,2}[\w-]+", str(n)) and bare(n) not in TOK: TOK[bare(n)] = [(c, g["label"], t)]
FAM = {bare(f["token"]) for f in T["typography"]["families"] if f.get("token")} | {f["name"] for f in T["typography"]["families"]}
def scan(spec):
    out = {}
    files = sorted({str(pathlib.Path(p).relative_to(ROOT)) for p in glob.glob(str(ROOT / spec["files"]), recursive=True)})
    for f in files:
        ls = L(f); on = not spec.get("from")
        for i, l in enumerate(ls, 1):
            if spec.get("from") and l.startswith(spec["from"]): on = True
            elif spec.get("to") and on and l.startswith(spec["to"]): on = False
            if on:
                for m in re.finditer(spec["pattern"], l): out.setdefault(bare(m.group(1)), f"{f}:{i}")
    return out
SRC = {}
EMPTY = []   # 清单规则一个名称都没扫到（文件路径或正则写错），校验不能算通过
if not plan.get("tokenInventory"): EMPTY.append("plan 没有声明 tokenInventory")
for spec in plan.get("tokenInventory", []):
    got = scan(spec); SRC.update(got)
    if not got: EMPTY.append(f'tokenInventory {spec["files"]} · {spec["pattern"]}')
EXC = {bare(n): x["why"] for x in plan.get("tokenInventoryExclude", []) for n in x["names"]}
for n in EXC: SRC.pop(n, None)
json.dump({"how": plan.get("tokenInventory", []), "names": SRC, "excluded": EXC}, open(TR / "token.inventory.json", "w"), ensure_ascii=False, indent=1)
miss = sorted(n for n in SRC if n not in TOK and n not in FAM)
extra = sorted(n for n in TOK if n not in SRC)
dup = {n: sorted({f"{c}:{g}" for c, g, _ in v}) for n, v in TOK.items() if len({(c, g) for c, g, _ in v}) > 1}
R["Token覆盖"] = {"清单来源": [f'{x["files"]} · {x["pattern"]}' for x in plan.get("tokenInventory", [])], "源Token名": len(SRC), "已收录": len(SRC) - len(miss),
                 "遗漏": miss, "源中不存在": extra, "重复收录": dup, "清单排除": EXC}

# 3 分组有据
nb = lambda s: re.sub(r"[\s`*#|]", "", s or "").lower()
nohead = [f'{c}:{g["label"]}' for c in CATS for g in T[c]["groups"] if g.get("heading") and g.get("src") and nb(g["heading"]) not in nb(line(g["src"][0]))]
R["分组有据"] = {"不在源文档中的分组": nohead, "无源分组": [f'{c}:{g["label"]}' for c in CATS for g in T[c]["groups"] if not g.get("heading")]}

# 4 引用可解析
DEFN = set(TOK) | FAM
badref = [f'{t["name"]}→{t["ref"]}' for c in CATS for g in T[c]["groups"] for t in g["tokens"] if t.get("ref") and bare(t["ref"]) not in DEFN]
css = set(re.findall(r"^\s*--([\w-]+)\s*:", (ENG / "token.css").read_text(), re.M))
PVC = (ENG / "preview.css").read_text() if (ENG / "preview.css").exists() else ""; local = set(re.findall(r"--([\w-]+)\s*:", PVC))
specs = [(p, json.load(open(p))) for p in sorted(ENG.rglob("spec.json"))]
def used(s):
    u = s.get("tokens") or {}
    if isinstance(u, dict): u = u.get("used", []) + [x for v in u.values() if isinstance(v, list) for x in v if isinstance(x, str)]
    return {bare(x) for x in u if isinstance(x, str)}
specbad = {s["title"]: sorted(x for x in used(s) if x not in DEFN and x not in css) for _, s in specs}
specbad = {k: v for k, v in specbad.items() if v}
# 只查组件 / Pattern 预览页里不带兜底值的 var(--x)；preview.css 若取自源包（如 Storybook 样式），里面运行时才定义的变量不算
pv = set()
for p in ENG.rglob("*.html"):
    # 打包时内联进来的 token.css / preview.css（<style data-from>）不算预览页自己的引用，和原来外链时一致
    if "/components/" in str(p) or "/patterns/" in str(p): pv |= set(re.findall(r"var\(--([\w-]*\w)\s*\)", re.sub(r"<style data-from=[\s\S]*?</style>", "", p.read_text(errors="ignore"))))
PVX = {bare(n): x["why"] for x in plan.get("undefinedVarsInSource", []) for n in x["names"]}   # 源包自己引用了却没定义的变量：记为源规范问题
pvbad = sorted(pv - css - local - DEFN - set(PVX))
R["引用可解析"] = {"token.ref 断链": badref, "spec.json 中找不到的 Token": specbad, "spec 断链条目数": sum(map(len, specbad.values())),
                   "预览引用了未定义的 Token": pvbad, "源包自己未定义的变量": PVX}

# 5 值一致
N = lambda x: re.sub(r"[\s`\"']", "", str(x)).lower()
VAL = {n: v[0][2].get("value") for n, v in TOK.items()}
def resolves(l, value, depth=0):
    for x in re.findall(r"var\(--([\w-]+)", l):
        if N(VAL.get(x)) == N(value): return True
        t = TOK.get(x)
        if t and depth < 6 and t[0][2].get("src") and resolves(line(t[0][2]["src"][0]), value, depth + 1): return True
    return False
def nums_in(value, l):
    ns = [x for x in re.findall(r"-?\d*\.?\d+", str(value)) if x not in ("0", "-0")]
    cells = set(re.findall(r"-?\d*\.?\d+", l))
    pct = lambda x: f"{float(x) * 100:g}" if 0 < abs(float(x)) < 1 else None
    return bool(ns) and all(x in cells or (pct(x) and pct(x) in cells) or f"{float(x):g}" in cells for x in ns)
diff, unchecked = [], []
for c in CATS:
    for g in T[c]["groups"]:
        for t in g["tokens"]:
            if not t.get("src") or t.get("kind") == "usage" or t.get("series"): continue
            l = line(t["src"][0]); nl = N(l)
            vals = [t[k] for k in ("value", "fontSize") if t.get(k)]
            if not vals: unchecked.append(f'{c}:{t["name"]}'); continue
            ok = any(N(x) in nl for x in [t.get("raw"), t.get("ref")] + vals if x) or resolves(l, vals[0]) or all(nums_in(v, l) for v in vals)
            if not ok: diff.append(f'{c}:{t["name"]}={t.get("raw") or vals[0]}')
for f in T["typography"]["families"]:
    if f.get("src") and not any(N(x) in N(line(f["src"][0])) for x in (f.get("raw"), f.get("stack"), f.get("ref")) if x) and not resolves(line(f["src"][0]), f.get("stack")): diff.append(f'family:{f["name"]}')
R["值一致"] = {"不一致": diff, "没有取值、未核对": unchecked}

# 6 结构完整
CI = plan.get("componentInventory") or {}
key = lambda n: re.sub(r"[^0-9a-z\u4e00-\u9fff]", "", str(n).lower())
want = {key(n) for n in CI.get("names", [])}
if specs and not CI: EMPTY.append("有组件 / Pattern，但 plan 没有声明 componentInventory")
for x in CI.get("scan", []):
    got = scan(x); want |= {key(n) for n in got}
    if not got: EMPTY.append(f'componentInventory {x["files"]} · {x["pattern"]}')
have = {key(s["name"]) for _, s in specs} | {key(s.get("title") or "") for _, s in specs}
R["结构完整"] = {"design.md": (ENG / "design.md").exists(), "token.json": True, "清单来源": CI.get("how") or [f'{x["files"]} · {x["pattern"]}' for x in CI.get("scan", [])], "组件索引条目": len(want), "spec.json 数": len(specs),
                 "索引里有、未转化": sorted(want - have), "清单规则无结果": EMPTY,
                 "预览文件缺失": [s["title"] for p, s in specs if (s.get("preview") or {}).get("file") and not (p.parent / s["preview"]["file"]).exists()],
                 "无预览（已注明）": [s["title"] for _, s in specs if not (s.get("preview") or {}).get("file")],
                 "源文档缺少的小节": {s["title"]: s["notInSource"] for _, s in specs if s.get("notInSource")}}

# 7 说明可读
DEV = re.compile(r"NOT_DEFINED|INFERRED_CANDIDATE|SOURCE_CONFIRMED|OWNER_CONFIRMED|\bDEC-\d+|\bDEV-[A-Z]+-\d+|\bFB-P\d|\b\d{1,4}:\d{3,6}\b|[A-Za-z]+=[\w|]+ /")
def texts(o, k=""):
    if isinstance(o, str): yield k, o
    elif isinstance(o, dict):
        for kk, v in o.items():
            if kk not in ("src", "source", "file", "tokens", "preview", "matrix", "implementation", "name", "group"): yield from texts(v, k or kk)
    elif isinstance(o, list):
        for v in o: yield from texts(v, k)
devtxt = {s["title"]: sorted({k for k, t in texts(s) if DEV.search(t)}) for _, s in specs}
devpv = {}
for p, s in specs:
    f = (s.get("preview") or {}).get("file")
    if f and (p.parent / f).exists():
        h = re.sub(r"<script.*?</script>|<style.*?</style>|<[^>]+>", " ", (p.parent / f).read_text(), flags=re.S)
        m = sorted(set(DEV.findall(h)))
        if m: devpv[s["title"]] = m[:5]
R["说明可读"] = {"说明夹带开发信息": {k: v for k, v in devtxt.items() if v}, "预览夹带开发信息": devpv}

# 8 只取组件本身：源包的展示页 / 文档站外壳不是规范内容（见 references/失败案例.md「组件预览发灰」）
#   a preview.css 里不能有 plan.demoCss 列出的文件（按 preview.css 里的「/* 源文件 */」分段认）
#   b preview.css 里给 html / body 设页面外观（背景、尺寸、边距、滚动）的规则：属于展示页的进 demoCss；确属规范的写进 plan.pageStyleKeep 说明原因
#   c 组件 / Pattern 预览里不能出现只在 demoCss 文件里定义的类（出图调用了源展示页的拼板函数，带进了外框和标签）
import fnmatch
DEMO = [g for x in plan.get("demoCss", []) for g in x["files"]]
isdemo = lambda f: any(fnmatch.fnmatch(f, g) for g in DEMO)
KEEP = [g for x in plan.get("pageStyleKeep", []) for g in x["files"]]
nocmt = lambda t: re.sub(r"/\*[\s\S]*?\*/", "", t)
secs = re.split(r"(?m)^/\* (\S+\.css) \*/$", PVC)
secs = [("", secs[0])] + [(secs[i], secs[i + 1]) for i in range(1, len(secs), 2)]
demo_in = sorted({f for f, _ in secs if f and isdemo(f)})
PAGEP = re.compile(r"^(background(-color|-image)?|(min-|max-)?(height|width)|margin|padding|overflow(-[xy])?)$")
pagerules = []
for f, body in secs:
    if f and (isdemo(f) or any(fnmatch.fnmatch(f, g) for g in KEEP)): continue
    for sel, decl in re.findall(r"([^{}]+)\{([^{}]*)\}", nocmt(body)):
        if any(re.fullmatch(r"(html|body)([:\[][^\s>+~]*)?", s.strip()) for s in sel.split(",")):
            props = [d.split(":")[0].strip() for d in decl.split(";") if ":" in d and PAGEP.match(d.split(":")[0].strip()) and not re.fullmatch(r"\s*0(px)?\s*(!important)?\s*", d.split(":", 1)[1])]   # margin:0 这类清零不算
            if props: pagerules.append(f'{f or "preview.css"}：{sel.strip()} {{{", ".join(props)}}}')
cls_of = lambda t: set(re.findall(r"\.(-?[A-Za-z_][\w-]*)", re.sub(r"\{[^{}]*\}", "{}", nocmt(t))))
demo_cls = set()
if DEMO:   # 和 preview.css 分段一样按 fnmatch 认（* 可以跨目录）
    for p in ROOT.rglob("*.css"):
        if "node_modules" not in p.parts and isdemo(str(p.relative_to(ROOT))): demo_cls |= cls_of(p.read_text(errors="ignore"))
demo_cls -= set().union(*[cls_of(b) for f, b in secs if not (f and isdemo(f))])
demo_use = {}
if demo_cls:
    for p in sorted(ENG.rglob("*.html")):
        if "/components/" not in str(p) and "/patterns/" not in str(p): continue
        h = re.sub(r"<style[\s\S]*?</style>", "", p.read_text(errors="ignore")).replace('\\"', '"')
        hit = sorted({c for m in re.findall(r'class="([^"]*)"', h) for c in m.split() if c in demo_cls})
        if hit: demo_use[p.parent.name] = hit[:6]
R["只取组件本身"] = {"preview.css 里的展示页文件": demo_in, "页面级样式": pagerules, "预览里的展示页类": demo_use,
                    "已排除的展示页样式": plan.get("demoCss", []), "保留的页面级样式": plan.get("pageStyleKeep", [])}

old = json.load(open(TR / "check.json")) if (TR / "check.json").exists() else {}
for k in ("预览渲染", "预览格"):
    if k in old: R[k] = old[k]
json.dump(R, open(TR / "check.json", "w"), ensure_ascii=False, indent=1)
must = {"出处找不到原文": R["出处真实"]["fail"], "Token 遗漏": len(miss), "分组无据": len(nohead), "引用断链": len(badref) + R["引用可解析"]["spec 断链条目数"] + len(pvbad),
        "值不一致": len(diff), "未转化": len(R["结构完整"]["索引里有、未转化"]), "预览文件缺失": len(R["结构完整"]["预览文件缺失"]), "清单规则无结果": len(EMPTY),
        "夹带开发信息": len(R["说明可读"]["说明夹带开发信息"]) + len(devpv),
        "混入展示页外壳": len(demo_in) + len(pagerules) + len(demo_use)}
print(json.dumps(must, ensure_ascii=False), "→", "全部通过" if not any(must.values()) else "有不通过的项")
print("需要人看：源中不存在", extra[:20], "重复", dup, "未核对取值", unchecked[:10])
if any(must.values()): print("遗漏", miss[:10], "不一致", diff[:10], "分组", nohead, "引用", badref[:5], specbad, pvbad[:10], "未转化", R["结构完整"]["索引里有、未转化"], "清单规则无结果", EMPTY, R["说明可读"], "展示页外壳", demo_in, pagerules[:5], demo_use)
