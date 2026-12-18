import { DuckDBInstance } from "@duckdb/node-api";
import { logQuery } from "../log.js";

/** Data warehouse local: DuckDB (columnar, analítico) hace de Redshift/Exadata a escala local. */
export async function createWarehouse() {
  const instance = await DuckDBInstance.create();
  const conn = await instance.connect();

  const run = async (sql, params, { silencioso = false } = {}) => {
    const t0 = performance.now();
    try {
      if (params) {
        const prep = await conn.prepare(sql);
        prep.bind(params);
        return await prep.run();
      }
      return await conn.run(sql);
    } finally {
      if (!silencioso) logQuery("warehouse", sql, performance.now() - t0);
    }
  };

  // BIGINT/HUGEINT salen como texto en JSON: las sumas se castean a DOUBLE en SQL.
  const consultar = async (sql) => {
    const t0 = performance.now();
    try {
      return (await conn.runAndReadAll(sql)).getRowObjectsJson();
    } finally {
      logQuery("warehouse", sql, performance.now() - t0);
    }
  };

  await run(`CREATE TABLE fact_ventas (
    pedido_id INTEGER, producto_id VARCHAR, categoria VARCHAR, usuario VARCHAR,
    cantidad INTEGER, total_cents INTEGER, creado TIMESTAMP)`);

  // Los ETL se encolan: dos recargas simultáneas intercalarían DELETE e INSERT y duplicarían filas.
  let cola = Promise.resolve();
  const enCola = (tarea) => {
    const turno = cola.then(tarea);
    cola = turno.catch(() => {});
    return turno;
  };

  const utc = (d) => new Date(d).toISOString().slice(0, 19).replace("T", " ");

  const cargar = async (rel) => {
    const filas = await rel.pedidosPagados();
    const t0 = performance.now();
    await run("DELETE FROM fact_ventas");
    for (const f of filas) {
      await run(
        "INSERT INTO fact_ventas VALUES (?, ?, ?, ?, ?, ?, CAST(? AS TIMESTAMP))",
        [f.pedido_id, f.producto_id, f.categoria, f.usuario, f.cantidad, f.total_cents, utc(f.creado)],
        { silencioso: true },
      );
    }
    // Una sola línea en el panel por carga, no una por fila.
    logQuery("warehouse", `INSERT INTO fact_ventas … (${filas.length} filas desde Postgres)`, performance.now() - t0);
    return { filas: filas.length };
  };

  return {
    /** Recarga completa desde Postgres: idempotente. */
    etl: (rel) => enCola(() => cargar(rel)),

    async ventasPorCategoria() {
      const r = await consultar(`
        SELECT categoria, CAST(sum(cantidad) AS DOUBLE) AS unidades, CAST(sum(total_cents) AS DOUBLE) AS ingresos_cents
          FROM fact_ventas GROUP BY categoria ORDER BY ingresos_cents DESC`);
      return r.map((x) => ({ categoria: x.categoria, unidades: Number(x.unidades), ingresos_cents: Number(x.ingresos_cents) }));
    },

    async ventasPorHora() {
      const r = await consultar(`
        SELECT strftime(date_trunc('hour', creado), '%Y-%m-%dT%H:00:00Z') AS hora,
               CAST(count(*) AS DOUBLE) AS pedidos, CAST(sum(total_cents) AS DOUBLE) AS ingresos_cents
          FROM fact_ventas GROUP BY 1 ORDER BY 1`);
      return r.map((x) => ({ hora: x.hora, pedidos: Number(x.pedidos), ingresos_cents: Number(x.ingresos_cents) }));
    },

    async rotacion(n = 5) {
      const r = await consultar(`
        SELECT producto_id, CAST(sum(cantidad) AS DOUBLE) AS unidades
          FROM fact_ventas GROUP BY producto_id ORDER BY unidades DESC, producto_id LIMIT ${Number(n) | 0}`);
      return r.map((x) => ({ producto_id: x.producto_id, unidades: Number(x.unidades) }));
    },

    cerrar() {
      conn.closeSync();
      instance.closeSync();
    },
  };
}
