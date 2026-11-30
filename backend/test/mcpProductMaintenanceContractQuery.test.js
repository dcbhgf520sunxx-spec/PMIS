const assert = require('node:assert/strict')
const test = require('node:test')
const { AjvJsonSchemaValidator } = require('@modelcontextprotocol/sdk/validation/ajv')
const db = require('../src/db')
const { filterToolsForContext, getCommandDefinition, getPublicToolDefinition, resolvePublicTool } = require('../src/mcp/catalog')
const { validateToolArguments } = require('../src/mcp/dispatcher')
const { buildGlobalSearchPlan, dispatchQueryTool } = require('../src/mcp/queryTools')
const { MAINTENANCE_CONTRACT_STATUS_LABELS } = require('../src/services/productMaintenanceContractRules')

const context = { user: { id: 7 }, allowedMenuPaths: new Set(['/products']) }
const validator = new AjvJsonSchemaValidator()

test('运维合同状态规则导出统一中文标签，查询与Action共享同一口径', () => {
  assert.deepEqual(MAINTENANCE_CONTRACT_STATUS_LABELS, {
    pending: '待生效', active: '生效中', expired: '已到期', renewed: '已续签', terminated: '已终止', unknown: '未知状态',
  })
})

test('终止合同公开工具与内部命令标记危险操作，执行回查Schema兼容既有附件回查', () => {
  const internal = getCommandDefinition('product_maintenance_contract_terminate', 'action')
  const tool = getPublicToolDefinition('product_maintenance_contract_flow', 'action')
  assert.equal(internal.annotations.destructiveHint, true)
  assert.equal(tool.annotations.destructiveHint, true)
  const verify = tool.outputSchema.properties.verification
  assert.ok(verify)
  const validate = validator.getValidator(tool.outputSchema)
  for (const verification of [
    { verified: true, type: 'product_maintenance_contract', productId: 1, contractId: 4, active: true, attachmentCount: 2 },
    { verified: true, type: 'attachment_deleted', businessType: 'task', businessId: 1, attachmentId: 2, active: false },
  ]) assert.equal(validate({ verification }).valid, true)
  assert.equal(validate({ verification: { verified: 'true', type: 'product_maintenance_contract' } }).valid, false)
})

test('产品权限独立发现运维合同查询、详情和三组操作，供应商选项不开放其他档案', () => {
  const query = filterToolsForContext({ ...context, endpointType: 'query' })
  const action = filterToolsForContext({ ...context, endpointType: 'action' })
  assert.ok(query.some(tool => tool.name === 'product_maintenance_contract_search'))
  assert.deepEqual(query.find(tool => tool.name === 'business_get').inputSchema.properties.domain.enum,
    ['product', 'product_maintenance_contract'])
  assert.deepEqual(query.find(tool => tool.name === 'business_history').inputSchema.properties.domain.enum, ['product'])
  assert.deepEqual(query.find(tool => tool.name === 'business_options').inputSchema.properties.option_type.enum, ['user', 'supplier'])
  for (const name of ['product_maintenance_contract_manage', 'product_maintenance_contract_flow', 'product_maintenance_contract_attachment_manage']) {
    assert.ok(action.some(tool => tool.name === name), name)
    assert.equal(filterToolsForContext({ endpointType: 'action', allowedMenuPaths: new Set(['/projects']) })
      .some(tool => tool.name === name), false)
  }
  assert.deepEqual(resolvePublicTool('business_get', { domain: 'product_maintenance_contract', target_id: 41 }, 'query'),
    { name: 'product_maintenance_contract_get', args: { id: 41 } })
  validateToolArguments(getCommandDefinition('product_maintenance_contract_get', 'query'), { id: 41 })
  assert.ok(buildGlobalSearchPlan({ keyword: '运维' }, context).some(item => item.name === 'product_maintenance_contract_search'
    && item.args.keyword === '运维'))
})

test('运维合同 Schema 描述派生状态、日期、目标和部分更新并保持统一错误分支', () => {
  const search = getPublicToolDefinition('product_maintenance_contract_search', 'query')
  assert.ok(search)
  assert.deepEqual(search.inputSchema.properties.status.enum, ['pending', 'active', 'expired', 'renewed', 'terminated'])
  validateToolArguments(search, { status: 'active', service_end_date_to: '2026-12-31', sort_field: 'service_end_date' })
  assert.throws(() => validateToolArguments(search, { status: 1 }), error => error.code === 'MCP_ARGUMENT_INVALID')
  for (const field of ['status_label', 'product_id', 'previous_contract_id', 'allowed_operations']) {
    assert.ok(search.outputSchema.properties.items.items.properties[field], field)
  }
  const create = getCommandDefinition('product_maintenance_contract_create', 'action')
  assert.deepEqual(create.inputSchema.required, ['mode', 'product_id', 'contract_code', 'contract_name', 'supplier_id',
    'signed_date', 'service_start_date', 'service_end_date', 'contract_amount', 'attachments', 'idempotency_key'])
  assert.equal(create.inputSchema.properties.attachments.minItems, 1)
  assert.equal(create.inputSchema.properties.attachments.maxItems, 10)
  assert.deepEqual(create.inputSchema.properties.attachments.items.required, ['file_name', 'file_url'])
  const update = getCommandDefinition('product_maintenance_contract_update', 'action')
  validateToolArguments(update, { mode: 'preview', product_id: 1, contract_id: 41, remark: '仅修改备注' })
  assert.throws(() => validateToolArguments(update, { mode: 'preview', product_id: 1, contract_id: 41 }), error => error.code === 'MCP_ARGUMENT_INVALID')
  assert.equal(update.inputSchema.properties.contract_code.maxLength, 100)
  const terminate = getCommandDefinition('product_maintenance_contract_terminate', 'action')
  assert.equal(terminate.inputSchema.properties.termination_date.format, 'date')
  assert.equal(terminate.inputSchema.properties.termination_reason.maxLength, 500)
  const detail = getPublicToolDefinition('business_get', 'query').outputSchema.properties
  assert.ok(detail.allowed_operations)
  assert.ok(detail.attachments.items.properties.resource_uri)
  const upload = getCommandDefinition('product_maintenance_contract_attachment_upload', 'action')
  assert.equal(upload.inputSchema.properties.file_url.format, 'uri')
  for (const [name, operation, command] of [
    ['product_maintenance_contract_manage', 'delete', 'product_maintenance_contract_delete'],
    ['product_maintenance_contract_flow', 'terminate', 'product_maintenance_contract_terminate'],
    ['product_maintenance_contract_attachment_manage', 'upload', 'product_maintenance_contract_attachment_upload'],
  ]) {
    assert.equal(resolvePublicTool(name, { operation, product_id: 1, contract_id: 41 }, 'action').name, command)
    assert.equal(validator.getValidator(getPublicToolDefinition(name, 'action').outputSchema)(
      { error: { code: 'MCP_ARGUMENT_INVALID', message: '参数错误' } }).valid, true)
  }
})

test('运维合同搜索保留产品、供应商、状态日期筛选及稳定分页排序', async () => {
  const calls = []
  const database = { prepare(sql) { return {
    async get(...params) { calls.push({ sql, params }); return { total: 1 } },
    async all(...params) { calls.push({ sql, params }); return [{ id: 41, product_id: 1, product_owner_id: 7,
      service_start_date: '2026-01-01', service_end_date: '2026-12-31', has_successor: false, attachment_count: 2 }] },
  } } }
  const result = await dispatchQueryTool('product_maintenance_contract_search', {
    product_id: 1, supplier_id: 2, keyword: '运维', status: 'active', signed_date_from: '2026-01-01',
    service_end_date_to: '2026-12-31', sort_field: 'service_end_date', sort_order: 'asc', page: 2, page_size: 5,
  }, context, { database, now: new Date('2026-06-15T00:00:00Z') })
  assert.equal(result.items[0].status, 'active')
  assert.equal(result.items[0].status_label, '生效中')
  assert.ok(result.items[0].allowed_operations.includes('terminate'))
  assert.equal(result.total, 1)
  assert.equal(result.page, 2)
  assert.equal(result.pageSize, 5)
  for (const { sql, params } of calls) {
    assert.match(sql, /c\.product_id = \?/)
    assert.match(sql, /c\.supplier_id = \?/)
    assert.match(sql, /c\.signed_date >= \?/)
    assert.match(sql, /c\.service_end_date <= \?/)
    assert.match(sql, /status = \?/)
    for (const value of [1, 2, '%运维%', 'active', '2026-01-01', '2026-12-31']) assert.ok(params.includes(value), value)
  }
  assert.match(calls[1].sql, /ORDER BY c\.service_end_date ASC, c\.id ASC LIMIT \? OFFSET \?/)
  assert.deepEqual(calls[1].params.slice(-2), [5, 5])
})

test('合同 ID 详情复用原生查询并返回安全附件地址，续签历史不可删除或终止', async (t) => {
  const previous = db.prepare
  t.after(() => { db.prepare = previous })
  const calls = []
  db.prepare = (sql) => ({
    async get(...params) {
      calls.push({ sql, params })
      if (!sql.includes('contract.*')) return { product_id: 9, product_owner_id: 7 }
      return { id: 41, product_id: 9, product_name: '系统产品', contract_name: '历史合同', has_successor: true,
        service_start_date: '2025-01-01', service_end_date: '2025-12-31', rawfile: 'never-return' }
    },
    async all() { return [{ id: 21, contract_id: 41, original_name: '合同.pdf', mime_type: 'application/pdf', file_size: 50,
      storage_name: 'secret-key', oss_response: { secret: 'never-return' } }] },
    async run() { throw new Error('只读查询不得写入') },
  })
  const result = await dispatchQueryTool('product_maintenance_contract_get', { id: 41 }, context,
    { createDownloadUrl: (uri, userId) => `https://files.example.test/${userId}?uri=${encodeURIComponent(uri)}` })
  assert.equal(result.status, 'renewed')
  assert.equal(result.status_label, '已续签')
  assert.equal(result.allowed_operations.includes('terminate'), false)
  assert.equal(result.allowed_operations.includes('delete'), false)
  assert.equal(result.attachments[0].resource_uri, 'pmis://products/9/maintenance-contracts/41/attachments/21')
  assert.match(result.attachments[0].download_url, /^https:\/\/files\.example\.test\/7/)
  assert.deepEqual(calls.find(call => call.sql.includes('contract.*')).params, [9, 41])
  assert.doesNotMatch(JSON.stringify(result), /storage_name|oss_response|base64|rawfile/)
})

test('合同派生状态沿用原生优先级，操作受产品负责人和有效附件数量约束', async () => {
  const rows = [
    { id: 1, service_start_date: '2026-07-01', service_end_date: '2027-01-01', product_owner_id: 7, attachment_count: 1 },
    { id: 2, service_start_date: '2025-01-01', service_end_date: '2025-12-31', product_owner_id: 7, attachment_count: 10 },
    { id: 3, has_successor: true, termination_date: '2025-06-01', product_owner_id: 7, attachment_count: 2 },
    { id: 4, service_start_date: '2026-01-01', service_end_date: '2026-12-31', product_owner_id: 8, attachment_count: 2 },
    { id: 5, product_owner_id: null, attachment_count: 2 },
  ]
  const database = { prepare() { return { async get() { return { total: rows.length } }, async all() { return rows } } } }
  const query = (scope = context) => dispatchQueryTool('product_maintenance_contract_search', {}, scope,
    { database, now: new Date('2026-06-15T00:00:00Z') })
  const result = await query()
  assert.deepEqual(result.items.map(row => row.status), ['pending', 'expired', 'terminated', 'active', 'unknown'])
  assert.equal(result.items[0].allowed_operations.includes('attachment_delete'), false)
  assert.equal(result.items[1].allowed_operations.includes('attachment_upload'), false)
  assert.equal(result.items[2].allowed_operations.includes('terminate'), false)
  assert.deepEqual(result.items[3].allowed_operations, [])
  assert.deepEqual((await query({ ...context, user: {} })).items[4].allowed_operations, [])
})
