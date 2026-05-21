# SSH 免密公钥工具

一个用于 uTools 的 SSH 免密登录配置插件。输入远程服务器用户名、主机、端口和密码后，插件会自动生成本地 SSH 密钥，将公钥部署到远程 Linux/OpenSSH 服务器，并保存本地私钥路径。

从 v1.0.1 开始，插件会自动写入本机 SSH 配置文件，后续可以直接使用 `ssh user@host` 免密登录。

## 功能特性

- 一键生成本地 ed25519 SSH 密钥。
- 自动将公钥写入远程服务器 `~/.ssh/authorized_keys`。
- 每个 `user@host:port` 独立管理一组密钥。
- 自动测试密钥登录是否成功。
- 自动写入本机 `~/.ssh/config`。
- 支持复制私钥路径、公钥路径、直连命令和备用 `-i` 命令。
- 支持查询、搜索、测试和删除已保存的远程记录。

## 使用方式

1. 在插件中填写用户名、主机、SSH 端口和远程密码。
2. 点击“生成密钥并部署公钥”。
3. 插件会依次完成：
   - 生成或复用本地密钥。
   - 上传公钥到远程 `authorized_keys`。
   - 测试密钥登录。
   - 写入本机 SSH 配置文件。
4. 成功后可以直接执行：

```powershell
ssh user@host
```

如果需要显式指定私钥，也可以使用插件生成的备用命令：

```powershell
ssh -i "C:\Users\你的用户名\.ssh\utools-ssh-key\...\id_ed25519" -p 22 user@host
```

## 本地文件位置

私钥默认保存到：

```text
C:\Users\你的用户名\.ssh\utools-ssh-key\
```

本机 SSH 配置文件：

```text
C:\Users\你的用户名\.ssh\config
```

插件写入的配置块示例：

```sshconfig
# >>> uTools ssh-key: user@host:22
Host host
  HostName host
  User user
  Port 22
  IdentityFile "C:/Users/你的用户名/.ssh/utools-ssh-key/..."
  IdentitiesOnly yes
# <<< uTools ssh-key: user@host:22
```

## 安全说明

- 远程登录密码仅用于本次部署公钥，不会保存到本地记录。
- 插件保存的是远程信息、备注、私钥路径、公钥路径和 SSH 配置路径。
- 客户端身份文件路径应填写私钥路径，不是 `.pub` 公钥路径。

## 开发

安装依赖：

```powershell
npm install
```

启动开发服务：

```powershell
npm run dev
```

uTools 开发模式地址：

```text
http://localhost:5173
```

构建：

```powershell
npm run build
```

构建产物位于：

```text
dist
```

## 发布说明

### v1.0.1 发布说明

本版本新增本机 SSH 配置自动写入能力。部署公钥并测试通过后，插件会自动维护 `~/.ssh/config`，后续可以直接使用 `ssh user@host` 免密登录。

#### 新功能

- 支持自动写入本机 SSH 配置文件。
- 支持展示并复制直连命令。
- 支持在已保存记录中查看 SSH 配置文件路径。
- 支持保留备用 `-i` SSH 命令，便于排查连接问题。

### v1.0.0 发布说明

首个正式版本，提供 SSH 免密登录密钥生成与公钥部署能力，适合需要频繁配置 Linux/OpenSSH 服务器登录的本地开发场景。

#### 新功能

- 支持输入用户名、主机、SSH 端口和远程密码，一键生成本地 ed25519 密钥。
- 支持自动将公钥写入远程服务器 `~/.ssh/authorized_keys`。
- 每个 `user@host:port` 独立生成和管理一组密钥，便于查询、复用和撤销。
- 支持部署完成后自动测试密钥登录是否成功。
- 支持展示并复制客户端需要填写的私钥路径。
- 支持展示公钥路径和 SSH 测试命令。
- 支持保存远程记录，并在“已保存”页面按用户名、主机、备注或路径搜索。
- 支持复制路径、打开密钥所在目录、重新测试连接和删除本地记录。

#### 安全说明

- 远程登录密码仅用于本次部署公钥，不会保存到本地记录。
- 私钥默认保存在当前 Windows 用户目录下的 `.ssh/utools-ssh-key` 文件夹。
- 客户端身份文件路径应填写私钥路径，不是 `.pub` 公钥路径。

#### 适用范围

- 当前版本面向 Linux/OpenSSH 服务器。
- 默认使用 ed25519 密钥类型。
- 默认端口为 `22`，可按实际服务器配置修改。

#### 其他

- 新增专用插件 logo。
- 修复插件配置中文显示问题。
- 优化普通浏览器预览时的提示，避免非 uTools preload 环境下白屏。
