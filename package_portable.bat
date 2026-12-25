@echo off
title AegisBot Release Packager
echo ======================================================================
echo              AEGISBOT PORTABLE RELEASE PACKAGER
echo                   v0.11.0 ??? Maker Edition
echo ======================================================================
echo.

set RELEASE_DIR=dist\AegisBot-v0.11.0-Portable
if exist "%RELEASE_DIR%" rmdir /s /q "%RELEASE_DIR%"
mkdir "%RELEASE_DIR%"
mkdir "%RELEASE_DIR%\icons"
mkdir "%RELEASE_DIR%\server"
mkdir "%RELEASE_DIR%\website"
mkdir "%RELEASE_DIR%\docs"
mkdir "%RELEASE_DIR%\submission"

echo Copying extension and desktop files...
copy manifest.json "%RELEASE_DIR%\"
copy popup.html "%RELEASE_DIR%\"
copy popup.js "%RELEASE_DIR%\"
copy content.js "%RELEASE_DIR%\"
copy background.js "%RELEASE_DIR%\"
copy privacy-receipt.js "%RELEASE_DIR%\"
copy context-fusion.js "%RELEASE_DIR%\"
copy visual-browser-control-detector.js "%RELEASE_DIR%\"
copy visual-perception.js "%RELEASE_DIR%\"
copy visual-privacy-detector.js "%RELEASE_DIR%\"
copy visual-redactor.js "%RELEASE_DIR%\"
copy transformers-loader.js "%RELEASE_DIR%\"
copy transformers.min.js "%RELEASE_DIR%\"
copy agent_loop.py "%RELEASE_DIR%\"
copy agent_windows.py "%RELEASE_DIR%\"
copy typing_input.py "%RELEASE_DIR%\"
copy desktop_app.py "%RELEASE_DIR%\"
copy desktop_agent.py "%RELEASE_DIR%\"
copy desktop_windows.py "%RELEASE_DIR%\"
copy desktop_perception.py "%RELEASE_DIR%\"
copy desktop_controller.py "%RELEASE_DIR%\"
copy multistep_planner.py "%RELEASE_DIR%\"
copy desktop_voice.py "%RELEASE_DIR%\"
copy desktop_voice_requirements.txt "%RELEASE_DIR%\"
copy run_desktop.bat "%RELEASE_DIR%\"
copy run_server.bat "%RELEASE_DIR%\"
copy start_aegisbot.bat "%RELEASE_DIR%\"
copy README.md "%RELEASE_DIR%\"
copy THIRD_PARTY_NOTICES.md "%RELEASE_DIR%\"

copy icons\* "%RELEASE_DIR%\icons\"
copy server\*.py "%RELEASE_DIR%\server\"
copy server\requirements.txt "%RELEASE_DIR%\server\"
if exist website xcopy /e /i /y website "%RELEASE_DIR%\website"
if exist docs xcopy /e /i /y docs "%RELEASE_DIR%\docs"
if exist submission xcopy /e /i /y submission "%RELEASE_DIR%\submission"

echo.
echo ======================================================================
echo Portable release created at: %RELEASE_DIR%
echo Ready for competition demonstration or distribution!
echo ======================================================================
