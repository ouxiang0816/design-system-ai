"""鸿蒙：按源组件契约（variants / states / specimens）写 _trace/preview.src/<英文名>.json。
只调用组件自己的渲染函数（*State / renderButton 等）；源 gallery.js 里的拼板函数（renderRuntimeHtmlComponent 的 button、avatar、menubar、sub-tabs、titlebar 分支，snackbarRuntimeState）
会套上展示页的外框和说明标签（样式在 apps/component-gallery，plan.demoCss 已排除），不用它们；它们一次摆出的多个样例改成变体轴，取值来自组件契约的 specimens / variants。
默认做法：用源渲染函数出图，状态写到组件根节点的 data-state 上（源样式按 data-state 和 :hover 等着色），
禁用态同时给原生控件加 disabled；外观没变化的状态由 s5_preview 自动去掉。
渲染函数能直接接收状态/变体参数的组件，单独写 js。"""
import json,os,sys,glob
W=sys.argv[1];C='text-to-ui-html/packages/component-contracts/src/components/'
SL={"default":"默认","hover":"悬停","pressed":"按下","focus":"聚焦","disabled":"禁用","selected":"选中","open":"展开","error":"错误","loading":"加载","unfocus":"失焦","closed":"收起","expanded":"展开","typing":"输入中","filled":"已填写","hover-left":"悬停左侧","hover-right":"悬停右侧","pressed-left":"按下左侧","pressed-right":"按下右侧"}
VL={"primary":"主要","secondary":"次要","ghost":"文本","danger":"危险","info":"信息","success":"成功","warning":"警告","neutral":"中性","default":"默认",
    "standard":"标准","small":"小","text":"文字","icon-text":"图标 + 文字","icon":"仅图标","split-dropdown":"分体下拉",
    "with-icon":"带图标","closable":"可关闭","unselected":"未选中","selected":"选中","style-1":"样式一","style-2":"样式二",
    "medium":"中","large":"大","xlarge":"超大","gray":"灰色底","white":"白色底","32":"32 × 32","40":"40 × 40","title-only":"仅标题","title-subtitle":"标题 + 副标题","error":"错误","disabled":"禁用","tag-entry":"标签输入","input":"输入框","select":"选择框","focused":"聚焦","with-value":"已输入","advanced-search":"高级搜索","scoped-search":"范围搜索","scoped-advanced-search":"范围 + 高级搜索"}
pas=lambda s:''.join(x.capitalize() for x in s.split('-'))
dirs={os.path.basename(p):os.path.relpath(p,W+'/data/components') for p in glob.glob(W+'/data/components/*/*')}
D='disabled:v.state===\'disabled\''
OVR={  # 渲染函数直接支持的参数
 "switch":{"js":"switchState({checked:v.state==='selected',"+D+"})"},
 "checkbox":{"js":"checkboxState({checked:v.state==='selected',"+D+"})"},
 "radio":{"js":"radioState({checked:v.variant==='selected'||v.state==='selected',"+D+",label:v.variant==='selected'?'已选中':'未选中'})","variantKey":"variant"},
 "select":{"js":"selectState({open:v.state==='open',"+D+"})"},
 "combobox":{"js":"comboboxState({"+D+"})"},
 "native-select":{"js":"nativeSelectState({"+D+"})"},
 "number-selector":{"js":"numberSelectorState({"+D+"})"},
 "segmented-button":{"js":"segmentedButtonState({"+D+"})"},
 "field":{"js":"fieldState({state:v.state,"+D+"})"},
 "textarea":{"js":"textareaState({state:v.state,"+D+"})"},
 "input":{"js":"v.variant==='tag-entry'?inputTagEntryState({surface:'gray',label:'参与成员',placeholder:'输入姓名后按 Enter',options:['林娜','王昊','陈佳','周明'],tags:['林娜'],"+D+"}):inputState({variant:v.variant,state:v.variant==='error'?'error':v.state,disabled:v.variant==='disabled'||v.state==='disabled',placeholder:'项目名称'})","variantKey":"variant"},
 "chips":{"js":"chipsState({iconName:v.variant==='with-icon'?'action/mark-important':null,closable:v.variant==='closable',"+D+",state:v.state})","variantKey":"variant"},
 "primary-navigation-item":{"js":"primaryNavigationItemState({label:'项目',selected:v.variant==='selected'||v.state==='selected',state:v.state,"+D+"})","variantKey":"variant"},
 "alert":{"js":"alertState({tone:v.variant})","variantKey":"variant"},
 "badge":{"js":"badgeState({tone:v.variant})","variantKey":"variant"},
 "slider":{"js":"sliderState({variant:v.variant})","variantKey":"variant"},
 "attachment":{"js":"renderRuntimeHtmlComponent('attachment',{"+D+"})"},
 "form-field":{"js":"renderHtmlComponent('form-field',{surface:'white',control:v.variant,error:v.state==='error'?'项目名称不能为空':''})","variantKey":"variant"},
 "snackbar":{"js":"snackbarState({title:'Title',subtitle:v.variant==='title-subtitle'?'Subtitle':'',actionLabel:'文本按钮',leftArea:v.variant==='title-only'?'1':'2'})","variantKey":"variant"},
 "titlebar":{"js":"titlebarState({size:v.variant,layout:'standalone',segmentRole:'global',label:'项目空间',state:v.state,"+D+"})","variantKey":"variant"},
 "avatar":{"js":"avatarState({initials:'H',name:'HarmonyOS',size:+v.size})","specKey":"size","specLabel":"尺寸"},
 "menubar":{"js":"renderHtmlComponent('menubar',{surface:v.surface})","specKey":"surface","specLabel":"底色"},
 "sub-tabs":{"js":"subTabsState()"},
 "search":{"js":"searchState({surface:'white',placeholder:'搜索项目',state:v.variant==='focused'?'focus':v.state,"+D+",value:v.variant==='with-value'?'设计系统':'',advancedSearch:/advanced/.test(v.variant),scopeOptions:/scoped/.test(v.variant)?['全部','标题','内容']:[]})","variantKey":"variant"},
}
# 展开态是弹出层，要在页面里点开，静态预览暂不展示
POPUP={"dialog","alert-dialog","semi-modal","popover","hover-card","menubar","context-menu","dropdown-menu","date-picker","time-picker","combobox"}
def spec_axes(c):
    """button 这类按 specimen 出图的组件：specimen 的字段就是变体轴"""
    sp=c.get('specimens') or []
    keys=[k for k in ('variant','size','mode','leftArea') if any(k in s for s in sp)]
    return sp,keys
n=0
os.makedirs(W+'/_trace/preview.src',exist_ok=True)
for f in sorted(glob.glob(W+'/_src/'+C+'*.json')):
    c=json.load(open(f));cid=c['id'];name=pas(cid)
    if name not in dirs: print('无目录',cid);continue
    rel=C+os.path.basename(f)
    P={"component":dirs[name],"stateAttr":True,"disabledAttr":True,"default":{}}
    st=c.get('states') or []
    if len(st)>1:
        P["states"]={"mode":"single","key":"state","label":"状态","f":rel,"q":'"states": [',"options":[{"value":s,"label":SL.get(s,s)} for s in st]}
        P["default"]["state"]=st[0]
    o=OVR.get(cid,{})
    var=c.get('variants') or []
    if o.get("specKey"):   # 契约的 specimens 按某个字段列出样例（avatar 的尺寸、menubar 的底色）：这个字段就是变体轴
        k=o["specKey"];xs=list(dict.fromkeys(str(s[k]) for s in c.get('specimens') or [] if k in s))
        P["variants"]=[{"key":k,"label":o["specLabel"],"f":rel,"q":'"specimens": [',"options":[{"value":x,"label":VL.get(x,x)} for x in xs]}]
        P["default"][k]=xs[0];P["js"]=o["js"]
    elif cid=='button':
        sp,keys=spec_axes(c)
        P["variants"]=[{"key":k,"label":{"variant":"类型","size":"尺寸","mode":"形式","leftArea":"内容"}[k],"f":rel,"q":'"specimens": [',
            "options":[{"value":x,"label":VL.get(str(x),str(x))} for x in dict.fromkeys(str(s.get(k,{'size':'standard','mode':'text'}.get(k,''))) for s in sp)]} for k in keys]
        if True:
            whens=[{k:str(s.get(k,{'size':'standard','mode':'text'}.get(k))) for k in keys} for s in sp]
            P["only"]={"when":whens,"why":"源规范只给出了这些按钮样例（specimens）","from":{"f":rel,"q":'"specimens": ['}}
            # 和源 gallery.js 按钮样例的文案、图标一致，但直接调用 renderButton / renderSplitDropdown，不套展示页外框
            P["js"]="v.mode==='split-dropdown'?renderSplitDropdown({iconOnly:false,label:'导出文件',iconName:'action/download'}):renderButton({label:v.mode==='icon'?'更多操作':v.variant==='danger'?'删除项目':v.variant==='secondary'?'次要操作':v.variant==='ghost'?'文本操作':'确认操作',variant:v.variant,size:v.size,mode:v.mode,iconName:v.mode==='icon-text'?'action/add':v.mode==='icon'?'action/more':undefined})"
        for k in keys: P["default"][k]=P["variants"][[a['key'] for a in P['variants']].index(k)]["options"][0]["value"] if k in [a['key'] for a in P['variants']] else None
        P["default"]={k:v for k,v in P["default"].items() if v is not None}
    elif o.get("variantKey") and len(var)>1:
        P["variants"]=[{"key":"variant","label":"类型","f":rel,"q":'"variants": [',"options":[{"value":x,"label":VL.get(x,x)} for x in var]}]
        P["default"]["variant"]=var[0];P["js"]=o["js"]
    else:
        P["js"]=o.get("js") or f"renderRuntimeHtmlComponent('{cid}')"
        if len(var)>1: P["note"]="源契约列了多个变体，但源渲染函数没有按变体单独出图的参数，预览按源 gallery 原样展示。"
    if cid in POPUP and 'open' in st: P.setdefault("exclude",[]).append({"when":{"state":"open"},"why":"展开后的弹出层需要在页面里点开，静态预览暂不展示","from":{"f":rel,"q":'"open"'}})
    if cid=='search': P.setdefault("exclude",[]).append({"when":{"variant":"focused"},"why":"「聚焦」变体就是聚焦状态，在状态里查看","from":{"f":rel,"q":'"focused"'}})
    if cid=='radio': P["exclude"]=[{"when":{"variant":"unselected","state":"selected"},"why":"未选中变体没有选中状态","from":{"f":rel,"q":'"variants": ['}}]
    json.dump(P,open(f"{W}/_trace/preview.src/{name}.json","w"),ensure_ascii=False,indent=1);n+=1
print(n,'份')
