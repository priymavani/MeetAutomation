import { copyFileSync } from "node:fs";
copyFileSync(
  "node_modules/socket.io-client/dist/socket.io.min.js",
  "extension/socket.js",
);
