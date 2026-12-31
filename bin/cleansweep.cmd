@echo off
rem Command line for Clean Sweep on Windows. Uses the runtime inside the app, so nothing else needs to be installed.
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\..\..\Clean Sweep.exe" "%~dp0..\cli.js" %*
exit /b %errorlevel%
