@echo off
setlocal
cd /d "%~dp0"

set "PY_CMD="
call :check_py "py -3"
if not defined PY_CMD call :check_py "python"
if not defined PY_CMD call :check_py "python3"

if not defined PY_CMD goto :missing_python

echo Starting Study-OS Desktop using %PY_CMD%...
%PY_CMD% "%~dp0app\server.py" --open %*
if errorlevel 1 (
    echo.
    echo Study-OS exited with an error. Press any key to close...
    pause
    exit /b 1
)
goto :eof

:check_py
%~1 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)" >nul 2>nul
if not errorlevel 1 set "PY_CMD=%~1"
goto :eof

:missing_python
echo.
echo ====================================================================
echo  Study-OS requires Python 3.9 or newer.
echo ====================================================================
echo.
echo  Install Python 3 from one of these official sources:
echo    - https://www.python.org/downloads/  (check "Add python.exe to PATH")
echo    - Microsoft Store: search for "Python 3.12"
echo    - Terminal: winget install Python.Python.3.12
echo.
echo  Tip: You can also install the auto-updating Desktop App directly at:
echo    https://studyos.no/
echo.
pause
exit /b 1
