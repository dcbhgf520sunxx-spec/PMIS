const test = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

test('主任务完成排除已关闭子任务，页面与 MCP 使用相同校验', {
  skip: process.env.RUN_DB_INTEGRATION !== '1',
}, async t => {
  const schema = 'task_completion_' + randomBytes(6).toString('hex')
  process.env.DB_OPTIONS = '-c search_path=' + schema + ' -c timezone=Asia/Shanghai'
  const db = require('../src/db')
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(db.pool.options.host))
  await db.exec('CREATE SCHEMA ' + schema)
  t.after(async () => {
    await db.exec('DROP SCHEMA ' + schema + ' CASCADE')
    await db.pool.end()
  })
  await db.exec(fs.readFileSync(path.join(__dirname, '../db/init/001_schema.sql'), 'utf8').replace(/^ALTER (DATABASE|ROLE).*$/gm, ''))
  const { toggleStatus } = require('../src/controllers/taskController')
  const { dispatchMcpTool } = require('../src/mcp/dispatcher')
  const client = await db.prepare("INSERT INTO pms_mcp_client(name,token_prefix,token_hash,endpoint_type) VALUES('任务验收','task-test',?,'action')").run(randomUUID())
  const context = {
    endpointType: 'action', allowedMenuPaths: new Set(['/tasks']), allowedPermissionCodes: new Set(),
    user: { id: 1, employeeNo: 'admin', realName: '验收' },
    client: { id: Number(client.lastInsertRowid) }, ip: '127.0.0.1',
  }
  const call = args => dispatchMcpTool('task_flow', args, { ...context, requestId: randomUUID(), auditRequestId: randomUUID() })
  const done = { status: 2, actual_end_date: '2026-10-26' }
  const close = { status: 4, close_date: '2026-10-26', close_reason: '取消导入' }
  const preview = (id, body = done) => call({ operation: 'change_status', mode: 'preview', id, ...body })
  async function task(parent = null, status = 1) {
    const result = await db.prepare(`INSERT INTO pms_task(name,parent_task_id,status,task_type,source_type,creator_id,expected_end_date)
      VALUES(?,?,?,(SELECT MIN(id) FROM pms_archive),3,1,CURRENT_DATE)`).run(randomUUID(), parent, status)
    const id = Number(result.lastInsertRowid)
    await db.exec('INSERT INTO pms_task_owner(task_id,user_id) VALUES(?,1)', [id])
    return id
  }
  async function change(id, body = done, expected = 200) {
    let result
    await toggleStatus({ params: { id }, body, user: context.user, ip: context.ip }, {
      status(code) { this.code = code; return this },
      json(value) { result = { status: this.code || 200, ...value } },
    })
    assert.equal(result.status, expected, JSON.stringify(result))
    return expected === 200 ? result.data : result.message
  }
  const parent = await task()
  const closed = await task(parent)
  const last = await task(parent)
  const deleted = await task(parent, 0)
  await db.prepare('UPDATE pms_task SET is_deleted=1 WHERE id=?').run(deleted)
  await change(closed, close)
  assert.match(await change(parent, done, 400), /还有 1 个未完成子任务/)
  await assert.rejects(preview(parent), /还有 1 个未完成子任务/)
  assert.equal((await change(last)).allSubtasksCompleted, true)
  await call((await preview(parent)).execute_payload.arguments)
  assert.equal((await db.prepare('SELECT status FROM pms_task WHERE id=?').get(parent)).status, 2)
  assert.match(await change(closed, { status: 1 }, 400), /主任务已完成/)
  await assert.rejects(preview(closed, { status: 1 }), /主任务已完成/)
  assert.deepEqual(await db.prepare('SELECT status,close_date,close_reason FROM pms_task WHERE id=?').get(closed), close)

  const second = await task()
  await task(second, 2)
  assert.equal((await change(await task(second), close)).allSubtasksCompleted, true)
  await change(second)
  const third = await task()
  assert.equal((await change(await task(third), close)).allSubtasksCompleted, false)
  await change(third)
})
