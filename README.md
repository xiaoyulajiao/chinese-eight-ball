# 中式黑八台球 · 浏览器小游戏

Phaser 3 + TypeScript + Vite 实现的中式八球（中式黑八）网页游戏，支持：

- 单人挑战（轻松 / 标准 / 高手三档电脑对手）
- 同屏双人对战
- **联网对战**：12 个固定房间 + 自定义 4 位房号，双方进入同一房间即可远程对战
- 完整中式黑八规则、真实碰撞物理、高/低杆与左右塞、白球击球点选择、12 款球杆样式、竖形力度仪表盘、已进袋球长条

## 本地运行

```bash
npm install
npm run dev          # 开发预览
npm run build        # 构建到 dist/
npm run standalone   # 打包单文件离线版 中式黑八台球.html
```

也可以直接双击 `中式黑八台球.html` 离线游玩（联网对战需要互联网）。

## 联网对战原理

联网模式使用 **WebRTC 点对点数据通道**（PeerJS 公共信令服务器 + 公共 STUN/TURN），纯静态网页即可运行，不需要自建后端：

- 每个房间对应固定的 Peer ID；先进入房间的玩家占用该 ID 成为房主（P1，先摆球开球），后进入的玩家自动连接房主成为挑战者（P2）；第三位进入者会提示房间已满。
- 对局中双方通过可靠有序的数据通道同步摆球与出杆指令，各自确定性推演物理；房主每杆结束广播权威快照校正。
- 服务器地址与 ICE 配置在 `src/net/online.ts`，可按需替换为自己部署的 PeerServer 或 TURN 服务。

## 部署到 GitHub Pages

仓库已包含 `.github/workflows/deploy.yml`：推送到 `main` 分支后自动构建并在 GitHub Pages 发布。

1. 在 GitHub 新建一个公开仓库（例如 `chinese-eight-ball`，不要勾选初始化 README）。
2. 在本目录执行（把地址换成你的仓库）：

```bash
git remote add origin https://github.com/<你的用户名>/chinese-eight-ball.git
git push -u origin main
```

3. 打开仓库 **Settings → Pages**，把 **Source** 选为 **GitHub Actions**（若使用模板自动识别则无需操作）。
4. 等待 Actions 中的 “Deploy to GitHub Pages” 完成，访问 `https://<你的用户名>.github.io/chinese-eight-ball/`。

> 部署后把网址发给好友，双方在「联网对战」里选择同一个房间即可远程对战。
