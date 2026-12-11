const shared = require('../../../shared/sidm-form-layouts.json')
const { DEFAULT_PRIORITY } = require('../services/priorityRules')

const controls = new Set(['operation', 'mode', 'confirmation_id', 'idempotency_key'])
// Unlisted identifiers describe the operation target, rather than editable form fields.
const contextFields = new Set(['id', 'ids', 'product_id', 'project_id', 'stage_id', 'item_id', 'contract_id',
  'payment_id', 'attachment_id', 'file_id', 'target_type', 'target_id', 'follow_up_id', 'template_id', 'business_type', 'business_id', 'parent_id', 'moved_id'])

const projectContext = {
  label: '所属项目',
  readOnly: true,
  lookup: { tool: 'business_get', domain: 'project', targetField: 'project_id', idKey: 'id', labelKey: 'name' },
}
const defaultPriorityContext = { priority: { label: '优先级', readOnly: true, value: DEFAULT_PRIORITY, valueLabel: '低' } }
const currentPriorityContext = {
  priority: { label: '优先级', readOnly: true, record: { valueKey: 'priority', labelKey: 'priority_label' } },
}
const operationContexts = {
  project_create: defaultPriorityContext,
  project_update: currentPriorityContext,
  task_create: defaultPriorityContext,
  task_create_subtask: defaultPriorityContext,
  task_update: currentPriorityContext,
  requirement_create: defaultPriorityContext,
  requirement_update: currentPriorityContext,
  stage_create: { project_id: projectContext },
  stage_item_create: {
    project_id: projectContext,
    stage_id: {
      label: '所属阶段',
      readOnly: true,
      lookup: { tool: 'business_get', domain: 'stage_plan', targetField: 'project_id', listKey: 'stages', idKey: 'id', labelKey: 'name' },
    },
  },
  contract_create: { project_id: projectContext },
  payment_create: {
    project_id: projectContext,
    stage_id: {
      label: '合同付款阶段',
      readOnly: true,
      lookup: { tool: 'business_get', domain: 'contract', targetField: 'project_id', listKey: 'stages', idKey: 'id', labelKey: 'stage_name' },
    },
  },
}

function operationFormLayout(command, schema) {
  const layout = shared.forms[shared.operations[command]]
  if (!layout) throw new Error(`MCP 操作缺少共享表单布局：${command}`)
  const context = operationContexts[command] || {}
  const parentFields = Object.keys(context).filter(field => context[field].lookup)
  const seen = new Set(parentFields)
  const sections = layout.sections.map(section => ({
    title: section.title,
    fields: section.fields.filter(field => {
      // A shared attachment slot may be handled by a separate attachment operation.
      const supported = field === 'attachments' || Object.hasOwn(schema.properties, field) || Object.hasOwn(context, field)
      if (!supported || controls.has(field) || seen.has(field)) return false
      seen.add(field)
      return true
    }),
  })).filter(section => section.fields.length)
  const remaining = Object.keys(schema.properties).filter(field => !seen.has(field) && !controls.has(field) && !contextFields.has(field))
  if (remaining.length) sections.push({ title: '补充信息', fields: remaining })
  if (parentFields.length) sections.unshift({ title: '归属信息', fields: parentFields })
  const form = { sections }
  if (Object.keys(context).length) form.context = context
  if (layout.paymentStages) form.paymentStages = layout.paymentStages
  return form
}

module.exports = { operationFormLayout }
