const assert = require('node:assert/strict')
const test = require('node:test')

const { analyzeBusinessData } = require('../src/services/mcpAnalysisService')
const { dispatchQueryTool, searchBusinessOptions } = require('../src/mcp/queryTools')
const { getToolDefinition } = require('../src/mcp/catalog')
const { validateToolArguments, validateToolPermission } = require('../src/mcp/dispatcher')
const { buildRequirementWhere } = require('../src/controllers/requirementController')

test('business options return active users without exposing account credentials', async () => {
  const calls = []
  const database = {
    prepare(sql) {
      calls.push(sql)
      return {
        get: async () => ({ total: 1 }),
        all: async () => [{ id: 8, name: '孙鑫鑫' }],
      }
    },
  }

  const result = await searchBusinessOptions({ option_type: 'user', keyword: '孙', page: 1, page_size: 20 }, database)
  assert.deepEqual(result, {
    optionType: 'user',
    items: [{ id: 8, name: '孙鑫鑫', displayName: '孙鑫鑫' }],
    total: 1,
    page: 1,
    pageSize: 20,
  })
  assert.match(calls.join('\n'), /status = 1/)
  assert.doesNotMatch(calls.join('\n'), /password|employee_no|phone/i)
})

test('business options reject unsupported option types with a field error', async () => {
  await assert.rejects(
    () => searchBusinessOptions({ option_type: 'role' }, {}),
    (error) => error.code === 'MCP_ARGUMENT_INVALID'
      && error.fieldErrors.option_type === '不支持的业务选项类型：role'
  )
})

test('business options self use only the current authenticated user with product access', async () => {
  const args = { option_type: 'user', person_scope: 'self', page_size: 1 }
  const context = { user: { id: '8', realName: '验收员工', employeeNo: 'private' }, allowedMenuPaths: new Set(['/products']) }
  const definition = getToolDefinition('business_options', 'query')
  assert.doesNotThrow(() => validateToolArguments(definition, args))
  assert.doesNotThrow(() => validateToolPermission(definition, args, context))
  const dependencies = { database: { prepare() { assert.fail('self uses the authenticated employee record') } } }
  assert.deepEqual(await dispatchQueryTool('business_options', args, context, dependencies), {
    optionType: 'user',
    items: [{ id: 8, name: '验收员工', displayName: '验收员工（用户ID 8）' }],
    total: 1,
    page: 1,
    pageSize: 1,
  })
  await assert.rejects(() => dispatchQueryTool('business_options', args, {}, dependencies), { code: 'MCP_PERMISSION_DENIED' })
  assert.throws(() => validateToolPermission(definition, args, { ...context, allowedMenuPaths: new Set() }), { code: 'MCP_PERMISSION_DENIED' })
  for (const [field, invalid] of [
    ['option_type', { ...args, option_type: 'supplier' }],
    ['keyword', { ...args, keyword: '另一人' }],
    ['user_id', { ...args, user_id: 9 }],
  ]) {
    assert.throws(() => validateToolArguments(definition, invalid),
      error => error.code === 'MCP_ARGUMENT_INVALID' && Object.hasOwn(error.fieldErrors, field))
  }
})

test('contract amount analysis sums contract amounts', async () => {
  let capturedSql = ''
  const database = {
    prepare(sql) {
      capturedSql = sql
      return { all: async () => [{ value: '300000.00' }] }
    },
  }
  const result = await analyzeBusinessData({
    domain: 'contract',
    metric: 'amount_sum',
  }, database)
  assert.match(capturedSql, /SUM\(contract_amount\)/)
  assert.equal(result.results[0].value, '300000.00')
})

test('invalid analysis combinations return exact machine-readable field errors', async () => {
  await assert.rejects(
    () => analyzeBusinessData({ domain: 'bug', metric: 'overdue_count' }, {}),
    (error) => error.code === 'MCP_ARGUMENT_INVALID'
      && error.fieldErrors.metric === 'BUG不支持逾期数量统计'
  )
  await assert.rejects(
    () => analyzeBusinessData({ domain: 'work_order', metric: 'count', status: 9 }, {}),
    (error) => error.code === 'MCP_ARGUMENT_INVALID'
      && error.fieldErrors.status === '工单状态可选值为：0、1、2、3、4、5'
  )
})

test('requirement status zero is retained as a real query filter', () => {
  assert.deepEqual(buildRequirementWhere({ status: 0 }), {
    sql: ' WHERE r.is_deleted=0 AND r.status IN (?)',
    params: [0],
  })
})
