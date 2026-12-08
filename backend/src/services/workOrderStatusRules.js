const { validateActualBusinessDate } = require('./actualBusinessDateRules')
const { BUSINESS_FIELD_LIMITS } = require('./businessFieldRules')

const WORK_ORDER_STATUS_TRANSITIONS = {
  0: [1, 2, 4, 3],
  1: [2, 4, 3],
  2: [4, 5, 3],
  3: [0, 1, 2, 4],
  4: [0, 1, 2, 3],
  5: [2]
}

function allowedWorkOrderStatuses(status) {
  return WORK_ORDER_STATUS_TRANSITIONS[Number(status)] || []
}

function normalizeWorkOrderResultDesc(value) {
  // Older edits could turn a database NULL into the literal text "null".
  return value === 'null' ? null : value
}

function resolveWorkOrderResultFields(status, body = {}, old = {}) {
  const target = Number(status)
  const previousResultDesc = normalizeWorkOrderResultDesc(old.result_desc) || null
  if (target === 3) {
    return { resolveDate: old.resolve_date || null, closeDate: body.close_date || null, closeReason: String(body.close_reason || '').trim(), resultDesc: previousResultDesc, suspendDate: null, suspendReason: null }
  }
  if (target === 5) {
    return {
      resolveDate: old.resolve_date || null,
      closeDate: Number(old.status) === 3 ? null : old.close_date || null,
      closeReason: null,
      resultDesc: previousResultDesc,
      suspendDate: null,
      suspendReason: null,
      activationReason: String(body.activation_reason || '').trim()
    }
  }
  if (target === 4) {
    return {
      resolveDate: old.resolve_date || null,
      closeDate: Number(old.status) === 3 ? null : old.close_date || null,
      closeReason: null,
      resultDesc: previousResultDesc,
      suspendDate: body.suspend_date || null,
      suspendReason: String(body.suspend_reason || '').trim()
    }
  }
  if (target === 2) {
    return {
      resolveDate: body.resolve_date || null,
      closeDate: Number(old.status) === 3 ? null : old.close_date || null,
      closeReason: null,
      resultDesc: normalizeWorkOrderResultDesc(String(body.result_desc ?? '').trim()) || null,
      suspendDate: null,
      suspendReason: null
    }
  }
  return {
    resolveDate: null,
    closeDate: Number(old.status) === 3 ? null : old.close_date || null,
    closeReason: null,
    resultDesc: null,
    suspendDate: null,
    suspendReason: null
  }
}

function validateWorkOrderResultFields(status, values, today) {
  const target = Number(status)
  if (target === 5 && !values.activationReason) return '激活工单时必须填写激活原因'
  if (target === 5 && values.activationReason.length > BUSINESS_FIELD_LIMITS.activationReason) return `激活原因不能超过${BUSINESS_FIELD_LIMITS.activationReason}字`
  if (target === 2 && (!values.resolveDate || !values.resultDesc)) {
    return '标记为已解决时必须填写实际修复时间和处置结果'
  }
  if (target === 2) return validateActualBusinessDate(values.resolveDate, '实际修复时间', today) || ''
  if (target === 4 && !values.suspendDate) return '暂停工单时必须填写暂停时间'
  if (target === 4 && !values.suspendReason) return '暂停工单时必须填写暂停原因'
  if (target === 4 && values.suspendReason.length > BUSINESS_FIELD_LIMITS.pauseReason) return `暂停原因不能超过${BUSINESS_FIELD_LIMITS.pauseReason}字`
  if (target === 3 && !values.closeDate) return '关闭工单时必须填写关闭时间'
  if (target === 3 && !values.closeReason) return '关闭工单时必须填写关闭原因'
  if (target === 3 && values.closeReason.length > BUSINESS_FIELD_LIMITS.pauseReason) return `关闭原因不能超过${BUSINESS_FIELD_LIMITS.pauseReason}字`
  if (target === 3) return validateActualBusinessDate(values.closeDate, '关闭时间', today) || ''
  return ''
}

function validateWorkOrderEditActualDate(body = {}, today) {
  return validateActualBusinessDate(body.resolve_date, '实际修复时间', today) || ''
}

function resolveWorkOrderActivationReason(status, body = {}, old = {}) {
  const target = Number(status)
  if (target === 0 || target === 1) return null
  if (target === 5) return String(body.activation_reason || '').trim()
  return old.activation_reason || null
}

module.exports = {
  WORK_ORDER_STATUS_TRANSITIONS,
  allowedWorkOrderStatuses,
  normalizeWorkOrderResultDesc,
  resolveWorkOrderResultFields,
  resolveWorkOrderActivationReason,
  validateWorkOrderResultFields,
  validateWorkOrderEditActualDate
}
