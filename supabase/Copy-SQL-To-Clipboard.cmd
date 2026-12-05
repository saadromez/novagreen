@echo off
clip < "%~dp0FULL_SCHEMA_SETUP.sql"
echo.
echo [OK] Entire FULL_SCHEMA_SETUP.sql (all 897 lines) copied to your Windows Clipboard!
echo Now open Supabase Dashboard -^> SQL Editor -^> press Ctrl+A, Backspace, then Ctrl+V, and click Run.
echo.
pause
