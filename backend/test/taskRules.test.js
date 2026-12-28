const test = require('node:test')
const assert = require('node:assert/strict')
const {
  allowedTaskStatuses,
  validateTaskStatusChange,
  resolveTaskStatusFields,
  calculateTaskOverdue,
  canCompleteParent,
  validateTaskHierarchyChange,
} = require('../src/services/taskRules')

test('任务暂停后可以恢复到任意其他状态', () => {
  assert.deepEqual(allowedTaskStatuses(0), [1, 3, 4])
  assert.deepEqual(allowedTaskStatuses(1), [2, 3, 4])
  assert.deepEqual(allowedTaskStatuses(2), [3, 4])
  assert.deepEqual(allowedTaskStatuses(3, 1), [0, 1, 2, 4])
})

test('完成和暂停要求对应时间', () => {
  assert.equal(validateTaskStatusChange(2, {}), '请填写实际完成时间')
  assert.equal(validateTaskStatusChange(3, {}), '请填写暂停时间')
  assert.equal(validateTaskStatusChange(3, { suspend_date: '2026-07-13' }), '请填写暂停原因')
  assert.equal(validateTaskStatusChange(3, { suspend_date: '2026-07-13', suspend_reason: '原'.repeat(201) }), '暂停原因最多200字符')
  assert.equal(validateTaskStatusChange(3, { suspend_date: '2026-07-13', suspend_reason: ' 等待资源 ' }), null)
  assert.equal(validateTaskStatusChange(2, { actual_end_date: '2026-07-13' }, '2026-07-13'), null)
  assert.equal(validateTaskStatusChange(2, { actual_end_date: '2026-07-32' }, '2026-07-13'), '实际完成时间格式不正确，请使用YYYY-MM-DD')
  assert.equal(validateTaskStatusChange(2, { actual_end_date: '2026-07-14' }, '2026-07-13'), '实际完成时间不能晚于今天（2026-07-13）')
})

test('暂停任务恢复时按目标状态清理时间字段', () => {
  assert.deepEqual(resolveTaskStatusFields({ status: 2, actual_end_date: '2026-01-01', suspend_date: null, suspend_reason: null }, 3, { suspend_date: '2026-07-13', suspend_reason: ' 等待资源 ' }), {
    actualEndDate: '2026-01-01', suspendDate: '2026-07-13', suspendReason: '等待资源', closeDate: null, closeReason: null
  })
  const paused = { status: 3, actual_end_date: '2026-01-01', suspend_date: '2026-07-13', suspend_reason: '等待资源' }
  assert.deepEqual(resolveTaskStatusFields(paused, 1, {}), {
    actualEndDate: null, suspendDate: null, suspendReason: null, closeDate: null, closeReason: null
  })
  assert.deepEqual(resolveTaskStatusFields(paused, 2, { actual_end_date: '2026-07-14' }), {
    actualEndDate: '2026-07-14', suspendDate: null, suspendReason: null, closeDate: null, closeReason: null
  })
})

test('完成或暂停不逾期', () => {
  assert.equal(calculateTaskOverdue('2000-01-01', 2), 0)
  assert.equal(calculateTaskOverdue('2000-01-01', 3), 0)
  assert.equal(calculateTaskOverdue('2999-01-01', 1), 0)
  assert.equal(calculateTaskOverdue('2000-01-01', 1), 1)
})

test('主任务按未关闭子任务判断能否完成', () => {
  assert.equal(canCompleteParent(2, 3), false)
  assert.equal(canCompleteParent(3, 3), true)
  assert.equal(canCompleteParent(0, 0), true)
})

test('主任务完成后，已关闭子任务不能恢复为待办，已完成子任务仍不可变更', async () => {
  const child = { parent_task_id: 1, parent_status: 2, status: 4 }
  for (const target of [0, 1, 3]) {
    assert.match(await validateTaskHierarchyChange(null, child, target), /主任务已完成/)
  }
  assert.equal(await validateTaskHierarchyChange(null, child, 2), null)
  assert.match(await validateTaskHierarchyChange(null, { ...child, status: 2 }, 4), /主任务已完成/)
  assert.equal(await validateTaskHierarchyChange(null, { ...child, parent_status: 1 }, 1), null)
})
