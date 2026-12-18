import { spawn } from "node:child_process";
import { Redis } from "ioredis";
import { logQuery } from "../log.js";

/**
 * Lanza un `redis-server` real como proceso hijo (sin persistencia) y devuelve un cliente.
 * Rechaza con un mensaje claro si el binario no existe o el puerto está ocupado.
 */
export async function startRedis({ port = 6390, bin = "redis-server" } = {}) {
  const child = spawn(bin, ["--port", String(port), "--save", "", "--appendonly", "no"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const matar = () => child.kill("SIGTERM");
  process.once("exit", matar);

  const salida = new Promise((resolve) => child.once("exit", resolve));
  let log = "";

  try {
    // «Listo» = el propio proceso hijo lo anuncia; así un puerto ocupado por OTRO redis no engaña.
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`redis-server no respondió a tiempo en el puerto ${port}`)),
        5000,
      );
      child.stdout.on("data", (d) => {
        log += d;
        if (/Ready to accept connections/.test(log)) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.stderr.on("data", (d) => (log += d));
      child.once("error", (e) => {
        clearTimeout(timer);
        reject(new Error(`No se pudo iniciar redis-server (${bin}) en el puerto ${port}: ${e.message}`));
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        const causa = /Address already in use|Failed listening/i.test(log) ? "el puerto está ocupado" : `salió con código ${code}`;
        reject(new Error(`No se pudo iniciar redis-server en el puerto ${port}: ${causa}`));
      });
    });
  } catch (e) {
    matar();
    process.off("exit", matar);
    throw e;
  }

  const client = new Redis({ port, host: "127.0.0.1", maxRetriesPerRequest: 2 });
  await client.ping();

  return {
    client,
    async stop() {
      process.off("exit", matar);
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
      matar();
      await salida;
    },
  };
}

const LUA_RESERVAR = `
local v = tonumber(redis.call('GET', KEYS[1]) or '0')
if v > 0 then redis.call('DECR', KEYS[1]); return 1 else return 0 end`;

/** Operaciones de la tienda sobre Redis. Cada comando se registra en el bus de consultas. */
export function createCache(client) {
  client.defineCommand("reservar", { numberOfKeys: 1, lua: LUA_RESERVAR });

  const cmd = async (nombre, ...args) => {
    const t0 = performance.now();
    try {
      return await client[nombre](...args);
    } finally {
      logQuery("redis", `${nombre.toUpperCase()} ${args.join(" ")}`, performance.now() - t0);
    }
  };

  return {
    async guardarCarrito(usuario, items, ttlSeg) {
      await cmd("set", `cart:${usuario}`, JSON.stringify(items), "EX", ttlSeg);
    },
    async obtenerCarrito(usuario) {
      const v = await cmd("get", `cart:${usuario}`);
      return v === null ? null : JSON.parse(v);
    },
    ttlCarrito: (usuario) => cmd("ttl", `cart:${usuario}`),
    async cargarStock(productoId, n) {
      await cmd("set", `stock:${productoId}`, n);
    },
    async reservarUnidad(productoId) {
      return (await cmd("reservar", `stock:${productoId}`)) === 1;
    },
    async liberarUnidad(productoId) {
      await cmd("incr", `stock:${productoId}`);
    },
    async stock(productoId) {
      return Number(await cmd("get", `stock:${productoId}`)) || 0;
    },
    async registrarVista(productoId) {
      await cmd("zincrby", "vistas", 1, productoId);
    },
    async topVistos(n) {
      const r = await cmd("zrevrange", "vistas", 0, n - 1, "WITHSCORES");
      const out = [];
      for (let i = 0; i < r.length; i += 2) out.push({ productoId: r[i], vistas: Number(r[i + 1]) });
      return out;
    },
    async permitirIntento(usuario, max = 3, ventanaSeg = 10) {
      const clave = `rate:${usuario}`;
      const n = await cmd("incr", clave);
      if (n === 1) await cmd("expire", clave, ventanaSeg);
      return n <= max;
    },
    async limpiar() {
      await cmd("flushall");
    },
  };
}
