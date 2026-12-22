import { create } from "zustand";
import { io } from "socket.io-client";
const base = () => "http://127.0.0.1:" + (localStorage.port || 4100);
let timer;
export const useStore = create((set) => ({
  data: null,
  connected: false,
  message: "",
  notify(message) {
    set({ message });
    clearTimeout(timer);
    timer = setTimeout(() => set({ message: "" }), 4500);
  },
}));
export const notify = (m) => useStore.getState().notify(m);
export async function request(path, method = "GET", body) {
  const response = await fetch(base() + path, {
    method,
    headers: { "x-meet": "1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error((await response.json()).error);
  return response;
}
export async function run(fn) {
  try {
    await fn();
  } catch (e) {
    notify(
      e.message === "Failed to fetch" ? "Controller unavailable" : e.message,
    );
  }
}
export function subscribe() {
  // The controller accepts the numeric loopback origin for both HTTP and Socket.IO.
  if (window.location.hostname === "localhost") {
    const dashboard = new URL(window.location.href);
    dashboard.hostname = "127.0.0.1";
    window.location.replace(dashboard.href);
    return;
  }
  const socket = io(base() + "/ui", { transports: ["websocket"] });
  let closed = false,
    n = 0;
  async function refresh() {
    const ticket = ++n;
    try {
      const data = await (await request("/state")).json();
      if (!closed && ticket === n)
        useStore.setState({ data, connected: socket.connected });
    } catch {
      if (!closed) useStore.setState({ connected: false });
    }
  }
  socket
    .on("change", refresh)
    .on("connect", refresh)
    .on("disconnect", () => useStore.setState({ connected: false }));
  refresh();
  const poll = setInterval(refresh, 10000);
  return () => {
    closed = true;
    clearInterval(poll);
    socket.disconnect();
  };
}
