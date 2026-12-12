@echo off
setlocal
pushd "%~dp0" || exit /b 2
where node.exe >nul 2>nul
if errorlevel 1 goto neednode
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 2)"
if errorlevel 1 goto neednode
if not exist "node_modules\playwright-core\package.json" goto needdeps
node.exe cli.js studio --open %*
set "journeyExit=%errorlevel%"
if not "%journeyExit%"=="0" pause
popd
exit /b %journeyExit%
:neednode
echo Install Node.js 20 or later, then reopen Start-Journey.cmd.
goto failed
:needdeps
echo Use the Windows offline ZIP from GitHub Releases, or run npm ci in this directory.
:failed
pause
popd
exit /b 2
