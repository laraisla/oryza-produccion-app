import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { iniciar } from "../src/main.js";

const REDIS_PORT = 6392;
let app;
const api = (ruta, opts) => fetch(app.url + ruta, opts);
const post = (ruta, body) =>
  api(ruta, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

before(async () => {
  app = await iniciar({ port: 0, redisPort: REDIS_PORT, historial: 50 });
});
after(async () => {
  if (app) await app.cerrar();
});

const conecta = (puerto) =>
  new Promise((resolve, reject) => {
    const s = net.connect(puerto, "127.0.0.1", () => resolve(s.destroy()));
    s.on("error", reject);
  });

test("venta flash: 50 compradores, vendidos 10, stock 0 en Postgres y Redis", async () => {
  const r = await post("/api/venta-flash");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { vendidos: 10, rechazados: 40, stockPostgres: 0, stockRedis: 0 });
  const estado = await (await api("/api/estado")).json();
  assert.equal(estado.stockPostgres, 0);
  assert.equal(estado.stockRedis, 0);
});

test("dos venta-flash simultáneas: la segunda responde 409", async () => {
  const rs = await Promise.all([post("/api/venta-flash"), post("/api/venta-flash")]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
});

test("pago-fallido devuelve antes === despues y motivo 'pago_fallido'", async () => {
  const j = await (await post("/api/pago-fallido")).json();
  assert.equal(j.motivo, "pago_fallido");
  assert.equal(j.antes, j.despues);
  assert.ok(j.antes > 0);
});

test("catalogo con filtro JSON inválido responde 400", async () => {
  assert.equal((await api("/api/catalogo?filtro=" + encodeURIComponent("{no es json"))).status, 400);
  assert.equal((await api("/api/catalogo?filtro=" + encodeURIComponent("[1,2]"))).status, 400);
});

test("catalogo con filtro válido responde 200 con documentos", async () => {
  const f = encodeURIComponent(JSON.stringify({ atributos: { suela: "goma" } }));
  const r = await api("/api/catalogo?filtro=" + f);
  assert.equal(r.status, 200);
  assert.ok((await r.json()).length >= 1);
});

test("etl dos veces seguidas devuelve las mismas filas", async () => {
  const a = await (await post("/api/etl")).json();
  const b = await (await post("/api/etl")).json();
  assert.ok(a.filas >= 50);
  assert.deepEqual(a, b);
  const cat = await (await api("/api/warehouse/categoria")).json();
  assert.ok(Array.isArray(cat) && cat.length > 0);
});

test("carrito demo expira solo", async () => {
  const c = await (await post("/api/carrito", { usuario: "ana", ttl: 1 })).json();
  assert.equal(c.usuario, "ana");
  assert.ok((await (await api("/api/carrito/ana")).json()).items.length > 0);
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal((await (await api("/api/carrito/ana")).json()).items, null);
});

test("/api/eventos entrega eventos de consulta tras una acción", async () => {
  const ac = new AbortController();
  const res = await api("/api/eventos", { signal: ac.signal });
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  const reader = res.body.getReader();
  await post("/api/pago-fallido");
  let texto = "";
  const dec = new TextDecoder();
  while (!/"motor":"postgres"/.test(texto)) {
    const { value, done } = await reader.read();
    if (done) break;
    texto += dec.decode(value);
  }
  ac.abort();
  assert.match(texto, /data: \{.*"motor":"postgres"/);
});

test("cerrar() detiene el servidor y Redis (sin procesos huérfanos)", async () => {
  const puerto = new URL(app.url).port;
  await app.cerrar();
  app = null;
  await assert.rejects(conecta(Number(puerto)), /ECONNREFUSED/);
  await assert.rejects(conecta(REDIS_PORT), /ECONNREFUSED/);
});
