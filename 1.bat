@echo off

pip install pyinstaller
pyinstaller --onefile --windowed --icon=none --name=SystemMonitor.exe ^
--add-data="*;." --hidden-import=win32timezone ^
--uac-admin --runtime-tmpdir=. ^
remote_system.py

REM Файл будет в dist/SystemMonitor.exe
echo EXE создан: dist/SystemMonitor.exe