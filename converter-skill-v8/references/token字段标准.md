# token.json 字段标准与预览页呈现

2026-11-13

token.json 收录一个设计系统的全部 Token，设计系统网站的颜色、字体、间距、圆角、阴影 5 个栏目都直接读它。前半部分是字段要求，最后一节说明每个字段在预览页上显示在哪里。

### 通用约定

- **编码与格式**：UTF-8，2 空格缩进，中文不转义。
- **键名**：英文 camelCase；值里的说明文字用中文，标识符（Token 名、源章节名）保持源规范原样。
- **出处 `src`**：凡是从源规范来的条目都带 `src`，值是字符串数组，每个元素是 sources.json 里的 id。
- **空值**：源规范没说的字段写 `null` 或省略，不编造；“源规范未说明”由网站负责显示。
- **数值**：尺寸写成带单位的字符串（"16px"），字重写成字符串（"400"），颜色保留源写法。源写法需要换算时（如 `#F3F3F3 / 30%` → rgba），换算结果放 `value`，原写法放 `raw`。
- **主题**：`value` 永远是浅色（默认主题）的值；源规范给了深色值的放 `dark`，网站暂不展示。

## token.json

顶层是元信息加 6 个类别，每个类别下是按源规范章节划分的 `groups`，每个分组里是 `tokens`。

### 顶层字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| format | string | 是 | 固定 `octo-tokens/1` |
| name | string | 是 | 设计系统名称 |
| themes | string[] | 是 | 当前固定 `["light"]` |
| remBase | number | 是 | rem 换算基准，默认 16 |
| source | object | 是 | `kind`：`css` 或 `markdown`；`files`：Token 取值的源文件；`valueColumn`：markdown 表格取值的列（如“Light”） |
| color / typography / spacing / radius / shadow | object | 是 | `{ title, groups }`，网站一个栏目对应一个类别 |
| typography.families | array | 是 | 字体家族，见下文 |
| other | object | 是 | `{ groups }`，放不进五大类的 Token，网站不展示 |

### 分组 group

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| id | string | 是 | 分组内唯一 |
| label | string | 是 | 显示名；英文章节写成“中文 English”，中文章节去掉编号直接用 |
| heading | string \| null | 是 | 源规范里的章节标题原文；源里没有对应章节时为 null，并放在“其他”组 |
| kind | string | 视类别 | color：`palette`（基础色阶）/ `semantic`；typography：`styles` / `weights` / `scale` |
| tab | string \| null | 否 | 间距、圆角、字体的页签名；只有一个分组时可为 null |
| variantOf | string | 否 | 同一组 Token 名的另一套方案（如图表 accessible），值为主方案的 label |
| src | string[] | 有 heading 时必填 | 指向章节标题所在行 |
| tokens | array | 是 | 本组 Token |

### Token 条目（color / spacing / radius / shadow / other / 字重）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| name | string | 是 | Token 名去掉开头的 `--`，用于显示 |
| token | string \| null | 是 | 源规范里的写法原样（鸿蒙 `--color-brand`，GTS `color-brand`）；场景行为 null |
| value | string | 是 | 浅色值，由脚本从源 CSS 解析或从源表格读取 |
| raw | string | 否 | 源写法，仅当 value 做了换算时出现 |
| ref | string \| null | 是 | 引用的另一个 Token；没有引用为 null |
| desc | string | 是 | 用途，取源规范原文；没有写空字符串 |
| dark | string | 否 | 深色值 |
| alt | object | 否 | 另一套配置下的值，如 `{ "label": "紧凑", "value": "8px" }` |
| level | string | 否 | 阴影层级，如 "Level 1" |
| subgroup | string | 否 | 分组内的小节名（如功能色里的“错误色”） |
| kind | string | 否 | `usage`：场景行，不是 Token 定义，name 是场景名、ref 是用到的 Token |
| names | string[] | 否 | 一行里定义了多个 Token 名时列出全部 |
| series | boolean | 否 | true 表示源规范只给了系列名（如 `--frost-blur-*`），value 是参数说明原文 |
| src | string[] | 是 | 定义所在行；用途另有出处时追加 |

### 字体家族与字号样式

- **families[]**：`name`、`token`、`stack`（可直接写进 CSS 的 font-family）、`names`（字体名列表）、`raw`、`desc`、`ref`、`src`。
- **kind = styles 的条目**：`name`、`token`、`category`、`fontSize`、`lineHeight`、`fontWeight`（源未配对写 null）、`letterSpacing`（可省略）、`refs`（`{ fontSize, lineHeight, fontWeight }` 各自对应的 Token；源规范给了每级样式的字体、字距变量时再加 `fontFamily`、`letterSpacing`）、`desc`、`src`。

### 示例

```json
{
  "format": "octo-tokens/1",
  "name": "GTS 设计系统",
  "themes": ["light"],
  "remBase": 16,
  "source": { "kind": "markdown", "files": ["样式Token/设计系统.md"], "valueColumn": "Light" },
  "color": {
    "title": "颜色",
    "groups": [
      { "id": "填充与表格", "label": "填充与表格", "kind": "semantic", "heading": "填充与表格", "src": ["t360"],
        "tokens": [
          { "name": "color-hover", "token": "color-hover", "value": "rgba(25, 25, 25, 0.05)", "raw": "#191919 / 5%",
            "ref": null, "desc": "通用悬停填充", "dark": "rgba(255, 255, 255, 0.06)", "src": ["t190"] }
        ] }
    ]
  },
  "spacing": {
    "title": "间距",
    "groups": [
      { "id": "间距参数", "label": "间距参数", "tab": "间距参数", "heading": "2.2 间距参数", "src": ["t312"],
        "tokens": [ { "name": "space-size-16", "token": "space-size-16", "value": "16px", "ref": null, "desc": "",
                      "alt": { "label": "紧凑", "value": "8px" }, "src": ["t302"] } ] },
      { "id": "常用场景", "label": "常用场景", "tab": "常用场景", "heading": "2.3 常用场景", "src": ["t324"],
        "tokens": [ { "name": "按钮之间", "token": null, "kind": "usage", "value": "16px", "ref": "space-size-16", "desc": "", "src": ["t313"] } ] }
    ]
  },
  "other": { "groups": [ { "id": "border-width", "label": "边框宽度", "heading": "4.1 宽度", "tokens": [] } ] }
}
```

## 预览页呈现

网站 5 个 Token 栏目各读 token.json 的一个类别，other 不展示。每个分组在页面上是一个区块或一个页签，分组顺序就是页面上的顺序。下面是 GTS 网站的实际截图，红框标号对应图下的字段说明。

### 颜色

![颜色栏目字段标注](图/ann-color2.png)

1. **group.label** + 该组 tokens 数量（“功能色 43 个”）。一个 group 就是一个区块；kind=palette 时后面还会加“· 基础色阶”。
2. **token.subgroup**：组内小节名（“错误色”“告警色”）。没有 subgroup 就不分小节。
3. **value**：色块用它填色，点击复制；色块上的文字优先显示 **raw**（如 `#191919 / 5%`），没有 raw 显示 value。透明色底下会加棋盘格。
4. **name**：去掉 `color-` 前缀后显示。
5. **desc**：用途。（鸿蒙这种 name 和 token 不同的，这里显示 token，如 `--color-brand`。）

### 字体

![字体栏目字段标注](图/ann-type.png)

1. 栏目说明：由 kind=styles 分组的条目数 + **families** 数量自动生成。
2. **families[]**：用 **stack** 渲染“Aa”，标题 **name**，小字 **desc · raw**。
3. **groups[].tab**：一个分组一个页签，默认选中 kind=styles 的分组。
4. **name**。
5. **category · desc**（都为空时灰字“源规范未说明”）。
6. **fontSize / lineHeight · fontWeight**，第二行是 **refs.lineHeight**。
7. 示例文字：按 fontSize、lineHeight、fontWeight（为空时按 400）和第一个字体家族渲染。

“字重”等其他页签用间距的行样式。

### 间距

![间距栏目字段标注](图/ann-spacing.png)

1. 栏目说明：各分组 **tab** + 条目数。
2. **groups[].tab**：分组多于 1 个才出现页签。
3. **name**。
4. **value**。
5. 按 value 的 px 画比例条（非 px 值不画）。
6. 说明列，依次取：**desc** → “引用 **ref**” → “**alt.label alt.value**”（这里的“紧凑 4px”），都没有就灰字“源规范未说明”。

![间距场景页签标注](图/ann-spacing2.png)

第 2 个页签是 kind=usage 的场景行：1 当前页签；2 **name** 是场景名；3 **value**；4 说明列显示“引用 **ref**”。

### 圆角

![圆角栏目字段标注](图/ann-radius.png)

1. 栏目说明。
2. 按 **value** 画圆角方块（最大按 44px 画）。
3. **name**。
4. **value · desc**；value ≥ 999px 显示“完全圆角”，没有 desc 时显示“引用 ref”。

### 阴影

![阴影栏目字段标注](图/ann-shadow.png)

1. 示意块：把 **value** 当 box-shadow 画出来，点击整行复制 box-shadow。
2. **name**。
3. **value**。
4. **level · desc**；desc 为空时灰字“源规范未说明”。阴影只读第 1 个分组。

**不在预览页展示的字段**：format、remBase、themes、source、group.id、group.src、token.src、dark、series、names、variantOf，以及整个 other。这些字段给下游代码和校验使用。
