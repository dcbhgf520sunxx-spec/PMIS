const shared = require('../../../shared/sidm-form-layouts.json')

const controls = new Set(['operation', 'mode', 'confirmation_id', 'idempotency_key'])
// Unlisted identifiers describe the operation target, rather than editable form fields.
const contextFields = new Set(['id', 'ids', 'product_id', 'project_id', 'stage_id', 'item_id', 'contract_id',
  'payment_id', 'attachment_id', 'file_id', 'target_type', 'target_id', 'follow_up_id', 'business_type', 'business_id', 'parent_id', 'moved_id'])

function operationFormLayout(command, schema) {
  const layout = shared.forms[shared.operations[command]]
  if (!layout) throw new Error(`MCP 操作缺少共享表单布局：${command}`)
  const seen = new Set()
  const sections = layout.sections.map(section => ({
    title: section.title,
    fields: section.fields.filter(field => {
      if (!Object.hasOwn(schema.properties, field) || controls.has(field) || seen.has(field)) return false
      seen.add(field)
      return true
    }),
  })).filter(section => section.fields.length)
  const remaining = Object.keys(schema.properties).filter(field => !seen.has(field) && !controls.has(field) && !contextFields.has(field))
  if (remaining.length) sections.push({ title: '补充信息', fields: remaining })
  return { sections }
}

module.exports = { operationFormLayout }
