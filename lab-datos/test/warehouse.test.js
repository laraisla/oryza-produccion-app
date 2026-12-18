import { test } from "node:test";
import assert from "node:assert/strict";
import { createRelational } from "../src/engines/relational.js";
import { createWarehouse } from "../src/engines/warehouse.js";

const unidades = (filas) => filas.reduce((s, f) => s + f.unidades, 0);

async function conHistorial() {
  const rel = await createRelational();
  await rel.sembrarHistorial(200);
  const w = await createWarehouse();
  return { rel, w };
}

test("etl copia los pedidos pagados", async () => {
  const { rel, w } = await conHistorial();
  assert.deepEqual(await w.etl(rel), { filas: 200 });
  w.cerrar();
});

test("etl dos veces no duplica", async () => {
  const { rel, w } = await conHistorial();
  await w.etl(rel);
  const antes = unidades(await w.ventasPorCategoria());
  assert.deepEqual(await w.etl(rel), { filas: 200 });
  assert.equal(unidades(await w.ventasPorCategoria()), antes);
  w.cerrar();
});

test("los totales del warehouse coinciden con Postgres", async () => {
  const { rel, w } = await conHistorial();
  await w.etl(rel);
  const ingresosWh = (await w.ventasPorCategoria()).reduce((s, f) => s + f.ingresos_cents, 0);
  const ingresosPg = (await rel.pedidosPagados()).reduce((s, p) => s + p.total_cents, 0);
  assert.equal(ingresosWh, ingresosPg);
  w.cerrar();
});

test("ventasPorHora devuelve más de 12 buckets ordenados ascendente", async () => {
  const { rel, w } = await conHistorial();
  await w.etl(rel);
  const horas = await w.ventasPorHora();
  assert.ok(horas.length > 12, `solo ${horas.length} buckets`);
  const ordenadas = [...horas].sort((a, b) => a.hora.localeCompare(b.hora));
  assert.deepEqual(horas, ordenadas);
  assert.match(horas[0].hora, /^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/);
  w.cerrar();
});

test("sin ventas el ETL da 0 y las consultas devuelven []", async () => {
  const rel = await createRelational();
  const w = await createWarehouse();
  assert.deepEqual(await w.etl(rel), { filas: 0 });
  assert.deepEqual(await w.ventasPorCategoria(), []);
  assert.deepEqual(await w.ventasPorHora(), []);
  assert.deepEqual(await w.rotacion(), []);
  w.cerrar();
});

test("una venta nueva aparece solo después de otro ETL", async () => {
  const { rel, w } = await conHistorial();
  await w.etl(rel);
  const antes = unidades(await w.ventasPorCategoria());
  await rel.comprar({ usuario: "u01", productoId: "zap-relampago", cantidad: 1 });
  assert.equal(unidades(await w.ventasPorCategoria()), antes);
  await w.etl(rel);
  assert.equal(unidades(await w.ventasPorCategoria()), antes + 1);
  w.cerrar();
});

test("dos ETL simultáneos no duplican filas", async () => {
  const { rel, w } = await conHistorial();
  await Promise.all([w.etl(rel), w.etl(rel)]);
  assert.equal(unidades(await w.ventasPorCategoria()), (await rel.pedidosPagados()).reduce((s, p) => s + p.cantidad, 0));
  w.cerrar();
});
