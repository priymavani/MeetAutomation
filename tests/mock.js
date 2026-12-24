import mongoose from "mongoose";
import { randomUUID, randomBytes } from "node:crypto";
import { once } from "node:events";
import { io } from "socket.io-client";
import request from "supertest";
import { controller } from "../backend/controller.js";
export const link = "https://meet.google.com/abc-defg-hij";
export const origin = "http://127.0.0.1:3210";
export const port = 4210;
export async function fixture(t) {
  const dbName = "meet_test_" + randomUUID().replaceAll("-", "");
  await mongoose.connect("mongodb://127.0.0.1:27017/" + dbName, {
    serverSelectionTimeoutMS: 4000,
  });
  const pairing = randomBytes(32).toString("hex");
  let app;
  const clients = [];
  async function stop() {
    for (const c of clients) c.disconnect();
    await app.close();
  }
  t.after(async () => {
    await stop();
    if (mongoose.connection.name === dbName)
      await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  async function start() {
    app = await controller(port, origin, pairing);
    app.server.listen(port, "127.0.0.1");
    await once(app.server, "listening");
  }
  await start();
  const api = (method, path, body) =>
    request(app.server)[method](path)
      .set("Origin", origin)
      .set("x-meet", "1")
      .send(body);
  const state = async () => (await api("get", "/state").expect(200)).body;
  const instanceId = randomUUID();
  async function mock(overrides = {}) {
    const s = io("http://127.0.0.1:" + port, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      extraHeaders: { Origin: "chrome-extension://" + "a".repeat(32) },
      auth: {
        name: "Edge",
        profileName: "Test profile",
        instanceId,
        token: (await state()).token,
        ...overrides,
      },
    });
    clients.push(s);
    return s;
  }
  async function register(overrides) {
    const s = await mock(overrides);
    await once(s, "registered");
    return s;
  }
  return {
    api,
    state,
    mock,
    register,
    restart: async () => {
      await stop();
      await start();
    },
  };
}
export const result = (s, j, status, extra = {}) =>
  s.timeout(3000).emitWithAck("result", { ...j, status, ...extra });
export const waitFor = async (fn) => {
  for (let n = 0; n < 80; n++) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw Error("Condition not reached");
};
