# Troubleshooting

- For a Gemini session, select an approved master prompt and enter a short creative direction of 1–500 characters. The app combines them automatically. For example, enter “Build a portfolio of three web apps by December 2027.”

Opening http://localhost:3000 redirects to http://127.0.0.1:3000 so the dashboard and live updates use the origin accepted by the controller. A custom controller port is saved under the numeric address. If an older cached page stays on Connecting, open the numeric address directly.

- Offline dashboard — check MongoDB, exact numeric loopback URL, server output and port settings. Run one controller per database. Stop other services occupying the ports.
- Missing socket.js — run node scripts/vendor.js and reload the extension.
- Pairing rejected — paste the current key and check the port. Duplicate instance means the same ID is already connected. Close the duplicate. Do not clone profile storage.
- Profile offline — open that browser and its intended profile. A closed browser cannot receive messages. Configure the executable in Settings for Launch. Select the correct profile yourself.
- Login required or wrong identity — manually switch or authenticate and recheck. Start another task after the current one resolves.
- Stale popup — check the dashboard and newest assigned tab after reconnect. Reopen the popup. If admission cannot be verified, let the workflow time out. A deadline does not end a call.
- Missing departure — leaving through Meet alone is not tracked. Use the popup or close the assigned tab while connected. Disconnected workers can miss closures.
