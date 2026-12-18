import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { startRedis, createCache } from "../src/engines/cache.js";

const PORT = 6391;
let redis;
let cache;

before(async () => {
  redis = await startRedis({ port: PORT });
  cache = createCache(redis.client);
});
after(async () => {
  await redis.stop();
});

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

test("startRedis rechaza con mensaje claro si el binario no existe", async () => {
  await assert.rejects(startRedis({ bin: "no-existe-redis", port: 6393 }), /redis-server/);
});

test("startRedis rechaza si el puerto está ocupado", async () => {
  await assert.rejects(startRedis({ port: PORT }), new RegExp(String(PORT)));
});

test("el carrito expira solo", async () => {
  await cache.guardarCarrito("ana", [{ id: "a" }], 1);
  assert.deepEqual(await cache.obtenerCarrito("ana"), [{ id: "a" }]);
  assert.ok((await cache.ttlCarrito("ana")) <= 1);
  await dormir(1200);
  assert.equal(await cache.obtenerCarrito("ana"), null);
});

test("reservarUnidad nunca baja de cero", async () => {
  await cache.cargarStock("p", 10);
  const rs = await Promise.all(Array.from({ length: 50 }, () => cache.reservarUnidad("p")));
  assert.equal(rs.filter(Boolean).length, 10);
  assert.equal(await cache.stock("p"), 0);
});

test("topVistos ordena por vistas", async () => {
  await cache.limpiar();
  for (const id of ["a", "a", "a", "b"]) await cache.registrarVista(id);
  assert.deepEqual(await cache.topVistos(5), [
    { productoId: "a", vistas: 3 },
    { productoId: "b", vistas: 1 },
  ]);
});

test("permitirIntento limita a 3 por ventana", async () => {
  await cache.limpiar();
  const rs = [];
  for (let i = 0; i < 4; i++) rs.push(await cache.permitirIntento("luis"));
  assert.deepEqual(rs, [true, true, true, false]);
});

test("stop() no deja el proceso vivo", async () => {
  const otro = await startRedis({ port: 6394 });
  await otro.stop();
  await assert.rejects(
    new Promise((resolve, reject) => {
      const s = net.connect(6394, "127.0.0.1", () => resolve(s.destroy()));
      s.on("error", reject);
    }),
    /ECONNREFUSED/,
  );
});
