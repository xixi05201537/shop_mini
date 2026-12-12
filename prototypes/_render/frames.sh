#!/bin/bash
# usage: frames.sh <html> <outprefix> <index> [height]
V="$PWD/$1"; OUT="$PWD/$2"; IDX="$3"; H="${4:-900}"
OFFX=$((32 + IDX*418)); OFFY=42
cat > "${OUT}.html" <<HTML
<html><body style="margin:0;overflow:hidden;background:#efe7ea">
<iframe src="file://$V" scrolling="no" style="border:0;width:1300px;height:1500px;transform:translateX(-${OFFX}px) translateY(-${OFFY}px)"></iframe>
</body></html>
HTML
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 --window-size=392,$H --screenshot="${OUT}.png" "file://${OUT}.html" >/dev/null 2>&1
