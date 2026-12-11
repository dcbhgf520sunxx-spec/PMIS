const assert = require('node:assert/strict')
const test = require('node:test')
const { ToolSchema } = require('@modelcontextprotocol/sdk/types.js')
const { getCommandDefinition, getPublicToolDefinition, filterToolsForContext, publicToolCatalog, resolvePublicTool } = require('../src/mcp/catalog')
const { validateToolArguments } = require('../src/mcp/dispatcher')
const { operationFormLayout } = require('../src/mcp/formLayouts')
const { createMcpServer } = require('../src/mcp/createServer')
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js')

const linkedAttachmentLayouts = [
  ['project_manage', ['create', 'update'], '基本信息', 'description'],
  ['requirement_manage', ['update'], '基本信息', 'priority'],
  ['task_manage', ['create', 'create_subtask', 'update'], '基本信息', 'priority'],
  ['bug_manage', ['create', 'update'], '基本信息', 'severity'],
  ['work_order_manage', ['create', 'update'], '基本信息', 'follower_id'],
  ['contract_manage', ['create', 'update'], '合同信息', 'remark'],
  ['product_maintenance_contract_manage', ['update'], '合同信息', 'remark'],
]

test('产品 create/edit 随公开工具提供原生基本信息顺序，且元数据不会变成业务输入', () => {
  const tool = getPublicToolDefinition('product_manage', 'action')
  for (const operation of ['create', 'update']) {
    const branch = tool.inputSchema.oneOf.find(item => item.properties.operation.const === operation)
    assert.deepEqual(branch['x-sidm-form']?.sections, [
      { title: '基本信息', fields: ['name', 'owner_id', 'description'] },
    ])
    assert.equal(branch.properties['x-sidm-form'], undefined)
  }
  const args = { operation: 'create', mode: 'preview', name: '产品', owner_id: 1, idempotency_key: 'form-layout-readonly' }
  assert.doesNotThrow(() => validateToolArguments(tool, args))
  assert.throws(() => validateToolArguments(tool, { ...args, 'x-sidm-form': {} }), error => error.code === 'MCP_ARGUMENT_INVALID')
})

test('按员工权限发现工具并经过 SDK 后仍保留 operation 的布局，不扩大业务权限', () => {
  const tools = filterToolsForContext({ endpointType: 'action', allowedMenuPaths: new Set(['/products']) })
  const product = ToolSchema.parse(tools.find(item => item.name === 'product_manage'))
  const create = product.inputSchema.oneOf.find(item => item.properties.operation.const === 'create')
  assert.deepEqual(create['x-sidm-form']?.sections[0], { title: '基本信息', fields: ['name', 'owner_id', 'description'] })
  assert.equal(tools.some(item => item.name === 'task_manage'), false)
  assert.equal(filterToolsForContext({ endpointType: 'action', allowedMenuPaths: new Set() }).length, 0)
})

test('子任务及运维合同只投影该操作支持字段，原生附件和禁用优先级不会变成新参数', () => {
  const task = getPublicToolDefinition('task_manage', 'action')
  const create = task.inputSchema.oneOf.find(item => item.properties.operation.const === 'create')
  const subtask = task.inputSchema.oneOf.find(item => item.properties.operation.const === 'create_subtask')
  assert.deepEqual(create['x-sidm-form'].sections, [
    { title: '基本信息', fields: ['name', 'description', 'source_type', 'project_id', 'requirement_id', 'task_type', 'priority', 'attachments'] },
    { title: '处理信息', fields: ['owner_ids', 'start_date', 'expected_end_date'] },
  ])
  assert.equal(create.properties.priority, undefined)
  assert.deepEqual(subtask['x-sidm-form'].sections[0].fields, ['name', 'description', 'parent_id', 'task_type', 'priority', 'attachments'])
  const contract = getPublicToolDefinition('product_maintenance_contract_manage', 'action')
  const createContract = contract.inputSchema.oneOf.find(item => item.properties.operation.const === 'create')
  const editContract = contract.inputSchema.oneOf.find(item => item.properties.operation.const === 'update')
  assert.equal(createContract['x-sidm-form'].sections[0].fields.at(-1), 'attachments')
  assert.equal(createContract.properties.attachments.type, 'array')
  assert.ok(createContract.required.includes('attachments'))
  assert.equal(editContract['x-sidm-form'].sections[0].fields.at(-1), 'attachments')
  assert.equal(editContract.properties.attachments, undefined)
  assert.equal(createContract['x-sidm-form'].sections[0].fields.includes('_reminder'), false)
})

test('新增需求、项目、普通任务和子任务均按原生分组展示一次只读低优先级', () => {
  for (const [tool, operation, after] of [
    ['requirement_manage', 'create', 'product_id'], ['project_manage', 'create', 'owner_id'],
    ['task_manage', 'create', 'task_type'], ['task_manage', 'create_subtask', 'task_type'],
  ]) {
    const branch = getPublicToolDefinition(tool, 'action').inputSchema.oneOf.find(item => item.properties.operation.const === operation)
    const { sections, context } = branch['x-sidm-form']
    const fields = sections.flatMap(section => section.fields)
    assert.equal(fields[fields.indexOf(after) + 1], 'priority', tool + '/' + operation)
    assert.equal(fields.filter(name => name === 'priority').length, 1)
    assert.deepEqual(context.priority, { label: '优先级', readOnly: true, value: 0, valueLabel: '低' })
    assert.equal(branch.properties.priority, undefined)
  }
})

test('普通编辑从当前项目、需求或任务详情展示只读优先级，两阶段均拒绝提交该字段', () => {
  for (const [name, after] of [
    ['project_manage', 'owner_id'], ['requirement_manage', 'product_id'], ['task_manage', 'task_type'],
  ]) {
    const tool = getPublicToolDefinition(name, 'action')
    const update = tool.inputSchema.oneOf.find(branch => branch.properties.operation.const === 'update')
    const { sections, context } = update['x-sidm-form']
    const { fields } = sections.find(section => section.title === '基本信息')
    assert.equal(fields[fields.indexOf(after) + 1], 'priority', name)
    assert.deepEqual(context.priority, {
      label: '优先级', readOnly: true, record: { valueKey: 'priority', labelKey: 'priority_label' },
    })
    assert.equal(update.properties.priority, undefined, name)
    assert.equal(update.required.includes('priority'), false, name)
    for (const mode of ['preview', 'execute']) {
      const command = resolvePublicTool(name, { operation: 'update', mode, id: 1, priority: 2 }, 'action')
      assert.throws(() => validateToolArguments(getCommandDefinition(command.name, 'action'), command.args),
        error => error.code === 'MCP_ARGUMENT_INVALID' && Object.hasOwn(error.fieldErrors, 'priority'), name)
    }
  }
})

test('四个父对象已确定的新增分支先展示只读归属，项目阶段和合同付款阶段分别查询', () => {
  const project = {
    label: '所属项目', readOnly: true,
    lookup: { tool: 'business_get', domain: 'project', targetField: 'project_id', idKey: 'id', labelKey: 'name' },
  }
  const projectStage = {
    label: '所属阶段', readOnly: true,
    lookup: { tool: 'business_get', domain: 'stage_plan', targetField: 'project_id', listKey: 'stages', idKey: 'id', labelKey: 'name' },
  }
  const paymentStage = {
    label: '合同付款阶段', readOnly: true,
    lookup: { tool: 'business_get', domain: 'contract', targetField: 'project_id', listKey: 'stages', idKey: 'id', labelKey: 'stage_name' },
  }
  for (const [name, context, nextSection] of [
    ['stage_manage', { project_id: project }, '阶段信息'],
    ['stage_item_manage', { project_id: project, stage_id: projectStage }, '关键事项'],
    ['contract_manage', { project_id: project }, '合同信息'],
    ['payment_manage', { project_id: project, stage_id: paymentStage }, '付款信息'],
  ]) {
    const tool = getPublicToolDefinition(name, 'action')
    const create = tool.inputSchema.oneOf.find(item => item.properties.operation.const === 'create')
    const update = tool.inputSchema.oneOf.find(item => item.properties.operation.const === 'update')
    assert.deepEqual(create['x-sidm-form'].sections[0], { title: '归属信息', fields: Object.keys(context) }, name)
    assert.equal(create['x-sidm-form'].sections[1].title, nextSection)
    assert.deepEqual(create['x-sidm-form'].context, context)
    assert.equal(update['x-sidm-form'].context, undefined)
    for (const field of Object.keys(context)) {
      assert.ok(create.required.includes(field))
      assert.equal(create.properties[field].readOnly, undefined)
    }
  }
  const task = getPublicToolDefinition('task_manage', 'action').inputSchema.oneOf.find(item => item.properties.operation.const === 'create')
  assert.deepEqual(task['x-sidm-form'].context, {
    priority: { label: '优先级', readOnly: true, value: 0, valueLabel: '低' },
  })
  assert.ok(task['x-sidm-form'].sections[0].fields.includes('project_id'))
  assert.ok(task['x-sidm-form'].sections[0].fields.includes('requirement_id'))
})

test('项目合同新增和编辑共享付款阶段展示契约，业务明细继续只接收原有字段', () => {
  const expected = {
    field: 'stages', contractAmountField: 'contract_amount', stageNameField: 'stage_name',
    plannedAmountField: 'planned_amount', stageIDField: 'id', stageNameLabel: '阶段名称',
    ratioLabel: '付款比例', plannedAmountLabel: '计划金额（元）',
  }
  const tool = getPublicToolDefinition('contract_manage', 'action')
  for (const operation of ['create', 'update']) {
    const branch = tool.inputSchema.oneOf.find(item => item.properties.operation.const === operation)
    const layout = branch['x-sidm-form']
    assert.deepEqual(layout.paymentStages, expected, operation)
    assert.deepEqual(layout.sections.filter(section => section.fields.includes(expected.field)), [
      { title: '付款阶段', fields: ['stages'] },
    ])
    assert.equal(branch.properties.paymentStages, undefined)
    assert.deepEqual(Object.keys(branch.properties.stages.items.properties), ['id', 'stage_name', 'planned_amount'])
    for (const mode of ['preview', 'execute']) {
      const args = {
        operation, mode, project_id: 1, contract_code: 'C-1', contract_name: '测试合同',
        supplier_id: 1, signed_date: '2026-12-01', contract_amount: 60,
        stages: [{ stage_name: '首款', planned_amount: 60 }],
        ...(operation === 'create' ? { idempotency_key: 'contract-layout-test' } : {}),
        ...(mode === 'execute' ? { confirmation_id: '00000000-0000-4000-8000-000000000001' } : {}),
      }
      const validate = (values) => {
        const command = resolvePublicTool(tool.name, values, 'action')
        validateToolArguments(getCommandDefinition(command.name, 'action'), command.args)
      }
      assert.doesNotThrow(() => validate(args))
      assert.throws(() => validate({ ...args, stages: [{ ...args.stages[0], payment_ratio: 100 }] }),
        error => error.code === 'MCP_ARGUMENT_INVALID' && Object.keys(error.fieldErrors).some(field => field.endsWith('.payment_ratio')))
    }
  }
  for (const [name, operation] of [
    ['contract_manage', 'delete'], ['product_maintenance_contract_manage', 'create'],
    ['stage_manage', 'create'], ['payment_manage', 'create'],
  ]) {
    const branch = getPublicToolDefinition(name, 'action').inputSchema.oneOf.find(item => item.properties.operation.const === operation)
    assert.equal(branch['x-sidm-form'].paymentStages, undefined, name + '/' + operation)
  }
})

test('需求新增按原生顺序展示只读优先级和可选附件，编辑分支不接收附件', () => {
  const tool = getPublicToolDefinition('requirement_manage', 'action')
  const create = tool.inputSchema.oneOf.find(item => item.properties.operation.const === 'create')
  const update = tool.inputSchema.oneOf.find(item => item.properties.operation.const === 'update')
  assert.deepEqual(create['x-sidm-form'].sections[0].fields,
    ['title', 'description', 'requirement_type', 'product_id', 'priority', 'attachments'])
  assert.deepEqual(create['x-sidm-form'].context.priority, {
    label: '优先级', readOnly: true, value: 0, valueLabel: '低',
  })
  assert.equal(create.properties.priority, undefined)
  assert.equal(update.properties.attachments, undefined)

  const args = {
    operation: 'create', mode: 'preview', title: '新增需求', requirement_type: 4, product_id: 1,
    owner_id: 1, submitter_name: '测试人员', submit_date: '2026-12-02', expected_end_date: '2026-12-09',
    idempotency_key: 'requirement-form-attachments',
  }
  const file = { file_name: '验收.pdf', file_url: 'https://files.example.com/r/fixture', mime_type: 'application/pdf' }
  assert.doesNotThrow(() => validateToolArguments(tool, args))
  assert.doesNotThrow(() => validateToolArguments(tool, { ...args, attachments: [file] }))
  for (const invalid of [
    { priority: 0 }, { attachments: [] }, { attachments: Array(11).fill(file) },
    { attachments: [{ ...file, content_base64: 'fixture' }] },
  ]) {
    assert.throws(() => validateToolArguments(tool, { ...args, ...invalid }), { code: 'MCP_ARGUMENT_INVALID' })
  }
})

test('独立附件随原生布局发布位置，预览和执行均拒绝把它作为主单据参数提交', () => {
  for (const [name, operations, title, after] of linkedAttachmentLayouts) {
    const tool = getPublicToolDefinition(name, 'action')
    for (const operation of operations) {
      const branch = tool.inputSchema.oneOf.find(item => item.properties.operation.const === operation)
      const section = branch['x-sidm-form'].sections.find(item => item.title === title)
      const label = `${name}/${operation}`
      assert.deepEqual(section.fields.slice(-2), [after, 'attachments'], label)
      assert.equal(branch.properties.attachments, undefined, label)
      assert.equal(branch.required.includes('attachments'), false, label)
      for (const mode of ['preview', 'execute']) {
        const command = resolvePublicTool(name, { operation, mode, attachments: [] }, 'action')
        assert.throws(() => validateToolArguments(getCommandDefinition(command.name, 'action'), command.args),
          error => error.code === 'MCP_ARGUMENT_INVALID' && Object.hasOwn(error.fieldErrors, 'attachments'), label)
      }
    }
  }
})

test('全部公开 Action 分支都有有效、去重的展示布局，只有支持的操作可声明独立附件位置', () => {
  const attachmentSlots = new Set(linkedAttachmentLayouts.flatMap(([tool, operations]) =>
    operations.map(operation => `${tool}/${operation}`)))
  let branches = 0
  for (const tool of publicToolCatalog.filter(item => item._meta.endpointType === 'action')) {
    for (const branch of tool.inputSchema.oneOf) {
      branches++
      assert.ok(Array.isArray(branch['x-sidm-form'].sections), `${tool.name} 缺布局`)
      const fields = branch['x-sidm-form'].sections.flatMap(section => section.fields)
      assert.equal(new Set(fields).size, fields.length)
      for (const field of fields) {
        const context = branch['x-sidm-form'].context?.[field]
        const attachmentSlot = field === 'attachments' && attachmentSlots.has(`${tool.name}/${branch.properties.operation.const}`)
        const readOnlyValue = context?.readOnly && (Object.hasOwn(context, 'value') || context.record)
        assert.ok(Object.hasOwn(branch.properties, field) || readOnlyValue || attachmentSlot,
          `${tool.name}.${field} 必须是当前分支参数、只读展示值或已支持的独立附件位置`)
        assert.equal(['operation', 'mode', 'confirmation_id', 'idempotency_key'].includes(field), false)
      }
    }
  }
  assert.ok(branches > 0)
  assert.deepEqual(operationFormLayout('product_create', { properties: { name: {}, owner_id: {}, description: {}, future_field: {} } }).sections.at(-1),
    { title: '补充信息', fields: ['future_field'] })
})

test('真实 SDK tools/list 链路返回分支布局，且不会调用任何业务写入', async t => {
  const context = { endpointType: 'action', allowedMenuPaths: new Set(['/products']), user: { id: 1 } }
  const server = createMcpServer({ context, dispatch: async () => { throw new Error('发现工具不应执行操作') } })
  const client = new Client({ name: 'form-layout-contract', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  t.after(async () => { await client.close(); await server.close() })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  const result = await client.listTools()
  const create = result.tools.find(item => item.name === 'product_manage').inputSchema.oneOf.find(item => item.properties.operation.const === 'create')
  assert.deepEqual(create['x-sidm-form'].sections, [{ title: '基本信息', fields: ['name', 'owner_id', 'description'] }])
  assert.equal(result.tools.some(item => item.name === 'task_manage'), false)
})

test('工单新增和普通编辑隐藏处置字段，变更为已解决时仍要求这两个字段', () => {
  const tool = getPublicToolDefinition('work_order_manage', 'action')
  for (const operation of ['create', 'update']) {
    const branch = tool.inputSchema.oneOf.find(branch => branch.properties.operation.const === operation)
    const sections = branch['x-sidm-form'].sections
    assert.deepEqual(sections.map(section => section.title), ['基本信息', '提出信息'])
    assert.ok(sections[0].fields.includes('problem_desc'))
    assert.ok(sections[1].fields.includes('submitter_dept'))
    for (const [field, value] of Object.entries({ resolve_date: '2026-01-01', result_desc: '已恢复' })) {
      assert.equal(sections.some(section => section.fields.includes(field)), false)
      assert.equal(Object.hasOwn(branch.properties, field), false)
      for (const mode of ['preview', 'execute']) {
        const command = resolvePublicTool(tool.name, { operation, mode, [field]: value }, 'action')
        assert.throws(() => validateToolArguments(getCommandDefinition(command.name, 'action'), command.args),
          error => error.code === 'MCP_ARGUMENT_INVALID' && Object.hasOwn(error.fieldErrors, field))
      }
    }
  }

  const flow = getPublicToolDefinition('work_order_flow', 'action')
  for (const operation of ['change_status', 'batch_change_status']) {
    const branch = flow.inputSchema.oneOf.find(branch => branch.properties.operation.const === operation)
    const resolved = branch.allOf.find(rule => rule.if?.properties?.status?.const === 2)
    assert.deepEqual(resolved.then.required, ['resolve_date', 'result_desc'])
  }
})

test('删除交付文件的 file_id 只标识操作目标，不进入可编辑分组', () => {
  const tool = getPublicToolDefinition('stage_delivery_manage', 'action')
  const remove = tool.inputSchema.oneOf.find(item => item.properties.operation.const === 'delete')
  assert.deepEqual(remove['x-sidm-form'].sections, [])
  assert.ok(remove.required.includes('file_id'))
})
