import { test } from "node:test";
import assert from "node:assert/strict";
import { createRelational } from "../src/engines/relational.js";
import { createDocumentStore } from "../src/engines/documents.js";

async function nuevo() {
  const rel = await createRelational();
  const docs = await createDocumentStore(rel.db);
  await docs.sembrarCatalogo();
  return docs;
}

test("sembrarCatalogo guarda un documento por producto con atributos distintos", async () => {
  const docs = await nuevo();
  const zap = await docs.obtener("zap-relampago");
  const reloj = await docs.obtener("reloj-fit");
  assert.ok("suela" in zap.atributos);
  assert.ok("bateria" in reloj.atributos);
  assert.ok(!("suela" in reloj.atributos));
});

test("buscar por campo anidado", async () => {
  const docs = await nuevo();
  const goma = await docs.buscar({ atributos: { suela: "goma" } });
  assert.deepEqual(goma.map((d) => d.id), ["zap-relampago"]);
  const silicona = await docs.buscar({ atributos: { correa: "silicona" } });
  assert.deepEqual(silicona.map((d) => d.id), ["reloj-fit"]);
  const calzado = await docs.buscar({ categoria: "calzado" });
  assert.equal(calzado.length, 2);
});

test("agregarResena agrega al arreglo sin pisar las anteriores", async () => {
  const docs = await nuevo();
  await docs.agregarResena("zap-relampago", { usuario: "u01", estrellas: 5, texto: "Vuelan" });
  await docs.agregarResena("zap-relampago", { usuario: "u02", estrellas: 4, texto: "Cómodas" });
  const d = await docs.obtener("zap-relampago");
  assert.equal(d.resenas.length, 2);
  assert.equal(d.resenas[0].usuario, "u01");
});

test("filtro con comillas o SQL no rompe ni inyecta", async () => {
  const docs = await nuevo();
  const r = await docs.buscar({ "x'; DROP TABLE catalogo; --": 1 });
  assert.deepEqual(r, []);
  assert.ok(await docs.obtener("zap-relampago"));
});
