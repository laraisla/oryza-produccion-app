import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bus } from "./log.js";
import { ventaFlash, PRODUCTO_ESTRELLA } from "./simulador.js";

const PUBLIC = resolve(fileURLToPath(new URL("../public", import.meta.url)));
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

const json = (res, status, cuerpo) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(cuerpo));
};

async function leerCuerpo(req) {
  let s = "";
  for await (const chunk of req) s += chunk;
  if (!s) return {};
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

/** Crea el servidor HTTP del panel. Los motores los provee y cierra quien llama (ver main.js). */
export async function createServer({ rel, cache, docs, warehouse }, { port = 0 } = {}) {
  let corriendo = false;

  async function manejar(req, res) {
    const url = new URL(req.url, "http://localhost");
    const ruta = `${req.method} ${url.pathname}`;

    switch (true) {
      case ruta === "GET /api/estado":
        return json(res, 200, {
          stockPostgres: await rel.stock(PRODUCTO_ESTRELLA),
          stockRedis: await cache.stock(PRODUCTO_ESTRELLA),
          pedidos: await rel.contar("pedidos"),
          pagos: await rel.contar("pagos"),
        });

      case ruta === "GET /api/eventos": {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        });
        res.write(": conectado\n\n");
        const enviar = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
        bus.on("query", enviar);
        req.on("close", () => bus.off("query", enviar));
        return;
      }

      case ruta === "POST /api/venta-flash": {
        if (corriendo) return json(res, 409, { error: "La venta flash ya está en curso" });
        corriendo = true;
        try {
          return json(res, 200, await ventaFlash({ rel, cache }));
        } finally {
          corriendo = false;
        }
      }

      case ruta === "POST /api/pago-fallido": {
        // Producto con stock de sobra, para que el rollback se vea aunque la venta flash haya agotado la estrella.
        const productoId = "zap-trail";
        const antes = await rel.stock(productoId);
        const r = await rel.comprar({ usuario: "u01", productoId, cantidad: 1, fallarPago: true });
        return json(res, 200, { productoId, antes, despues: await rel.stock(productoId), motivo: r.motivo });
      }

      case ruta === "POST /api/carrito": {
        const b = await leerCuerpo(req);
        const usuario = typeof b.usuario === "string" && b.usuario ? b.usuario : "demo";
        const ttl = Number.isInteger(b.ttl) && b.ttl > 0 && b.ttl <= 3600 ? b.ttl : 5;
        await cache.guardarCarrito(usuario, [{ id: PRODUCTO_ESTRELLA, cantidad: 1 }], ttl);
        return json(res, 200, { usuario, ttl });
      }

      case req.method === "GET" && url.pathname.startsWith("/api/carrito/"): {
        const usuario = decodeURIComponent(url.pathname.slice("/api/carrito/".length));
        return json(res, 200, { items: await cache.obtenerCarrito(usuario), ttl: await cache.ttlCarrito(usuario) });
      }

      case ruta === "GET /api/top-vistos":
        return json(res, 200, await cache.topVistos(5));

      case ruta === "GET /api/catalogo": {
        let filtro = {};
        const crudo = url.searchParams.get("filtro");
        if (crudo) {
          try {
            filtro = JSON.parse(crudo);
          } catch {
            return json(res, 400, { error: "filtro: JSON inválido" });
          }
          if (filtro === null || typeof filtro !== "object" || Array.isArray(filtro)) {
            return json(res, 400, { error: "filtro: debe ser un objeto JSON" });
          }
        }
        return json(res, 200, await docs.buscar(filtro));
      }

      case ruta === "POST /api/etl":
        return json(res, 200, await warehouse.etl(rel));

      case ruta === "GET /api/warehouse/categoria":
        return json(res, 200, await warehouse.ventasPorCategoria());
      case ruta === "GET /api/warehouse/hora":
        return json(res, 200, await warehouse.ventasPorHora());
      case ruta === "GET /api/warehouse/rotacion":
        return json(res, 200, await warehouse.rotacion());

      case req.method === "GET": {
        const archivo = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
        const completo = normalize(join(PUBLIC, archivo));
        if (!completo.startsWith(PUBLIC)) return json(res, 404, { error: "no encontrado" });
        try {
          const datos = await readFile(completo);
          res.writeHead(200, { "content-type": TIPOS[extname(completo)] ?? "application/octet-stream" });
          return res.end(datos);
        } catch {
          return json(res, 404, { error: "no encontrado" });
        }
      }

      default:
        return json(res, 404, { error: "no encontrado" });
    }
  }

  const server = http.createServer((req, res) => {
    manejar(req, res).catch((e) => {
      if (!res.headersSent) json(res, 500, { error: String(e.message ?? e) });
      else res.end();
    });
  });
  await new Promise((ok, mal) => {
    server.once("error", mal);
    server.listen(port, ok);
  });

  return {
    url: `http://localhost:${server.address().port}`,
    close: () =>
      new Promise((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
}
