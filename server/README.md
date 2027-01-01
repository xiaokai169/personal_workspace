# 个人工作台 · 服务端部署手册

这套服务让**手机浏览器、电脑浏览器、桌面客户端**看到同一份数据，网页版还提供桌面端安装包下载。
跑在你自己的 Linux 服务器上，数据存在服务器的 JSON 文件里，不依赖任何第三方服务。

---

## 一、需要传到服务器的文件

只要这 3 个目录（不用传 `node_modules`、`src-tauri`、`src`）：

```
/opt/workbench/
├─ server/                 后端代码 + 部署配置
│  ├─ src/                 TypeScript 源码
│  ├─ deploy/              systemd、Nginx 配置、证书脚本
│  ├─ package.json
│  └─ .env.example
├─ dist/                   前端构建产物（在本地 pnpm build 出来的）
└─ downloads/              桌面端安装包（网页版下载链接指向这里）
```

> 本地先生成 `dist/` 和 `downloads/`：
> ```powershell
> cd f:\pxk_work\Personal_Workspace\personal-workbench
> pnpm build
> New-Item -ItemType Directory -Force downloads
> Copy-Item src-tauri\target\release\bundle\nsis\*.exe downloads\
> ```

---

## 二、服务器上的操作步骤

以 Ubuntu / Debian 为例，全程 root 或 sudo。

### 1. 安装 Node 20

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v
```

### 2. 安装依赖

```bash
cd /opt/workbench/server
npm install --omit=dev        # 只装运行依赖，约 70 个包
```

### 3. 配置环境变量

```bash
cp .env.example .env
vim .env
```

`.env` 里最关键的一项：

| 变量 | 说明 |
|---|---|
| `REGISTER_CODE` | **注册邀请码**。留空 = 任何知道你 IP 的人都能注册账号；公网部署一定要设。 |
| `PORT` | 监听端口，默认 8787（只监听 127.0.0.1，由 Nginx 对外） |
| `DATA_DIR` | 数据目录，默认 `data` |
| `WEB_DIST` | 前端目录，默认 `../dist` |
| `DOWNLOADS_DIR` | 安装包目录，默认 `../downloads` |

### 4. 编译并试跑

```bash
npm run build
node dist/index.js
# 另开终端验证：
curl http://127.0.0.1:8787/api/health
# 应返回 {"ok":true,"time":"..."}
```

确认没问题后按 Ctrl+C 停掉，交给 systemd 托管。

### 5. 用 systemd 常驻

```bash
sudo cp deploy/workbench.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now workbench
sudo systemctl status workbench
```

开机自启 + 崩溃自动拉起。看日志：`journalctl -u workbench -f`。

### 6. 配置 Nginx 反向代理

**方案 A：自签 HTTPS（推荐，只有 IP 也能用）**

```bash
sudo bash deploy/gen-cert.sh 你的公网IP
sudo cp deploy/nginx-https.conf /etc/nginx/conf.d/workbench.conf
sudo nginx -t && sudo systemctl reload nginx
```

> 自签证书的副作用：浏览器和手机首次访问会提示「连接不安全」，点「高级 → 继续访问」即可；
> 好处是登录密码不会明文过网。证书 10 年有效。

**方案 B：纯 HTTP（简单，但密码明文过网）**

```bash
sudo cp deploy/nginx-http.conf /etc/nginx/conf.d/workbench.conf
sudo nginx -t && sudo systemctl reload nginx
```

### 7. 放行防火墙

```bash
sudo ufw allow 80,443/tcp
# 云服务器还要在控制台的「安全组」里放行 80 / 443
```

### 8. 访问验证

浏览器打开 `http://你的IP`（或 `https://你的IP`）：

1. 点「还没有账号？去注册」
2. 用户名 + 密码（至少 8 位）+ 邀请码
3. 进入后就是三端同步的工作台

---

## 三、三端怎么用

| 端 | 怎么用 |
|---|---|
| **手机浏览器** | 直接打开同一个地址，登录同一个账号。界面会自动切成底部导航的手机布局 |
| **电脑浏览器** | 同上。顶栏右上角有「⬇ 下载桌面端」按钮 |
| **桌面客户端** | 从 GitHub Release 下载安装包（网页右上角「⬇ 下载桌面端」），首次启动填**服务器地址**（`https://你的IP` 或 `http://你的IP`），然后登录同一账号 |

**离线也能用**：任一端断网时继续读写本地缓存，顶栏会出现「离线」标记，联网后自动把改动推到服务器。

**冲突规则**：手机和电脑同时改同一类数据时，**以修改时间更晚的那份为准**，另一方自动刷新并给出提示。

---

## 四、数据与备份

```
/opt/workbench/server/data/
├─ users.json              账号（密码是 bcrypt 哈希，不存明文）
├─ sessions.json           登录会话（30 天过期）
└─ users/<用户id>/
   ├─ tasks.json           待办
   ├─ schedules.json       日程
   ├─ goals.json           目标
   ├─ notes.json           笔记
   ├─ focus.json           专注记录
   ├─ shortcuts.json       快捷入口
   └─ settings.json        设置
```

**备份**：`tar czf wb-$(date +%F).tar.gz -C /opt/workbench/server data` 即可，恢复就是解压回原位置。

**换服务器**：把 `data/` 整个拷过去，账号和会话都还在，不用重新注册。

---

## 五、常见问题

| 现象 | 原因 / 处理 |
|---|---|
| 手机提示证书不安全 | 自签证书的正常现象，点「高级 → 继续访问」 |
| 桌面端连不上 | 检查地址是否带协议和端口（`http://1.2.3.4` 或 `http://1.2.3.4:8787`）；确认服务器防火墙和云安全组已放行 |
| 注册提示「邀请码不正确」 | `.env` 里的 `REGISTER_CODE` 与输入不一致；改完要 `systemctl restart workbench` |
| 注册提示「这个用户名已经被占用」 | 换一个用户名 |
| 忘记密码 | 在 `data/users.json` 里删掉该账号，重新注册；或另建账号 |
| 网页版「下载桌面端」点了没反应 | 按钮指向 GitHub Release，需已发布对应 tag 且附件名与版本号一致（见文末「发布新版本」） |
| 桌面端提示「连不上服务器」 | 服务器用自签 HTTPS 时，桌面端需要忽略证书错误（v0.1.0 的安装包已内置 `--ignore-certificate-errors`）；或把 `/etc/nginx/ssl/workbench.crt` 装进系统「受信任的根证书颁发机构」 |
| 改了代码怎么生效 | 后端：`cd /opt/workbench && git pull && cd server && npm run build && sudo systemctl restart workbench`；前端：本地 `pnpm build` 后重传 `dist/`；桌面端：重新打包后把 `.exe` 传进 `downloads/` |

---

## 六、接口一览（自己排查用）

| 方法 | 路径 | 需要登录 | 说明 |
|---|---|---|---|
| GET | `/api/health` | 否 | 存活检查 |
| POST | `/api/register` | 否 | `{username,password,inviteCode}` → `{token,user}` |
| POST | `/api/login` | 否 | `{username,password}` → `{token,user}` |
| POST | `/api/logout` | 是 | 注销当前令牌 |
| GET | `/api/me` | 是 | 当前用户 |
| GET | `/api/docs` | 是 | 一次取回 7 类数据 |
| PUT | `/api/docs/:kind` | 是 | `{baseVersion,updatedAt,data,force?}`；版本不符返回 409 |
| GET | `/api/downloads` | 否 | 安装包列表 |

鉴权方式：请求头带 `Authorization: Bearer <token>`。

---

## 七、发布新版本

网页上的「下载桌面端」按钮地址是前端构建时用 `package.json` 的 `version` 拼出来的：

```
https://github.com/xiaokai169/personal_workspace/releases/download/v{version}/PersonalWorkbench_{version}_x64-setup.exe
```

发一个新版本要做五件事：

1. 把 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 里的版本号改成同一个新值（例如 `0.2.2`）
2. 本地打包（**必须带签名私钥**，否则不会产出 `.sig`，自动更新无法校验）：
   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = "C:\Users\Administrator\.tauri\workbench.key"
   pnpm tauri build
   ```
   产出 `src-tauri/target/release/bundle/nsis/PersonalWorkbench_{version}_x64-setup.exe` 与同名 `.exe.sig`
3. 用 `.exe.sig` 里的内容生成更新清单 `latest.json`（`signature` 填 `.sig` 文件全文，`url` 指向下面的安装包地址）：
   ```json
   {
     "version": "0.2.2",
     "notes": "更新说明",
     "pub_date": "2027-01-02T02:00:00Z",
     "platforms": {
       "windows-x86_64": {
         "signature": "<.exe.sig 文件内容>",
         "url": "https://github.com/xiaokai169/personal_workspace/releases/download/v0.2.2/PersonalWorkbench_0.2.2_x64-setup.exe"
       }
     }
   }
   ```
4. 在 GitHub 建 Release：tag 用 `v{version}`，上传三个附件（名字不要改）：`.exe`、`.exe.sig`、`latest.json`。
   桌面端配置的更新地址是 `releases/latest/download/latest.json`，所以只要最新 Release 里有它，客户端启动就会比对版本号并提示更新。
5. 把新构建的 `dist/` 传到服务器，否则网页按钮仍指向旧版本的地址（`pnpm tauri build` 里的 `beforeBuildCommand` 已经顺手 `pnpm build` 过，直接用这份 `dist/` 即可）

> 签名私钥在 `C:\Users\Administrator\.tauri\workbench.key`（公钥已写进 `tauri.conf.json` 的 `plugins.updater.pubkey`）。
> **私钥丢了以后已安装的客户端就再也收不到更新**（只能让用户手动重装），务必备份好，也不要提交到仓库。

桌面端连自签 HTTPS 需要 `--ignore-certificate-errors`，这个参数已经写在 `src-tauri/tauri.conf.json` 里，重新打包会自动带上。
