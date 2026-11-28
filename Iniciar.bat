@echo off
rem Inicia o PS5 Emu Shell (versao empacotada). Se ainda nao foi gerada, usa o modo desenvolvimento.
rem Sem janela de console: o Electron e chamado direto, sem "cmd /c npx".
cd /d "%~dp0"
if exist "app\win-unpacked\PS5EmuShell.exe" (
  start "" "app\win-unpacked\PS5EmuShell.exe"
) else (
  start "" "%~dp0node_modules\electron\dist\electron.exe" .
)
