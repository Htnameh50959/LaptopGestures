# Installs, starts, tries, updates and removes Laptop Gestures on a Windows machine meant for testing (it changes the account it runs in).
#   powershell -File installer_test.ps1 <LaptopGestures-Setup.exe> <folder for screenshots>
param([string]$Setup, [string]$Shots)
$bad = 0
function Check($ok, $what) { if ($ok) { Write-Host "PASS  $what" } else { Write-Host "FAIL  $what"; $script:bad++ } }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
function Shot($name) {
  $r = [System.Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object System.Drawing.Bitmap $r.Width, $r.Height
  $g = [System.Drawing.Graphics]::FromImage($b)
  try { $g.CopyFromScreen($r.Location, [System.Drawing.Point]::Empty, $r.Size); $b.Save((Join-Path $Shots "$name.png")) } catch { Write-Host "no screenshot: $_" }
}
function AppWindow { $app = Get-Process LaptopGestures -ErrorAction SilentlyContinue | Select-Object -First 1; if ($app) { [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, (New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ProcessIdProperty), $app.Id)) } }
function Named($window, $name) { $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, (New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::NameProperty), $name)) }
function Text($window) { ($window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name; $_.Current.HelpText }) -join "`n" }
function Stop-App { Get-Process LaptopGestures -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Milliseconds 700 }
function Wait-For([scriptblock]$what, $seconds = 20) { for ($i = 0; $i -lt $seconds * 4; $i++) { if (& $what) { return $true }; Start-Sleep -Milliseconds 250 }; $false }
New-Item -ItemType Directory -Force $Shots | Out-Null
$exe = "$env:LOCALAPPDATA\Programs\LaptopGestures\LaptopGestures.exe"; $data = "$env:LOCALAPPDATA\LaptopGestures"; $log = "$data\log.txt"
$start = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Laptop Gestures.lnk"; $desk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Laptop Gestures.lnk'
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\LaptopGestures'; $run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$ptp = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\PrecisionTouchPad'

# ---- installing
$p = Start-Process $Setup '/S' -PassThru -Wait
Check ($p.ExitCode -eq 0 -and (Test-Path $exe)) 'installs without questions'
Check ((Test-Path $start) -and (Test-Path $desk)) 'is in the Start menu and on the desktop'
$r = Get-ItemProperty $reg -ErrorAction SilentlyContinue
Check ($r.DisplayName -eq 'Laptop Gestures' -and (Get-Item $exe).VersionInfo.ProductVersion.StartsWith($r.DisplayVersion)) "is listed under installed apps ($($r.DisplayVersion))"
Check ((Get-ItemProperty $run -ErrorAction SilentlyContinue).LaptopGestures -eq "`"$exe`" --tray") 'starts with Windows'

# ---- the settings window
if (-not (Test-Path $ptp)) { New-Item $ptp -Force | Out-Null }; Set-ItemProperty $ptp ThreeFingerSlideEnabled 2 -Type DWord; Remove-ItemProperty $ptp FourFingerSlideEnabled -ErrorAction SilentlyContinue
Start-Process $start
Check (Wait-For { AppWindow }) 'starts from the Start menu'
Start-Sleep 3; $w = AppWindow; $text = Text $w; Shot 'general'
Check ($text -match 'No precision touchpad found') 'says that this machine has no touchpad'
Check ((Get-Content $log -Raw) -match 'structures right') 'reads the touchpad the way Windows lays it out'
$take = Named $w 'Use these'; Check ($null -ne $take) "sees that Windows' own gestures are on"
if ($take) {
  $take.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep 1
  $k = Get-ItemProperty $ptp; Check ($k.ThreeFingerSlideEnabled -eq 0 -and $k.FourFingerSlideEnabled -eq 0) 'turns them off when asked'; Shot 'general-taken'
}
$row = Named $w 'Edge width'; Check ($null -ne $row) 'has the Edge width setting'
Stop-App
for ($i = 1; $i -le 7; $i++) { Start-Process $exe "--page $i"; Wait-For { AppWindow } | Out-Null; Start-Sleep 2; Shot "page-$i"; Stop-App }
$themes = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'; if (-not (Test-Path $themes)) { New-Item $themes -Force | Out-Null }
Set-ItemProperty $themes AppsUseLightTheme 0 -Type DWord
foreach ($i in 0, 1) { Start-Process $exe "--page $i"; Wait-For { AppWindow } | Out-Null; Start-Sleep 2; Shot "dark-$i"; Stop-App }
Set-ItemProperty $themes AppsUseLightTheme 1 -Type DWord

# ---- changing something: it counts after "Save changes", not before
$U = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
function Press($e) { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep -Milliseconds 700 }
function Mine($name) {      # in any window of the app: a list opens in one of its own, which comes first
  $app = Get-Process LaptopGestures | Select-Object -First 1
  foreach ($w in $U::RootElement.FindAll($T::Children, (New-Object System.Windows.Automation.PropertyCondition ($U::ProcessIdProperty), $app.Id))) { $e = Named $w $name; if ($e) { return $e } }
}
function Pick($row, $action) { Press (Mine $row); Press (Mine $action) }
function Typed($name) {     # the text box: its row has the same name
  $box = New-Object System.Windows.Automation.AndCondition (New-Object System.Windows.Automation.PropertyCondition ($U::NameProperty), $name), (New-Object System.Windows.Automation.PropertyCondition ($U::ControlTypeProperty), ([System.Windows.Automation.ControlType]::Edit))
  (AppWindow).FindFirst($T::Descendants, $box).GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
}
function Saved($id) { (Get-Content "$data\settings.json" -Raw | ConvertFrom-Json).Bindings.$id }
function Corners { Start-Process $exe '--page 3'; Wait-For { AppWindow } | Out-Null; Start-Sleep 2 }
Corners
Check ($null -eq (Mine 'Save changes')) 'has nothing to save at first'
Pick 'Top-left' 'Lock screen'
Pick 'Top-right' 'Run a command...'.Replace('...', [string][char]0x2026)
Check ($null -ne (Mine 'Save changes')) 'offers to save a change'; Shot 'unsaved'
Press (Mine 'Save changes')
Check ($null -eq (Saved 'T01') -and $null -ne (Mine 'Save changes')) 'does not save a command without its text'; Shot 'incomplete'
(Typed 'Command').SetValue('echo hello')
Pick 'Bottom-left' 'Task View'
Check ((Typed 'Command').Current.Value -eq 'echo hello') 'keeps typed text when something else changes'
Check ($null -eq (Saved 'T01')) 'saves nothing by itself'
Press (Mine 'Save changes'); Shot 'saved'
Check ((Saved 'T01') -eq 'lock' -and (Saved 'T02') -eq 'cmd:echo hello' -and (Saved 'T03') -eq 'overview') 'saves the changes'
Check ($null -eq (Mine 'Save changes')) 'and has nothing left to save'
Stop-App; Corners
Check ((Typed 'Command').Current.Value -eq 'echo hello') 'has them after a restart'
Pick 'Top-left' 'Task View'; Press (Mine 'Discard'); Check ((Saved 'T01') -eq 'lock' -and $null -eq (Mine 'Discard')) 'takes a change back'
Pick 'Top-left' 'Task View'; Press (Mine 'Close'); Shot 'closing'
Check ($null -ne (Mine 'Cancel')) 'asks before closing with a change unsaved'
Press (Mine 'Cancel'); Check ($null -ne (Mine 'Save changes') -and (Saved 'T01') -eq 'lock') 'stays open when told so'
Press (Mine 'Close'); $both = @((AppWindow).FindAll($T::Descendants, (New-Object System.Windows.Automation.PropertyCondition ($U::NameProperty), 'Discard')) | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button })      # the bar's and the question's
Press $both[$both.Count - 1]; Start-Sleep 1
Check ($null -eq (AppWindow) -and (Saved 'T01') -eq 'lock' -and $null -ne (Get-Process LaptopGestures)) 'closes without the change, and keeps running'
Stop-App

# ---- the actions, on a real desktop
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class W { [DllImport("user32")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32")] public static extern bool IsIconic(IntPtr h); [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n); public static string Front() { var s = new StringBuilder(200); GetClassName(GetForegroundWindow(), s, 200); return s.ToString(); }
 [DllImport("user32")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr x); }
'@
function Act($action) { Start-Process $exe "--do `"$action`""; Start-Sleep 3 }
Get-Process | Where-Object MainWindowHandle -ne 0 | Out-Null
Set-Content "$env:TEMP\one.txt" 'one'; Set-Content "$env:TEMP\two.txt" 'two'
Start-Process charmap; Wait-For { (Get-Process charmap -ErrorAction SilentlyContinue).MainWindowHandle } | Out-Null; Start-Process explorer 'C:\Windows'; Start-Process explorer 'C:\Users'; Start-Sleep 5
$map = (Get-Process charmap).MainWindowHandle
Act 'app-windows'; Shot 'app-windows'; Stop-App
Act 'panel@left'; Shot 'panel'; Stop-App
Act 'screensaver'; Shot 'clock'; Stop-App
Start-Process $exe '--do locate-pointer'; for ($i = 0; $i -lt 12; $i++) { Start-Sleep -Milliseconds 250; if ($i -ge 3) { Shot "ripple-$i" } }; Stop-App
Act 'overview'; Shot 'task-view'; Write-Host "Task View is a $([W]::Front())"; Stop-App; [W]::keybd_event(27, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(27, 0, 2, [UIntPtr]::Zero); Start-Sleep 1
Act 'app-grid'; Shot 'start-menu'; Write-Host "Start is a $([W]::Front())"; Stop-App; [W]::keybd_event(27, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(27, 0, 2, [UIntPtr]::Zero); Start-Sleep 1
$before = [W]::GetForegroundWindow(); Act 'switch-app'; $after = [W]::GetForegroundWindow(); Check ($before -ne $after) "changes to the previous app ($([W]::Front()))"; Stop-App
Act 'minimize-all'; Check ([W]::IsIconic($map)) 'minimizes all windows'; Stop-App
[W]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero); Act 'app:charmap.exe'; Stop-App; $open = (Get-Process charmap -ErrorAction SilentlyContinue | Measure-Object).Count; Act 'key:<Alt>F4'; [W]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero); Check ((Get-Process charmap -ErrorAction SilentlyContinue | Measure-Object).Count -eq $open - 1) "presses a shortcut, also with Ctrl held down ($open open before)"; Stop-App
Act 'quick-note'; Check (Test-Path (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Quick Note.txt')) 'opens a quick note'; Shot 'quick-note'; Stop-App
Act 'cmd:echo ok> \"%TEMP%\gesture done.txt\"'; Check (Test-Path "$env:TEMP\gesture done.txt") 'runs a command'; Stop-App
Act 'app:no-such-app.exe'; Shot 'no-such-app'; Stop-App

# ---- updating
Start-Process $exe '--tray'; Start-Sleep 3; $app = Get-Process LaptopGestures | Select-Object -First 1; Remove-Item $desk
Check ($null -ne $app -and $null -eq (AppWindow)) 'starts quietly with Windows'
Set-Content "$data\keep.txt" 'x'; $p = Start-Process $Setup '/S' -PassThru -Wait
Check ($p.ExitCode -eq 0 -and $app.HasExited) 'an update closes the running app'
Check ((Test-Path "$data\keep.txt") -and -not (Test-Path $desk)) 'and keeps the settings, and the desktop without a shortcut'

# ---- removing
Start-Process "$env:LOCALAPPDATA\Programs\LaptopGestures\Uninstall.exe" '/S' -Wait
Wait-For { -not (Test-Path (Split-Path $exe)) } | Out-Null
Check (-not (Test-Path (Split-Path $exe)) -and -not (Test-Path $start) -and -not (Test-Path $reg)) 'uninstalling removes it'
Check ($null -eq (Get-ItemProperty $run).LaptopGestures) 'also from starting with Windows'
$k = Get-ItemProperty $ptp; Check ($k.ThreeFingerSlideEnabled -eq 2 -and $null -eq $k.FourFingerSlideEnabled) "gives Windows its gestures back as they were"
Check (Test-Path "$data\keep.txt") 'and leaves the settings unless asked'
Copy-Item $log $Shots -ErrorAction SilentlyContinue; Get-Content $log -ErrorAction SilentlyContinue
if ($bad) { Write-Host "installer: $bad FAILED" } else { Write-Host 'installer: all passed' }
exit $bad
