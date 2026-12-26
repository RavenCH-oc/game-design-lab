@echo off
setlocal
pushd "%~dp0..\.." || exit /b 1
title Boomerang Brawl - Local Arena
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.18 or newer is required.
  goto fail
)
call :packages
if errorlevel 1 (
  echo Installing the locked project packages...
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto fail
  call :packages
  if errorlevel 1 goto fail
)
if /i "%~1"=="--build" (
  node games/boomerang/play.mjs --build
) else (
  node games/boomerang/play.mjs --online --open
)
if errorlevel 1 goto fail
popd
exit /b 0
:packages
node --input-type=module -e "import 'vite';import 'ws';import {REVISION} from 'three';if(REVISION!=='188')process.exit(1)" >nul 2>&1
exit /b %errorlevel%
:fail
popd
pause
exit /b 1
