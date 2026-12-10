import { useEffect, useState } from 'react'
import { api, urls } from '../api/client'
import { ComponentPreview } from '../components/ComponentPreview'
import { DropZone } from '../components/DropZone'
import { IssueList } from '../components/IssueList'
import { Button, Card, Modal, SectionTitle, Spinner } from '../components/ui'
import { fmtTime, fmtVersion } from '../constants/format'
import { MAX_PACKAGE_MB } from '../constants/labels'
import { go, href } from '../hooks/useHashRoute'
import { useToast } from '../hooks/toastContext'
import { ApiError, type ImportResult, type InspectResult } from '../types/api'

type Step = 'pick' | 'checking' | 'report' | 'importing' | 'done'
const STEPS: { key: Step[]; label: string }[] = [
  { key: ['pick', 'checking'], label: '选择导入包' },
  { key: ['report', 'importing'], label: '检查与预览' },
  { key: ['done'], label: '完成' },
]

/** 导入：上传 → 检查报告 + 只读预览 → 确认导入（覆盖 Octo 里的修改时再确认一次） → 完成 */
export function ImportPage() {
  const toast = useToast()
  const [step, setStep] = useState<Step>('pick')
  const [file, setFile] = useState<File | null>(null)
  const [report, setReport] = useState<InspectResult | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reset = () => { setStep('pick'); setFile(null); setReport(null); setResult(null); setError(null) }
  const check = async (f: File) => {
    if (!/\.(zip|dsimport)$/i.test(f.name)) return toast('请选择 .dsimport 或 .zip 导入包', 'error')
    if (f.size > MAX_PACKAGE_MB * 1024 * 1024) return toast(`导入包不能超过 ${MAX_PACKAGE_MB} MB`, 'error')
    setFile(f); setError(null); setStep('checking')
    try {
      setReport(await api.inspect(f))
      setStep('report')
    } catch (e) {
      setError((e as Error).message)
      setStep('pick')
    }
  }
  const doImport = async (confirm: boolean) => {
    if (!file) return
    setConfirmOverwrite(false); setStep('importing')
    try {
      setResult(await api.importPackage(file, confirm))
      setStep('done')
    } catch (e) {
      if (e instanceof ApiError && e.code === 'IMPORT_OVERWRITE') { setStep('report'); setConfirmOverwrite(true); return }
      toast((e as Error).message, 'error')
      setStep('report')
    }
  }
  const phase = step === 'done' ? 'done' : step === 'report' ? 'report' : 'other'
  // 用花括号：新版 Chrome 的 scrollTo 返回 Promise，直接返回会被 React 当成清理函数而崩溃
  useEffect(() => { window.scrollTo({ top: 0 }) }, [phase])
  const t = report?.target
  const current = STEPS.findIndex((s) => s.key.includes(step))

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <nav className="text-sm text-slate-400" aria-label="位置">
        <a className="hover:text-brand" href={href({ page: 'systems' })}>设计系统管理</a> / <span className="text-slate-600">导入设计系统</span>
      </nav>
      <header>
        <h1 className="text-xl font-semibold text-slate-900">导入设计系统</h1>
        <p className="mt-1 text-sm text-slate-500">导入包由「规范转化 Skill」导出（.dsimport）。先检查、预览，确认后才写入；导入后在 Octo 里检查并发布。</p>
      </header>
      <ol className="flex items-center gap-3 text-sm" aria-label="步骤">
        {STEPS.map((s, i) => (
          <li key={s.label} className="flex items-center gap-3">
            <span className={`flex size-6 items-center justify-center rounded-full text-xs ${i < current ? 'bg-emerald-500 text-white' : i === current ? 'bg-brand text-white' : 'bg-slate-200 text-slate-500'}`}>{i < current ? '✓' : i + 1}</span>
            <span className={i === current ? 'font-medium text-slate-900' : 'text-slate-400'}>{s.label}</span>
            {i < STEPS.length - 1 && <span className="h-px w-10 bg-slate-200" />}
          </li>
        ))}
      </ol>

      {(step === 'pick' || step === 'checking') && (
        <Card className="p-6">
          {step === 'checking' ? <Spinner label={`正在检查 ${file?.name}…`} /> : <DropZone accept=".dsimport,.zip" hint={`.dsimport / .zip，不超过 ${MAX_PACKAGE_MB} MB；检查不会写入任何内容`} onFile={check} />}
          {error && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}
        </Card>
      )}

      {report && (step === 'report' || step === 'importing') && (
        <>
          <Card>
            <SectionTitle extra={<span className="text-xs text-slate-400">{file?.name}</span>}>检查报告</SectionTitle>
            <div className="flex flex-col gap-5 p-5">
              <div className={`rounded-lg px-4 py-3 text-sm ${report.ok ? (t?.overwrite ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800') : 'bg-red-50 text-red-800'}`} role="status">
                {!report.ok && '这个包不能导入：请按下面的问题修改后，用转化 Skill 重新导出。'}
                {report.ok && !t?.exists && `可以导入：新的设计系统「${t?.name}」（${t?.id}）。`}
                {report.ok && t?.exists && !t.overwrite && `可以导入：会更新已有的「${t.name}」，${t.changedFiles} 个文件有变化；当前发布版本 ${t.version ? `V${fmtVersion(t.version)}` : '无'} 不受影响，发布前 Octo 用户看到的仍是旧版本。`}
                {report.ok && t?.overwrite && `注意：「${t.name}」在上次导入后已在 Octo 里有 ${t.overwrite.edits.length} 处修改，导入会覆盖其中 ${t.overwrite.files.length} 个文件。`}
              </div>
              {report.manifest && (
                <dl className="grid grid-cols-4 gap-4 text-sm">
                  {[
                    ['组件', report.stats?.components], ['页面骨架', report.stats?.patterns], ['Token', report.stats?.tokens], ['待修复文件', report.stats?.needsFix],
                  ].map(([k, v]) => (
                    <div key={k as string} className="rounded-lg bg-slate-50 px-4 py-3"><dt className="text-xs text-slate-400">{k}</dt><dd className="mt-1 text-lg font-semibold text-slate-900">{v ?? '—'}</dd></div>
                  ))}
                  <div className="col-span-4 text-xs text-slate-500">
                    来源规范：{report.manifest.sourceSpec?.name ?? '—'}{report.manifest.sourceSpec?.version ? ` ${report.manifest.sourceSpec.version}` : ''} · 转化：{report.manifest.converter ? `${report.manifest.converter.name} ${report.manifest.converter.version}` : '—'} · 工具包 {report.manifest.kit} · 导出于 {fmtTime(report.manifest.createdAt)}
                  </div>
                </dl>
              )}
              {!report.ok && <div><h3 className="mb-2 text-sm font-medium text-red-700">拒绝导入的问题</h3><IssueList issues={report.rejected} tone="error" empty="" /></div>}
              {report.ok && (
                <div className="grid grid-cols-2 gap-5">
                  <div><h3 className="mb-2 text-sm font-medium text-slate-800">待修复（导入后在 Octo 里修）· {report.errors.length}</h3><IssueList issues={report.errors} tone="error" empty="没有待修复的问题" /></div>
                  <div><h3 className="mb-2 text-sm font-medium text-slate-800">提醒 · {report.warnings.length}</h3><IssueList issues={report.warnings} tone="warning" empty="没有提醒" /></div>
                </div>
              )}
              {t?.overwrite && (
                <details className="rounded-lg bg-slate-50 px-4 py-3 text-sm">
                  <summary className="cursor-pointer font-medium text-slate-700">会被覆盖的 Octo 修改（{t.overwrite.edits.length}）</summary>
                  <ul className="mt-2 list-disc pl-5 text-[13px] text-slate-600">{t.overwrite.edits.map((e) => <li key={e.rev}>修订 {e.rev} · {e.by} · {e.summary ?? '修改'}</li>)}</ul>
                </details>
              )}
            </div>
          </Card>
          {report.previewId && (
            <Card>
              <SectionTitle extra={<span className="text-xs text-slate-400">导入前的只读预览，不会写入</span>}>预览</SectionTitle>
              <div className="p-5">
                <ComponentPreview items={report.components.map((c) => ({ ...c, url: c.preview ? urls.inspectPage(report.previewId!, c.preview) : null }))} />
              </div>
            </Card>
          )}
          <div className="sticky bottom-0 flex justify-end gap-2 border-t border-slate-200 bg-slate-50/90 py-4 backdrop-blur">
            <Button onClick={reset} disabled={step === 'importing'}>换一个包</Button>
            <Button tone="primary" disabled={!report.ok || step === 'importing'} onClick={() => (t?.overwrite ? setConfirmOverwrite(true) : doImport(false))}>
              {step === 'importing' ? '导入中…' : t?.exists ? '确认导入（更新）' : '确认导入'}
            </Button>
          </div>
        </>
      )}

      {step === 'done' && result && (
        <Card className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">✓</div>
          <h2 className="text-lg font-semibold text-slate-900">已导入「{report?.target?.name}」</h2>
          <p className="max-w-lg text-sm text-slate-500">
            草稿修订 {result.revision}{result.needsFix.length ? `，${result.needsFix.length} 个文件待修复` : ''}{result.overwrote.length ? `，覆盖了 ${result.overwrote.length} 个文件` : ''}。
            Octo 的管理员在设计系统页检查并发布后，所有会话下一次生成起使用新内容。
          </p>
          <div className="mt-2 flex gap-2">
            <Button tone="primary" onClick={() => go({ page: 'system', id: result.systemId })}>查看并编辑上架信息</Button>
            <Button onClick={reset}>继续导入</Button>
          </div>
        </Card>
      )}

      <Modal
        title="确认覆盖 Octo 里的修改？"
        open={confirmOverwrite}
        onClose={() => setConfirmOverwrite(false)}
        footer={<><Button onClick={() => setConfirmOverwrite(false)}>取消</Button><Button tone="danger" onClick={() => doImport(true)}>覆盖并导入</Button></>}
      >
        <p>「{t?.name}」在上次导入后已在 Octo 里有 {t?.overwrite?.edits.length ?? 0} 处修改。导入会用包里的内容覆盖下面这些文件，这些修改会丢失（导入记录里保留了包的快照，已发布的版本不受影响）。</p>
        <ul className="mt-3 max-h-48 list-disc overflow-auto pl-5 text-[13px] text-slate-600">{t?.overwrite?.files.map((f) => <li key={f}>{f}</li>)}</ul>
      </Modal>
    </div>
  )
}
