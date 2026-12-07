import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildFileFromUrl } from '../backend/src/mcp/actionTools.js'
import { createStagingServer } from '../deploy/vertex-attachment-staging/server.cjs'

const uploadRoute = '/api/mcp/attachments/stage'
const credential = 's'.repeat(43)
const downloadOrigin = 'https://sidm-attachments.example.com:8443'
const file = Buffer.from('synthetic attachment for SIDM')

async function fixture(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'sidm-stage-'))
  const server = await createStagingServer({ root, credential, downloadOrigin, ...options })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  })
  const upload = (body, headers = {}) => fetch(origin + uploadRoute, {
    method: 'POST',
    headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/octet-stream', ...headers },
    body,
  })
  return { server, root, origin, upload }
}

test('a restart preserves live files and removes interrupted uploads', async (t) => {
  const { root, upload } = await fixture(t)
  const response = await upload(file)
  assert.equal(response.status, 201)
  const downloadPath = new URL((await response.json()).file_url).pathname
  const stagedFile = join(root, downloadPath.split('/').at(-1))
  assert.equal((await stat(stagedFile)).mode & 0o777, 0o600)
  const incomplete = 'B'.repeat(22)
  await writeFile(join(root, `.${incomplete}.upload`), file)

  const restarted = await createStagingServer({ root, credential, downloadOrigin })
  restarted.listen(0, '127.0.0.1')
  await once(restarted, 'listening')
  t.after(() => new Promise((resolve) => restarted.close(resolve)))
  const origin = `http://127.0.0.1:${restarted.address().port}`
  const read = await fetch(origin + downloadPath)
  assert.equal(read.status, 200)
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), file)
  assert.deepEqual(await readdir(root), [downloadPath.split('/').at(-1)])
})

test('the authorized upload returns an opaque URL and its exact bytes until expiration', async (t) => {
  let now = Date.now()
  const { server, root, origin, upload } = await fixture(t, { now: () => now })
  const response = await upload(file)
  assert.equal(response.status, 201)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const result = await response.json()
  const downloadUrl = new URL(result.file_url)
  assert.equal(downloadUrl.origin, downloadOrigin)
  assert.match(downloadUrl.pathname, /^\/r\/[A-Za-z0-9_-]{22}$/)
  assert.equal(result.size, file.length)
  assert.equal(result.sha256, createHash('sha256').update(file).digest('hex'))
  const expiresAt = Date.parse(result.expires_at)
  assert.ok(expiresAt >= now + 299_999 && expiresAt <= now + 300_000)

  const download = origin + new URL(result.file_url).pathname
  for (let index = 0; index < 2; index += 1) {
    const read = await fetch(download, { redirect: 'manual' })
    assert.equal(read.status, 200)
    assert.equal(read.headers.get('cache-control'), 'no-store')
    assert.deepEqual(Buffer.from(await read.arrayBuffer()), file)
  }
  const actionFile = await buildFileFromUrl({
    file_name: 'sidm-synthetic.xlsx',
    file_url: result.file_url,
    mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }, {
    allowedOrigins: [downloadOrigin],
    fetchImpl: (url, options) => fetch(origin + url.pathname, options),
  })
  assert.equal(actionFile.originalname, 'sidm-synthetic.xlsx')
  assert.equal(actionFile.size, result.size)
  assert.deepEqual(actionFile.buffer, file)

  now = expiresAt + 1
  assert.equal((await fetch(download)).status, 404)
  await server.removeExpiredFiles()
  assert.deepEqual(await readdir(root), [])
})

test('only authenticated binary uploads within the file and storage limits are stored', async (t) => {
  const { root, origin, upload } = await fixture(t, { maxFileBytes: file.length, maxStoredBytes: file.length })
  assert.equal((await upload(file, { authorization: 'Bearer wrong' })).status, 401)
  assert.equal((await upload(file, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await upload(Buffer.alloc(0))).status, 400)
  assert.equal((await upload(Buffer.alloc(file.length + 1))).status, 413)
  assert.equal((await fetch(origin + '/r/')).status, 404)
  assert.equal((await fetch(origin + uploadRoute)).status, 404)
  assert.deepEqual(await readdir(root), [])

  const responses = await Promise.all([upload(file), upload(file)])
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 507])
  assert.equal((await readdir(root)).length, 1)
})
