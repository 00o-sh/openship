/**
 * WebSocket helpers - a thin wrapper around @hono/node-server's own
 * WebSocket support.
 *
 *   1. Route modules: `upgradeWebSocket(...)` at module load.
 *   2. `server.ts`: pass `webSocketServer` to `serve()`, which completes
 *      the handshake for every route that asked for an upgrade.
 */
import {
  currentErrorContext,
  withErrorContext,
} from "@repo/core/diagnostics/node";
import { reportError } from "@repo/core/diagnostics";
import { upgradeWebSocket as nodeUpgrade } from "@hono/node-server";
import type { Context } from "hono";
import { trackBackgroundWork } from "@repo/platform/engine/lib/background-work";
import type { UpgradeWebSocket, WSContext, WSEvents } from "hono/ws";
import { WebSocketServer, type WebSocket } from "ws";

export const webSocketServer = new WebSocketServer({ noServer: true });

// The adapter types only the socket methods it uses; `webSocketServer` always
// hands it a real `ws` socket.
const upgrade = nodeUpgrade as unknown as UpgradeWebSocket<
  WebSocket,
  { onError: (error: unknown) => void }
>;

let accepting = true;
const connections = new Set<WSContext>();

export function resumeControllerSockets(): void {
  accepting = true;
}
export function closeControllerSockets(): void {
  accepting = false;
  for (const ws of connections)
    ws.close(1012, "Instance is moving; reconnect after the handoff");
  connections.clear();
}

export function upgradeWebSocket(
  factory: (c: Context) => WSEvents<WebSocket> | Promise<WSEvents<WebSocket>>,
  options?: { onError: (error: unknown) => void },
) {
  return upgrade(async (c) => {
    const hooks = await factory(c);
    const context = currentErrorContext();
    const invoke = (name: string, work: () => unknown) => {
      // Keep synchronous hook ordering; both throws and async rejections are
      // observed without letting an EventEmitter callback crash the server.
      withErrorContext(
        { ...context, component: "websocket", operation: name },
        () => {
          try {
            void trackBackgroundWork(Promise.resolve(work())).catch(() => {
              // diagnostics-ignore: trackBackgroundWork already records rejection.
            });
          } catch (error) {
            reportError(error, { kind: "operation", handled: true });
          }
        },
      );
    };
    return {
      ...hooks,
      onOpen: (event, ws) => {
        if (!accepting) {
          ws.close(1012, "Instance is moving");
          return;
        }
        connections.add(ws);
        invoke("websocket.open", () => hooks.onOpen?.(event, ws));
      },
      onMessage: (event, ws) => {
        if (accepting)
          invoke("websocket.message", () => hooks.onMessage?.(event, ws));
      },
      onClose: (event, ws) => {
        connections.delete(ws);
        invoke("websocket.close", () => hooks.onClose?.(event, ws));
      },
      onError: (event, ws) => {
        reportError(event, {
          ...context,
          kind: "operation",
          component: "websocket",
          handled: true,
        });
        invoke("websocket.error", () => hooks.onError?.(event, ws));
      },
    };
  }, options);
}
