@echo off
rem MODO CONSOLE: cobre o Windows com o shell PS5 em tela cheia.
rem Para voltar ao PC normal, use o botao de energia > Desligar console.
cd /d "%~dp0"
set EMU_CONSOLE_MODE=1
if exist "app\win-unpacked\PS5EmuShell.exe" (
  start "" "app\win-unpacked\PS5EmuShell.exe" --console-mode
) else (
  start "" /min cmd /c "npx electron . --console-mode"
)
