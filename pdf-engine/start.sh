#!/bin/sh
# Start der Engine unter systemd: Snap-Chromium braucht XDG_RUNTIME_DIR und den DBus des
# User-Managers (linger) des Dienstnutzers. Die UID wird zur Laufzeit bestimmt.
U=$(id -u)
export XDG_RUNTIME_DIR="/run/user/$U"
export DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$U/bus"
exec /usr/bin/node dist/server.js
