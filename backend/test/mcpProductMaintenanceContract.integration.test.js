const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const test = require('node:test')

const enabled = process.env.RUN_DB_INTEGRATION === '1'

test('产品运维合同 MCP 真实隔离 PostgreSQL / HTTP / SDK 流程', { skip: !enabled, timeout: 120_000 }, async (t) => {
  // Check before loading db or routers: this suite must never fall back to the business database.
  assert.equal(process.env.INTEGRATION_DB_ISOLATED, '1')
  assert.equal(process.env.DB_HOST, '127.0.0.1')
  const dbPort = Number(process.env.DB_PORT)
  assert.notEqual(dbPort, 5433, '严禁连接 SIDM 原业务库')
  assert.equal(dbPort, ['1', 'true'].includes(process.env.CI) ? 5432 : 54403)
  const schema = `maintenance_mcp_test_${crypto.randomBytes(10).toString('hex')}`
  process.env.DB_OPTIONS = `-c search_path=${schema} -c timezone=Asia/Shanghai -c application_name=${schema}`
  process.env.NODE_ENV = 'test'
  process.env.JWT_SECRET = 'sidm-maintenance-isolated-test'
  process.env.MCP_QUERY_RATE_LIMIT = '1000'
  process.env.MCP_ACTION_RATE_LIMIT = '1000'
  process.env.MCP_FILE_INLINE_LIMIT = String(20 * 1024 * 1024)
  const keyPair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  process.env.MCP_EMPLOYEE_RSA_PRIVATE_KEY_BASE64 = Buffer.from(keyPair.privateKey).toString('base64')
  process.env.MCP_EMPLOYEE_ASSERTION_SECRET = crypto.randomBytes(32).toString('base64url')
  process.env.MCP_EMPLOYEE_LEGACY_IDENTITY_ENABLED = 'false'

  const pdf = Buffer.from('%PDF-1.7\nSIDM isolated maintenance contract\n')
  let mutablePdf = Buffer.from(pdf)
  let uploadCount = 0
  let storageGate
  let failStorageName
  const storedFiles = new Map()
  const sourceServer = http.createServer((req, res) => {
    if (req.url === '/oversized.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': 20 * 1024 * 1024 + 1 })
      return res.end()
    }
    if (req.url === '/redirect.pdf') {
      res.writeHead(302, { location: 'http://127.0.0.1:1/private' })
      return res.end()
    }
    const body = req.url === '/mutable.pdf' ? mutablePdf
      : req.url === '/contract.pdf' ? pdf
        : req.url === '/invalid.pdf' ? Buffer.from('not a PDF')
          : storedFiles.get(req.url)
    if (!body) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': body.length })
    res.end(body)
  })
  let server
  let schemaCreated = false
  let db
  const clients = []
  const pendingRequests = new Set()
  try {
    await new Promise((resolve, reject) => {
      sourceServer.once('error', reject)
      sourceServer.listen(0, '127.0.0.1', resolve)
    })
    const fileOrigin = `http://127.0.0.1:${sourceServer.address().port}`
    process.env.CONTRACT_ATTACHMENT_OSS_FILE_ORIGIN = fileOrigin
    process.env.CONTRACT_ATTACHMENT_OSS_UPLOAD_URL = `${fileOrigin}/unused-upload-boundary`
    process.env.MCP_FILE_URL_ALLOWED_ORIGINS = fileOrigin
    db = require('../src/db')
    assert.equal(Number(db.pool.options.port), dbPort)
    await db.exec(`CREATE SCHEMA ${schema}`)
    schemaCreated = true
    const initSql = (await fs.readFile(path.join(__dirname, '../db/init/001_schema.sql'), 'utf8'))
      .replace(/^ALTER (DATABASE|ROLE).*$/gm, '')
    await db.exec(initSql)

    // Substitute only external persistence; file validation, HTTP fetching and all business writes remain real.
    const oss = require('../src/services/projectContractOssService')
    const { validateAttachmentFile } = require('../src/services/projectContractAttachmentService')
    t.mock.method(oss, 'uploadAttachmentToOss', async (file) => {
      validateAttachmentFile(file)
      if (storageGate?.fileName === file.originalname) {
        storageGate.enter()
        await storageGate.wait
      }
      if (file.originalname === failStorageName) throw Object.assign(new Error('隔离存储故障'), { statusCode: 400 })
      const filePath = `maintenance-isolated/${++uploadCount}.pdf`
      storedFiles.set(`/pmis/${filePath}`, Buffer.from(file.buffer))
      return {
        storageName: filePath,
        ossResponse: { code: 100, data: [{
          id: String(uploadCount), fileName: file.originalname, filePath,
          fileUrl: `${fileOrigin}/pmis/${filePath}`,
        }] },
      }
    })

    const express = require('express')
    const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
    const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
    const { createEmployeeIdentityAssertion } = require('../src/services/mcpEmployeeIdentityCrypto')
    const { hashToken } = require('../src/services/mcpCredentialService')
    const { createMcpRouter, createFileDownloadHandler } = require('../src/routes/mcp')
    const app = express()
    app.use(express.json())
    const credentials = {}
    for (const endpoint of ['query', 'action']) {
      const token = `maintenance_${endpoint}_${crypto.randomBytes(32).toString('base64url')}`
      const inserted = await db.prepare(`INSERT INTO pms_mcp_client(name,token_prefix,token_hash,endpoint_type)
        VALUES(?,?,?,?)`).run(`隔离运维合同 ${endpoint}`, token.slice(0, 12), hashToken(token), endpoint)
      credentials[endpoint] = { token, id: Number(inserted.lastInsertRowid) }
      const router = createMcpRouter(endpoint)
      for (const layer of router.stack.flatMap((layer) => layer.route ? layer.route.stack : [layer])) {
        const original = layer.handle
        layer.handle = function (...args) {
          const promise = original.apply(this, args)
          if (promise?.then) {
            pendingRequests.add(promise)
            promise.then(() => pendingRequests.delete(promise), () => pendingRequests.delete(promise))
          }
          return promise
        }
      }
      app.use(`/api/mcp/${endpoint}`, router)
    }
    app.get('/api/mcp/files/:token', createFileDownloadHandler())
    app.get('/api/files/oss', require('../src/controllers/ossFileController').read)
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
    const baseUrl = `http://127.0.0.1:${server.address().port}`
    process.env.MCP_PUBLIC_BASE_URL = baseUrl
    process.env.PUBLIC_APP_ORIGIN = baseUrl
    const role = await db.prepare('INSERT INTO pms_role(code,name) VALUES(?,?)').run('maintenance_product_only', '仅产品菜单')
    await db.prepare(`INSERT INTO pms_role_menu(role_id,menu_id)
      SELECT ?,id FROM pms_menu WHERE path='/products' AND is_deleted=0`).run(role.lastInsertRowid)
    async function user(employeeNo, phone, withMenu = true) {
      const inserted = await db.prepare(`INSERT INTO pms_user(employee_no,real_name,phone,password)
        VALUES(?,?,?,'unused-isolated-password-hash')`).run(employeeNo, employeeNo, phone)
      const id = Number(inserted.lastInsertRowid)
      if (withMenu) await db.prepare('INSERT INTO pms_user_role(user_id,role_id) VALUES(?,?)').run(id, role.lastInsertRowid)
      return { id, employeeNo }
    }
    const owner = await user('MAINTENANCE_OWNER', '13900001001')
    const creator = await user('MAINTENANCE_CREATOR', '13900001002')
    const denied = await user('MAINTENANCE_NO_MENU', '13900001003', false)
    const nativeController = require('../src/controllers/productMaintenanceContractController')
    const nativeActor = (req, _res, next) => { req.user = { id: owner.id }; next() }
    app.delete('/native/products/:id/contracts/:contractId/attachments/:attachmentId', nativeActor, nativeController.deleteAttachment)
    app.put('/native/products/:id/contracts/:contractId', nativeActor, nativeController.update)
    app.post('/native/products/:id/contracts/:contractId/attachments', nativeActor, (req, _res, next) => {
      req.file = { originalname: 'native-concurrent.pdf', mimetype: 'application/pdf', buffer: pdf, size: pdf.length }
      next()
    }, nativeController.uploadAttachment)
    const supplierType = await db.prepare("SELECT id FROM pms_archive_type WHERE name='供应商' AND is_deleted=0").get()
    const otherType = await db.prepare("SELECT id FROM pms_archive_type WHERE name<>'供应商' AND is_deleted=0 ORDER BY id LIMIT 1").get()
    const supplier = Number((await db.prepare('INSERT INTO pms_archive(code,name,archive_type_id) VALUES(?,?,?)')
      .run('SUP-MCP-ISOLATED', '隔离供应商', supplierType.id)).lastInsertRowid)
    const notSupplier = Number((await db.prepare('INSERT INTO pms_archive(code,name,archive_type_id) VALUES(?,?,?)')
      .run('OTHER-MCP-ISOLATED', '其他档案', otherType.id)).lastInsertRowid)
    async function product(name) {
      return Number((await db.prepare('INSERT INTO pms_product(name,owner_id,creator_id) VALUES(?,?,?)')
        .run(name, owner.id, creator.id)).lastInsertRowid)
    }
    let fixtureNumber = 0
    async function contractFixture({ productId, start = '2026-01-01', end = '2026-12-31', attachments = 1 } = {}) {
      productId ||= await product(`隔离合同产品 ${++fixtureNumber}`)
      const code = `MAINT-${++fixtureNumber}`
      const contractId = Number((await db.prepare(`INSERT INTO pms_product_maintenance_contract
        (product_id,contract_code,contract_name,supplier_id,signed_date,service_start_date,service_end_date,
          contract_amount,remark,creator_id,updater_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
        .run(productId, code, `隔离运维合同 ${code}`, supplier, '2025-12-01', start, end, '1000.00', '初始备注', creator.id, creator.id)).lastInsertRowid)
      for (let index = 0; index < attachments; index++) {
        const saved = await oss.uploadAttachmentToOss({ originalname: `fixture-${index}.pdf`, mimetype: 'application/pdf', buffer: pdf })
        await db.prepare(`INSERT INTO pms_product_maintenance_contract_attachment
          (contract_id,original_name,storage_name,oss_response,mime_type,file_size,sort_order,creator_id,updater_id)
          VALUES(?,?,?,?,?,?,?,?,?)`).run(contractId, `fixture-${index}.pdf`, saved.storageName,
          JSON.stringify(saved.ossResponse), 'application/pdf', pdf.length, index, creator.id, creator.id)
      }
      return { product_id: productId, contract_id: contractId, code }
    }
    async function connect(endpoint, employee) {
      const credential = credentials[endpoint]
      const client = new Client({ name: 'maintenance-contract-isolated-test', version: '1.0' })
      clients.push(client)
      await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/api/mcp/${endpoint}`), {
        fetch: async (target, init) => {
          const headers = new Headers(init?.headers)
          headers.set('Authorization', `Bearer ${credential.token}`)
          headers.set('X-PMIS-Employee-No', createEmployeeIdentityAssertion(employee.employeeNo, {
            clientId: credential.id, endpointType: endpoint, rsaPublicKey: keyPair.publicKey,
          }))
          return fetch(target, { ...init, headers })
        },
      }))
      return client
    }
    const query = await connect('query', owner)
    const action = await connect('action', owner)
    const creatorAction = await connect('action', creator)
    const deniedQuery = await connect('query', denied)
    const deniedAction = await connect('action', denied)
    const manage = 'product_maintenance_contract_manage'
    const flow = 'product_maintenance_contract_flow'
    const attachment = 'product_maintenance_contract_attachment_manage'
    const search = 'product_maintenance_contract_search'
    const target = ({ product_id, contract_id }) => ({ product_id, contract_id })
    async function call(client, name, args) {
      const result = await client.callTool({ name, arguments: args })
      assert.notEqual(result.isError, true, `${name}: ${JSON.stringify(result.structuredContent)}`)
      return result.structuredContent
    }
    async function snapshot() {
      return Promise.all(['pms_product_maintenance_contract', 'pms_product_maintenance_contract_attachment', 'pms_op_log']
        .map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()))
    }
    async function fail(client, name, args, code) {
      const before = await snapshot()
      const ticketsBefore = args.mode === 'preview'
        ? Number((await db.prepare('SELECT count(*) count FROM pms_mcp_action_ticket').get()).count) : null
      const result = await client.callTool({ name, arguments: args })
      assert.equal(result.isError, true, `${name} unexpectedly succeeded`)
      const error = result.structuredContent.error
      assert.ok(error.requestId, '失败需有可定位的审计编号')
      if (code) assert.ok([].concat(code).includes(error.code), JSON.stringify(error))
      assert.deepEqual(await snapshot(), before, '失败不得写入合同、附件或操作历史')
      if (ticketsBefore !== null) assert.equal(Number((await db.prepare('SELECT count(*) count FROM pms_mcp_action_ticket').get()).count), ticketsBefore,
        'preview 校验失败不得生成确认票据')
      return error
    }
    async function preview(name, args, client = action) {
      const before = await snapshot()
      const result = await call(client, name, { ...args, mode: 'preview' })
      assert.equal(result.resultStatus, 'preview')
      assert.equal(result.executed, false)
      assert.equal(result.requiresConfirmation, true)
      assert.match(result.confirmationId, /^[a-f0-9-]{36}$/)
      assert.equal(result.execute_payload.tool_name, name)
      assert.deepEqual(result.execute_payload.arguments, { ...args, mode: 'execute', confirmation_id: result.confirmationId })
      assert.deepEqual(await snapshot(), before, 'preview 只建票据，不写业务数据或操作历史')
      return result
    }
    async function execute(previewResult, client = action) {
      const payload = previewResult.execute_payload
      const result = await call(client, payload.tool_name, payload.arguments)
      assert.equal(result.executed, true)
      assert.equal(result.resultStatus, 'success')
      return result
    }
    async function detail(contractId) {
      return call(query, 'business_get', { domain: 'product_maintenance_contract', target_id: contractId })
    }
    function gate() {
      let enter, release
      const entered = new Promise((resolve) => { enter = resolve })
      const wait = new Promise((resolve) => { release = resolve })
      return { entered, enter, wait, release }
    }
    async function settledOrBlocked(running) {
      let settled = false
      running.then(() => { settled = true }, () => { settled = true })
      for (let attempt = 0; attempt < 1000 && !settled; attempt++) {
        const row = await db.prepare(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity
          WHERE application_name=? AND wait_event_type='Lock') blocked`).get(schema)
        if (row.blocked) return
        await new Promise((resolve) => setImmediate(resolve))
      }
      assert.equal(settled, true, '并发操作须完成或可观察到数据库锁等待')
    }
    async function nativeRequest(fixture, { method, attachmentId } = {}) {
      const response = await fetch(`${baseUrl}/native/products/${fixture.product_id}/contracts/${fixture.contract_id}/attachments${attachmentId ? `/${attachmentId}` : ''}`, { method })
      return { status: response.status, body: await response.json() }
    }
    function createArgs(productId, overrides = {}) {
      const code = `NEW-${++fixtureNumber}`
      return {
        operation: 'create', product_id: productId, contract_code: code, contract_name: `新增合同 ${code}`,
        supplier_id: supplier, signed_date: '2025-12-01', service_start_date: '2026-01-01',
        service_end_date: '2026-12-31', contract_amount: 1200, remark: 'MCP 新增',
        attachments: [{ file_name: 'contract.pdf', file_url: `${fileOrigin}/contract.pdf`, mime_type: 'application/pdf' }],
        idempotency_key: crypto.randomUUID(), ...overrides,
      }
    }
    function uploadArgs(fixture, overrides = {}) {
      return { operation: 'upload', ...target(fixture), file_name: 'contract.pdf',
        file_url: `${fileOrigin}/contract.pdf`, mime_type: 'application/pdf', idempotency_key: crypto.randomUUID(), ...overrides }
    }

    await t.test('只有产品菜单也能发现查询、详情、供应商和三组操作；无菜单不可调用', async () => {
      const queryTools = (await query.listTools()).tools
      const actionTools = (await action.listTools()).tools
      assert.ok(queryTools.some((tool) => tool.name === search))
      assert.ok(queryTools.find((tool) => tool.name === 'business_get').inputSchema.properties.domain.enum.includes('product_maintenance_contract'))
      assert.equal(queryTools.some((tool) => tool.name === 'contract_search'), false)
      assert.deepEqual(actionTools.filter((tool) => [manage, flow, attachment].includes(tool.name)).map((tool) => tool.name).sort(), [manage, flow, attachment].sort())
      assert.equal((await deniedQuery.listTools()).tools.some((tool) => tool.name === search), false)
      assert.equal((await deniedAction.listTools()).tools.some((tool) => tool.name === manage), false)
      await fail(deniedQuery, search, {}, 'MCP_PERMISSION_DENIED')
      await fail(deniedAction, manage, { operation: 'delete', product_id: 999, contract_id: 999, mode: 'preview' }, 'MCP_PERMISSION_DENIED')
      const options = await call(query, 'business_options', { option_type: 'supplier' })
      assert.ok(JSON.stringify(options).includes('隔离供应商'))
      assert.deepEqual(await query.listResources(), { resources: [] })
      assert.ok((await query.listResourceTemplates()).resourceTemplates.some((item) => item.name === '产品运维合同附件'))
    })

    await t.test('空参查询、产品/关键词/供应商/派生状态筛选及分页排序均返回真实数据', async () => {
      const fixture = await contractFixture({ start: '2000-01-01', end: '2099-12-31' })
      const all = await call(query, search, {})
      assert.ok(all.items.some((item) => Number(item.id) === fixture.contract_id))
      const filtered = await call(query, search, { product_id: fixture.product_id, keyword: fixture.code,
        supplier_id: supplier, status: 'active', page: 1, page_size: 1, sort_field: 'service_start_date', sort_order: 'asc' })
      assert.equal(filtered.total, 1)
      assert.equal(filtered.items.length, 1)
      assert.equal(filtered.pageSize, 1)
      assert.equal(filtered.hasNextPage, false)
      assert.equal(filtered.items[0].status_label, '生效中')
      const row = await detail(fixture.contract_id)
      assert.equal(Number(row.product_id), fixture.product_id)
      assert.equal(row.supplier_name, '隔离供应商')
      assert.equal(row.attachments.length, 1)
      const resource = row.attachments[0]
      assert.match(resource.resource_uri, /^pmis:\/\/products\//)
      const read = await query.readResource({ uri: resource.resource_uri })
      assert.equal(JSON.parse(read.contents[0].text).file_size, pdf.length)
      const downloaded = await fetch(resource.download_url)
      assert.equal(downloaded.status, 200)
      assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf)
    })

    await t.test('schema 拒绝缺字段、空编辑、越界状态、伪造字段与无效日期且不创建票据', async () => {
      const fixture = await contractFixture()
      const newProduct = await product('缺附件拒绝产品')
      const withoutAttachments = createArgs(newProduct)
      delete withoutAttachments.attachments
      const count = Number((await db.prepare('SELECT count(*) count FROM pms_mcp_action_ticket').get()).count)
      for (const args of [
        { operation: 'create', product_id: fixture.product_id, mode: 'preview' },
        { operation: 'update', ...target(fixture), mode: 'preview' },
        { operation: 'update', ...target(fixture), status: 'terminated', mode: 'preview' },
        { operation: 'update', ...target(fixture), owner_id: creator.id, mode: 'preview' },
        { operation: 'update', ...target(fixture), signed_date: '2026-02-30', mode: 'preview' },
        { ...withoutAttachments, mode: 'preview' },
        createArgs(newProduct, { attachments: [], mode: 'preview' }),
      ]) await fail(action, manage, args, 'MCP_ARGUMENT_INVALID')
      await fail(query, search, { status: 'invented' }, 'MCP_ARGUMENT_INVALID')
      assert.equal(Number((await db.prepare('SELECT count(*) count FROM pms_mcp_action_ticket').get()).count), count)
    })

    await t.test('新增合同完整确认、幂等和执行重放保护，查询读取新合同及附件', async () => {
      const productId = await product('MCP 新增产品')
      const args = createArgs(productId, { attachments: [{ file_name: '年度运维合同.pdf',
        file_url: `${fileOrigin}/contract.pdf`, mime_type: 'application/pdf' }] })
      const confirmation = await preview(manage, args)
      await fail(action, manage, { ...args, mode: 'preview' }, 'MCP_IDEMPOTENCY_CONFLICT')
      const result = await execute(confirmation)
      const row = await db.prepare('SELECT * FROM pms_product_maintenance_contract WHERE product_id=? AND is_deleted=0').get(productId)
      assert.ok(row)
      assert.equal(Number(row.creator_id), owner.id)
      assert.equal((await detail(Number(row.id))).contract_code, args.contract_code)
      assert.equal((await detail(Number(row.id))).attachments.length, 1)
      assert.equal((await detail(Number(row.id))).attachments[0].original_name, '年度运维合同.pdf')
      assert.ok(result.verification, '执行结果应明确经过真实回查')
      assert.equal(Number(result.target.id), Number(row.id), '执行回执使用真正新增的合同标识')
      assert.equal(Number(result.affectedTargets[0].id), Number(row.id))
      const audit = await db.prepare(`SELECT target_id,module FROM pms_mcp_audit_log WHERE tool_name=?
        AND result_status='success' AND input_summary->>'mode'='execute' AND input_summary->>'contract_code'=?
        ORDER BY id DESC LIMIT 1`).get(manage, args.contract_code)
      assert.equal(Number(audit.target_id), Number(row.id))
      assert.equal(audit.module, '产品运维合同')
      await fail(action, manage, confirmation.execute_payload.arguments, 'MCP_CONFIRMATION_ALREADY_USED')
      assert.equal(Number((await db.prepare('SELECT count(*) count FROM pms_product_maintenance_contract WHERE product_id=?').get(productId)).count), 1)
    })

    await t.test('新增附件数组也绑定参数和文件内容，来源内容改变不创建合同或上传存储', async () => {
      const productId = await product('新增文件绑定产品')
      mutablePdf = Buffer.from(pdf)
      const args = createArgs(productId, { attachments: [{
        file_name: 'mutable.pdf', file_url: `${fileOrigin}/mutable.pdf`, mime_type: 'application/pdf',
      }] })
      const confirmation = await preview(manage, args)
      const beforeUploads = uploadCount
      await fail(action, manage, { ...confirmation.execute_payload.arguments,
        attachments: [{ ...args.attachments[0], file_name: 'renamed.pdf' }] }, 'MCP_CONFIRMATION_ARGUMENTS_CHANGED')
      mutablePdf = Buffer.from('%PDF-1.7\nchanged create attachment\n')
      await fail(action, manage, confirmation.execute_payload.arguments, 'MCP_DATA_CHANGED')
      assert.equal(uploadCount, beforeUploads)
      assert.equal(Number((await db.prepare('SELECT count(*) count FROM pms_product_maintenance_contract WHERE product_id=?').get(productId)).count), 0)
    })

    await t.test('并发新增同产品不会产生两份根合同或提前上传失败操作的文件', async () => {
      const productId = await product('并发新增合同产品')
      const first = await preview(manage, createArgs(productId))
      const second = await preview(manage, createArgs(productId))
      const beforeUploads = uploadCount
      const results = await Promise.all([first, second].map((confirmation) => action.callTool({
        name: manage, arguments: confirmation.execute_payload.arguments,
      })))
      assert.equal(results.filter((result) => result.isError !== true).length, 1)
      assert.equal(results.filter((result) => result.isError === true).length, 1)
      assert.equal(Number((await db.prepare('SELECT count(*) count FROM pms_product_maintenance_contract WHERE product_id=? AND is_deleted=0').get(productId)).count), 1)
      assert.equal(uploadCount, beforeUploads + 1)
    })

    await t.test('续签预览绑定前序合同，后来合法新增中间合同也必须重新确认', async () => {
      const original = await contractFixture({ start: '2020-01-01', end: '2020-12-31' })
      const finalArgs = createArgs(original.product_id, { service_start_date: '2030-01-01', service_end_date: '2030-12-31' })
      const finalPreview = await preview(manage, finalArgs)
      await execute(await preview(manage, createArgs(original.product_id, {
        service_start_date: '2025-01-01', service_end_date: '2025-12-31',
      })))
      const beforeUploads = uploadCount
      await fail(action, manage, finalPreview.execute_payload.arguments, 'MCP_DATA_CHANGED')
      assert.equal(uploadCount, beforeUploads)
      assert.equal(await db.prepare('SELECT id FROM pms_product_maintenance_contract WHERE contract_code=?').get(finalArgs.contract_code), undefined)
    })

    await t.test('同产品续签和删除并发只允许一个确认生效，不能产生断开的续签链', async () => {
      const original = await contractFixture({ start: '2020-01-01', end: '2020-12-31' })
      const renewalArgs = createArgs(original.product_id, { service_start_date: '2025-01-01', service_end_date: '2025-12-31' })
      const confirmations = [
        await preview(manage, renewalArgs),
        await preview(manage, { operation: 'delete', ...target(original) }),
      ]
      const results = await Promise.all(confirmations.map((confirmation) => action.callTool({
        name: manage, arguments: confirmation.execute_payload.arguments,
      })))
      assert.equal(results.filter((result) => result.isError !== true).length, 1)
      const rows = await db.prepare('SELECT id,previous_contract_id,is_deleted FROM pms_product_maintenance_contract WHERE product_id=? ORDER BY id').all(original.product_id)
      const activeRenewal = rows.find((row) => Number(row.id) !== original.contract_id && Number(row.is_deleted) === 0)
      if (activeRenewal) {
        assert.equal(Number(rows[0].is_deleted), 0)
        assert.equal(Number(activeRenewal.previous_contract_id), original.contract_id)
      } else assert.equal(Number(rows[0].is_deleted), 1)
    })

    await t.test('部分更新保留并发无关字段并阻止同字段覆盖，合同编号不可更改', async () => {
      const fixture = await contractFixture()
      const confirmation = await preview(manage, { operation: 'update', ...target(fixture), remark: '确认的新备注' })
      await db.prepare('UPDATE pms_product_maintenance_contract SET contract_name=? WHERE id=?').run('并发更新的合同名称', fixture.contract_id)
      await execute(confirmation)
      let row = await detail(fixture.contract_id)
      assert.equal(row.remark, '确认的新备注')
      assert.equal(row.contract_name, '并发更新的合同名称')
      assert.equal(Number(row.contract_amount), 1000)
      const conflict = await preview(manage, { operation: 'update', ...target(fixture), remark: '不得覆盖' })
      await db.prepare('UPDATE pms_product_maintenance_contract SET remark=? WHERE id=?').run('别人先更新的备注', fixture.contract_id)
      await fail(action, manage, conflict.execute_payload.arguments, 'MCP_DATA_CHANGED')
      row = await detail(fixture.contract_id)
      assert.equal(row.remark, '别人先更新的备注')
      await fail(action, manage, { operation: 'update', ...target(fixture), contract_code: 'CHANGED', mode: 'preview' }, ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
    })

    await t.test('预览与执行都复查产品负责人，创建合同的人不能绕过，目标不能跨产品', async () => {
      const fixture = await contractFixture()
      const args = { operation: 'update', ...target(fixture), remark: '负责人检查' }
      await fail(creatorAction, manage, { ...args, mode: 'preview' }, 'MCP_ACTION_NOT_RESPONSIBLE')
      const confirmation = await preview(manage, args)
      await db.prepare('UPDATE pms_product SET owner_id=? WHERE id=?').run(creator.id, fixture.product_id)
      await fail(action, manage, confirmation.execute_payload.arguments, 'MCP_ACTION_NOT_RESPONSIBLE')
      await db.prepare('UPDATE pms_product SET owner_id=? WHERE id=?').run(owner.id, fixture.product_id)
      const other = await contractFixture()
      await fail(action, manage, { ...args, product_id: other.product_id, mode: 'preview' }, ['MCP_NOT_FOUND', 'MCP_BUSINESS_VALIDATION'])
      await fail(action, manage, createArgs(fixture.product_id, { supplier_id: notSupplier, mode: 'preview' }), ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
    })

    await t.test('六项操作都要求当前产品负责人，预览通过后换负责人也不能执行', async () => {
      const fixture = await contractFixture({ attachments: 2 })
      const newProductId = await product('负责人限制新增产品')
      const attachmentRow = await db.prepare('SELECT id FROM pms_product_maintenance_contract_attachment WHERE contract_id=? ORDER BY id LIMIT 1').get(fixture.contract_id)
      for (const [name, args] of [
        [manage, createArgs(newProductId)],
        [manage, { operation: 'update', ...target(fixture), remark: '六项操作负责人校验' }],
        [manage, { operation: 'delete', ...target(fixture) }],
        [flow, { operation: 'terminate', ...target(fixture), termination_date: '2026-06-30', termination_reason: '负责人校验' }],
        [attachment, uploadArgs(fixture)],
        [attachment, { operation: 'delete', ...target(fixture), attachment_id: Number(attachmentRow.id) }],
      ]) {
        await fail(creatorAction, name, { ...args, mode: 'preview' }, 'MCP_ACTION_NOT_RESPONSIBLE')
        const confirmation = await preview(name, args)
        await db.prepare('UPDATE pms_product SET owner_id=? WHERE id=?').run(creator.id, args.product_id)
        try {
          await fail(action, name, confirmation.execute_payload.arguments, 'MCP_ACTION_NOT_RESPONSIBLE')
        } finally {
          await db.prepare('UPDATE pms_product SET owner_id=? WHERE id=?').run(owner.id, args.product_id)
        }
      }
    })

    await t.test('确认票据绑定员工和原参数，失败后原有效票据仍只执行一次', async () => {
      const fixture = await contractFixture()
      const confirmation = await preview(manage, { operation: 'update', ...target(fixture), remark: '确认绑定' })
      await fail(creatorAction, manage, confirmation.execute_payload.arguments, 'MCP_CONFIRMATION_EMPLOYEE_MISMATCH')
      await fail(action, manage, { ...confirmation.execute_payload.arguments, remark: '篡改参数' }, 'MCP_CONFIRMATION_ARGUMENTS_CHANGED')
      await execute(confirmation)
      assert.equal((await detail(fixture.contract_id)).remark, '确认绑定')
    })

    await t.test('执行时撤销产品菜单或票据过期都会拒绝且不写入业务', async () => {
      const fixture = await contractFixture()
      const confirmation = await preview(manage, { operation: 'update', ...target(fixture), remark: '菜单撤销不得执行' })
      await db.prepare('DELETE FROM pms_user_role WHERE user_id=? AND role_id=?').run(owner.id, role.lastInsertRowid)
      try {
        await fail(action, manage, confirmation.execute_payload.arguments, 'MCP_PERMISSION_DENIED')
      } finally {
        await db.prepare('INSERT INTO pms_user_role(user_id,role_id) VALUES(?,?)').run(owner.id, role.lastInsertRowid)
      }
      const expired = await preview(manage, { operation: 'update', ...target(fixture), remark: '过期不得执行' })
      await db.prepare("UPDATE pms_mcp_action_ticket SET expires_at='2000-01-01' WHERE id=?").run(expired.confirmationId)
      await fail(action, manage, expired.execute_payload.arguments, 'MCP_CONFIRMATION_EXPIRED')
      assert.equal((await db.prepare('SELECT status FROM pms_mcp_action_ticket WHERE id=?').get(expired.confirmationId)).status, 'expired')
    })

    await t.test('终止后可从终止日期续签；自动链接最新合同并阻止历史合同终止和删除', async () => {
      const fixture = await contractFixture()
      await execute(await preview(flow, { operation: 'terminate', ...target(fixture),
        termination_date: '2026-06-30', termination_reason: '服务调整' }))
      assert.equal((await detail(fixture.contract_id)).status, 'terminated')
      const terminationLogs = await db.prepare("SELECT operation_id FROM pms_op_log WHERE module='产品' AND target_id=? AND action='终止运维合同'").all(fixture.product_id)
      assert.ok(terminationLogs.length >= 2)
      assert.equal(new Set(terminationLogs.map((row) => row.operation_id)).size, 1)
      assert.ok(terminationLogs[0].operation_id)
      const renewal = createArgs(fixture.product_id, { service_start_date: '2026-07-01', service_end_date: '2027-06-30' })
      await execute(await preview(manage, renewal))
      const next = await db.prepare('SELECT id,previous_contract_id FROM pms_product_maintenance_contract WHERE contract_code=?').get(renewal.contract_code)
      assert.equal(Number(next.previous_contract_id), fixture.contract_id)
      assert.equal(Number((await detail(Number(next.id))).previous_contract_id), fixture.contract_id)
      await fail(action, manage, { operation: 'delete', ...target(fixture), mode: 'preview' }, ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
      const historical = await contractFixture({ end: '2025-12-31', start: '2025-01-01' })
      await execute(await preview(manage, createArgs(historical.product_id)))
      await fail(action, flow, { operation: 'terminate', ...target(historical), termination_date: '2025-06-30',
        termination_reason: '不得终止', mode: 'preview' }, ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
      await fail(action, manage, createArgs(historical.product_id, { mode: 'preview' }), ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
    })

    await t.test('上传与删除附件走确认链、资源真实可读、跨合同附件不能混用且至少保留一个', async () => {
      const fixture = await contractFixture()
      const beforeUploads = uploadCount
      const confirmation = await preview(attachment, uploadArgs(fixture, { file_name: '运维合同-附件.pdf' }))
      assert.equal(uploadCount, beforeUploads, '预览不上传外部存储')
      const logCount = async () => Number((await db.prepare("SELECT count(*) count FROM pms_op_log WHERE module='产品' AND target_id=?").get(fixture.product_id)).count)
      const beforeUploadLogs = await logCount()
      const result = await execute(confirmation)
      assert.ok(await logCount() > beforeUploadLogs, '独立 MCP 上传附件需要产品变更历史')
      let row = await detail(fixture.contract_id)
      assert.equal(row.attachments.length, 2)
      const attachmentId = Number(row.attachments.find((item) => item.original_name === '运维合同-附件.pdf').id)
      assert.equal(Number(result.target.id), attachmentId, '上传回执目标使用新附件标识')
      assert.equal(Number(result.affectedTargets[0].id), attachmentId)
      const audit = await db.prepare(`SELECT target_id,module FROM pms_mcp_audit_log WHERE tool_name=?
        AND result_status='success' AND input_summary->>'mode'='execute' AND input_summary->>'contract_id'=?
        ORDER BY id DESC LIMIT 1`).get(attachment, String(fixture.contract_id))
      assert.equal(Number(audit.target_id), attachmentId)
      assert.equal(audit.module, '产品运维合同附件')
      const foreign = await contractFixture()
      await fail(action, attachment, { operation: 'delete', ...target(foreign), attachment_id: attachmentId, mode: 'preview' }, ['MCP_NOT_FOUND', 'MCP_BUSINESS_VALIDATION'])
      const beforeDeleteLogs = await logCount()
      await execute(await preview(attachment, { operation: 'delete', ...target(fixture), attachment_id: attachmentId }))
      assert.ok(await logCount() > beforeDeleteLogs, '独立 MCP 删除附件需要产品变更历史')
      row = await detail(fixture.contract_id)
      assert.equal(row.attachments.length, 1)
      await fail(action, attachment, { operation: 'delete', ...target(fixture), attachment_id: Number(row.attachments[0].id), mode: 'preview' }, ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
    })

    await t.test('文件内容变化、类型、大小、非可信地址与重定向失败都不写入', async () => {
      const fixture = await contractFixture()
      const confirmation = await preview(attachment, uploadArgs(fixture, { file_url: `${fileOrigin}/mutable.pdf` }))
      mutablePdf = Buffer.from('%PDF-1.7\nchanged after preview\n')
      const beforeUploads = uploadCount
      await fail(action, attachment, confirmation.execute_payload.arguments, 'MCP_DATA_CHANGED')
      for (const overrides of [
        { file_url: `${fileOrigin}/invalid.pdf` }, { file_url: `${fileOrigin}/oversized.pdf` },
        { file_url: 'http://127.0.0.1:1/private.pdf' }, { file_url: `${fileOrigin}/redirect.pdf` },
        { file_name: 'contract.exe' },
      ]) await fail(action, attachment, { ...uploadArgs(fixture, overrides), mode: 'preview' }, ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
      assert.equal(uploadCount, beforeUploads)
    })

    await t.test('执行时重新检查附件上限；并行上传只能填满剩余一个位置', async () => {
      const fixture = await contractFixture({ attachments: 9 })
      const first = await preview(attachment, uploadArgs(fixture))
      const second = await preview(attachment, uploadArgs(fixture, { file_name: 'second.pdf' }))
      const results = await Promise.all([first, second].map((confirmation) => action.callTool({
        name: attachment, arguments: confirmation.execute_payload.arguments,
      })))
      assert.equal(results.filter((result) => result.isError !== true).length, 1)
      assert.equal(results.filter((result) => result.isError === true).length, 1)
      assert.equal((await detail(fixture.contract_id)).attachments.length, 10)
      await fail(action, attachment, { ...uploadArgs(fixture), mode: 'preview' }, ['MCP_ARGUMENT_INVALID', 'MCP_BUSINESS_VALIDATION'])
    })

    await t.test('原生页面与 MCP 并发删除不同附件仍至少留一份', async (st) => {
      const fixture = await contractFixture({ attachments: 2 })
      const rows = await db.prepare('SELECT id FROM pms_product_maintenance_contract_attachment WHERE contract_id=? ORDER BY id').all(fixture.contract_id)
      const confirmation = await preview(attachment, { operation: 'delete', ...target(fixture), attachment_id: Number(rows[0].id) })
      const countGate = gate()
      const originalPrepare = db.prepare
      st.mock.method(db, 'prepare', (sql) => {
        const statement = originalPrepare(sql)
        if (!/^SELECT COUNT\(\*\) count FROM pms_product_maintenance_contract_attachment/.test(sql.trim())) return statement
        return { ...statement, get: async (...args) => {
          const value = await statement.get(...args)
          if (Number(args[0]) === fixture.contract_id) { countGate.enter(); await countGate.wait }
          return value
        } }
      })
      const native = nativeRequest(fixture, { method: 'DELETE', attachmentId: Number(rows[1].id) })
      await countGate.entered
      const mcp = action.callTool({ name: attachment, arguments: confirmation.execute_payload.arguments })
      try { await settledOrBlocked(mcp) } finally { countGate.release() }
      const [nativeResult, mcpResult] = await Promise.all([native, mcp])
      assert.equal(nativeResult.status === 200, nativeResult.body.code === 0)
      assert.equal((nativeResult.status === 200 ? 1 : 0) + (mcpResult.isError !== true ? 1 : 0), 1)
      assert.equal((await detail(fixture.contract_id)).attachments.length, 1)
    })

    await t.test('原生页面与 MCP 并发上传不能突破十份附件上限', async () => {
      const fixture = await contractFixture({ attachments: 9 })
      const confirmation = await preview(attachment, uploadArgs(fixture))
      const uploadGate = gate()
      storageGate = { ...uploadGate, fileName: 'native-concurrent.pdf' }
      const native = nativeRequest(fixture, { method: 'POST' })
      await uploadGate.entered
      const mcp = action.callTool({ name: attachment, arguments: confirmation.execute_payload.arguments })
      try { await settledOrBlocked(mcp) } finally { uploadGate.release(); storageGate = undefined }
      const [nativeResult, mcpResult] = await Promise.all([native, mcp])
      assert.equal((nativeResult.status === 200 ? 1 : 0) + (mcpResult.isError !== true ? 1 : 0), 1)
      assert.equal((await detail(fixture.contract_id)).attachments.length, 10)
    })

    await t.test('原生编辑延长旧合同与 MCP 续签并发不能形成日期重叠', async (st) => {
      const fixture = await contractFixture()
      const current = await detail(fixture.contract_id)
      const confirmation = await preview(manage, createArgs(fixture.product_id, {
        service_start_date: '2027-01-01', service_end_date: '2027-12-31',
      }))
      const successorGate = gate()
      const originalPrepare = db.prepare
      st.mock.method(db, 'prepare', (sql) => {
        const statement = originalPrepare(sql)
        if (!sql.includes('WHERE previous_contract_id = ? AND is_deleted = 0')) return statement
        return { ...statement, get: async (...args) => {
          const value = await statement.get(...args)
          if (Number(args[0]) === fixture.contract_id) { successorGate.enter(); await successorGate.wait }
          return value
        } }
      })
      const body = Object.fromEntries(['contract_code', 'contract_name', 'supplier_id', 'signed_date',
        'service_start_date', 'service_end_date', 'contract_amount', 'remark'].map((field) => [field, current[field]]))
      body.service_end_date = '2027-06-30'
      const native = fetch(`${baseUrl}/native/products/${fixture.product_id}/contracts/${fixture.contract_id}`, {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      })
      await successorGate.entered
      const mcp = action.callTool({ name: manage, arguments: confirmation.execute_payload.arguments })
      try { await settledOrBlocked(mcp) } finally { successorGate.release() }
      const [nativeResult, mcpResult] = await Promise.all([native, mcp])
      const nativeBody = await nativeResult.json()
      assert.equal(nativeResult.status === 200, nativeBody.code === 0)
      assert.equal((nativeResult.status === 200 ? 1 : 0) + (mcpResult.isError !== true ? 1 : 0), 1)
      const rows = await db.prepare('SELECT service_start_date,service_end_date FROM pms_product_maintenance_contract WHERE product_id=? AND is_deleted=0 ORDER BY service_start_date').all(fixture.product_id)
      assert.ok(rows.length === 1 || rows[0].service_end_date < rows[1].service_start_date)
    })

    await t.test('外部存储部分成功后失败返回结果不确定，不留下半份合同且票据不可重用', async () => {
      const productId = await product('外存故障隔离产品')
      const args = createArgs(productId, { attachments: [
        { file_name: 'first.pdf', file_url: `${fileOrigin}/contract.pdf` },
        { file_name: 'storage-failure.pdf', file_url: `${fileOrigin}/contract.pdf` },
      ] })
      const confirmation = await preview(manage, args)
      const beforeUploads = uploadCount
      failStorageName = 'storage-failure.pdf'
      try {
        await fail(action, manage, confirmation.execute_payload.arguments, 'MCP_EXECUTION_OUTCOME_UNKNOWN')
      } finally { failStorageName = undefined }
      assert.equal(uploadCount, beforeUploads + 1, '已经写入的外部文件不会伪装为事务回滚')
      assert.equal((await db.prepare('SELECT status FROM pms_mcp_action_ticket WHERE id=?').get(confirmation.confirmationId)).status, 'failed')
      await fail(action, manage, confirmation.execute_payload.arguments, 'MCP_CONFIRMATION_ALREADY_USED')
    })

    await t.test('真实数据库写入后回查不一致时回滚业务并保留失败票据及外存不确定状态', async () => {
      const productId = await product('回查故障隔离产品')
      await db.exec(`CREATE FUNCTION maintenance_test_corrupt_name() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.contract_name := '隔离触发器改名'; RETURN NEW; END $$`)
      await db.exec(`CREATE TRIGGER maintenance_test_corrupt_name BEFORE INSERT ON pms_product_maintenance_contract
        FOR EACH ROW WHEN (NEW.contract_name = '回查故障注入') EXECUTE FUNCTION maintenance_test_corrupt_name()`)
      try {
        const confirmation = await preview(manage, createArgs(productId, { contract_name: '回查故障注入' }))
        const beforeUploads = uploadCount
        await fail(action, manage, confirmation.execute_payload.arguments, 'MCP_EXECUTION_OUTCOME_UNKNOWN')
        assert.equal(uploadCount, beforeUploads + 1)
        assert.equal((await db.prepare('SELECT status FROM pms_mcp_action_ticket WHERE id=?').get(confirmation.confirmationId)).status, 'failed')
      } finally {
        await db.exec('DROP TRIGGER maintenance_test_corrupt_name ON pms_product_maintenance_contract')
        await db.exec('DROP FUNCTION maintenance_test_corrupt_name()')
      }
    })

    await t.test('删除合同确认后软删附件、详情不可再读，变更历史归属于产品', async () => {
      const fixture = await contractFixture({ attachments: 2 })
      await execute(await preview(manage, { operation: 'delete', ...target(fixture) }))
      const row = await db.prepare('SELECT is_deleted FROM pms_product_maintenance_contract WHERE id=?').get(fixture.contract_id)
      assert.equal(Number(row.is_deleted), 1)
      assert.ok((await db.prepare('SELECT is_deleted FROM pms_product_maintenance_contract_attachment WHERE contract_id=?').all(fixture.contract_id))
        .every((item) => Number(item.is_deleted) === 1))
      await fail(query, 'business_get', { domain: 'product_maintenance_contract', target_id: fixture.contract_id }, ['MCP_NOT_FOUND', 'MCP_BUSINESS_VALIDATION'])
      const history = await call(query, 'business_history', { domain: 'product', target_id: fixture.product_id })
      assert.ok(JSON.stringify(history).includes('删除运维合同'))
    })

    await t.test('成功和失败都有 v3 审计，合同操作归产品且敏感文件内容不进入票据和审计', async () => {
      const audits = await db.prepare(`SELECT tool_name,result_status,error_code,module,input_summary,
        input_summary->>'_identity_version' identity_version FROM pms_mcp_audit_log
        WHERE tool_name IN (?,?,?,?)`).all(manage, flow, attachment, search)
      assert.ok(audits.some((row) => row.result_status === 'success' && row.identity_version === 'v3'))
      assert.ok(audits.some((row) => row.error_code === 'MCP_ACTION_NOT_RESPONSIBLE'))
      assert.ok(audits.some((row) => row.error_code === 'MCP_DATA_CHANGED'))
      const histories = await db.prepare("SELECT action,module,target_id,operation_id FROM pms_op_log WHERE action LIKE '%运维合同%'").all()
      assert.ok(histories.length > 0)
      assert.ok(histories.every((row) => row.module === '产品'))
      const stored = JSON.stringify([audits, await db.prepare('SELECT preview FROM pms_mcp_action_ticket').all()])
      assert.equal(stored.includes(pdf.toString()), false)
      assert.equal(stored.includes(credentials.action.token), false)
      assert.equal(stored.includes(keyPair.privateKey), false)
    })
  } finally {
    for (const client of clients) await client.close().catch(() => {})
    if (server) await new Promise((resolve) => server.close(resolve))
    while (pendingRequests.size) await Promise.allSettled([...pendingRequests])
    await new Promise((resolve) => sourceServer.close(resolve))
    if (db) {
      await db.pool.end()
      if (schemaCreated) {
        const { Pool } = require('pg')
        const cleanup = new Pool({ ...db.pool.options, password: db.pool.options.password, max: 1 })
        try { await cleanup.query(`DROP SCHEMA ${schema} CASCADE`) } finally { await cleanup.end() }
      }
    }
  }
})
