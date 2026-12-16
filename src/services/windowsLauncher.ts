/**
 * The Windows till setup file (one download, run once).
 *
 * A web page cannot choose a printer or skip the browser's print box; a browser
 * started with --kiosk-printing can. That only works when the browser was not
 * already open, and it prints to the Windows default printer. So this file asks
 * once which printer prints receipts, makes it the default, closes the browser,
 * starts the till the right way, and leaves a desktop icon that does it again.
 *
 * It is a batch file and a PowerShell script in one: Windows runs the top part,
 * which keeps a copy as till.ps1 and runs the rest. ASCII only, and no backticks.
 */

import { SILENT_PRINT_PARAM } from './silentPrint'

export type TillBrowser = 'chrome' | 'msedge' | 'brave'

const SCRIPT = String.raw`<# :
@echo off
title Just Spuds till setup
set "JSDIR=%LOCALAPPDATA%\JustSpuds"
if not exist "%JSDIR%" mkdir "%JSDIR%"
copy /y "%~f0" "%JSDIR%\till.ps1" >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%JSDIR%\till.ps1" -Setup
exit /b
#>
param([switch]$Setup)

$dir = Join-Path $env:LOCALAPPDATA 'JustSpuds'
$savedFile = Join-Path $dir 'printer.txt'
$url = '__URL__'
$preferred = '__BROWSER__'

function Get-PaperPrinters {
  @(Get-CimInstance Win32_Printer | Where-Object { $_.Name -notmatch 'Fax|PDF|XPS|OneNote|AnyDesk|TeamViewer' } | ForEach-Object { $_.Name })
}

function Find-ReceiptPrinter($names) {
  $like = 'POS|receipt|thermal|\b(58|80) ?(mm|c|iii?)\b|\bTM-|\bTSP ?\d|\bXP-|xprinter|bixolon|\bSRP-|citizen|\bCT-S|rongta|\bRP\d|gprinter|sunmi|imin|munbyn|\bSPRT|snbc|\bBTP-|hprt|zjiang|\bZJ-|generic.*text'
  $hits = @($names | Where-Object { $_ -match $like })
  if ($hits.Count -gt 0) { return $hits[0] }
  if (@($names).Count -eq 1) { return @($names)[0] }
  return $null
}

function Read-Printer($names, $guess) {
  Write-Host ''
  Write-Host ' Which printer prints your RECEIPTS?' -ForegroundColor Yellow
  Write-Host ''
  for ($i = 0; $i -lt $names.Count; $i++) {
    $mark = ''
    if ($names[$i] -eq $guess) { $mark = '   <-- looks like this one' }
    Write-Host ('   {0}.  {1}{2}' -f ($i + 1), $names[$i], $mark)
  }
  Write-Host ''
  while ($true) {
    if ($guess) { $answer = Read-Host ' Type its number, or just press Enter for the marked one' }
    else { $answer = Read-Host ' Type its number and press Enter' }
    if (-not $answer -and $guess) { return $guess }
    $n = 0
    if ([int]::TryParse($answer, [ref]$n) -and $n -ge 1 -and $n -le $names.Count) { return $names[$n - 1] }
    Write-Host ' Please type one of the numbers above.' -ForegroundColor Red
  }
}

function Find-Browser {
  foreach ($name in @($preferred, 'chrome', 'msedge', 'brave')) {
    foreach ($hive in 'HKCU:', 'HKLM:') {
      $key = $hive + '\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\' + $name + '.exe'
      $exe = (Get-ItemProperty -Path $key -ErrorAction SilentlyContinue).'(default)'
      if ($exe) {
        $exe = $exe.Trim('"')
        if (Test-Path $exe) { return @{ Name = $name; Exe = $exe } }
      }
    }
  }
  return $null
}

function Test-SilentBrowser($name) {
  $main = @(Get-CimInstance Win32_Process -Filter ("Name='" + $name + ".exe'") | Where-Object { $_.CommandLine -and $_.CommandLine -notmatch '--type=' })
  return @($main | Where-Object { $_.CommandLine -match '--kiosk-printing' }).Count -gt 0
}

function Close-Browser($name) {
  # Ask each window to close, then end what is left: a browser hidden in the
  # background would open the till without silent printing.
  for ($i = 0; $i -lt 25; $i++) {
    $open = @(Get-Process -Name $name -ErrorAction SilentlyContinue)
    if ($open.Count -eq 0) { return }
    $windows = @($open | Where-Object { $_.MainWindowHandle -ne 0 })
    if ($windows.Count -eq 0 -and $i -gt 8) { break }
    $windows | ForEach-Object { [void]$_.CloseMainWindow() }
    Start-Sleep -Milliseconds 300
  }
  Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}

if ($env:JUSTSPUDS_TEST) { return }

if ($Setup) {
  Write-Host ''
  Write-Host ' JUST SPUDS - TILL SETUP' -ForegroundColor Green
  Write-Host ' After this, receipts print on their own. No print box.'
}

$browser = Find-Browser
if (-not $browser) {
  Write-Host ' Google Chrome or Microsoft Edge was not found on this computer.' -ForegroundColor Red
  if ($Setup) { [void](Read-Host ' Press Enter to close') }
  exit 1
}

# --- the receipt printer
$names = @(Get-PaperPrinters)
$printer = $null
if (Test-Path $savedFile) { $printer = (Get-Content $savedFile -TotalCount 1) }
if ($names -notcontains $printer) { $printer = $null }
if ($Setup -and $names.Count -gt 0) {
  $guess = $printer
  if (-not $guess) { $guess = Find-ReceiptPrinter $names }
  $printer = Read-Printer $names $guess
  Set-Content -Path $savedFile -Value $printer
} elseif ($Setup) {
  Write-Host ' No printer is installed in Windows yet. Install the receipt printer, then run this file again.' -ForegroundColor Red
}
if ($printer) {
  # Keep it: otherwise Windows changes the default to whichever printer was used last.
  Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Windows' -Name LegacyDefaultPrinterMode -Value 1 -Type DWord -ErrorAction SilentlyContinue
  try { (New-Object -ComObject WScript.Network).SetDefaultPrinter($printer) } catch { Write-Host ' Windows did not accept that printer as the default.' -ForegroundColor Red }
}

# --- an icon that starts the till the same way every day
if ($Setup) {
  $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Just Spuds Till.lnk'))
  $link.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $link.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $dir 'till.ps1') + '"'
  $link.IconLocation = $browser.Exe + ',0'
  $link.WindowStyle = 7
  $link.Description = 'Opens the till. Receipts print on their own.'
  $link.Save()
  Write-Host ''
  Write-Host ' Done. From now on open the till with the "Just Spuds Till" icon on the desktop.' -ForegroundColor Green
  Write-Host ''
  Write-Host ' The browser will now close and open again as the till.'
  [void](Read-Host ' Finish anything you have open in it, then press Enter')
}

# --- start the till
if (-not (Test-SilentBrowser $browser.Name)) { Close-Browser $browser.Name }
# The second monitor is the customer screen, not a copy of the till; and the till stays awake.
Start-Process DisplaySwitch.exe -ArgumentList '/extend' -ErrorAction SilentlyContinue
powercfg /change monitor-timeout-ac 0
powercfg /change standby-timeout-ac 0
Start-Sleep -Seconds 3
Start-Process -FilePath $browser.Exe -ArgumentList @('--kiosk-printing', '--use-system-default-printer', '--disable-popup-blocking', '--hide-crash-restore-bubble', '--start-maximized', ('--app=' + $url))
`

export function windowsLauncher(opts: { url: string; browser: TillBrowser }): string {
  const url = new URL(opts.url)
  url.searchParams.set(SILENT_PRINT_PARAM, '1')
  // A quote would end the PowerShell string it sits in.
  return SCRIPT.replace('__URL__', () => url.href.replace(/'/g, '%27')).replace('__BROWSER__', opts.browser).replace(/\r?\n/g, '\r\n')
}

/** The till must reopen in the browser it is paired in. */
export function currentBrowser(ua: string, isBrave = false): TillBrowser {
  return /Edg\//.test(ua) ? 'msedge' : isBrave ? 'brave' : 'chrome'
}

/** Same site as now (that is where this till is paired); the till lives on /pos everywhere but its own address. */
export function tillUrl(origin: string): string {
  if (/^https?:\/\/admin\./.test(origin)) return `${origin.replace('//admin.', '//pos.')}/`
  return /^https?:\/\/(pos|till)\./.test(origin) ? `${origin}/` : `${origin}/pos`
}
