import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import { MAX_COVER_MB } from '../constants/labels'
import { useToast } from '../hooks/toastContext'
import type { SystemSummary } from '../types/api'
import { Cover } from './Cover'
import { AdminPicker } from './AdminPicker'
import { usePeople } from '../hooks/usePeople'
import { Button, Drawer, Field } from './ui'
import { inputCls } from '../constants/format'

/** 上架信息：封面、名称、作者、介绍、管理员、启用、默认 */
export function ListingDrawer({ system, open, onClose, onSaved }: { system: SystemSummary; open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const people = usePeople()
  const [form, setForm] = useState({ name: system.name, author: system.author ?? '', description: system.description ?? '', admins: system.admins ?? [], enabled: system.status !== 'disabled', isDefault: system.default })
  const [cover, setCover] = useState<File | null>(null)
  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => () => { if (coverUrl) URL.revokeObjectURL(coverUrl) }, [coverUrl])

  const pick = (f: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast('封面只支持 PNG、JPG、WebP', 'error')
    if (f.size > MAX_COVER_MB * 1024 * 1024) return toast(`封面不能超过 ${MAX_COVER_MB} MB`, 'error')
    setCover(f)
    setCoverUrl(URL.createObjectURL(f))
  }
  const save = async () => {
    if (!form.name.trim()) return toast('名称不能为空', 'error')
    setSaving(true)
    try {
      if (cover) await api.setCover(system.id, cover)
      await api.updateListing(system.id, { name: form.name, author: form.author, description: form.description, admins: form.admins, enabled: form.enabled, default: form.isDefault })
      toast('上架信息已保存')
      onSaved()
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      title="编辑上架信息"
      open={open}
      onClose={onClose}
      footer={<><Button onClick={onClose}>取消</Button><Button tone="primary" disabled={saving} onClick={save}>{saving ? '保存中…' : '保存'}</Button></>}
    >
      <div className="flex flex-col gap-5">
        <Field label="封面" hint={`PNG / JPG / WebP，不超过 ${MAX_COVER_MB} MB；建议 16:9`}>
          <div className="flex items-center gap-4">
            {coverUrl ? <img src={coverUrl} alt="新封面预览" className="aspect-video w-40 rounded-lg object-cover ring-1 ring-slate-200" /> : <Cover system={system} className="aspect-video w-40 rounded-lg ring-1 ring-slate-200" />}
            <Button onClick={() => file.current?.click()}>{system.cover || cover ? '更换' : '上传'}</Button>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f) }} />
          </div>
        </Field>
        <Field label="名称"><input className={inputCls} value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="作者 / 维护团队"><input className={inputCls} value={form.author} maxLength={60} placeholder="如：设计中心" onChange={(e) => setForm({ ...form, author: e.target.value })} /></Field>
        <Field label="一句话介绍" hint="Octo 里选择设计系统时显示">
          <textarea className={`${inputCls} h-20 py-2`} value={form.description} maxLength={200} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="管理员" hint="能在 Octo 里编辑和发布这个设计系统的人；从人员管理的名单里选，按工号判断权限">
          <AdminPicker value={form.admins} people={people.data ?? (people.error ? [] : undefined)} onChange={(admins) => setForm({ ...form, admins })} />
        </Field>
        <div className="flex flex-col gap-3 rounded-lg bg-slate-50 p-4">
          <label className="flex items-center justify-between text-sm">
            <span>
              <span className="font-medium text-slate-800">启用</span>
              <span className="block text-xs text-slate-400">停用后 Octo 里选不到，进行中的会话也不再使用；内容保留</span>
            </span>
            <input type="checkbox" className="size-4 accent-brand" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked, isDefault: e.target.checked && form.isDefault })} />
          </label>
          <label className="flex items-center justify-between text-sm">
            <span>
              <span className="font-medium text-slate-800">设为默认</span>
              <span className="block text-xs text-slate-400">新会话没有选择设计系统时使用</span>
            </span>
            <input type="checkbox" className="size-4 accent-brand" checked={form.isDefault} disabled={!form.enabled} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
          </label>
        </div>
      </div>
    </Drawer>
  )
}
