"""能源（React 组件库 + Storybook）：按 Storybook 的 argTypes 和 src/components/*/*-variants.ts 写 _trace/preview.src/<英文名>.json。
做法：用每个组件的 Playground story，按组合传 args 出图；悬停、按下、聚焦等 CSS 交互态由 s5_preview 定格。
源包在 *-variants.ts 里列出了设计稿画过的组合（*_DEFINED_VARIANTS 等），据此写 only，其余组合不显示。
参数通过 Storybook 预览通道传入（s5_preview 的 story()），可以带中文和任意 JS 值。
用法：python3 -I energy_recipes.py <工作目录>"""
import json, os, sys, glob, subprocess
W = sys.argv[1]; PK = "energy-design-system/"; CD = PK + "src/components/"
SRC = f"{W}/_src/"
dirs = {}
for p in glob.glob(f"{W}/data/components/*/*/spec.json"):
    s = json.load(open(p)); dirs[s.get("id") or os.path.basename(os.path.dirname(p))] = os.path.relpath(os.path.dirname(p), f"{W}/data/components")
def node_exports(rel):
    js = f"import(process.argv[1]).then(m=>console.log(JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k,v])=>typeof v!=='function')))))"
    return json.loads(subprocess.check_output(["node", "-e", js, os.path.abspath(SRC + rel)]))
def q(rel, word):
    for l in open(SRC + rel).read().splitlines():
        if word in l: return l.strip()[:60]
    raise SystemExit(f"{rel} 里没有「{word}」")
def ax(key, label, opts, rel, word):
    return {"key": key, "label": label, "f": rel, "q": q(rel, word), "options": [{"value": a, "label": b} for a, b in opts]}
def single(opts, rel, word):
    return {"mode": "single", "key": "state", "label": "状态", "f": rel, "q": q(rel, word), "options": [{"value": a, "label": b} for a, b in opts]}
def toggles(items, rel, off=None):
    return {"mode": "toggles", "offLabel": off, "items": [{"key": k, "label": l, "f": rel, "q": q(rel, w)} for k, l, w in items]}
ST = lambda c: f"{CD}{c}/{c}.stories.tsx"; VA = lambda c: f"{CD}{c}/{c}-variants.ts"
SIZES3 = [("large", "large"), ("middle", "middle"), ("small", "small")]
R = {}

# 按钮：类型 × 尺寸；状态 默认 / 悬停 / 按下 / 禁用 / 加载中（加载中同时禁用）
bv = node_exports(VA("button"))["BUTTON_VARIANTS"]
R["Button"] = {"story": "通用-按钮--playground",
 "variants": [ax("variant", "类型", [("primary", "primary"), ("solid", "solid"), ("text", "text")], ST("button"), "variant: { control"), ax("size", "尺寸", SIZES3, ST("button"), "size: { control")],
 "states": single([("default", "默认"), ("hover", "悬停"), ("pressed", "按下"), ("disabled", "禁用"), ("loading", "加载中")], VA("button"), "export type ButtonState"),
 "args": "({variant:v.variant,size:v.size,disabled:v.state==='disabled'||v.state==='loading',loading:v.state==='loading',children:'按钮'})",
 "only": {"when": [dict(t) for t in {tuple({"variant": x["variant"], "size": x["size"], "state": "loading" if x["loading"] else "disabled" if x["disabled"] else x["state"]}.items())
           for x in bv if x["shape"] == "default" and not x["iconOnly"] and not x["danger"] and not x["ghost"]}],
          "why": "设计稿没有画这个组合（加载中一定是禁用，禁用和加载中没有悬停、按下）", "from": {"f": VA("button"), "q": q(VA("button"), "export const BUTTON_VARIANTS:")}}}
# 开关
sv = node_exports(VA("switch"))["SWITCH_DEFINED_VARIANTS"]
R["Switch"] = {"story": "基础-开关--playground",
 "variants": [ax("size", "尺寸", [("default", "default"), ("small", "small")], ST("switch"), "options: ['default', 'small']"), ax("showText", "显示文字", [(False, "不显示"), (True, "显示")], ST("switch"), "showText: {")],
 "states": toggles([("checked", "开启", "checked: { control"), ("hover", "悬停", "disabled: { control"), ("loading", "加载中", "loading: { control"), ("disabled", "禁用", "disabled: { control")], ST("switch"), "关闭"),
 "args": "({size:v.size,showText:v.showText,checked:v.checked,loading:v.loading,disabled:v.disabled})",
 "only": {"when": [{"size": x["size"], "showText": x["showText"], "checked": x["checked"], "hover": x["state"] == "hover", "loading": x["loading"], "disabled": x["disabled"]} for x in sv],
          "why": "设计稿没有画这个组合（加载中一定是禁用；禁用、加载中没有悬停）", "from": {"f": VA("switch"), "q": q(VA("switch"), "export const SWITCH_DEFINED_VARIANTS")}}}
# 复选框
cv = node_exports(VA("checkbox"))["CHECKBOX_DEFINED_VARIANTS"]; on = lambda x: x == "on"
R["Checkbox"] = {"story": "基础-复选框--playground",
 "states": toggles([("checked", "选中", "checked: false"), ("indeterminate", "半选", "indeterminate: {"), ("hover", "悬停", "checked: false"), ("disabled", "禁用", "disabled: false")], ST("checkbox"), "未选"),
 "args": "({checked:v.checked,indeterminate:v.indeterminate,disabled:v.disabled,label:'Checkbox'})",
 "only": {"when": [{"checked": on(x["checked"]), "indeterminate": on(x["indeterminate"]), "hover": x["state"] == "hover", "disabled": on(x["disabled"])} for x in cv if x.get("status", "DEFINED") != "INFERRED_CANDIDATE"],
          "why": "设计稿没有画这个组合（如禁用时没有悬停）", "from": {"f": VA("checkbox"), "q": q(VA("checkbox"), "export const CHECKBOX_DEFINED_VARIANTS")}}}
# 单选框
rv = node_exports(VA("radio"))["RADIO_DEFINED_VARIANTS"]
R["Radio"] = {"story": "基础-单选框--playground",
 "states": toggles([("checked", "选中", "checked: { control"), ("hover", "悬停", "checked: { control"), ("disabled", "禁用", "disabled: { control")], ST("radio"), "未选"),
 "args": "({checked:v.checked,disabled:v.disabled,label:'Radio',showText:true})",
 "only": {"when": [{"checked": x["checked"], "hover": x["state"] == "hover", "disabled": x["disabled"]} for x in rv],
          "why": "设计稿没有画这个组合（禁用时没有悬停）", "from": {"f": VA("radio"), "q": q(VA("radio"), "export const RADIO_DEFINED_VARIANTS")}}}
# 文字链接
R["Link"] = {"story": "基础-文字链接--playground",
 "variants": [ax("variant", "类型", [("standalone", "standalone"), ("inline", "inline")], ST("link"), "options: ['inline', 'standalone']")],
 "states": single([("default", "默认"), ("hover", "悬停"), ("click", "点击"), ("disabled", "禁用")], VA("link"), "export type LinkState"),
 "args": "({variant:v.variant,disabled:v.state==='disabled',showIcon:true,children:'文字链接'})"}
# 输入框
iv = node_exports(VA("input"))["INPUT_VARIANTS"]
def ist(x): return "disabled" if x["disabled"] else ("error-filled" if x["state"] == "filled" else "error") if x["status"] else x["state"]
R["Input"] = {"story": "录入-输入框--playground",
 "variants": [ax("size", "尺寸", SIZES3, ST("input"), "size: { control")],
 "states": single([("default", "默认"), ("hover", "悬停"), ("focused", "聚焦"), ("typing", "输入中"), ("filled", "已填写"), ("error", "错误"), ("error-filled", "错误（已填写）"), ("disabled", "禁用")], VA("input"), "export const INPUT_VARIANTS"),
 "args": "Object.assign({size:v.size,status:/error/.test(v.state),disabled:v.state==='disabled',placeholder:'请输入内容'},/filled|typing/.test(v.state)?{defaultValue:'福田区充电站'}:{})",
 "only": {"when": [dict(t) for t in {(("size", x["size"]), ("state", ist(x))) for x in iv}], "why": "设计稿没有画这个组合", "from": {"f": VA("input"), "q": q(VA("input"), "export const INPUT_VARIANTS")}}}
# 搜索框
scv = node_exports(VA("search"))["SEARCH_CORE_CELLS"]
R["Search"] = {"story": "基础-搜索框--playground",
 "variants": [ax("size", "尺寸", SIZES3, VA("search"), "export const SEARCH_CORE_CELLS")],
 "states": single([("default", "默认"), ("hover", "悬停"), ("focused", "聚焦"), ("typing", "输入中"), ("filled", "已填写"), ("disabled", "禁用")], VA("search"), "export const SEARCH_STATES"),
 "args": "Object.assign({size:v.size,disabled:v.state==='disabled',placeholder:'请输入搜索内容',clearable:true},/filled|typing/.test(v.state)?{defaultValue:'福田区充电站'}:{})",
 "only": {"when": [dict(t) for t in {(("size", x["size"]), ("state", "disabled" if x["disabled"] else x["state"])) for x in scv}], "why": "设计稿没有画这个组合", "from": {"f": VA("search"), "q": q(VA("search"), "export const SEARCH_CORE_CELLS")}}}
# 选择器
sel = node_exports(VA("select"))["SELECT_DEFINED_VARIANTS"]
R["Select"] = {"story": "录入-选择器--playground",
 "variants": [ax("size", "尺寸", SIZES3, ST("select"), "size: { control"), ax("multiple", "多选", [(False, "单选"), (True, "多选")], ST("select"), "multiple: { control"), ax("value", "已选值", [(False, "无"), (True, "有")], VA("select"), "hasDefaultValue")],
 "states": single([("default", "默认"), ("hover", "悬停"), ("focused", "聚焦"), ("disabled", "禁用")], VA("select"), "SELECT_NOT_DEFINED_RULE"),
 "args": "Object.assign({size:v.size,multiple:v.multiple,disabled:v.state==='disabled',placeholder:'请选择内容'},v.value?(v.multiple?{'defaultValue[0]':'item-1','defaultValue[1]':'item-2'}:{defaultValue:'item-1'}):{})",
 "only": {"when": [dict(t) for t in {(("size", x["size"]), ("multiple", x["multiple"]), ("value", x["hasDefaultValue"]), ("state", "disabled" if x["disabled"] else x["state"])) for x in sel}], "why": "设计稿没有画这个组合（禁用时没有悬停、聚焦）", "from": {"f": VA("select"), "q": q(VA("select"), "export const SELECT_DEFINED_VARIANTS")}},
 "exclude": [{"when": {"multiple": True, "value": False}, "why": "多选在没有已选值时和单选外观完全一样，在「单选」里查看", "from": {"f": VA("select"), "q": q(VA("select"), "export const SELECT_DEFINED_VARIANTS")}}]}
# 分隔线
dv = node_exports(VA("divider"))["DIVIDER_DEFINED_VARIANTS"]
R["Divider"] = {"story": "基础-分隔线--playground",
 "variants": [ax("type", "类型", [("line", "line"), ("slash", "slash")], ST("divider"), "options: TYPES"), ax("size", "尺寸", [("12", "12"), ("16", "16")], ST("divider"), "options: SIZES")],
 "args": "({type:v.type,size:v.size,decorative:true})",
 "only": {"when": [{"type": x["type"], "size": x["size"]} for x in dv], "why": "设计稿没有画这个组合", "from": {"f": VA("divider"), "q": q(VA("divider"), "export const DIVIDER_DEFINED_VARIANTS")}}}
# 下拉菜单（触发器）
R["Dropdown"] = {"story": "导航-下拉菜单--playground",
 "variants": [ax("variant", "类型", [("solid", "solid"), ("text", "text")], VA("dropdown"), "export const DROPDOWN_TRIGGER_AXES"), ax("size", "尺寸", SIZES3, VA("dropdown"), "export const DROPDOWN_TRIGGER_AXES")],
 "states": single([("default", "默认"), ("hover", "悬停"), ("pressed", "按下"), ("disabled", "禁用"), ("open", "展开")], VA("dropdown"), "export const DROPDOWN_TRIGGER_AXES"),
 "args": "({variant:v.variant,size:v.size,disabled:v.state==='disabled',defaultOpen:v.state==='open',label:'Dropdown'})"}
# 标签
tv = node_exports(f"{CD}tag/tag-variant-matrix.ts")["TAG_DEFINED_VARIANTS"]
COL = ["default", "info", "invalid", "minor", "success", "urgent", "warning"]
R["Tag"] = {"story": "基础-tag--playground",
 "variants": [ax("customColor", "颜色", [(c, c) for c in COL], ST("tag"), "options: ['default', 'info'"), ax("size", "尺寸", SIZES3, ST("tag"), "size: { control"),
              ax("closable", "可关闭", [(False, "否"), (True, "是")], ST("tag"), "closable: { control")],
 "args": "({customColor:v.customColor,size:v.size,closable:v.closable,children:'设备在线'})",
 "note": "「图标」（isShowIcon）只是给图标留位，图标由调用方传入，按参数出图时没有图标可放，预览只展示无图标的组合。",
 "only": {"when": [{"customColor": x["customColor"], "size": x["size"], "closable": x["closable"] == "true"} for x in tv if x["isShowIcon"] == "false"], "why": "设计稿没有画这个组合",
          "from": {"f": f"{CD}tag/tag-variant-matrix.ts", "q": q(f"{CD}tag/tag-variant-matrix.ts", "export const TAG_DEFINED_VARIANTS")}}}
# 页签
tbv = node_exports(VA("tabs"))["TABS_NUM5_VARIANTS"]
R["Tabs"] = {"story": "导航-页签--playground",
 "variants": [ax("variant", "类型", [(x, x) for x in ["line", "text", "capsule", "card", "editableCard"]], ST("tabs"), "variant: { control"), ax("size", "尺寸", SIZES3, ST("tabs"), "size: { control"),
              ax("position", "位置", [(x, x) for x in ["top", "bottom", "left", "right"]], ST("tabs"), "position: { control")],
 "args": "({variant:v.variant,size:v.size,position:v.position,activeKey:'tab-1'})",
 "only": {"when": [{"variant": x["variant"], "size": x["size"], "position": x["position"]} for x in tbv], "why": "设计稿没有画这个组合", "from": {"f": VA("tabs"), "q": q(VA("tabs"), "export const TABS_NUM5_VARIANTS")}}}
# 分页器
R["Pagination"] = {"story": "导航-分页器--playground", "variants": [ax("type", "类型", [("basis", "basis"), ("simple", "simple")], ST("pagination"), "options: ['basis', 'simple']")], "args": "({type:v.type,total:500,pageSize:50})"}
# 头像：有图态需要图片，Storybook 的 URL 参数传不进图片地址，改用源 story「两种状态」作用法示例
R["Avatar"] = {"story": "基础-头像--playground", "variants": [ax("size", "尺寸", [("S", "S"), ("M", "M"), ("L", "L")], ST("avatar"), "options: SIZES")], "args": "({size:v.size,name:'张江充电站'})",
 "usages": [{"label": "有图 / 无图", "story": "基础-头像--both-states", "f": ST("avatar"), "q": q(ST("avatar"), "variant: {")}], "note": "有图态（variant=on）需要图片，按尺寸切换的预览用文字头像，有图态见用法示例。"}
# 侧边导航
mv = node_exports(VA("menu"))["MENU_VARIANTS_IMPLEMENTED"]
R["Menu"] = {"story": "导航-侧边导航--playground",
 "variants": [ax("expanded", "展开", [(True, "展开"), (False, "收起")], ST("menu"), "defaultExpanded: { control"), ax("showIcon", "图标", [(True, "显示"), (False, "不显示")], ST("menu"), "showIcon: true")],
 "args": "({defaultExpanded:v.expanded,showIcon:v.showIcon})",
 "only": {"when": [{"expanded": x["expanded"], "showIcon": x["showIcon"]} for x in mv], "why": "设计稿没有画这个组合", "from": {"f": VA("menu"), "q": q(VA("menu"), "export const MENU_VARIANTS_IMPLEMENTED")}}}
# 页面标题
pv = node_exports(VA("page-title"))["PAGE_TITLE_VARIANTS"]
R["PageTitle"] = {"story": "导航-页面标题--playground",
 "variants": [ax("type", "类型", [("basic", "basic"), ("combination", "combination")], VA("page-title"), "export const PAGE_TITLE_VARIANTS"), ax("showBackIcon", "返回图标", [(False, "无"), (True, "有")], VA("page-title"), "export const PAGE_TITLE_VARIANTS"),
              ax("showImage", "图片", [(False, "无"), (True, "有")], VA("page-title"), "export const PAGE_TITLE_VARIANTS"), ax("showTag", "标签", [(False, "无"), (True, "有")], VA("page-title"), "export const PAGE_TITLE_VARIANTS")],
 "args": "({type:v.type,showBackIcon:v.showBackIcon,showImage:v.showImage,showTag:v.showTag,title:'标题'})",
 "only": {"when": [{"type": x["variant"], "showBackIcon": x["showBackIcon"], "showImage": x["image"], "showTag": x["tag"]} for x in pv], "why": "设计稿没有画这个组合", "from": {"f": VA("page-title"), "q": q(VA("page-title"), "export const PAGE_TITLE_VARIANTS")}}}
# 卡片
cdv = node_exports(VA("card"))["CARD_VARIANTS"]
R["Card"] = {"story": "容器-卡片--playground",
 "variants": [ax("showHeader", "标题栏", [(True, "有"), (False, "无")], VA("card"), "export const CARD_VARIANTS"), ax("showExtra", "右侧操作", [(False, "无"), (True, "有")], VA("card"), "export const CARD_VARIANTS")],
 "args": "({showHeader:v.showHeader,showExtra:v.showExtra,title:'标题'})",
 "only": {"when": [{"showHeader": x["head"], "showExtra": x["extra"]} for x in cdv], "why": "设计稿没有画这个组合", "from": {"f": VA("card"), "q": q(VA("card"), "export const CARD_VARIANTS")}}}
# 描述列表
R["Descriptions"] = {"story": "通用-描述列表--playground", "variants": [ax("column", "列数", [(1, "1"), (2, "2"), (3, "3"), (4, "4")], ST("descriptions"), "column: { control")], "args": "({column:v.column,title:'标题'})"}
# 表单
R["Form"] = {"story": "录入-表单--playground", "variants": [ax("layout", "布局", [("horizontal", "horizontal"), ("vertical", "vertical"), ("inline", "inline")], ST("form"), "options: ['horizontal', 'vertical', 'inline']")], "args": "({layout:v.layout,label:'表单标签'})"}
# 顶部导航
R["Navbar"] = {"story": "导航-顶部导航--playground", "variants": [ax("brand", "品牌", [("cloud", "cloud"), ("solar", "solar")], ST("navbar"), "options: ['cloud', 'solar']")], "args": "({brand:v.brand})"}
# 面包屑、表格：args 是对象数组，URL 参数传不进去，按源 story 整体显示
R["Breadcrumb"] = {"story": "导航-面包屑--variant-matrix", "note": "层级数要通过对象数组传入，预览按源 story 的「各层级」样例整体显示。"}
R["Table"] = {"story": "基础-table--basic", "note": "表格没有可切换的属性，按源 story 显示。"}

os.makedirs(f"{W}/_trace/preview.src", exist_ok=True); n = 0
comp_dirs = {os.path.basename(p): os.path.relpath(p, f"{W}/data/components") for p in glob.glob(f"{W}/data/components/*/*")}
for name, P in R.items():
    P = {"component": comp_dirs[name], **P}
    d = {}
    for a in P.get("variants", []): d[a["key"]] = a["options"][0]["value"]
    S = P.get("states")
    if S and S["mode"] == "single": d["state"] = S["options"][0]["value"]
    if S and S["mode"] == "toggles": d.update({t["key"]: False for t in S["items"]})
    P["default"] = d
    json.dump(P, open(f"{W}/_trace/preview.src/{name}.json", "w"), ensure_ascii=False, indent=1); n += 1
print(n, "份")
