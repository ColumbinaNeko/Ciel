@echo off
cd /d "%~dp0.."
node debug/tools/mma-relay.mjs --open
if errorlevel 1 pause
