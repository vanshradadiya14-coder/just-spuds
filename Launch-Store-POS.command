#!/bin/bash
# Just Spuds EPOS Till Terminal - macOS Standalone Launcher
TARGET_URL="https://pos.justspuds.uk"
if [ "$1" == "local" ]; then
  TARGET_URL="http://localhost:5173/pos"
fi

echo "==================================================="
echo "  JUST SPUDS AYLESBURY - COUNTER TILL SOFTWARE"
echo "==================================================="
echo "Launching till in standalone dedicated software mode..."
echo "Close every browser window first, or receipts will open a print window."

# Receipts and kitchen tickets print straight away, no print window.
PRINT_FLAGS="--kiosk-printing --disable-popup-blocking"

# Try Google Chrome in app mode (frameless window)
if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$TARGET_URL" $PRINT_FLAGS --start-maximized
# Try Microsoft Edge
elif [ -d "/Applications/Microsoft Edge.app" ]; then
  open -na "Microsoft Edge" --args --app="$TARGET_URL" $PRINT_FLAGS --start-maximized
# Try Brave Browser
elif [ -d "/Applications/Brave Browser.app" ]; then
  open -na "Brave Browser" --args --app="$TARGET_URL" $PRINT_FLAGS --start-maximized
else
  # Fallback to default browser
  open "$TARGET_URL"
fi
