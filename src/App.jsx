import { useEffect, useMemo, useState } from 'react'

const defaultForm = {
  remote: '',
  user: 'ubuntu',
  host: '127.0.0.1',
  port: '22',
  password: '',
  remark: 'ubuntu@127.0.0.1:22',
  force: false
}

function formatDate (value) {
  if (!value) return '-'
  return new Date(value).toLocaleString()
}

function buildSshCommand (record) {
  if (!record) return ''
  return `ssh -i "${record.privateKeyPath}" -p ${record.port} ${record.user}@${record.host}`
}

function buildDirectSshCommand (record) {
  if (!record) return ''
  const portPart = Number(record.port) === 22 ? '' : ` -p ${record.port}`
  return `ssh${portPart} ${record.user}@${record.host}`
}

function guessRemark (form) {
  const remote = form.remote.trim()
  const splitTarget = form.user.trim() && form.host.trim() ? `${form.user.trim()}@${form.host.trim()}` : ''
  const port = form.port || '22'
  const target = remote || splitTarget
  return target ? `${target}:${port}` : ''
}

export default function App () {
  const [tab, setTab] = useState('deploy')
  const [form, setForm] = useState(defaultForm)
  const [records, setRecords] = useState([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [logs, setLogs] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const serviceReady = Boolean(window.services && window.services.sshKey)

  const refreshRecords = () => {
    if (!serviceReady) return
    try {
      setRecords(window.services.sshKey.listRecords())
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    if (window.utools && window.utools.onPluginEnter) {
      window.utools.onPluginEnter(() => {
        refreshRecords()
      })
    }
    refreshRecords()
  }, [serviceReady])

  const filteredRecords = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return records
    return records.filter((record) => {
      return [
        record.targetId,
        record.user,
        record.host,
        record.remark,
        record.privateKeyPath,
        record.publicKeyPath
      ].filter(Boolean).some((value) => String(value).toLowerCase().includes(keyword))
    })
  }, [records, query])

  const updateForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const pushLog = (message) => {
    setLogs((current) => [...current, `${new Date().toLocaleTimeString()} ${message}`])
  }

  const handleDeploy = async (event) => {
    event.preventDefault()
    if (!serviceReady) {
      setError('当前页面没有加载 uTools preload 服务，请在 uTools 插件环境中打开，或确认 public/preload/services.js 已配置。')
      return
    }
    setBusy(true)
    setError('')
    setResult(null)
    setLogs([])

    const target = {
      remote: form.remote,
      user: form.user,
      host: form.host,
      port: form.port,
      remark: form.remark || guessRemark(form)
    }

    try {
      pushLog('正在生成或复用本地 ed25519 密钥')
      const record = window.services.sshKey.generateKey(target, { force: form.force })

      pushLog('正在把公钥写入远程 authorized_keys')
      await window.services.sshKey.installPublicKey(record, form.password, record.publicKey)

      pushLog('正在测试密钥免密登录')
      await window.services.sshKey.testLogin(record, record.privateKeyPath)

      pushLog('正在写入本机 SSH config')
      const updatedRecord = window.services.sshKey.upsertLocalSshConfig(record)

      pushLog('完成，后续可直接使用 ssh 用户名@主机 登录')
      setResult(updatedRecord)
      setForm((current) => ({ ...current, password: '', force: false }))
      refreshRecords()
    } catch (err) {
      setError(err.message)
      pushLog(`失败：${err.message}`)
    } finally {
      setBusy(false)
    }
  }

  const handleTestRecord = async (record) => {
    if (!serviceReady) return
    setBusy(true)
    setError('')
    setLogs([])
    setResult(record)
    try {
      pushLog(`正在测试 ${record.targetId}`)
      await window.services.sshKey.testLogin(record, record.privateKeyPath)
      pushLog('密钥登录测试成功')
    } catch (err) {
      setError(err.message)
      pushLog(`失败：${err.message}`)
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveRecord = (record) => {
    if (!serviceReady) return
    if (!window.confirm(`删除 ${record.targetId} 的本地记录？密钥文件不会被删除。`)) return
    window.services.sshKey.removeRecord(record.targetId)
    refreshRecords()
  }

  const copy = (text) => {
    if (!serviceReady) return
    window.services.sshKey.copyText(text)
    if (window.utools && window.utools.showNotification) {
      window.utools.showNotification('已复制')
    }
  }

  return (
    <main className='app-shell'>
      <header className='app-header'>
        <div>
          <h1>SSH 免密公钥工具</h1>
          <p>生成独立密钥，部署公钥，保存身份文件路径。</p>
        </div>
        <div className='tabbar' role='tablist'>
          <button className={tab === 'deploy' ? 'active' : ''} onClick={() => setTab('deploy')}>生成并部署</button>
          <button className={tab === 'records' ? 'active' : ''} onClick={() => setTab('records')}>已保存</button>
        </div>
      </header>

      {!serviceReady && (
        <section className='panel warning-panel'>
          当前是普通浏览器预览，未检测到 uTools preload 服务。界面可以查看，但生成密钥、部署公钥和保存记录需要在 uTools 插件环境中运行。
        </section>
      )}

      {tab === 'deploy' && (
        <section className='workspace'>
          <form className='panel form-panel' onSubmit={handleDeploy}>
            <div className='field-grid'>
              <label>
                <span>用户名</span>
                <input
                  placeholder='root'
                  value={form.user}
                  onChange={(event) => updateForm('user', event.target.value)}
                />
              </label>
              <label>
                <span>主机</span>
                <input
                  placeholder='172.16.4.1'
                  value={form.host}
                  onChange={(event) => updateForm('host', event.target.value)}
                />
              </label>
            </div>

            <div className='field-grid port-grid'>
              <label>
                <span>SSH 端口</span>
                <input
                  inputMode='numeric'
                  value={form.port}
                  onChange={(event) => updateForm('port', event.target.value)}
                  required
                />
              </label>
              <label>
                <span>备注</span>
                <input
                  placeholder={guessRemark(form) || '生产服务器'}
                  value={form.remark}
                  onChange={(event) => updateForm('remark', event.target.value)}
                />
              </label>
            </div>

            <label>
              <span>远程密码</span>
              <input
                type='password'
                placeholder='仅用于本次上传，不会保存'
                value={form.password}
                onChange={(event) => updateForm('password', event.target.value)}
                required
              />
            </label>

            <label className='check-row'>
              <input
                type='checkbox'
                checked={form.force}
                onChange={(event) => updateForm('force', event.target.checked)}
              />
              <span>重新生成密钥并覆盖当前本地密钥</span>
            </label>

            <button className='primary-action' disabled={busy}>
              {busy ? '处理中...' : '生成密钥并部署公钥'}
            </button>
          </form>

          <section className='panel status-panel'>
            <h2>执行状态</h2>
            {error && <div className='error-box'>{error}</div>}
            <div className='log-box'>
              {logs.length === 0 && <span className='muted'>等待开始</span>}
              {logs.map((line) => <div key={line}>{line}</div>)}
            </div>
          </section>
        </section>
      )}

      {tab === 'records' && (
        <section className='panel records-panel'>
          <div className='records-toolbar'>
            <h2>已保存的远程</h2>
            <input
              placeholder='搜索 host、用户、备注或路径'
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          {filteredRecords.length === 0 && <div className='empty-state'>暂无记录</div>}
          <div className='record-list'>
            {filteredRecords.map((record) => (
              <article className='record-card' key={record.targetId}>
                <div className='record-head'>
                  <div>
                    <h3>{record.remark || record.targetId}</h3>
                    <p>{record.user}@{record.host}:{record.port}</p>
                  </div>
                  <span>{formatDate(record.updatedAt)}</span>
                </div>

                <PathRow label='身份文件路径' value={record.privateKeyPath} onCopy={copy} />
                <PathRow label='公钥文件路径' value={record.publicKeyPath} onCopy={copy} />
                {record.sshConfigPath && <PathRow label='SSH 配置文件' value={record.sshConfigPath} onCopy={copy} />}

                <div className='button-row'>
                  <button onClick={() => copy(record.privateKeyPath)}>复制私钥路径</button>
                  <button onClick={() => copy(record.directSshCommand || buildDirectSshCommand(record))}>复制直连命令</button>
                  <button onClick={() => copy(buildSshCommand(record))}>复制 -i 命令</button>
                  <button onClick={() => window.services.sshKey.revealKey(record.privateKeyPath)}>打开位置</button>
                  <button disabled={busy} onClick={() => handleTestRecord(record)}>测试</button>
                  <button className='danger' onClick={() => handleRemoveRecord(record)}>删除记录</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {result && (
        <section className='panel result-panel'>
          <div>
            <h2>身份文件路径</h2>
            <p>已写入本机 SSH config，后续可直接使用直连命令登录。</p>
          </div>
          <PathRow label='私钥路径' value={result.privateKeyPath} onCopy={copy} important />
          <PathRow label='公钥路径' value={result.publicKeyPath} onCopy={copy} />
          {result.sshConfigPath && <PathRow label='SSH 配置文件' value={result.sshConfigPath} onCopy={copy} />}
          <PathRow label='直连命令' value={result.directSshCommand || buildDirectSshCommand(result)} onCopy={copy} important />
          <PathRow label='备用 -i 命令' value={buildSshCommand(result)} onCopy={copy} />
        </section>
      )}
    </main>
  )
}

function PathRow ({ label, value, onCopy, important }) {
  return (
    <div className={important ? 'path-row important' : 'path-row'}>
      <span>{label}</span>
      <code title={value}>{value}</code>
      <button type='button' onClick={() => onCopy(value)}>复制</button>
    </div>
  )
}
