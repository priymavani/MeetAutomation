# Troubleshooting

- Offline dashboard — check MongoDB, exact numeric loopback URL, server output and port settings. Run one controller per database. Stop other services occupying the ports.
- Missing socket.js — run node scripts/vendor.js and reload the extension.
- Pairing rejected — paste the current key and check the port. Duplicate instance means the same ID is already connected. Close the duplicate. Do not clone profile storage.
- Profile offline — open that browser and its intended profile. A closed browser cannot receive messages. Configure the executable in Settings for Launch. Select the correct profile yourself.
- Login required or wrong identity — manually switch or authenticate and recheck. Start another task after the current one resolves.
- Stale popup — check the dashboard and newest assigned tab after reconnect. Reopen the popup. If admission cannot be verified, let the workflow time out. A deadline does not end a call.
- Missing departure — leaving through Meet alone is not tracked. Use the popup or close the assigned tab while connected. Disconnected workers can miss closures.
