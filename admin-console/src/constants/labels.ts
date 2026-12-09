import type { SystemStatus } from '../types/api'

export const STATUS_LABEL: Record<SystemStatus, string> = {
  published: '已发布',
  unpublished: '未发布',
  disabled: '已停用',
}

export const STATUS_TONE: Record<SystemStatus, string> = {
  published: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  unpublished: 'bg-amber-50 text-amber-700 ring-amber-200',
  disabled: 'bg-slate-100 text-slate-500 ring-slate-200',
}

/** 导入检查里常见的错误码 → 给管理员看的说明 */
export const ISSUE_HINT: Record<string, string> = {
  IMPORT_MANIFEST: '包的清单不完整或和内容对不上，请用转化 Skill 重新导出',
  IMPORT_FORMAT: '包的格式版本后台不支持，请升级转化 Skill',
  IMPORT_KIT_VERSION: '生成这个包的工具包主版本和后台不同',
  IMPORT_HASH: '包在导出后被改动过',
  IMPORT_INVALID: '结构或引用错误，导入会被拒绝',
}

export const MAX_PACKAGE_MB = 200
export const MAX_COVER_MB = 2
