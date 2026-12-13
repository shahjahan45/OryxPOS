# =====================================================================
# OryxPOS - one-click installer for a Windows PC
# Run it through install-windows.cmd (double-click). Safe to run again: it reuses an
# existing .env and database and only repeats the steps that are missing.
# =====================================================================
# Native tools (psql, npm) report problems through their exit codes, which are checked after each step.
$ErrorActionPreference = "Continue"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $Root
$Host.UI.RawUI.WindowTitle = "OryxPOS installer"

function Step($n, $text) { Write-Host ""; Write-Host " [$n] $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "     OK  $text" -ForegroundColor Green }
function Warn($text) { Write-Host "     !   $text" -ForegroundColor Yellow }
function Fail($text) { Write-Host ""; Write-Host " STOPPED: $text" -ForegroundColor Red; Write-Host ""; exit 1 }
function Ask($q, $default) { $a = Read-Host "     $q$(if ($default) { " [$default]" })"; if ([string]::IsNullOrWhiteSpace($a)) { $default } else { $a.Trim() } }
function AskYes($q) { (Ask "$q (Y/N)" "Y") -match '^[Yy]' }
function Plain($secure) { [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)) }
function RandomText($len) {
  $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'.ToCharArray()
  $bytes = New-Object byte[] $len
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}
function WriteUtf8($path, $text) { [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false))) }
function Run($what, [scriptblock]$cmd) { & $cmd; if ($LASTEXITCODE -ne 0) { Fail "$what failed (see the messages above)." } }

Write-Host ""
Write-Host " =====================================================" -ForegroundColor DarkYellow
Write-Host "   OryxPOS installer" -ForegroundColor White
Write-Host "   Sets up the database, the app and desktop shortcuts." -ForegroundColor Gray
Write-Host " =====================================================" -ForegroundColor DarkYellow

# ------------------------------------------------------------- 1. Node.js
Step 1 "Checking Node.js"
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Warn "Node.js is not installed."
  if ((Get-Command winget -ErrorAction SilentlyContinue) -and (AskYes "Install Node.js 22 LTS now with winget?")) {
    winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    Fail "Node.js was installed. Close this window and double-click install-windows.cmd again."
  }
  Start-Process "https://nodejs.org/en/download"
  Fail "Install Node.js 22 LTS from nodejs.org (the page just opened), then run install-windows.cmd again."
}
$major = [int]((node -v).TrimStart('v').Split('.')[0])
if ($major -lt 20) { Fail "Node.js $(node -v) is too old. Install Node.js 22 LTS from https://nodejs.org and run this again." }
Ok "Node.js $(node -v)"

# ------------------------------------------------------------- 2. PostgreSQL
Step 2 "Checking PostgreSQL"
$psql = (Get-Command psql -ErrorAction SilentlyContinue).Source
if (-not $psql) {
  $psql = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue | Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $psql) {
  Warn "PostgreSQL is not installed."
  Write-Host "     Install PostgreSQL 16 (keep the default port 5432 and WRITE DOWN the password you choose for 'postgres')."
  if ((Get-Command winget -ErrorAction SilentlyContinue) -and (AskYes "Start the PostgreSQL 16 installer now with winget?")) {
    winget install -e --id PostgreSQL.PostgreSQL.16 --accept-package-agreements --accept-source-agreements
    Fail "When the PostgreSQL setup has finished, double-click install-windows.cmd again."
  }
  Start-Process "https://www.postgresql.org/download/windows/"
  Fail "Install PostgreSQL 16 (the download page just opened), then run install-windows.cmd again."
}
$pgBin = Split-Path $psql
Ok "PostgreSQL tools in $pgBin"

# ------------------------------------------------------------- 3. Database and .env
$envFile = Join-Path $Root ".env"
$port = 3000
if (Test-Path $envFile) {
  Step 3 "Using the existing settings file (.env)"
  Ok "Found .env - the database it points to is kept as it is."
  $m = Select-String -Path $envFile -Pattern '^PORT=(\d+)' | Select-Object -First 1
  if ($m) { $port = [int]$m.Matches[0].Groups[1].Value }
  $newAdmin = $false
} else {
  Step 3 "Creating the OryxPOS database"
  $pgPass = Plain (Read-Host "     Password of the PostgreSQL 'postgres' user (chosen when PostgreSQL was installed)" -AsSecureString)
  $env:PGPASSWORD = $pgPass
  & $psql -h localhost -U postgres -d postgres -tAc "select 1" *> $null
  if ($LASTEXITCODE -ne 0) { Fail "Could not sign in to PostgreSQL as 'postgres'. Check the password and that the PostgreSQL service is running." }
  $dbName = "oryxpos"; $dbUser = "oryxpos"; $dbPass = RandomText 24
  $roleExists = "$(& $psql -h localhost -U postgres -d postgres -tAc "select 1 from pg_roles where rolname = '$dbUser'")".Trim()
  if ($roleExists -eq "1") { Run "Updating the database user" { & $psql -h localhost -U postgres -d postgres -v ON_ERROR_STOP=1 -qc "ALTER ROLE $dbUser WITH LOGIN PASSWORD '$dbPass'" } }
  else { Run "Creating the database user" { & $psql -h localhost -U postgres -d postgres -v ON_ERROR_STOP=1 -qc "CREATE ROLE $dbUser WITH LOGIN PASSWORD '$dbPass'" } }
  $dbExists = "$(& $psql -h localhost -U postgres -d postgres -tAc "select 1 from pg_database where datname = '$dbName'")".Trim()
  if ($dbExists -eq "1") {
    $tables = "$(& $psql -h localhost -U postgres -d $dbName -tAc "select count(*) from information_schema.tables where table_schema = 'public'")".Trim()
    if ([int]$tables -gt 0) { Fail "A database called '$dbName' already has data. Copy the .env file of that installation into this folder and run upgrade-windows.cmd instead." }
  } else {
    Run "Creating the database" { & $psql -h localhost -U postgres -d postgres -v ON_ERROR_STOP=1 -qc "CREATE DATABASE $dbName OWNER $dbUser ENCODING 'UTF8' TEMPLATE template0" }
  }
  Remove-Item Env:\PGPASSWORD
  Ok "Database '$dbName' and user '$dbUser' are ready"

  Write-Host ""
  Write-Host "     Now choose the first administrator account (owner)." -ForegroundColor White
  $adminUser = Ask "Admin username" "admin"
  $adminEmail = Ask "Admin email" "owner@example.com"
  do {
    $p1 = Plain (Read-Host "     Admin password (8+ characters)" -AsSecureString)
    $p2 = Plain (Read-Host "     Type it again" -AsSecureString)
    if ($p1 -ne $p2) { Warn "The two passwords are different." } elseif ($p1.Length -lt 8) { Warn "Use at least 8 characters." }
  } while ($p1 -ne $p2 -or $p1.Length -lt 8)
  $portAnswer = Ask "Port for OryxPOS" "3000"; $port = [int]$portAnswer
  $pgDump = Join-Path $pgBin "pg_dump.exe"
  $secret = RandomText 48
  $text = @"
# OryxPOS settings for this PC (created by install-windows.cmd). Keep this file private.
DATABASE_URL=postgres://${dbUser}:${dbPass}@localhost:5432/${dbName}
DATABASE_POOL_MAX=10
APP_SECRET=$secret
APP_URL=http://localhost:$port
PORT=$port
# The app runs on plain http inside the shop network, so the cookie is not https-only.
COOKIE_SECURE=false
SESSION_TTL_HOURS=12
API_RATE_LIMIT=600
PG_DUMP_PATH=$pgDump
SMTP_HOST=
ADMIN_NAME=Store Owner
ADMIN_EMAIL=$adminEmail
ADMIN_USERNAME=$adminUser
ADMIN_PASSWORD=$p1
"@
  WriteUtf8 $envFile ($text -replace "`r?`n", "`r`n")
  Ok "Settings saved in .env"
  $newAdmin = $true
}

# ------------------------------------------------------------- 4. Packages
Step 4 "Installing app packages (a few minutes the first time)"
Run "npm ci" { npm ci --no-audit --no-fund }
Ok "Packages installed"

# ------------------------------------------------------------- 5. Database tables
Step 5 "Setting up the database tables"
Run "Database setup" { npm run db:migrate }
if ($newAdmin) {
  Run "Creating the administrator" { npm run db:admin }
  # The admin password must not stay in a file.
  $lines = Get-Content $envFile | Where-Object { $_ -notmatch '^ADMIN_PASSWORD=' }
  WriteUtf8 $envFile (($lines -join "`r`n") + "`r`n")
  Ok "Administrator created (you will be asked to change the password at first sign-in)"
}

# ------------------------------------------------------------- 6. Build
Step 6 "Building the app"
Run "Build" { npm run build }
Ok "App built"

# ------------------------------------------------------------- 7. Shortcuts
Step 7 "Creating shortcuts"
$shell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath("Desktop")
$icon = Join-Path $Root "public\favicon.ico"
function Shortcut($path, $target, $arguments, $style) {
  $s = $shell.CreateShortcut($path)
  $s.TargetPath = $target; $s.Arguments = $arguments; $s.WorkingDirectory = "$Root"; $s.WindowStyle = $style
  if (Test-Path $icon) { $s.IconLocation = $icon }
  $s.Save()
}
Shortcut (Join-Path $desktop "OryxPOS.lnk") (Join-Path $Root "start-oryxpos.cmd") "" 7
Shortcut (Join-Path $desktop "OryxPOS Cashier.lnk") (Join-Path $Root "start-oryxpos.cmd") "cashier" 7
Ok "Desktop shortcuts: OryxPOS (back office) and OryxPOS Cashier"
if (AskYes "Start the OryxPOS server automatically when this PC starts?") {
  $startup = [Environment]::GetFolderPath("Startup")
  Shortcut (Join-Path $startup "OryxPOS server.lnk") (Join-Path $Root "start-server.cmd") "" 7
  Ok "The server starts minimised at Windows sign-in"
}

Write-Host ""
Write-Host " =====================================================" -ForegroundColor Green
Write-Host "   OryxPOS is installed." -ForegroundColor White
Write-Host "   Double-click 'OryxPOS' on the desktop to open it." -ForegroundColor White
Write-Host "   Back office:  http://localhost:$port/login"
Write-Host "   Cashier:      http://localhost:$port/cashier"
Write-Host "   Other PCs in the shop can use http://<this PC's IP>:$port"
Write-Host " =====================================================" -ForegroundColor Green
Write-Host ""
if (AskYes "Open OryxPOS now?") { Start-Process (Join-Path $Root "start-oryxpos.cmd") -WindowStyle Minimized }
