import { useState } from 'react'
import { api } from '../api/client'
import { inputCls } from '../constants/format'
import { useToast } from '../hooks/toastContext'
import type { Person } from '../types/api'
import { Avatar } from './Avatar'
import { Button, Field, Modal } from './ui'

const EMPLOYEE_ID = /^[A-Za-z0-9_-]{1,64}$/

/** 新增人员（姓名 + 工号）或修改姓名；工号登记后不能改，填错了删掉重加 */
export function PersonModal({ person, onClose, onSaved }: { person: Person | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(person?.name ?? '')
  const [employeeId, setEmployeeId] = useState(person?.employeeId ?? '')
  const [saving, setSaving] = useState(false)
  const id = employeeId.trim()

  const save = async () => {
    if (!name.trim()) return toast('请填写姓名', 'error')
    if (!person && !EMPLOYEE_ID.test(id)) return toast('工号只能是字母、数字、下划线或短横线', 'error')
    setSaving(true)
    try {
      if (person) await api.renamePerson(person.employeeId, name.trim())
      else await api.addPerson({ employeeId: id, name: name.trim() })
      toast(person ? '已保存' : `已添加 ${name.trim()}`)
      onSaved()
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={person ? '编辑人员' : '新增人员'}
      open
      onClose={onClose}
      footer={<><Button onClick={onClose}>取消</Button><Button tone="primary" disabled={saving} onClick={save}>{saving ? '保存中…' : '保存'}</Button></>}
    >
      <form className="flex flex-col gap-4 py-1" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="姓名">
          <input className={inputCls} value={name} maxLength={32} autoFocus placeholder="如：张三" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="工号" hint={person ? '工号不能修改；填错了请删除后重新添加' : '和登录账号一致（如 x00123456），用来判断管理权限和显示头像'}>
          <div className="flex items-center gap-3">
            <input className={`${inputCls} flex-1 font-mono disabled:bg-slate-50 disabled:text-slate-500`} value={employeeId} maxLength={64} disabled={!!person} placeholder="如：x00123456" onChange={(e) => setEmployeeId(e.target.value)} />
            {id && <Avatar key={id} employeeId={id} className="size-9" />}
          </div>
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
