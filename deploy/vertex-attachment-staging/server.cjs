const { createHash, randomBytes, timingSafeEqual } = require('node:crypto')
const { createWriteStream } = require('node:fs')
const fs = require('node:fs/promises')
const { createServer } = require('node:http')
const { join } = require('node:path')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const UPLOAD_PATH = '/api/mcp/attachments/stage'
const TOKEN = /^[A-Za-z0-9_-]{22}$/
const DOWNLOAD_PATH = /^\/r\/([A-Za-z0-9_-]{22})$/
const TTL_MS = 5 * 60_000
const MIB = 1024 * 1024

function reply(res, status, body) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function createStagingServer({
  root, credential, downloadOrigin, now = Date.now,
  maxFileBytes = 20 * MIB, maxStoredBytes = 400 * MIB,
}) {
  const origin = new URL(downloadOrigin)
  if (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`) throw new Error('Invalid download origin')
  if (!/^[A-Za-z0-9_-]{43}$/.test(credential || '')) throw new Error('Invalid upload credential')
  const expectedAuth = Buffer.from(`Bearer ${credential}`)

  await fs.mkdir(root, { recursive: true, mode: 0o700 })
  const files = new Map()
  let usedBytes = 0
  let activeUploads = 0
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const filePath = join(root, entry.name)
    if (/^\.[A-Za-z0-9_-]{22}\.upload$/.test(entry.name)) await fs.unlink(filePath)
    if (!TOKEN.test(entry.name)) continue
    const stats = await fs.stat(filePath)
    files.set(entry.name, { size: stats.size, expiresAt: stats.mtimeMs + TTL_MS })
    usedBytes += stats.size
  }

  let cleanup
  async function removeExpiredFiles() {
    if (cleanup) return cleanup
    cleanup = (async () => {
      for (const [id, file] of files) {
        if (file.expiresAt > now()) continue
        await fs.unlink(join(root, id)).catch((error) => {
          if (error.code !== 'ENOENT') throw error
        })
        files.delete(id)
        usedBytes -= file.size
      }
    })()
    try { await cleanup } finally { cleanup = undefined }
  }
  await removeExpiredFiles()

  async function upload(req, res) {
    const actualAuth = Buffer.from(req.headers.authorization || '')
    if (actualAuth.length !== expectedAuth.length || !timingSafeEqual(actualAuth, expectedAuth)) {
      return reply(res, 401, { error: 'unauthorized' })
    }
    if (req.headers['content-type'] !== 'application/octet-stream' || req.headers['content-encoding']) {
      return reply(res, 415, { error: 'expected binary content' })
    }
    const size = Number(req.headers['content-length'])
    if (!Number.isSafeInteger(size) || size < 1) return reply(res, 400, { error: 'invalid content length' })
    if (size > maxFileBytes) return reply(res, 413, { error: 'file too large' })
    await removeExpiredFiles()
    if (activeUploads >= 4) return reply(res, 429, { error: 'too many uploads' })
    if (usedBytes + size > maxStoredBytes || files.size + activeUploads >= 100) {
      return reply(res, 507, { error: 'staging capacity reached' })
    }

    const id = randomBytes(16).toString('base64url')
    const pending = join(root, `.${id}.upload`)
    activeUploads += 1
    usedBytes += size
    try {
      const sha256 = createHash('sha256')
      let received = 0
      const measure = new Transform({
        transform(bytes, encoding, done) {
          received += bytes.length
          sha256.update(bytes)
          done(received > size ? new Error('Unexpected body length') : null, bytes)
        },
      })
      await pipeline(req, measure, createWriteStream(pending, { flags: 'wx', mode: 0o600 }))
      if (received !== size) throw new Error('Incomplete file')
      const storedAt = now()
      const expiresAt = storedAt + TTL_MS
      await fs.utimes(pending, new Date(storedAt), new Date(storedAt))
      await fs.rename(pending, join(root, id))
      files.set(id, { size, expiresAt })
      reply(res, 201, {
        file_url: `${origin.origin}/r/${id}`,
        expires_at: new Date(expiresAt).toISOString(),
        sha256: sha256.digest('hex'),
        size,
      })
    } finally {
      activeUploads -= 1
      if (!files.has(id)) {
        usedBytes -= size
        await fs.rm(pending, { force: true })
      }
    }
  }

  const server = createServer({ requestTimeout: 55_000, headersTimeout: 10_000 }, async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === UPLOAD_PATH) return await upload(req, res)
      const id = req.method === 'GET' && DOWNLOAD_PATH.exec(req.url)?.[1]
      const file = files.get(id)
      if (!file || file.expiresAt <= now()) return reply(res, 404, { error: 'not found' })
      const handle = await fs.open(join(root, id)).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
      if (!handle) return reply(res, 404, { error: 'not found' })
      res.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/octet-stream',
        'Content-Length': file.size,
      })
      await pipeline(handle.createReadStream(), res)
    } catch (error) {
      if (res.destroyed) return
      console.error('Attachment staging request failed', error.code || 'INTERNAL')
      if (res.headersSent) return res.destroy()
      reply(res, 500, { error: 'staging unavailable' })
    }
  })
  const timer = setInterval(() => removeExpiredFiles().catch((error) => {
    console.error('Attachment staging cleanup failed', error.code || 'INTERNAL')
  }), 30_000).unref()
  server.on('close', () => clearInterval(timer))
  server.removeExpiredFiles = removeExpiredFiles
  return server
}

async function main() {
  const server = await createStagingServer({
    root: process.env.SIDM_VERTEX_STAGE_ROOT,
    credential: process.env.SIDM_VERTEX_STAGE_TOKEN,
    downloadOrigin: process.env.SIDM_VERTEX_STAGE_DOWNLOAD_ORIGIN,
  })
  server.listen(18443, '127.0.0.1')
}

if (require.main === module) main().catch((error) => {
  console.error('Attachment staging failed to start', error.code || 'CONFIGURATION')
  process.exitCode = 1
})

module.exports = { createStagingServer }
