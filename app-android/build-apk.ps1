param(
    [switch]$Instalar,
    [switch]$LimparDados,
    [ValidateSet("arm64-v8a", "x86_64", "universal")]
    [string]$Abi = "arm64-v8a",
    [string]$Aparelho = "emulator-5554"
)

$ErrorActionPreference = "Continue"
$A = $PSScriptRoot
$S = "$env:LOCALAPPDATA\Android\Sdk"
$BT = Join-Path $S "build-tools\36.1.0"
$ADB = Join-Path $S "platform-tools\adb.exe"
$JAR = Join-Path $S "platforms\android-36\android.jar"

$VERSAO = "5.2.0"
$SUFIXO = if ($Abi -eq "arm64-v8a") { "arm64" } else { $Abi }
$APK = Join-Path $A "build\Roquetify-Normal-$VERSAO-$SUFIXO.apk"
$KS = Join-Path $A "build\roquetify-android.jks"

function Passo($nome) { Write-Host "  $nome" -NoNewline }
function Ok($texto) { Write-Host "  $texto" -ForegroundColor Green }
function Falhou($texto) { Write-Host "  $texto" -ForegroundColor Red; exit 1 }

Push-Location $A
try {
    Passo "sincronizar ....."
    & python (Join-Path $A "_sincronizar_assets.py")
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok "ok"

    Passo "aapt2 compile ...."
    New-Item -ItemType Directory -Path "build\res" -Force | Out-Null
    Remove-Item -LiteralPath "build\res\recursos.zip" -Force -ErrorAction SilentlyContinue
    & "$BT\aapt2.exe" compile --dir res -o "build\res\recursos.zip"
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok "ok"

    Passo "aapt2 link ......."
    New-Item -ItemType Directory -Path "build\gen" -Force | Out-Null
    Remove-Item -LiteralPath "build\gen\*" -Recurse -Force -ErrorAction SilentlyContinue
    & "$BT\aapt2.exe" link -o "build\base.apk" -I $JAR --manifest AndroidManifest.xml `
        -R "build\res\recursos.zip" --java "build\gen" --auto-add-overlay `
        --min-sdk-version 26 --target-sdk-version 35
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok "ok"

    Passo "assets + .so ....."
    $env:ROQUETIFY_ABI = $Abi
    & python (Join-Path $A "_assets_no_apk.py")
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok "ok"

    Passo "javac ............"
    New-Item -ItemType Directory -Path "build\classes" -Force | Out-Null
    Remove-Item -LiteralPath "build\classes\*" -Recurse -Force -ErrorAction SilentlyContinue
    $fontes = @(Get-ChildItem -LiteralPath "java" -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }) +
              (Get-ChildItem -LiteralPath "build\gen" -Recurse -Filter "R.java" | ForEach-Object { $_.FullName })
    $jv = "C:\Program Files\Java\jdk-26\bin\javac.exe"; if (-not (Test-Path -LiteralPath $jv)) { $jv = "javac" }
    & $jv --release 11 -classpath $JAR -d "build\classes" @fontes
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok "ok"

    Passo "d8 ..............."
    New-Item -ItemType Directory -Path "build\dex" -Force | Out-Null
    Remove-Item -LiteralPath "build\dex\classes.dex" -Force -ErrorAction SilentlyContinue
    $jarClasses = "build\classes.jar"
    if (Test-Path -LiteralPath $jarClasses) { Remove-Item -LiteralPath $jarClasses -Force }
    & jar cf $jarClasses -C "build\classes" .
    if ($LASTEXITCODE -ne 0) { Falhou "jar falhou" }
    & "$BT\d8.bat" --release --min-api 26 --output "build\dex" $jarClasses
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok "ok"

    Passo "classes.dex ......"
    Copy-Item -LiteralPath "build\base.apk" -Destination "build\com-dex.apk" -Force
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::Open((Resolve-Path "build\com-dex.apk"), 'Update')
    $entrada = $zip.GetEntry("classes.dex")
    if ($entrada) { $entrada.Delete() }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip, (Resolve-Path "build\dex\classes.dex"), "classes.dex", 'Optimal') | Out-Null
    $zip.Dispose()
    Ok "ok"

    Passo "zipalign ........."
    & "$BT\zipalign.exe" -f -p 4 "build\com-dex.apk" "build\alinhado.apk"
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok "ok"

    Passo "apksigner ........"
    if (-not (Test-Path -LiteralPath $KS)) {
        & keytool -genkeypair -v -keystore $KS -alias roquetify -keyalg RSA -keysize 2048 `
            -validity 10000 -storepass roquetify2026 -keypass roquetify2026 `
            -dname "CN=Roquetify, OU=Desktop, O=Roquetify, L=BR, ST=BR, C=BR" 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { Falhou "chave falhou" }
    }
    Remove-Item -LiteralPath $APK -Force -ErrorAction SilentlyContinue
    & "$BT\apksigner.bat" sign --ks $KS --ks-key-alias roquetify `
        --ks-pass "pass:roquetify2026" --key-pass "pass:roquetify2026" `
        --out $APK "build\alinhado.apk"
    if ($LASTEXITCODE -ne 0) { Falhou "falhou" }
    Ok ("ok ({0:N0} bytes)" -f (Get-Item -LiteralPath $APK).Length)

    # Clean intermediate build temp files (keep signed APK + .idsig + keystore)
    foreach ($tmp in @("build\classes", "build\dex", "build\gen", "build\res", "build\base.apk", "build\com-dex.apk", "build\alinhado.apk", "build\classes.jar")) {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }

    if ($Instalar) {
        Passo "adb install ......"
        if ($LimparDados) { & $ADB -s $Aparelho shell pm clear com.roquetify.desktop 2>&1 | Out-Null }
        $r = & $ADB -s $Aparelho install -r $APK 2>&1
        if ($r -notmatch "Success") { Falhou ($r -join " ") }
        Ok "ok"
    }
}
finally { Pop-Location }
Write-Host "  APK: $APK" -ForegroundColor Cyan
