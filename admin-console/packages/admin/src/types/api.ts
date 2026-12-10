// 工具包服务（admin 角色）返回的数据结构，字段以 ds-server/ds-kit/src/store 为准。

export type SystemStatus = 'unpublished' | 'published' | 'disabled'

export type SystemSummary = {
  id: string
  name: string
  status: SystemStatus
  skillName: string
  current: string | null
  version: string | null
  revision: number
  unpublished: boolean
  default: boolean
  lastImport?: string
  author?: string
  description?: string
  cover?: string
  admins?: string[]
  updatedAt?: string
}

export type Issue = { code: string; level: 'error' | 'warning'; file: string; path: string; message: string; hint?: string }

export type Manifest = {
  format: string
  kit: string
  createdAt?: string
  system: { id: string; name: string }
  converter?: { name: string; version: string }
  sourceSpec?: { name: string; version?: string; via?: string }
  contentHash: string
  components: string[]
  patterns: string[]
}

export type DraftEdit = { rev: number; by: string; summary?: string }

export type InspectResult = {
  ok: boolean
  rejected: Issue[]
  errors: Issue[]
  warnings: Issue[]
  manifest: Manifest | null
  target: null | {
    id: string
    name: string
    exists: boolean
    status: SystemStatus | null
    version: string | null
    changedFiles: number
    overwrite: { edits: DraftEdit[]; files: string[] } | null
  }
  stats: null | { components: number; patterns: number; tokens: number; needsFix: number }
  previewId: string | null
  components: { id: string; name: string; enName: string; group: string; summary: string; status: string; preview: string | null }[]
}

export type ImportResult = {
  ok: boolean
  systemId: string
  revision: number
  importId: string | null
  needsFix: string[]
  errors: Issue[]
  warnings: Issue[]
  overwrote: string[]
}

export type ImportRecord = {
  importId: string
  at?: string
  by?: string
  errors?: number
  warnings?: number
  overwrote?: string[]
  manifest?: Partial<Manifest>
}

export type ReleaseInfo = { releaseId: string; version: string; note: string; publishedAt: string; publishedBy?: string }

export type SystemDetail = SystemSummary & {
  draft: { revision: number; baseRelease: string | null; needsFix: Record<string, Issue[]>; pending: unknown[]; changes: { rev: number; at: string; by: string; kind: string; summary?: string }[] }
  pointer: { current: string } | null
  releases: ReleaseInfo[]
}

export type ListingPatch = { name?: string; author?: string; description?: string; enabled?: boolean; admins?: string[]; default?: boolean }

/** 人员管理名单里的一个人（ds-server /admin-api/people） */
export type Person = {
  employeeId: string
  name: string
  createdAt: string
  createdBy: string
  updatedAt: string
  /** 平台管理员（部署配置里指定，这里只读显示） */
  platformAdmin?: boolean
  /** 是哪些设计系统的管理员 */
  systems?: { id: string; name: string }[]
}

/** 操作记录（ds-server /admin-api/oplog） */
export type OpEntry = {
  id: number
  at: string
  /** 操作人工号 */
  actor: string
  type: string
  systemId: string | null
  systemName: string | null
  summary: string
  details: string[]
}
export type OpQuery = { system?: string; actor?: string; type?: string; before?: number; limit?: number }

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail?: unknown
  constructor(message: string, status: number, code: string, detail?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.detail = detail
  }
}
