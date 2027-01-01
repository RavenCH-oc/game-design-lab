@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0..\.." || exit /b 1
title Boomerang Brawl - Local Arena
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.18 or newer is required. Try Node.js 24.
  goto fail
)
node -e "const pkg=require('./package.json'),lock=require('./package-lock.json');if(pkg.name!=='game-design-lab'||lock.name!==pkg.name||pkg.dependencies.three!==lock.packages['node_modules/three'].version||!require('node:fs').existsSync('games/boomerang/play.mjs'))process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo Open Start.cmd inside the complete game-design-lab project. Check package.json and package-lock.json.
  goto fail
)
node --input-type=module -e "await import('./games/boomerang/core/config.ts')" >nul 2>&1
if errorlevel 1 (
  echo Cannot load the TypeScript game files. Check the project and native TypeScript support in Node.js.
  goto fail
)
call :packages
if errorlevel 1 (
  echo Rebuilding node_modules from the project lockfile...
  call npm.cmd ci --include=dev --no-audit --no-fund
  if errorlevel 1 goto fail
  call :packages
  if errorlevel 1 (
    echo Missing game packages. Install development dependencies as well as runtime dependencies.
    goto fail
  )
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
node --input-type=module -e "import 'vite';import 'ws';import 'three';import {readFileSync} from 'node:fs';const pkg=path=>JSON.parse(readFileSync(path,'utf8'));if(pkg('./node_modules/three/package.json').version!==pkg('./package.json').dependencies.three)process.exit(1)" >nul 2>&1
exit /b %errorlevel%
:fail
popd
if /i not "%~1"=="--build" pause
exit /b 1
