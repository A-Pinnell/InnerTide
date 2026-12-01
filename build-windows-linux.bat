@echo off
setlocal

title Inner Tide Windows and Linux Build

set "ROOT=%~dp0"
set "DESKTOP_DIR=%ROOT%Inner-Tide\InnerTide.Desktop"
set "DESKTOP_PROJECT=%DESKTOP_DIR%\InnerTide.Desktop.csproj"
set "SERVER_PROJECT=%ROOT%Inner-Tide\Inner-Tide\Inner-Tide.csproj"
set "OUTPUT_ROOT=%ROOT%Inner-Tide\InnerTideCompiled"
set "WINDOWS_OUTPUT=%OUTPUT_ROOT%\windows-x64"
set "LINUX_OUTPUT=%OUTPUT_ROOT%\linux-x64"
set "SERVER_BUNDLE=%DESKTOP_DIR%\ServerBundle"
set "SERVER_ZIP=%DESKTOP_DIR%\ServerBundle.zip"

if not exist "%DESKTOP_PROJECT%" (
    echo ERROR: Desktop project not found: "%DESKTOP_PROJECT%"
    goto :failed
)

if not exist "%SERVER_PROJECT%" (
    echo ERROR: Server project not found: "%SERVER_PROJECT%"
    goto :failed
)

where dotnet >nul 2>nul
if errorlevel 1 (
    echo ERROR: .NET SDK not found. Install the .NET 9 SDK and try again.
    goto :failed
)

if exist "%SERVER_BUNDLE%" rmdir /s /q "%SERVER_BUNDLE%"
if exist "%SERVER_ZIP%" del /q "%SERVER_ZIP%"
if exist "%WINDOWS_OUTPUT%" rmdir /s /q "%WINDOWS_OUTPUT%"
if exist "%LINUX_OUTPUT%" rmdir /s /q "%LINUX_OUTPUT%"

echo [1/4] Publishing Windows server bundle...
dotnet publish "%SERVER_PROJECT%" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o "%SERVER_BUNDLE%"
if errorlevel 1 (
    echo ERROR: Windows server publishing failed.
    goto :failed
)

echo [2/4] Embedding Windows server bundle...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Compress-Archive -Path (Join-Path $env:SERVER_BUNDLE '*') -DestinationPath $env:SERVER_ZIP -Force"
if errorlevel 1 (
    echo ERROR: Creating the Windows server bundle archive failed.
    goto :failed
)
if not exist "%SERVER_ZIP%" (
    echo ERROR: Windows server bundle archive was not created.
    goto :failed
)

echo [3/4] Publishing Windows desktop executable...
dotnet publish "%DESKTOP_PROJECT%" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:AssemblyName=InnerTide -o "%WINDOWS_OUTPUT%"
if errorlevel 1 (
    echo ERROR: Windows desktop publishing failed.
    goto :failed
)

echo [4/4] Publishing Linux server...
dotnet publish "%SERVER_PROJECT%" -c Release -r linux-x64 --self-contained true -p:PublishSingleFile=true -o "%LINUX_OUTPUT%"
if errorlevel 1 (
    echo ERROR: Linux server publishing failed.
    goto :failed
)

if exist "%SERVER_BUNDLE%" rmdir /s /q "%SERVER_BUNDLE%"
if exist "%SERVER_ZIP%" del /q "%SERVER_ZIP%"

echo.
echo BUILD COMPLETED SUCCESSFULLY
echo Windows desktop: "%WINDOWS_OUTPUT%\InnerTide.exe"
echo Linux server:    "%LINUX_OUTPUT%\Inner-Tide"
echo The Linux build is the web server; the WPF desktop app is Windows-only.
exit /b 0

:failed
if exist "%SERVER_BUNDLE%" rmdir /s /q "%SERVER_BUNDLE%"
if exist "%SERVER_ZIP%" del /q "%SERVER_ZIP%"
echo.
echo BUILD FAILED. See the error messages above.
exit /b 1
