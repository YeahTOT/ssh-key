const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { Client } = require('ssh2')

const KEY_ROOT = path.join(os.homedir(), '.ssh', 'utools-ssh-key')
const SSH_DIR = path.join(os.homedir(), '.ssh')
const SSH_CONFIG_PATH = path.join(SSH_DIR, 'config')
const DB_PREFIX = 'ssh-key-record:'

function normalizeTarget (target) {
  const raw = String(target.remote || '').trim()
  const port = Number(target.port || 22)
  let user = String(target.user || '').trim()
  let host = String(target.host || '').trim()

  if (raw) {
    const atIndex = raw.lastIndexOf('@')
    if (atIndex >= 0) {
      user = raw.slice(0, atIndex).trim()
      host = raw.slice(atIndex + 1).trim()
    } else {
      host = raw
    }
  }

  if (!user) throw new Error('请输入远程用户名，例如 root')
  if (!host) throw new Error('请输入远程主机地址')
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SSH 端口必须是 1-65535 之间的数字')
  }

  const targetId = `${user}@${host}:${port}`
  const safeName = targetId.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '')
  const folderHash = crypto.createHash('sha1').update(targetId).digest('hex').slice(0, 8)
  const keyDir = path.join(KEY_ROOT, `${safeName || 'remote'}_${folderHash}`)

  return {
    user,
    host,
    port,
    targetId,
    remark: String(target.remark || '').trim() || targetId,
    keyDir,
    privateKeyPath: path.join(keyDir, 'id_ed25519'),
    publicKeyPath: path.join(keyDir, 'id_ed25519.pub')
  }
}

function readDbDoc (targetId) {
  if (!window.utools || !window.utools.db) return null
  return window.utools.db.get(DB_PREFIX + targetId)
}

function saveRecord (record) {
  if (!window.utools || !window.utools.db) return record

  const oldDoc = readDbDoc(record.targetId)
  const now = new Date().toISOString()
  const doc = {
    _id: DB_PREFIX + record.targetId,
    data: {
      ...record,
      createdAt: oldDoc && oldDoc.data ? oldDoc.data.createdAt : now,
      updatedAt: now
    }
  }
  if (oldDoc && oldDoc._rev) doc._rev = oldDoc._rev
  window.utools.db.put(doc)
  return doc.data
}

function escapeSshConfigValue (value) {
  return String(value).replace(/\\/g, '/').replace(/"/g, '\\"')
}

function buildDirectSshCommand (record) {
  const portPart = Number(record.port) === 22 ? '' : ` -p ${record.port}`
  return `ssh${portPart} ${record.user}@${record.host}`
}

function buildSshConfigBlock (record) {
  const targetId = record.targetId || `${record.user}@${record.host}:${record.port}`
  const identityFile = escapeSshConfigValue(record.privateKeyPath)

  return [
    `# >>> uTools ssh-key: ${targetId}`,
    `Host ${record.host}`,
    `  HostName ${record.host}`,
    `  User ${record.user}`,
    `  Port ${record.port}`,
    `  IdentityFile "${identityFile}"`,
    '  IdentitiesOnly yes',
    `# <<< uTools ssh-key: ${targetId}`
  ].join(os.EOL)
}

function removeManagedSshConfigBlock (content, targetId) {
  const escapedTargetId = targetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`(?:\\r?\\n)?# >>> uTools ssh-key: ${escapedTargetId}[\\s\\S]*?# <<< uTools ssh-key: ${escapedTargetId}(?:\\r?\\n)?`, 'g')
  return content.replace(pattern, os.EOL)
}

function upsertLocalSshConfig (record) {
  fs.mkdirSync(SSH_DIR, { recursive: true })

  const current = fs.existsSync(SSH_CONFIG_PATH)
    ? fs.readFileSync(SSH_CONFIG_PATH, 'utf8')
    : ''
  const withoutOldBlock = removeManagedSshConfigBlock(current, record.targetId).trim()
  const nextBlock = buildSshConfigBlock(record)
  const nextContent = withoutOldBlock
    ? `${nextBlock}${os.EOL}${os.EOL}${withoutOldBlock}${os.EOL}`
    : `${nextBlock}${os.EOL}`

  fs.writeFileSync(SSH_CONFIG_PATH, nextContent, 'utf8')

  const updatedRecord = {
    ...record,
    sshConfigPath: SSH_CONFIG_PATH,
    sshConfigHost: record.host,
    directSshCommand: buildDirectSshCommand(record)
  }
  return saveRecord(updatedRecord)
}

function listRecords () {
  if (!window.utools || !window.utools.db) return []
  return window.utools.db.allDocs(DB_PREFIX).map((doc) => doc.data).filter(Boolean)
}

function ensureSshKeygenAvailable () {
  const result = spawnSync('ssh-keygen', ['-V'], { encoding: 'utf8', windowsHide: true })
  const hasUsageOutput = `${result.stderr || ''}${result.stdout || ''}`.includes('usage:')
  if (result.error || (!hasUsageOutput && result.status !== 0 && result.status !== 1)) {
    throw new Error('未找到 ssh-keygen，请先安装或启用 Windows OpenSSH Client')
  }
}

function generateKey (target, options = {}) {
  const normalized = normalizeTarget(target)
  const force = Boolean(options.force)

  fs.mkdirSync(normalized.keyDir, { recursive: true })

  const privateExists = fs.existsSync(normalized.privateKeyPath)
  const publicExists = fs.existsSync(normalized.publicKeyPath)

  if (!privateExists || !publicExists || force) {
    ensureSshKeygenAvailable()
    if (force) {
      fs.rmSync(normalized.privateKeyPath, { force: true })
      fs.rmSync(normalized.publicKeyPath, { force: true })
    }

    const result = spawnSync('ssh-keygen', [
      '-t',
      'ed25519',
      '-C',
      normalized.targetId,
      '-N',
      '',
      '-f',
      normalized.privateKeyPath
    ], { encoding: 'utf8', windowsHide: true })

    if (result.error) throw new Error(`生成密钥失败：${result.error.message}`)
    if (result.status !== 0) {
      throw new Error(`生成密钥失败：${result.stderr || result.stdout || 'ssh-keygen 执行失败'}`)
    }
  }

  const publicKey = fs.readFileSync(normalized.publicKeyPath, 'utf8').trim()
  return saveRecord({
    targetId: normalized.targetId,
    user: normalized.user,
    host: normalized.host,
    port: normalized.port,
    remark: normalized.remark,
    keyDir: normalized.keyDir,
    privateKeyPath: normalized.privateKeyPath,
    publicKeyPath: normalized.publicKeyPath,
    publicKey
  })
}

function runRemoteCommand (target, password, command) {
  const normalized = normalizeTarget(target)

  return new Promise((resolve, reject) => {
    const client = new Client()
    let output = ''
    let settled = false

    const fail = (message) => {
      if (settled) return
      settled = true
      client.end()
      reject(new Error(message))
    }

    client.on('ready', () => {
      client.exec(command, (err, stream) => {
        if (err) {
          fail(`远程执行失败：${err.message}`)
          return
        }

        stream.on('close', (code) => {
          if (settled) return
          settled = true
          client.end()
          if (code === 0) {
            resolve(output.trim())
          } else {
            reject(new Error(output.trim() || `远程命令退出码：${code}`))
          }
        }).on('data', (data) => {
          output += data.toString()
        }).stderr.on('data', (data) => {
          output += data.toString()
        })
      })
    }).on('error', (err) => {
      const message = err.level === 'client-authentication'
        ? '远程登录失败：用户名或密码不正确'
        : `远程连接失败：${err.message}`
      fail(message)
    }).connect({
      host: normalized.host,
      port: normalized.port,
      username: normalized.user,
      password,
      readyTimeout: 15000
    })
  })
}

function shellQuote (value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`
}

async function installPublicKey (target, password, publicKey) {
  if (!password) throw new Error('请输入远程登录密码')
  if (!publicKey) throw new Error('缺少本地公钥内容')

  const command = [
    'umask 077',
    'mkdir -p ~/.ssh',
    'chmod 700 ~/.ssh',
    'touch ~/.ssh/authorized_keys',
    `grep -qxF ${shellQuote(publicKey)} ~/.ssh/authorized_keys || printf '%s\\n' ${shellQuote(publicKey)} >> ~/.ssh/authorized_keys`,
    'chmod 600 ~/.ssh/authorized_keys'
  ].join(' && ')

  await runRemoteCommand(target, password, command)
  return { ok: true }
}

function testLogin (target, privateKeyPath) {
  const normalized = normalizeTarget(target)
  const command = 'printf connected'

  return new Promise((resolve, reject) => {
    const client = new Client()
    const privateKey = fs.readFileSync(privateKeyPath, 'utf8')
    let output = ''
    let settled = false

    const fail = (message) => {
      if (settled) return
      settled = true
      client.end()
      reject(new Error(message))
    }

    client.on('ready', () => {
      client.exec(command, (err, stream) => {
        if (err) {
          fail(`密钥登录测试失败：${err.message}`)
          return
        }
        stream.on('close', (code) => {
          if (settled) return
          settled = true
          client.end()
          if (code === 0 && output.includes('connected')) {
            resolve({ ok: true })
          } else {
            reject(new Error(output.trim() || `密钥登录测试退出码：${code}`))
          }
        }).on('data', (data) => {
          output += data.toString()
        }).stderr.on('data', (data) => {
          output += data.toString()
        })
      })
    }).on('error', (err) => {
      const message = err.level === 'client-authentication'
        ? '密钥登录测试失败：远程还未接受此公钥'
        : `密钥登录测试失败：${err.message}`
      fail(message)
    }).connect({
      host: normalized.host,
      port: normalized.port,
      username: normalized.user,
      privateKey,
      readyTimeout: 15000
    })
  })
}

function getRecord (targetId) {
  const doc = readDbDoc(targetId)
  return doc && doc.data ? doc.data : null
}

function removeRecord (targetId) {
  if (!window.utools || !window.utools.db) return false
  const doc = readDbDoc(targetId)
  if (!doc) return true
  window.utools.db.remove(doc)
  return true
}

function revealKey (privateKeyPath) {
  if (!privateKeyPath) return false
  window.utools.shellShowItemInFolder(privateKeyPath)
  return true
}

function copyText (text) {
  if (window.utools && window.utools.copyText) {
    window.utools.copyText(String(text || ''))
    return true
  }
  return false
}

window.services = {
  sshKey: {
    normalizeTarget,
    generateKey,
    installPublicKey,
    upsertLocalSshConfig,
    testLogin,
    listRecords,
    getRecord,
    removeRecord,
    revealKey,
    copyText
  }
}
