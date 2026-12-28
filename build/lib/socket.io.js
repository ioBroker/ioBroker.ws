"use strict";
var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
/*!
 * ioBroker WebSockets
 * Copyright 2020-2026, bluefox <dogafox@gmail.com>
 * Released under the MIT License.
 * v 3.2.0 (2026_12_05)
 */
if (typeof globalThis.process !== "undefined") {
  globalThis.location || (globalThis.location = {
    href: "http://localhost:8081/",
    protocol: "http:",
    host: "localhost:8081",
    pathname: "/",
    hostname: "localhost",
    port: "8081",
    search: "",
    hash: "",
    reload: /* @__PURE__ */ __name(() => {
    }, "reload")
  });
}
const MESSAGE_TYPES = {
  MESSAGE: 0,
  PING: 1,
  PONG: 2,
  CALLBACK: 3
};
const DEBUG = false;
const ERRORS = {
  1e3: "CLOSE_NORMAL",
  1001: "CLOSE_GOING_AWAY",
  1002: "CLOSE_PROTOCOL_ERROR",
  1003: "CLOSE_UNSUPPORTED",
  1005: "CLOSED_NO_STATUS",
  1006: "CLOSE_ABNORMAL",
  1007: "Unsupported payload",
  1008: "Policy violation",
  1009: "CLOSE_TOO_LARGE",
  1010: "Mandatory extension",
  1011: "Server error",
  1012: "Service restart",
  1013: "Try again later",
  1014: "Bad gateway	Server",
  1015: "TLS handshake fail"
};
const _SocketClient = class _SocketClient {
  constructor() {
    __publicField(this, "connectHandlers", []);
    __publicField(this, "reconnectHandlers", []);
    __publicField(this, "disconnectHandlers", []);
    __publicField(this, "errorHandlers", []);
    __publicField(this, "handlers", {});
    __publicField(this, "wasConnected", false);
    __publicField(this, "connectTimer", null);
    __publicField(this, "connectingTimer", null);
    __publicField(this, "connectionCount", 0);
    __publicField(this, "callbacks", []);
    __publicField(this, "pending", []);
    __publicField(this, "id", 0);
    __publicField(this, "lastPong", 0);
    __publicField(this, "socket", null);
    __publicField(this, "url", "");
    __publicField(this, "options", null);
    __publicField(this, "pingInterval", null);
    __publicField(this, "sessionID", 0);
    __publicField(this, "authTimeout", null);
    __publicField(this, "connected", false);
    __publicField(this, "closing", false);
    __publicField(this, "log");
    __publicField(this, "emit", /* @__PURE__ */ __name((name, ...args) => {
      if (!this.socket || !this.connected) {
        if (!this.wasConnected) {
          this.pending.push({ name, args });
        } else {
          this.log.warn("Not connected");
        }
        return;
      }
      this.id++;
      if (name === "writeFile" && args && typeof args[2] !== "string" && args[2]) {
        if (typeof globalThis.process !== "undefined") {
          args[2] = globalThis.Buffer.from(args[2]).toString("base64");
        } else {
          let binary = "";
          const bytes = new Uint8Array(args[2]);
          const len = bytes.byteLength;
          for (let i = 0; i < len; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          args[2] = globalThis.btoa(binary);
        }
      }
      try {
        if (args && typeof args[args.length - 1] === "function") {
          const _args = [...args];
          const eventHandler = _args.pop();
          this.withCallback(name, this.id, _args, eventHandler);
        } else if (!args?.length) {
          this.socket.send(JSON.stringify([MESSAGE_TYPES.MESSAGE, this.id, name]));
        } else {
          this.socket.send(JSON.stringify([MESSAGE_TYPES.MESSAGE, this.id, name, args]));
        }
      } catch (e) {
        console.error(`Cannot send: ${e}`);
        this.close();
      }
    }, "emit"));
    __publicField(this, "disconnect", this.close);
    this.log = {
      debug: /* @__PURE__ */ __name((text) => {
        if (DEBUG) {
          console.log(`[${(/* @__PURE__ */ new Date()).toISOString()}] ${text}`);
        }
      }, "debug"),
      warn: /* @__PURE__ */ __name((text) => console.warn(`[${(/* @__PURE__ */ new Date()).toISOString()}] ${text}`), "warn"),
      error: /* @__PURE__ */ __name((text) => console.error(`[${(/* @__PURE__ */ new Date()).toISOString()}] ${text}`), "error")
    };
  }
  static decodeQueryPart(part) {
    try {
      return decodeURIComponent(part.replace(/\+/g, " "));
    } catch {
      return part;
    }
  }
  static getQuery(_url) {
    const query = _url.split("?")[1] || "";
    const parts = query.split("&");
    const result = {};
    for (let p = 0; p < parts.length; p++) {
      const pos = parts[p].indexOf("=");
      if (pos === -1) {
        result[_SocketClient.decodeQueryPart(parts[p])] = "true";
      } else {
        result[_SocketClient.decodeQueryPart(parts[p].substring(0, pos))] = _SocketClient.decodeQueryPart(parts[p].substring(pos + 1));
      }
    }
    return result;
  }
  connect(url, options) {
    this.log.debug("Try to connect");
    this.closing = false;
    if (url) {
      url = url.split("#")[0];
    }
    this.id = 0;
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    this.url || (this.url = url || globalThis.location.href);
    this.options || (this.options = JSON.parse(JSON.stringify(options || {})));
    if (!this.options) {
      throw new Error("No options provided!");
    }
    if (options?.WebSocket) {
      this.options.WebSocket = options?.WebSocket;
    }
    this.options.pongTimeout = parseInt(this.options.pongTimeout, 10) || 6e4;
    this.options.pingInterval = parseInt(this.options.pingInterval, 10) || 5e3;
    this.options.connectTimeout = parseInt(this.options.connectTimeout, 10) || 3e3;
    this.options.authTimeout = parseInt(this.options.authTimeout, 10) || 3e3;
    this.options.callbackTimeout = parseInt(this.options.callbackTimeout, 10) || 3e4;
    this.options.runningCallbackTimeout = parseInt(this.options.runningCallbackTimeout, 10) || 6e5;
    this.options.connectInterval = parseInt(this.options.connectInterval, 10) || 1e3;
    this.options.connectMaxAttempt = parseInt(this.options.connectMaxAttempt, 10) || 5;
    this.sessionID = Date.now();
    try {
      if (this.url === "/") {
        const parts = globalThis.location.pathname.split("/");
        if (globalThis.location.pathname.endsWith(".html") || globalThis.location.pathname.endsWith(".htm")) {
          parts.pop();
        }
        this.url = `${globalThis.location.protocol || "ws:"}//${globalThis.location.host || "localhost"}${parts.join("/")}`;
      }
      const query = _SocketClient.getQuery(this.url);
      delete query.sid;
      if (Object.prototype.hasOwnProperty.call(query, "")) {
        delete query[""];
      }
      let u = `${this.url.replace(/^http/, "ws").split("?")[0]}?sid=${this.sessionID}`;
      if (Object.keys(query).length) {
        u += `&${Object.entries(query).map(([attr, value]) => `${encodeURIComponent(attr)}=${encodeURIComponent(value)}`).join("&")}`;
      }
      if (this.options?.name && !Object.prototype.hasOwnProperty.call(query, "name")) {
        u += `&name=${encodeURIComponent(this.options.name)}`;
      }
      if (this.options?.token) {
        u += `&token=${encodeURIComponent(this.options.token)}`;
      }
      this.socket = new (this.options.WebSocket || globalThis.WebSocket)(u);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.errorHandlers.forEach((cb) => cb.call(this, message));
      this.close();
      return this;
    }
    this.connectingTimer = setTimeout(() => {
      this.connectingTimer = null;
      this.log.warn("No READY flag received in 3 seconds. Re-init");
      this.close();
    }, this.options.connectTimeout);
    const socket = this.socket;
    if (socket) {
      socket.onopen = () => {
        if (this.socket !== socket) {
          return;
        }
        this.lastPong = Date.now();
        this.connectionCount = 0;
        this.pingInterval = setInterval(() => {
          if (!this.options) {
            throw new Error("No options provided!");
          }
          if (Date.now() - this.lastPong > (this.options?.pingInterval || 5e3) - 10) {
            try {
              this.socket?.send(JSON.stringify([MESSAGE_TYPES.PING]));
            } catch (e) {
              this.log.warn(`Cannot send ping. Close connection: ${e}`);
              this.close();
              this._garbageCollect();
              return;
            }
          }
          if (Date.now() - this.lastPong > (this.options?.pongTimeout || 6e4)) {
            this.close();
          }
          this._garbageCollect();
        }, this.options?.pingInterval || 5e3);
      };
      socket.onclose = (event) => {
        if (this.socket !== socket) {
          return;
        }
        if (event.code === 3001) {
          this.log.warn("ws closed");
        } else {
          this.log.error(`ws connection error: ${ERRORS[event.code]}`);
        }
        this.close();
      };
      socket.onerror = (error) => {
        if (this.socket !== socket) {
          return;
        }
        if (this.connected && this.socket) {
          if (this.socket.readyState === 1) {
            this.log.error(`ws normal error: ${error.type}`);
          }
          this.errorHandlers.forEach((cb) => cb.call(this, ERRORS[error.code] || "UNKNOWN"));
        }
        this.close();
      };
      socket.onmessage = (message) => {
        if (this.socket !== socket) {
          return;
        }
        this.lastPong = Date.now();
        if (!message?.data || typeof message.data !== "string") {
          console.error(`Received invalid message: ${JSON.stringify(message)}`);
          return;
        }
        let data;
        try {
          data = JSON.parse(message.data);
        } catch {
          console.error(`Received invalid message: ${JSON.stringify(message.data)}`);
          return;
        }
        if (!Array.isArray(data)) {
          console.error(`Received invalid message: ${JSON.stringify(message.data)}`);
          return;
        }
        const type = data[0];
        const id = data[1];
        const name = data[2];
        const args = data[3];
        if (this.authTimeout) {
          clearTimeout(this.authTimeout);
          this.authTimeout = null;
        }
        if (type === MESSAGE_TYPES.CALLBACK) {
          this.findAnswer(id, args);
        } else if (type === MESSAGE_TYPES.MESSAGE) {
          if (name === "___ready___") {
            this.connected = true;
            if (this.wasConnected) {
              this.reconnectHandlers.forEach((cb) => cb.call(this, true));
            } else {
              this.connectHandlers.forEach((cb) => cb.call(this, true));
              this.wasConnected = true;
            }
            if (this.connectingTimer) {
              clearTimeout(this.connectingTimer);
              this.connectingTimer = null;
            }
            if (this.pending.length) {
              this.pending.forEach(({ name: name2, args: args2 }) => this.emit(name2, ...args2));
              this.pending = [];
            }
          } else if (args) {
            this.handlers[name]?.forEach((cb) => cb.apply(this, args));
          } else {
            this.handlers[name]?.forEach((cb) => cb.call(this));
          }
        } else if (type === MESSAGE_TYPES.PING) {
          if (this.socket) {
            try {
              this.socket.send(JSON.stringify([MESSAGE_TYPES.PONG]));
            } catch {
              this.log.warn("Cannot send pong: connection closing");
            }
          } else {
            this.log.warn("Cannot do pong: connection closed");
          }
        } else if (type === MESSAGE_TYPES.PONG) {
          if (Array.isArray(args) && args.length) {
            this.stillRunning(args);
          }
        } else {
          this.log.warn(`Received unknown message type: ${type}`);
        }
      };
    }
    return this;
  }
  _garbageCollect() {
    const now = Date.now();
    let empty = 0;
    for (let i = 0; i < this.callbacks.length; i++) {
      const callback = this.callbacks[i];
      if (callback) {
        if (callback.ts && callback.ts < now) {
          const cb = callback.cb;
          setTimeout(cb, 0, "timeout");
          this.callbacks[i] = null;
          empty++;
        }
      } else {
        empty++;
      }
    }
    if (empty > this.callbacks.length / 2) {
      const newCallback = [];
      for (let i = 0; i < this.callbacks.length; i++) {
        this.callbacks[i] && newCallback.push(this.callbacks[i]);
      }
      this.callbacks = newCallback;
    }
  }
  stillRunning(ids) {
    const now = Date.now();
    const wait = Math.max(this.options?.callbackTimeout ?? 3e4, this.options?.pongTimeout ?? 6e4);
    const limit = this.options?.runningCallbackTimeout ?? 6e5;
    for (const callback of this.callbacks) {
      if (callback && ids.includes(callback.id)) {
        callback.ts = Math.max(callback.ts, Math.min(now + wait, callback.sent + limit));
      }
    }
  }
  withCallback(name, id, args, cb) {
    if (name === "authenticate") {
      if (this.authTimeout) {
        clearTimeout(this.authTimeout);
      }
      this.authTimeout = setTimeout(() => {
        this.authTimeout = null;
        if (this.connected) {
          this.log.debug("Authenticate timeout");
          this.errorHandlers.forEach((cb2) => cb2.call(this, "Authenticate timeout"));
        }
        this.close();
      }, this.options?.authTimeout || 3e3);
    }
    const ttl = DEBUG ? 3e5 : this.options?.callbackTimeout ?? 3e4;
    const now = Date.now();
    this.callbacks.push({ id, cb, ts: now + ttl, sent: now });
    this.socket?.send(JSON.stringify([MESSAGE_TYPES.CALLBACK, id, name, args]));
  }
  findAnswer(id, args) {
    for (let i = 0; i < this.callbacks.length; i++) {
      const callback = this.callbacks[i];
      if (callback?.id === id) {
        const cb = callback.cb;
        cb.call(null, ...Array.isArray(args) ? args : []);
        this.callbacks[i] = null;
      }
    }
  }
  on(name, cb) {
    if (cb) {
      if (name === "connect") {
        this.connectHandlers.push(cb);
      } else if (name === "disconnect") {
        this.disconnectHandlers.push(cb);
      } else if (name === "reconnect") {
        this.reconnectHandlers.push(cb);
      } else if (name === "error") {
        this.errorHandlers.push(cb);
      } else {
        this.handlers[name] = this.handlers[name] || [];
        this.handlers[name].push(cb);
      }
    }
  }
  off(name, cb) {
    if (name === "connect") {
      const pos = this.connectHandlers.indexOf(cb);
      if (pos !== -1) {
        this.connectHandlers.splice(pos, 1);
      }
    } else if (name === "disconnect") {
      const pos = this.disconnectHandlers.indexOf(cb);
      if (pos !== -1) {
        this.disconnectHandlers.splice(pos, 1);
      }
    } else if (name === "reconnect") {
      const pos = this.reconnectHandlers.indexOf(cb);
      if (pos !== -1) {
        this.reconnectHandlers.splice(pos, 1);
      }
    } else if (name === "error") {
      const pos = this.errorHandlers.indexOf(cb);
      if (pos !== -1) {
        this.errorHandlers.splice(pos, 1);
      }
    } else if (this.handlers[name]) {
      const pos = this.handlers[name].indexOf(cb);
      if (pos !== -1) {
        this.handlers[name].splice(pos, 1);
        if (!this.handlers[name].length) {
          delete this.handlers[name];
        }
      }
    }
  }
  close(noReconnect = false) {
    if (this.closing && noReconnect) {
      return this;
    }
    if (noReconnect) {
      this.closing = true;
    }
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.authTimeout) {
      clearTimeout(this.authTimeout);
      this.authTimeout = null;
    }
    if (this.connectingTimer) {
      clearTimeout(this.connectingTimer);
      this.connectingTimer = null;
    }
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
      }
      this.socket = null;
    }
    if (this.connected) {
      this.disconnectHandlers.forEach((cb) => cb.call(this));
      this.connected = false;
    }
    this.callbacks.forEach((callback) => callback && setTimeout(callback.cb, 0, "disconnected"));
    this.callbacks = [];
    if (!noReconnect && !this.closing) {
      this._reconnect();
    }
    return this;
  }
  destroy() {
    this.close(true);
  }
  _reconnect() {
    if (!this.connectTimer) {
      this.log.debug(`Start reconnect ${this.connectionCount}`);
      this.connectTimer = setTimeout(() => {
        if (!this.options) {
          throw new Error("No options provided!");
        }
        this.connectTimer = null;
        if (this.connectionCount < (this.options?.connectMaxAttempt || 5)) {
          this.connectionCount++;
        }
        this.connect(this.url, this.options);
      }, this.connectionCount * (this.options?.connectInterval || 1e3));
    } else {
      this.log.debug(`Reconnect is already running ${this.connectionCount}`);
    }
  }
};
__name(_SocketClient, "SocketClient");
let SocketClient = _SocketClient;
function connect(url, options) {
  const socketClient = new SocketClient();
  socketClient.connect(url, options);
  return socketClient;
}
__name(connect, "connect");
globalThis.io = {
  connect
};
//# sourceMappingURL=socket.io.js.map
