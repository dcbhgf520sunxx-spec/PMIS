const assert = require('node:assert/strict')
const { randomInt, randomUUID } = require('node:crypto')
const { once } = require('node:events')
const http = require('node:http')
const test = require('node:test')

test('MCP 需求及附件同事务保存，确认后验证文件与真实记录', {
  skip: process.env.RUN_DB_INTEGRATION !== '1',
}, async t => {
  assert.equal(process.env.INTEGRATION_DB_ISOLATED, '1')
  assert.equal(process.env.DB_HOST, '127.0.0.1')
  assert.equal(Number(process.env.DB_PORT), ['1', 'true'].includes(process.env.CI) ? 5432 : 54403)
  const prefix = '需求附件验收-' + randomUUID()
  let source = Buffer.from('%PDF-1.7\n隔离附件内容\n')
  let sourceAvailable = true
  let storageRequests = 0
  let failStorageRequest
  const files = http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/upload') {
      for await (const chunk of req) assert.ok(chunk.length)
      storageRequests++
      if (storageRequests === failStorageRequest) { res.writeHead(500).end(); return }
      const filePath = `requirement-tests/${prefix}-${storageRequests}.pdf`
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ code: 100, data: [{
        id: String(storageRequests), fileName: '验收.pdf', filePath, fileUrl: `${origin}/pmis/${filePath}`,
      }] }))
      return
    }
    if (req.url === '/fixture.pdf' && sourceAvailable) res.writeHead(200, { 'content-type': 'application/pdf' }).end(source)
    else res.writeHead(404).end()
  })
  files.listen(0, '127.0.0.1')
  await once(files, 'listening')
  t.after(() => new Promise(resolve => files.close(resolve)))
  const origin = 'http://127.0.0.1:' + files.address().port
  process.env.MCP_FILE_URL_ALLOWED_ORIGINS = origin
  process.env.CONTRACT_ATTACHMENT_OSS_UPLOAD_URL = origin + '/upload'
  process.env.CONTRACT_ATTACHMENT_OSS_FILE_ORIGIN = origin
  process.env.MCP_FILE_DOWNLOAD_SECRET = randomUUID()
  const db = require('../src/db')
  const { dispatchMcpTool } = require('../src/mcp/dispatcher')
  t.after(() => db.pool.end())
  const rollback = new Error('roll back isolated requirement fixtures')
  await assert.rejects(db.withTransaction(async tx => {
    const user = await tx.prepare("SELECT id,employee_no,real_name FROM pms_user WHERE employee_no='admin'").get()
    const operatorId = Number(user.id)
    const anotherOwnerId = Number((await tx.prepare("INSERT INTO pms_user(employee_no,real_name,phone,password) VALUES(?,?,?,'isolated')")
      .run(randomUUID().slice(0, 16), '另一位负责人', '139' + String(randomInt(100_000_000)).padStart(8, '0'))).lastInsertRowid)
    const product = await tx.prepare('INSERT INTO pms_product(name,owner_id) VALUES(?,?)').run(prefix, operatorId)
    const client = await tx.prepare("INSERT INTO pms_mcp_client(name,token_prefix,token_hash,endpoint_type) VALUES(?,'req-test',?,'action')")
      .run(prefix, randomUUID())
    const context = {
      endpointType: 'action', allowedMenuPaths: new Set(['/requirements']), allowedPermissionCodes: new Set(),
      user: { id: operatorId, employeeNo: user.employee_no, realName: user.real_name },
      client: { id: Number(client.lastInsertRowid) }, ip: '127.0.0.1',
    }
    // Pass a fresh request ID to the public dispatcher so it records actual audits.
    const call = (name, args, overrides = {}) => dispatchMcpTool(name, args, {
      ...context, auditRequestId: randomUUID(), requestId: randomUUID(), ...overrides,
    })
    const name = 'requirement_manage'
    const attachment = { file_name: '验收.pdf', file_url: origin + '/fixture.pdf', mime_type: 'application/pdf' }
    const inputs = (suffix, args = {}) => ({
      operation: 'create', mode: 'preview', title: prefix + suffix, requirement_type: 4,
      product_id: Number(product.lastInsertRowid), owner_id: operatorId, submitter_name: '测试人员',
      submit_date: '2026-12-02', expected_end_date: '2026-12-09', idempotency_key: randomUUID(), ...args,
    })
    const preview = args => call(name, args)
    const submit = result => call(name, result.execute_payload.arguments)
    const requirement = title => tx.prepare('SELECT id,priority FROM pms_requirement WHERE title=?').get(title)
    const attachmentCount = async () => Number((await tx.prepare(
      'SELECT count(*) count FROM pms_business_attachment WHERE storage_key LIKE ?'
    ).get('requirement-tests/' + prefix + '%')).count)

    const plain = inputs('无附件', { owner_id: anotherOwnerId })
    const plainReceipt = await submit(await preview(plain))
    assert.equal(plainReceipt.data.id, (await requirement(plain.title)).id)
    assert.equal(Number((await requirement(plain.title)).priority), 0)
    assert.equal(await attachmentCount(), 0)

    const attached = inputs('有附件', { attachments: [attachment] })
    const review = await preview(attached)
    assert.deepEqual(review.preview.displayChanges.attachments, [{ file_name: '验收.pdf', mime_type: 'application/pdf' }])
    assert.equal(review.preview.changes.attachments[0].file_url, '[FILE_URL]')
    assert.equal(await requirement(attached.title), undefined)
    assert.equal(storageRequests, 0)
    await assert.rejects(call(name, review.execute_payload.arguments, { allowedMenuPaths: new Set() }), { code: 'MCP_PERMISSION_DENIED' })
    await assert.rejects(call(name, {
      ...review.execute_payload.arguments,
      attachments: [{ ...attachment, file_name: '改名.pdf' }],
    }), { code: 'MCP_CONFIRMATION_ARGUMENTS_CHANGED' })
    const receipt = await submit(review)
    const requirementId = Number((await requirement(attached.title)).id)
    assert.equal(receipt.affectedTargetsExact, true)
    assert.deepEqual(receipt.affectedTargets, [{ type: 'requirement', id: requirementId, name: attached.title }])
    assert.equal(receipt.verification.attachmentCount, 1)
    const readback = await call('business_attachment_search', {
      attachment_type: 'requirement_attachment', business_id: requirementId,
    }, { endpointType: 'query' })
    assert.equal(readback.total, 1)
    assert.equal(readback.items[0].file_name, '验收.pdf')
    assert.equal(Number(readback.items[0].file_size), source.length)
    assert.deepEqual(receipt.verification.attachmentIds, [Number(readback.items[0].file_id)])
    await assert.rejects(submit(review), { code: 'MCP_CONFIRMATION_ALREADY_USED' })
    assert.equal(await attachmentCount(), 1)
    assert.equal(storageRequests, 1)

    const denied = inputs('无权限', { attachments: [attachment] })
    await assert.rejects(call(name, denied, { allowedMenuPaths: new Set() }), { code: 'MCP_PERMISSION_DENIED' })
    await assert.rejects(preview({ ...denied, owner_id: anotherOwnerId }), { code: 'MCP_ACTION_NOT_RESPONSIBLE' })
    assert.equal(await requirement(denied.title), undefined)

    const missing = inputs('下载失败', { attachments: [{ ...attachment, file_url: origin + '/missing.pdf' }] })
    await assert.rejects(preview(missing), error => error.code === 'MCP_BUSINESS_VALIDATION' && !!error.fieldErrors['attachments.0.file_url'])
    assert.equal(await requirement(missing.title), undefined)

    const unavailable = inputs('确认后下载失败', { attachments: [attachment] })
    const unavailableReview = await preview(unavailable)
    sourceAvailable = false
    await assert.rejects(submit(unavailableReview), error => error.code === 'MCP_BUSINESS_VALIDATION' && !!error.fieldErrors['attachments.0.file_url'])
    sourceAvailable = true
    assert.equal(await requirement(unavailable.title), undefined)

    const invalid = inputs('格式无效', { attachments: [{ ...attachment, file_name: '类型无效.txt' }] })
    await assert.rejects(preview(invalid), { code: 'MCP_BUSINESS_VALIDATION' })
    assert.equal(await requirement(invalid.title), undefined)

    const changed = inputs('内容已变', { attachments: [attachment] })
    const changedReview = await preview(changed)
    source = Buffer.from('%PDF-1.7\n隔离附件新版本\n')
    await assert.rejects(submit(changedReview), { code: 'MCP_DATA_CHANGED' })
    await assert.rejects(submit(changedReview), { code: 'MCP_CONFIRMATION_ALREADY_USED' })
    assert.equal(await requirement(changed.title), undefined)
    assert.equal(storageRequests, 1)

    const storageFailure = inputs('第二个附件存储失败', {
      attachments: [attachment, { ...attachment, file_name: '第二个.pdf' }],
    })
    const storageReview = await preview(storageFailure)
    failStorageRequest = 3
    await assert.rejects(submit(storageReview), { code: 'MCP_EXECUTION_OUTCOME_UNKNOWN' })
    await assert.rejects(submit(storageReview), { code: 'MCP_CONFIRMATION_ALREADY_USED' })
    assert.equal(await requirement(storageFailure.title), undefined)
    assert.equal(await attachmentCount(), 1)
    assert.equal(storageRequests, 3)
    assert.equal(await tx.prepare('SELECT id FROM pms_op_log WHERE target_name=?').get(storageFailure.title), undefined)
    throw rollback
  }), error => error === rollback)
})
