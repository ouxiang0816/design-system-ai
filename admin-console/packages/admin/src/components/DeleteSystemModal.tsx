import { useState } from 'react'
import { api } from '../api/client'
import { inputCls } from '../constants/format'
import { useToast } from '../hooks/toastContext'
import type { SystemSummary } from '../types/api'
import { Button, Modal } from './ui'

/** 删除设计系统：要输入标识确认；删除后 Octo 里选不到，进行中的会话也用不了 */
export function DeleteSystemModal({ system, onClose, onDeleted }: { system: SystemSummary; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = text.trim() === system.id

  const remove = async () => {
    if (!ok) return
    setBusy(true)
    try {
      await api.deleteSystem(system.id)
      toast(`已删除 ${system.name}`)
      onDeleted()
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="删除设计系统"
      open
      onClose={onClose}
      footer={<><Button onClick={onClose}>取消</Button><Button tone="danger" disabled={!ok || busy} onClick={remove}>{busy ? '删除中…' : '删除'}</Button></>}
    >
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void remove() }}>
        <p>
          删除「<span className="font-medium text-slate-900">{system.name}</span>」后，它的草稿、所有发布版本和导入记录都会从后台移除，Octo 里选不到它，正在用它的会话也无法继续使用。
        </p>
        {system.status !== 'disabled' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-700">它现在还在启用中{system.default ? '，并且是默认设计系统' : ''}。只想暂时下架的话，在「编辑上架信息」里停用就行。</p>}
        <p className="text-xs text-slate-400">文件会移到服务器数据目录的 ds-trash/ 里，误删时可以请运维找回。</p>
        <label className="flex flex-col gap-1.5 text-sm">
          <span>输入标识 <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[13px] text-slate-700">{system.id}</code> 确认删除</span>
          <input className={inputCls} value={text} autoFocus onChange={(e) => setText(e.target.value)} aria-label="输入标识确认删除" />
        </label>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
