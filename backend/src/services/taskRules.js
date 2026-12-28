const { calculateOverdue } = require('./overdueRules')
const { validateActualBusinessDate } = require('./actualBusinessDateRules')
const { BUSINESS_FIELD_LIMITS } = require('./businessFieldRules')

function allowedTaskStatuses(status) {
  if (Number(status) === 3) return [0, 1, 2, 4]
  return { 0: [1, 3, 4], 1: [2, 3, 4], 2: [3, 4], 4: [0, 1, 2, 3] }[Number(status)] || []
}

function validateTaskStatusChange(target, body = {}, today) {
  if (Number(target) === 2 && !body.actual_end_date) return '请填写实际完成时间'
  if (Number(target) === 3 && !body.suspend_date) return '请填写暂停时间'
  if (Number(target) === 3 && !String(body.suspend_reason || '').trim()) return '请填写暂停原因'
  if (Number(target) === 3 && String(body.suspend_reason || '').trim().length > BUSINESS_FIELD_LIMITS.pauseReason) return `暂停原因最多${BUSINESS_FIELD_LIMITS.pauseReason}字符`
  if (Number(target) === 4 && !body.close_date) return '请填写关闭时间'
  if (Number(target) === 4 && !String(body.close_reason || '').trim()) return '请填写关闭原因'
  if (Number(target) === 4 && String(body.close_reason || '').trim().length > BUSINESS_FIELD_LIMITS.pauseReason) return `关闭原因最多${BUSINESS_FIELD_LIMITS.pauseReason}字符`
  if (Number(target) === 4) return validateActualBusinessDate(body.close_date, '关闭时间', today)
  return Number(target) === 2
    ? validateActualBusinessDate(body.actual_end_date, '实际完成时间', today)
    : null
}

function resolveTaskStatusFields(old, target, body = {}) {
  const status = Number(target)
  return {
    actualEndDate: status === 2
      ? body.actual_end_date
      : Number(old.status) === 2 && [3, 4].includes(status)
        ? old.actual_end_date || null
        : null,
    suspendDate: status === 3 ? body.suspend_date : null,
    suspendReason: status === 3 ? String(body.suspend_reason || '').trim() : null,
    closeDate: status === 4 ? body.close_date : null,
    closeReason: status === 4 ? String(body.close_reason || '').trim() : null,
  }
}

function calculateTaskOverdue(date, status, today) {
  return calculateOverdue('task', { date, status }, today).isOverdue
}

function canCompleteParent(completed, total) {
  return Number(completed) === Number(total)
}

async function getSubtaskCompletion(database, parentId) {
  const { total, completed } = await database.prepare(`SELECT COUNT(*)::INTEGER total,
    COUNT(*) FILTER (WHERE status = 2)::INTEGER completed
    FROM pms_task WHERE parent_task_id = ? AND is_deleted = 0 AND status <> 4`).get(parentId)
  return { total, incompleteCount: total - completed, canComplete: canCompleteParent(completed, total) }
}

async function validateTaskHierarchyChange(database, task, target) {
  if (!task.parent_task_id && target === 2) {
    const { canComplete, incompleteCount } = await getSubtaskCompletion(database, task.id)
    if (!canComplete) return `主任务下还有 ${incompleteCount} 个未完成子任务，不能完成主任务`
  }
  if (task.parent_task_id && Number(task.parent_status) === 2 && target !== 2) {
    return '主任务已完成，请先调整主任务状态'
  }
  return null
}

function validateSubtaskParent(parent) {
  if (parent?.parent_task_id) return '父任务必须是主任务'
  if (Number(parent?.status) === 2) return '已完成的主任务不能新增子任务'
  return null
}

module.exports = { allowedTaskStatuses, validateTaskStatusChange, resolveTaskStatusFields, calculateTaskOverdue, canCompleteParent, getSubtaskCompletion, validateTaskHierarchyChange, validateSubtaskParent }
