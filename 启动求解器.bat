@echo off
cd /d "%~dp0"
start "ZB solver" cmd /c "node web\serve.mjs . 8787"
powershell -NoProfile -Command "$u='http://127.0.0.1:8787/web/'; for($i=0;$i -lt 40;$i++){ try { $r=Invoke-WebRequest $u -UseBasicParsing -TimeoutSec 1; if($r.StatusCode -eq 200){ Start-Process $u; exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; Start-Process $u"
goto :eof
