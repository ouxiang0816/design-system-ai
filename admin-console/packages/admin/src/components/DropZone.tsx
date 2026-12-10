import { useRef, useState } from 'react'

/** 拖入或点击选择一个文件 */
export function DropZone({ accept, hint, onFile, disabled }: { accept: string; hint: string; onFile: (f: File) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={disabled}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !disabled && input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f && !disabled) onFile(f)
      }}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-14 text-center transition ${over ? 'border-brand bg-brand/5' : 'border-slate-200 bg-slate-50 hover:border-brand/50'} ${disabled ? 'pointer-events-none opacity-60' : ''}`}
    >
      <div className="flex size-11 items-center justify-center rounded-full bg-white text-xl text-brand ring-1 ring-slate-200">↑</div>
      <div className="text-sm font-medium text-slate-800">拖入导入包，或点击选择文件</div>
      <div className="text-xs text-slate-400">{hint}</div>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
    </div>
  )
}
