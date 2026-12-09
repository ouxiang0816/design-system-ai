"""阶段 5–7 一键串联：按 SKILL 规定的顺序运行校验、网站生成、报告，最后汇总「必须为 0」的项。

只是按顺序调用已有的公共脚本，不改它们的任何行为，产出与逐条手动运行完全一致。
顺序：s6_check → s6_render → s6_check_preview → s6_state_sheet → ds-kit check-frame → s7_site → s8_report → s8_preview

用法：python3 -I run_checks.py <工作目录> [Demo目录]
退出码：0 = 全部通过；1 = 有不通过的项（看汇总，回到对应阶段修）；2 = 某个脚本运行出错。
没有 Playwright 时，三项浏览器检查记为「未做」，汇总里照实列出，汇报时要写明。
仍需人工做的两件事（脚本代替不了）：逐张看 _trace/state-sheets/*.png；在浏览器里把网站每个栏目、页签看一遍。"""
import sys, json, pathlib, subprocess

S = pathlib.Path(__file__).resolve().parent
if len(sys.argv) < 2: sys.exit(__doc__)
W = pathlib.Path(sys.argv[1]).resolve(); DEMO = sys.argv[2:3]
PY = [sys.executable, "-I"]
STEPS = [
    ("通用校验", PY + [S / "s6_check.py", W], False),
    ("渲染检查", ["node", S / "s6_render.js", W], True),
    ("预览格校验", PY + [S / "s6_check_preview.py", W], False),
    ("状态一览图", ["node", S / "s6_state_sheet.js", W], True),
    ("预览格契约", ["node", S / "kit/ds-kit.mjs", "check-frame", W / "data/components"], True),
    ("生成网站", PY + [S / "s7_site.py", W] + DEMO, False),
    ("转化报告", PY + [S / "s8_report.py", W], False),
    ("报告·预览格", PY + [S / "s8_preview.py", W], False),
]
NO_PW = ("Cannot find module 'playwright'", "没有可用的无头浏览器")
log, skipped, frame_fail, broken = {}, [], False, []
for name, cmd, browser in STEPS:
    print(f"\n── {name}", flush=True)
    p = subprocess.run([str(c) for c in cmd], capture_output=True, text=True)
    out = (p.stdout + p.stderr).strip(); print(out)
    if browser and any(k in out for k in NO_PW): skipped.append(name); continue
    if name == "预览格契约": frame_fail = p.returncode != 0; continue
    log[name] = out
    if p.returncode != 0: broken.append(name); print(f"!! {name} 运行出错（退出码 {p.returncode}），后续步骤停止"); break

c = json.load(open(W / "_trace/check.json")) if (W / "_trace/check.json").exists() else {}
fails = {}
for line in log.get("通用校验", "").splitlines():   # s6_check 打印的「必须为 0」汇总：{...} → 全部通过 / 有不通过的项
    if "→" in line and line.startswith("{"): fails.update(json.loads(line.split(" →")[0]))
r = c.get("预览渲染")
if r and "渲染检查" not in skipped:
    for k, lab in (("blank", "预览空白"), ("overflowX", "横向溢出"), ("overflowY", "竖向溢出")): fails[lab] = len(r.get(k, []))
g = c.get("预览格")
if g:
    for k in ("缺文件", "缺默认组合", "无出处", "取值无组合", "出处问题", "组合未打包进预览 html"):
        fails["预览格·" + k] = len(g.get(k, []))
if "预览格契约" not in skipped: fails["预览格契约不通过"] = int(frame_fail)

print("\n══ 汇总")
bad = {k: v for k, v in fails.items() if v}
print("必须为 0 的项：", json.dumps(bad, ensure_ascii=False) if bad else "全部为 0")
if g and g.get("视口高度（vh，网站已中和）"): print("需要人看：视口高度规则", len(g["视口高度（vh，网站已中和）"]), "条，在网站里看一眼这些预览，写进报告")
if skipped: print("未做（没有 Playwright）：", "、".join(skipped), "—— 汇报时照实写")
if broken: print("运行出错：", "、".join(broken)); sys.exit(2)
print("还要人工做：逐张看 _trace/state-sheets/*.png；双击 预览.command 在浏览器里逐个栏目、页签看一遍")
sys.exit(1 if bad else 0)
