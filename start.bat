@echo off
rem Start the unified hub server and open the page.
cd /d "%~dp0"
start "" http://127.0.0.1:2027/
node server.mjs
