import { test } from "node:test";
import assert from "node:assert/strict";
import { createRelational } from "../src/engines/relational.js";

const compra = (i, extra = {}) => ({
  usuario: `u${String(i).padStart(2, "0")}`,
  productoId: "zap-relampago",
  cantidad: 1,
  ...extra,
});

test("compra normal descuenta stock y crea pedido y pago", async () => {
  const rel = await createRelational();
  const r = await rel.comprar(compra(1));
  assert.equal(r.ok, true);
  assert.equal(await rel.stock("zap-relampago"), 9);
  assert.equal(await rel.contar("pedidos"), 1);
  assert.equal(await rel.contar("pagos"), 1);
});

test("50 compradores concurrentes por 10 pares venden exactamente 10", async () => {
  const rel = await createRelational();
  const resultados = await Promise.all(
    Array.from({ length: 50 }, (_, i) => rel.comprar(compra(i + 1))),
  );
  assert.equal(resultados.filter((r) => r.ok).length, 10);
  const fallidos = resultados.filter((r) => !r.ok);
  assert.equal(fallidos.length, 40);
  assert.ok(fallidos.every((r) => r.motivo === "sin_stock"));
  assert.equal(await rel.stock("zap-relampago"), 0);
  assert.equal(await rel.contar("pedidos"), 10);
});

test("un pago fallido deshace todo (rollback)", async () => {
  const rel = await createRelational();
  const r = await rel.comprar(compra(1, { fallarPago: true }));
  assert.deepEqual(r, { ok: false, motivo: "pago_fallido" });
  assert.equal(await rel.stock("zap-relampago"), 10);
  assert.equal(await rel.contar("pedidos"), 0);
  assert.equal(await rel.contar("pagos"), 0);
});

test("el stock nunca es negativo", async () => {
  const rel = await createRelational();
  await assert.rejects(
    rel.db.query("UPDATE productos SET stock = -1 WHERE id = 'zap-relampago'"),
  );
});

test("sembrarHistorial(200) es determinista y se reparte en más de 12 horas", async () => {
  const a = await createRelational();
  const b = await createRelational();
  await a.sembrarHistorial(200);
  await b.sembrarHistorial(200);
  const pa = await a.pedidosPagados();
  const pb = await b.pedidosPagados();
  assert.equal(pa.length, 200);
  const suma = (xs) => xs.reduce((s, p) => s + p.total_cents, 0);
  assert.equal(suma(pa), suma(pb));
  const horas = new Set(pa.map((p) => new Date(p.creado).toISOString().slice(0, 13)));
  assert.ok(horas.size > 12, `solo ${horas.size} horas distintas`);
});
