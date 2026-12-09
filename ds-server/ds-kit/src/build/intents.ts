// 意图规则：用户这句话要做什么、读多少文件。唯一来源——
//   · 写进 SKILL.md 的「第一步」（包单独使用时也成立）
//   · 写进 OCTO_DESIGN_SYSTEM.json 的 routing（Octo 平台每轮注入说明时直接用，不再自己写一份）
// 各设计系统可以在 system.json 的 intents 里加专属规则（放在「专项任务」之前），同样两处都会出现。
import type { System } from "../core/types.ts"

export type Intent = { id: string; when: string; examples?: string; action: string }

const join = (xs?: string[]) => (xs ?? []).filter(Boolean).join("、")

export function intentRules(sys: System): Intent[] {
  const t = sys.texts ?? { summary: "" }
  const flows = sys.workflows ?? []
  const custom: Intent[] = (sys.intents ?? []).map((x, i) => ({ id: x.id ?? `custom-${i + 1}`, when: x.when, ...(x.examples?.length ? { examples: join(x.examples) } : {}), action: x.action }))
  return [
    { id: "chat", when: "闲聊、问候、与界面无关", examples: "Hi、谢谢、帮我写周报", action: "直接回答，不读本包任何文件。" },
    { id: "ask", when: "询问规范", ...(t.askExamples?.length ? { examples: join(t.askExamples) } : {}), action: "读 `README.md`，需要时搜 `tokens/tokens.md` 或打开对应组件的 `components/<英文名>/README.md`。只用文字回答，不生成页面。" },
    { id: "make", when: "生成或修改界面", ...(t.makeExamples?.length ? { examples: join(t.makeExamples) } : {}), action: "按 `SKILL.md` 的「读取顺序」和「生成步骤」做，最后运行 `scripts/check.mjs` 自检。" },
    { id: "follow-up", when: "上一轮在生成或修改原型，这一轮是简短修改", examples: "换颜色、加一列、改文案、加一个弹窗", action: "也按「生成或修改界面」处理，改已有文件。" },
    ...custom,
    {
      id: "special",
      when: "专项任务",
      ...(t.specialExamples?.length ? { examples: join(t.specialExamples) } : {}),
      action: flows.length
        ? `本包不处理，用 skill 工具加载登记的源 Skill：${flows.map((w) => `${w.when} → \`${w.skill}\``).join("；")}。skill 工具找不到时告诉用户需要先安装，不要用本包硬做。`
        : "本包不处理。告诉用户当前不支持，不要用本包硬做。",
    },
    { id: "unsure", when: "拿不准", action: "按「询问规范」处理，并用一句话问用户是否要生成页面。" },
  ]
}

/** Markdown 列表：SKILL.md 和平台注入的说明用的是同一段文字 */
export const intentsMarkdown = (rules: Intent[]) => rules.map((r) => `- **${r.when}**${r.examples ? `（${r.examples}）` : ""}：${r.action}`).join("\n")
