@echo off
chcp 65001 >nul
title ميني فتحي — الراوتر
cd /d "%~dp0"

echo.
echo   ميني فتحي — الراوتر
echo   --------------------
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo   بايثون مش موجود في PATH.
  echo   نزّله من python.org وعلّم على "Add Python to PATH" وقت التنصيب.
  echo.
  pause
  exit /b 1
)

echo   بشغّل السيرفر... سيب الشباك ده مفتوح.
echo   عايز تقفله؟ اقفل الشباك أو دوس Ctrl+C.
echo.

python "%~dp0server.py" %*
set CODE=%ERRORLEVEL%

echo.
echo   السيرفر وقف (كود %CODE%).
pause
