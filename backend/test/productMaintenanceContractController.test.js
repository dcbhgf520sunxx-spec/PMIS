const assert = require('node:assert/strict')
const test = require('node:test')
const db = require('../src/db')
const controller = require('../src/controllers/productMaintenanceContractController')
const productController = require('../src/controllers/productController')

function response(onSend = () => {}) {
  return {
    status(code) { this.statusCode = code; return this },
    json(payload) { onSend(); this.payload = payload; return this },
  }
}

const body = {
  contract_code: 'MC-002', contract_name: '年度运维', supplier_id: 3,
  signed_date: '2026-01-01', service_start_date: '2026-02-01',
  service_end_date: '2026-12-31', contract_amount: '1200.00',
}

test('合同预览复用原生校验且所有查询使用注入数据库，保留续签前后日期限制', async (t) => {
  t.mock.method(db, 'prepare', () => { throw new Error('不得查询默认业务数据库') })
  const predecessor = { id: 1, service_end_date: '2026-01-31' }
  const product = { id: 9, name: '产品一', owner_id: 8 }
  const supplier = { id: 3, name: '供应商一' }
  const database = {
    prepare(sql) {
      return { get: async (...params) => {
        if (sql.includes('FROM pms_product WHERE')) return product
        if (sql.includes('FROM pms_archive supplier')) return supplier
        if (sql.includes('WHERE contract_code =')) return undefined
        if (sql.includes('ORDER BY service_start_date DESC')) return predecessor
        if (sql.includes('WHERE contract.product_id =')) {
          assert.deepEqual(params, [9, 1])
          return predecessor
        }
        if (sql.includes('WHERE previous_contract_id =')) return { service_start_date: '2027-01-01' }
        throw new Error(`Unexpected SQL: ${sql}`)
      } }
    },
  }
  assert.equal(typeof controller.validateContract, 'function', '应公开原生只读校验供 MCP 复用')
  const valid = await controller.validateContract(response(), 9, body, undefined, database)
  assert.deepEqual(valid, { product, supplier, predecessor })
  const current = { id: 2, contract_code: 'MC-002', previous_contract_id: 1 }
  assert.deepEqual(await controller.validateContract(response(), 9, body, current, database), valid)
  for (const [changes, field] of [
    [{ service_start_date: '2026-01-31' }, 'service_start_date'],
    [{ service_end_date: '2027-01-01' }, 'service_start_date'],
    [{ contract_code: 'CHANGED' }, 'contract_code'],
  ]) {
    const res = response()
    assert.equal(await controller.validateContract(res, 9, { ...body, ...changes }, current, database), null)
    assert.equal(res.statusCode, 400)
    assert.ok(res.payload.fieldErrors[field])
  }
})

test('附件上传删除写入同组产品历史且中文回读，最后一个附件拒删且不写历史', async (t) => {
  const contract = { id: 2, product_id: 9, product_name: '产品一', contract_code: 'MC-002', contract_name: '年度运维' }
  const attachments = [{ id: 10, contract_id: 2, original_name: '原合同.pdf', oss_response: {} }]
  const logs = []
  let deleteChanged = false
  let transactionOpen = false
  t.mock.method(db.pool, 'connect', async () => ({ query: (sql, params) => db.pool.query(sql, params), release() {} }))
  t.mock.method(global, 'fetch', async () => new Response(JSON.stringify({
    code: 100, data: [{ id: 'oss-11', fileName: 'extra-contract.pdf', filePath: 'pmis/11.pdf', fileUrl: 'http://oss.znjs.com:9000/pmis/11.pdf' }],
  }), { headers: { 'content-type': 'application/json' } }))
  t.mock.method(db.pool, 'query', async (sql, params) => {
    if (sql === 'BEGIN') { transactionOpen = true; return { rows: [] } }
    if (sql === 'COMMIT' || sql === 'ROLLBACK') { transactionOpen = false; return { rows: [] } }
    if (sql.includes('FOR UPDATE')) return { rows: [{ id: 9 }] }
    if (sql.includes('FROM pms_product_maintenance_contract contract')) return { rows: [contract] }
    if (sql.includes('SELECT attachment.*')) return { rows: attachments.filter(item => item.id === Number(params[2])) }
    if (sql.includes('SELECT COUNT(*)')) return { rows: [{ count: attachments.length }] }
    if (sql.includes('INSERT INTO pms_product_maintenance_contract_attachment')) {
      assert.equal(transactionOpen, true, '原生附件写入必须在锁后的事务中')
      const attachment = { id: 11, contract_id: params[0], original_name: params[1], oss_response: params[3] }
      attachments.push(attachment)
      return { rows: [{ id: attachment.id }], rowCount: 1 }
    }
    if (sql.includes('UPDATE pms_product_maintenance_contract_attachment')) {
      if (!deleteChanged) return { rows: [], rowCount: 0 }
      const index = attachments.findIndex(item => item.id === Number(params[1]))
      if (index < 0) return { rows: [], rowCount: 0 }
      attachments.splice(index, 1)
      return { rows: [], rowCount: 1 }
    }
    if (sql.includes('FROM pms_product_maintenance_contract_attachment attachment')) return { rows: attachments }
    if (sql.includes('INSERT INTO pms_op_log')) {
      logs.push({ id: logs.length + 1, action: params[1], module: params[2], target_id: params[3],
        field_name: params[4], old_value: params[5], new_value: params[6], target_name: params[8], operation_id: params[9] })
      return { rows: [{ id: logs.length }], rowCount: 1 }
    }
    if (sql.includes('FROM pms_op_log l')) return { rows: logs }
    throw new Error(`Unexpected SQL: ${sql}`)
  })
  const req = { params: { id: 9, contractId: 2, attachmentId: 11 }, user: { id: 8 }, ip: '127.0.0.1',
    file: { originalname: 'extra-contract.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.7') } }
  const uploaded = response(() => assert.equal(transactionOpen, false, '真实HTTP响应必须等待提交'))
  await controller.uploadAttachment(req, uploaded)
  assert.equal(uploaded.statusCode, 200)
  assert.equal(uploaded.payload.data.original_name, 'extra-contract.pdf')
  const unchanged = response()
  await controller.deleteAttachment(req, unchanged)
  assert.equal(unchanged.statusCode, 200)
  assert.equal(attachments.length, 2)
  assert.equal(logs.length, 2, '数据库未删除实际附件时不得写空历史')
  deleteChanged = true
  const removed = response()
  await controller.deleteAttachment(req, removed)
  assert.equal(removed.statusCode, 200)
  assert.equal(attachments.length, 1)
  assert.equal(logs.length, 4, '上传和删除各记录合同上下文与真实附件变化')
  for (const action of ['上传运维合同附件', '删除运维合同附件']) {
    const operation = logs.filter(log => log.action === action)
    assert.equal(operation.length, 2)
    assert.ok(operation[0].operation_id)
    assert.equal(operation[0].operation_id, operation[1].operation_id)
    assert.ok(operation.every(log => log.module === '产品' && log.target_id === 9 && log.target_name === '产品一'))
  }
  const history = response()
  await productController.history({ params: { id: 9 } }, history)
  assert.equal(history.statusCode, 200)
  const upload = history.payload.data.find(item => item.action === '上传运维合同附件')
  const deletion = history.payload.data.find(item => item.action === '删除运维合同附件')
  assert.deepEqual(upload.changes.map(item => [item.field_name, item.new_value]), [['合同编号', 'MC-002'], ['合同附件', 'extra-contract.pdf']])
  assert.deepEqual(deletion.changes.map(item => [item.field_name, item.old_value]), [['合同编号', ''], ['合同附件', 'extra-contract.pdf']])
  const denied = response()
  await controller.deleteAttachment({ ...req, params: { ...req.params, attachmentId: 10 } }, denied)
  assert.equal(denied.statusCode, 400)
  assert.equal(attachments.length, 1)
  assert.equal(logs.length, 4)
})

test('六个原生合同写入口统一锁产品合同附件，校验失败回滚后才发送原有错误', async (t) => {
  const queries = []
  t.mock.method(db.pool, 'connect', async () => ({ query: (sql, params) => db.pool.query(sql, params), release() {} }))
  t.mock.method(db.pool, 'query', async sql => { queries.push(sql); return { rows: [], rowCount: 0 } })
  for (const name of ['create', 'update', 'terminate', 'remove', 'uploadAttachment', 'deleteAttachment']) {
    queries.length = 0
    const res = response(() => assert.equal(queries.at(-1), 'ROLLBACK', `${name}失败必须先回滚`))
    await controller[name]({ params: { id: 9, contractId: 2, attachmentId: 11 }, files: [], body: {}, user: { id: 8 } }, res)
    assert.equal(queries[0], 'BEGIN', `${name}必须在事务内校验`)
    const locks = queries.filter(sql => sql.includes('FOR UPDATE'))
    assert.equal(locks.length, 3)
    assert.match(locks[0], /FROM pms_product WHERE/)
    assert.match(locks[1], /FROM pms_product_maintenance_contract[\s\S]*ORDER BY id/)
    assert.match(locks[2], /FROM pms_product_maintenance_contract_attachment[\s\S]*ORDER BY attachment\.contract_id, attachment\.id/)
    assert.equal(res.statusCode, name === 'create' ? 400 : 404)
  }
})

test('原生附件历史写入失败会回滚已插附件，事务提交失败也不提前发送成功', async (t) => {
  const queries = []
  let attachments = []
  let failHistory = true
  let snapshot
  t.mock.method(console, 'error', () => {})
  t.mock.method(db.pool, 'connect', async () => ({ query: (sql, params) => db.pool.query(sql, params), release() {} }))
  t.mock.method(global, 'fetch', async () => new Response(JSON.stringify({
    code: 100, data: [{ id: 'oss-11', fileName: 'contract.pdf', filePath: 'pmis/11.pdf', fileUrl: 'http://oss.znjs.com:9000/pmis/11.pdf' }],
  })))
  t.mock.method(db.pool, 'query', async (sql) => {
    queries.push(sql)
    if (sql === 'BEGIN') { snapshot = [...attachments]; return { rows: [] } }
    if (sql === 'ROLLBACK') { attachments = [...snapshot]; return { rows: [] } }
    if (sql === 'COMMIT') throw new Error('COMMIT acknowledgement lost')
    if (sql.includes('FOR UPDATE')) return { rows: [{ id: 9 }] }
    if (sql.includes('FROM pms_product_maintenance_contract contract')) return { rows: [{ id: 2, contract_code: 'MC-002', product_name: '产品一' }] }
    if (sql.includes('SELECT COUNT(*)')) return { rows: [{ count: attachments.length }] }
    if (sql.includes('INSERT INTO pms_product_maintenance_contract_attachment')) {
      attachments.push({ id: 11, original_name: 'contract.pdf' })
      return { rows: [{ id: 11 }], rowCount: 1 }
    }
    if (sql.includes('FROM pms_product_maintenance_contract_attachment attachment')) return { rows: attachments }
    if (sql.includes('INSERT INTO pms_op_log')) {
      if (failHistory) throw new Error('History insert failed')
      return { rows: [{ id: 1 }], rowCount: 1 }
    }
    throw new Error(`Unexpected SQL: ${sql}`)
  })
  const req = { params: { id: 9, contractId: 2 }, user: { id: 8 },
    file: { originalname: 'contract.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.7') } }
  for (failHistory of [true, false]) {
    queries.length = 0
    const res = response(() => assert.equal(queries.at(-1), 'ROLLBACK', '失败不能在回滚前响应'))
    if (failHistory) {
      await controller.uploadAttachment(req, res)
      assert.equal(res.statusCode, 500)
    } else {
      await assert.rejects(controller.uploadAttachment(req, res), error => error.transactionOutcomeUnknown === true)
      assert.equal(res.payload, undefined, '提交结果未知不能自行回复确定失败或成功')
    }
    assert.equal(attachments.length, 0)
    assert.equal(queries.includes('COMMIT'), !failHistory)
  }
})
