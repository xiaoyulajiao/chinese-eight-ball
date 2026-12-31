@echo off
chcp 65001 >nul
title 上传中式黑八台球到 GitHub
cd /d "%~dp0"
echo ============================================================
echo   把「中式黑八台球」上传到 GitHub 并准备自动部署
echo ============================================================
echo.
echo [第 1 步] 即将在浏览器打开 GitHub 新建仓库页面...
echo    请在网页里确认：
echo      Repository name 填：chinese-eight-ball
echo      可见性选择：Public
echo      不要勾选 Add a README / .gitignore
echo      然后点 Create repository
echo.
start "" "https://github.com/new?name=chinese-eight-ball"
echo 建好空仓库后，回到这个窗口按任意键继续...
pause >nul
echo.
set "GHUSER="
set /p "GHUSER=请输入你的 GitHub 用户名（例如 zhangsan）后按回车: "
if "%GHUSER%"=="" (
  echo 没有输入用户名，已退出。
  pause
  exit /b 1
)
set "REPO_URL=https://github.com/%GHUSER%/chinese-eight-ball.git"
echo.
echo [第 2 步] 设置远程仓库并推送（首次会弹出登录窗口，用浏览器登录 GitHub 即可）...
git remote remove origin >nul 2>&1
git remote add origin "%REPO_URL%"
git push -u origin main
if errorlevel 1 (
  echo.
  echo 推送失败，常见原因：
  echo   1. 网页上还没有创建名为 chinese-eight-ball 的空仓库；
  echo   2. GitHub 用户名填错；
  echo   3. 弹出的登录窗口被关闭或未授权。
  echo 处理后重新双击本文件即可再试。
) else (
  echo.
  echo 推送成功！
  echo 即将打开 Pages 设置页：请把 Source 选为 GitHub Actions，
  echo 等 Actions 里 Deploy to GitHub Pages 变绿后，访问：
  echo    https://%GHUSER%.github.io/chinese-eight-ball/
  start "" "https://github.com/%GHUSER%/chinese-eight-ball/settings/pages"
)
echo.
pause
