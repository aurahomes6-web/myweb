/**
 * Manager panel types.
 *
 * These mirror `server/src/services/managerService.ts`. Note what is NOT here:
 * no admin types, no booking types. A manager only ever sees properties, a
 * daily checklist and a report hand-off.
 */

export interface ManagerProperty {
  id: string
  name: string
  slug: string
}

export interface ManagerChecklistItem {
  id: string
  title: string
  description: string | null
  sortOrder: number
  isCompleted: boolean
  completedAt: string | null
}

export interface ManagerChecklistProgress {
  total: number
  completed: number
  remaining: number
  /** 0–100. */
  percent: number
}

export interface ManagerChecklist {
  propertyId: string
  propertyName: string
  /** The day these completions belong to (YYYY-MM-DD). */
  dateKey: string
  items: ManagerChecklistItem[]
  progress: ManagerChecklistProgress
}

export interface ManagerSession {
  username: string
  displayName: string | null
}

export interface ManagerConfig {
  whatsappConfigured: boolean
}

/** The server-composed WhatsApp click-to-chat link for a report. */
export interface ManagerReportPrepared {
  url: string
  recipient: string
  message: string
  propertyName: string
  /** The checklist day the report was filed under (YYYY-MM-DD). */
  dateKey: string
}

// ── work completion + wages (manager side) ─────────────────────────────────

export interface ManagerWorker {
  id: string
  name: string
  phone: string | null
  isActive: boolean
}

export interface ManagerWorkPendingTask {
  propertyId: string
  propertyName: string
  itemId: string
  title: string
}

export interface ManagerWageCategoryOption {
  id: string
  name: string
  amountPaise: number
  isDefault: boolean
}

export interface ManagerWageEntry {
  id: string
  workerId: string
  workerName: string
  workDate: string
  scopeKey: string
  scopeType: 'INDIVIDUAL' | 'ALL_THREE'
  propertyId: string | null
  propertyName: string
  wageCategoryId: string
  wageCategoryName: string
  amountPaise: number
  checklistRef: string
  completedItemIds: string[]
  taskCount: number
  completedTaskCount: number
  completedAt: string
  settlementStatus: 'UNSETTLED' | 'SETTLED'
  settlementId: string | null
  settledAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ManagerWorkStatus {
  scopeKey: string
  scopeType: 'INDIVIDUAL' | 'ALL_THREE'
  propertyId: string | null
  propertyName: string
  dateKey: string
  progress: ManagerChecklistProgress
  pendingTasks: ManagerWorkPendingTask[]
  canComplete: boolean
  assignedWorkerId: string | null
  existingEntry: ManagerWageEntry | null
  wageCategories: ManagerWageCategoryOption[]
}

export interface ManagerWorkConfirmResult {
  status: 'INCOMPLETE' | 'COMPLETE'
  assignment: {
    id: string
    workerId: string
    workDate: string
    scopeKey: string
    status: 'INCOMPLETE' | 'COMPLETE'
    updatedAt: string
  }
  pendingTasks: ManagerWorkPendingTask[]
  progress: ManagerChecklistProgress
  entry: ManagerWageEntry | null
  duplicate: boolean
}

// ── admin-side checklist configuration (Admin → Manager) ────────────────────

export interface AdminChecklistItem {
  id: string
  propertyId: string
  title: string
  description: string | null
  sortOrder: number
  isActive: boolean
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  /** Historical daily completions attached to this task. */
  completionCount: number
}

export interface AdminChecklistItemInput {
  title: string
  description?: string | null
  isActive?: boolean
}

export interface AdminChecklistItemUpdate {
  title?: string
  description?: string | null
  isActive?: boolean
}
