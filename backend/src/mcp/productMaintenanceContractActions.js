const crypto = require('node:crypto')
const controller = require('../controllers/productMaintenanceContractController')
const { MAINTENANCE_CONTRACT_STATUS_LABELS, deriveContractStatus, validateContractAttachmentCount, validateContractDates } = require('../services/productMaintenanceContractRules')
const { getShanghaiDateText } = require('../utils/date')
const { validateAttachmentFile } = require('../services/projectContractAttachmentService')

const prefix = 'product_maintenance_contract_'
const handles = name => name.startsWith(prefix)
const fields = ['contract_code', 'contract_name', 'supplier_id', 'signed_date', 'service_start_date', 'service_end_date', 'contract_amount', 'remark']
const body = args => Object.fromEntries(fields.filter(field => args[field] !== undefined).map(field => [field, args[field]]))
// Native controllers receive multer's latin1 file names and decode them once.
const nativeFile = file => ({ ...file, originalname: Buffer.from(file.originalname, 'utf8').toString('latin1') })
const params = args => ({ id: args.product_id, contractId: args.contract_id })
const actions = {
  [`${prefix}create`]: [controller.create, (args, files) => ({ params: params(args), body: body(args), files: files.map(nativeFile) })],
  [`${prefix}update`]: [controller.update, args => ({ params: params(args), body: body(args) })],
  [`${prefix}terminate`]: [controller.terminate, args => ({ params: params(args), body: { termination_date: args.termination_date, termination_reason: args.termination_reason } })],
  [`${prefix}delete`]: [controller.remove, args => ({ params: params(args) })],
  [`${prefix}attachment_upload`]: [controller.uploadAttachment, (args, file) => ({ params: params(args), file: nativeFile(file) })],
  [`${prefix}attachment_delete`]: [controller.deleteAttachment, args => ({ params: { ...params(args), attachmentId: args.attachment_id } })],
}
const updateSpec = {
  sql: `SELECT contract_code,contract_name,supplier_id,signed_date,service_start_date,service_end_date,contract_amount,remark
    FROM pms_product_maintenance_contract WHERE id=? AND product_id=? AND is_deleted=0`,
  params: args => [args.contract_id, args.product_id], fields,
}
function invalid(field, message, code = 'MCP_BUSINESS_VALIDATION') {
  const error = new Error(message)
  error.code = code
  error.fieldErrors = { [field]: message }
  return error
}
async function contractRow(args, database) {
  const row = await database.prepare(`SELECT c.*,p.name product_name,p.owner_id,
      EXISTS(SELECT 1 FROM pms_product_maintenance_contract successor WHERE successor.previous_contract_id=c.id AND successor.is_deleted=0) has_successor,
      (SELECT COUNT(*)::INTEGER FROM pms_product_maintenance_contract_attachment a WHERE a.contract_id=c.id AND a.is_deleted=0) attachment_count
    FROM pms_product_maintenance_contract c JOIN pms_product p ON p.id=c.product_id AND p.is_deleted=0
    WHERE c.id=? AND c.product_id=? AND c.is_deleted=0`).get(args.contract_id, args.product_id)
  if (!row) throw invalid('contract_id', '产品运维合同不存在或不属于该产品', 'MCP_NOT_FOUND')
  return row
}
async function loadTarget(name, args, database) {
  if (name === `${prefix}create`) {
    const product = await database.prepare('SELECT id,name,owner_id FROM pms_product WHERE id=? AND is_deleted=0').get(args.product_id)
    if (!product) throw invalid('product_id', '产品不存在', 'MCP_NOT_FOUND')
    const previous = await database.prepare(`SELECT id,contract_name,service_end_date,termination_date FROM pms_product_maintenance_contract
      WHERE product_id=? AND is_deleted=0 ORDER BY service_start_date DESC,id DESC LIMIT 1`).get(args.product_id)
    return { type: 'product_maintenance_contract', id: null, name: args.contract_name,
      current: { product_id: product.id, product_name: product.name, owner_id: product.owner_id, previous_contract_id: previous?.id ?? null },
      ...(previous ? { predecessor: { id: previous.id, name: previous.contract_name, effective_end_date: previous.termination_date || previous.service_end_date } } : {}) }
  }
  const row = await contractRow(args, database)
  const current = Object.fromEntries(['product_id', 'product_name', 'owner_id', 'previous_contract_id', ...fields, 'termination_date', 'termination_reason', 'has_successor', 'attachment_count'].map(field => [field, row[field]]))
  current.status = deriveContractStatus(row, getShanghaiDateText())
  current.status_label = MAINTENANCE_CONTRACT_STATUS_LABELS[current.status]
  if (!name.includes('_attachment_')) return { type: 'product_maintenance_contract', id: row.id, name: row.contract_name, current }
  const parent = { id: row.id, name: row.contract_name }
  if (name.endsWith('_upload')) return { type: 'product_maintenance_contract_attachment', id: row.id, name: row.contract_name, current, contract: parent }
  const attachment = await database.prepare('SELECT id,original_name FROM pms_product_maintenance_contract_attachment WHERE id=? AND contract_id=? AND is_deleted=0').get(args.attachment_id, args.contract_id)
  if (!attachment) throw invalid('attachment_id', '产品运维合同附件不存在或归属不正确', 'MCP_NOT_FOUND')
  return { type: 'product_maintenance_contract_attachment', id: attachment.id, name: attachment.original_name, current,
    contract: parent, attachment: { id: attachment.id, name: attachment.original_name } }
}
async function validate(name, args, database, files) {
  const row = name === `${prefix}create` ? undefined : await contractRow(args, database)
  if (name === `${prefix}create` || name === `${prefix}update`) {
    const count = name.endsWith('_create') ? files?.length || 0 : row.attachment_count
    const countError = validateContractAttachmentCount(count)
    if (countError || count > 10) throw invalid('attachments', countError || '一份合同最多上传10个附件')
    let failure
    const res = { status() { return this }, json(value) { failure = value; return this } }
    const validated = await controller.validateContract(res, args.product_id, body(args), row, database)
    if (!validated) {
      const fieldErrors = Object.fromEntries(Object.entries(failure?.fieldErrors || {}).map(([field, value]) => [field, Array.isArray(value) ? value.join('；') : String(value)]))
      const error = invalid(Object.keys(fieldErrors)[0] || 'product_id', Object.values(fieldErrors)[0] || failure?.message || '产品运维合同校验失败')
      if (Object.keys(fieldErrors).length) error.fieldErrors = fieldErrors
      throw error
    }
  }
  if (name === `${prefix}terminate`) {
    if (row.termination_date) throw invalid('contract_id', '运维合同已终止')
    if (row.has_successor) throw invalid('contract_id', '已续签合同不能终止')
    const message = validateContractDates({ serviceStartDate: row.service_start_date, serviceEndDate: row.service_end_date,
      terminationDate: args.termination_date, terminationReason: args.termination_reason })
    if (message) throw invalid(message.includes('原因') ? 'termination_reason' : 'termination_date', message)
  }
  if (name === `${prefix}delete` && row.has_successor) throw invalid('contract_id', '已有续签合同，不能删除历史合同')
  if (name === `${prefix}attachment_upload` && row.attachment_count >= 10) throw invalid('file_name', '一份合同最多上传10个附件')
  if (name === `${prefix}attachment_delete`) {
    await loadTarget(name, args, database)
    if (row.attachment_count <= 1) throw invalid('attachment_id', '合同附件至少保留1个')
  }
}
async function lock(args, database) {
  return controller.lockMaintenanceContractScope(args.product_id, database)
}
const fileState = file => ({ version: 1, size: file.buffer.length, sha256: crypto.createHash('sha256').update(file.buffer).digest('hex') })
async function prepareFiles(args, ticket, readFile) {
  if (!Array.isArray(args.attachments) || args.attachments.length < 1 || args.attachments.length > 10) throw invalid('attachments', '新增合同须提供1至10个附件')
  const preview = typeof ticket?.preview === 'string' ? JSON.parse(ticket.preview) : ticket?.preview
  const baseline = preview?._fileState
  if (ticket && (baseline?.version !== 2 || !Array.isArray(baseline.files) || baseline.files.length !== args.attachments?.length)) {
    throw invalid('attachments', '新增合同确认号缺少附件内容校验依据，请重新预览', 'MCP_CONFIRMATION_ARGUMENTS_CHANGED')
  }
  const files = []
  for (const [index, attachment] of (args.attachments || []).entries()) {
    let file
    try { file = await readFile(attachment); validateAttachmentFile(file) }
    catch (error) {
      const field = Object.keys(error.fieldErrors || {})[0] || (/文件名/.test(error.message) ? 'file_name' : 'file_url')
      throw invalid(`attachments.${index}.${field}`, error.message)
    }
    if (ticket) {
      const state = fileState(file)
      const saved = baseline.files[index]
      if (state.size !== saved?.size || state.sha256 !== saved?.sha256) throw invalid(`attachments.${index}.file_url`, '文件内容与已确认版本不一致', 'MCP_DATA_CHANGED')
    }
    files.push(file)
  }
  return files
}
async function verify(name, args, database, data) {
  const contractId = name === `${prefix}create` ? data?.id : args.contract_id
  const row = await database.prepare(`SELECT id,is_deleted,contract_code,contract_name,supplier_id,signed_date,service_start_date,service_end_date,contract_amount,remark,termination_date,termination_reason,
    (SELECT COUNT(*)::INTEGER FROM pms_product_maintenance_contract_attachment a WHERE a.contract_id=c.id AND a.is_deleted=0) attachment_count
    FROM pms_product_maintenance_contract c WHERE id=? AND product_id=?`).get(contractId, args.product_id)
  const deleted = name === `${prefix}delete`
  let valid = row && Number(row.is_deleted) === (deleted ? 1 : 0)
  if (deleted) valid = valid && row.attachment_count === 0
  if (name === `${prefix}create` || name === `${prefix}update`) {
    valid = valid && row.attachment_count >= 1 && fields.every(field => args[field] === undefined
      || (field === 'contract_amount' || field === 'supplier_id' ? Number(row[field]) === Number(args[field]) : String(row[field] ?? '').trim() === String(args[field] ?? '').trim()))
  }
  if (name === `${prefix}terminate`) valid = valid && row.termination_date === args.termination_date && row.termination_reason === args.termination_reason.trim()
  const attachmentId = name.includes('_attachment_') ? name.endsWith('_upload') ? data?.id : args.attachment_id : undefined
  if (attachmentId !== undefined) {
    const attachment = await database.prepare('SELECT id,is_deleted,original_name FROM pms_product_maintenance_contract_attachment WHERE id=? AND contract_id=?').get(attachmentId, contractId)
    valid = valid && attachment && Number(attachment.is_deleted) === (name.endsWith('_delete') ? 1 : 0) && row.attachment_count >= 1
  }
  if (!valid) { const error = new Error('产品运维合同执行后回查不一致'); error.code = 'MCP_RESULT_VERIFICATION_FAILED'; throw error }
  return { verified: true, type: 'product_maintenance_contract', productId: Number(args.product_id), contractId: Number(contractId),
    ...(attachmentId !== undefined ? { attachmentId: Number(attachmentId), attachmentActive: !name.endsWith('_delete') } : {}),
    active: !deleted, attachmentCount: row.attachment_count }
}
module.exports = { handles, actions, updateSpec, loadTarget, validate, lock, prepareFiles, verify, fileState }
