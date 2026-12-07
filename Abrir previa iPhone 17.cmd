@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if not errorlevel 1 goto useNode

where py >nul 2>nul
if errorlevel 1 goto missingRuntime
start "BLISS preview server" /D "%~dp0." cmd /k "py -3 scripts\serve-local.py"
goto done

:useNode
start "BLISS preview server" /D "%~dp0." cmd /k "node scripts\serve-local.mjs"
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:4173/mobile-preview.html"
goto done

:missingRuntime
echo Node.js e Python nao foram encontrados. Nao foi possivel iniciar a previa local.
pause

:done

endlocal
