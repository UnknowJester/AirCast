@echo off
setlocal
set ELECTRON_BUILDER_COMPRESSION_LEVEL=1
cd /d "%~dp0"
call npm.cmd ci --ignore-scripts --no-audit --no-fund || exit /b 1
node node_modules\electron\install.js || exit /b 1
call npm.cmd run typecheck || exit /b 1
call npm.cmd test || exit /b 1
call npm.cmd run desktop:portable || exit /b 1
echo Creato dist\AirCast.exe
