import { PGlite } from "@electric-sql/pglite";
import { logQuery } from "../log.js";
import { PRODUCTOS, USUARIOS } from "../seed.js";

const ESQUEMA = `
CREATE TABLE productos (
  id text PRIMARY KEY,
  nombre text NOT NULL,
  categoria text NOT NULL,
  precio_cents integer NOT NULL,
  stock integer NOT NULL CHECK (stock >= 0)
);
CREATE TABLE pedidos (
  id serial PRIMARY KEY,
  producto_id text NOT NULL REFERENCES productos(id),
  usuario text NOT NULL,
  cantidad integer NOT NULL,
  total_cents integer NOT NULL,
  estado text NOT NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pagos (
  id serial PRIMARY KEY,
  pedido_id integer NOT NULL REFERENCES pedidos(id),
  monto_cents integer NOT NULL,
  estado text NOT NULL
);`;

class PagoFallido extends Error {}

/** PRNG determinista (mulberry32) para el historial de ejemplo. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function createRelational() {
  const db = new PGlite();

  /** Ejecuta una consulta (en `runner`, p. ej. una transacción) y la registra en el bus. */
  const q = async (runner, text, params = []) => {
    const t0 = performance.now();
    try {
      return await runner.query(text, params);
    } finally {
      logQuery("postgres", text, performance.now() - t0);
    }
  };

  await db.exec(ESQUEMA);
  for (const p of PRODUCTOS) {
    await q(db, "INSERT INTO productos (id, nombre, categoria, precio_cents, stock) VALUES ($1,$2,$3,$4,$5)", [
      p.id,
      p.nombre,
      p.categoria,
      p.precioCents,
      p.stock,
    ]);
  }

  return {
    db,

    async comprar({ usuario, productoId, cantidad, fallarPago = false }) {
      try {
        return await db.transaction(async (tx) => {
          const upd = await q(
            tx,
            "UPDATE productos SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING precio_cents",
            [cantidad, productoId],
          );
          if (upd.rows.length === 0) return { ok: false, motivo: "sin_stock" };
          const total = upd.rows[0].precio_cents * cantidad;
          const ped = await q(
            tx,
            "INSERT INTO pedidos (producto_id, usuario, cantidad, total_cents, estado) VALUES ($1,$2,$3,$4,'pagado') RETURNING id",
            [productoId, usuario, cantidad, total],
          );
          const pedidoId = ped.rows[0].id;
          if (fallarPago) throw new PagoFallido("el medio de pago rechazó el cobro");
          await q(tx, "INSERT INTO pagos (pedido_id, monto_cents, estado) VALUES ($1,$2,'aprobado')", [
            pedidoId,
            total,
          ]);
          return { ok: true, pedidoId };
        });
      } catch (e) {
        if (e instanceof PagoFallido) return { ok: false, motivo: "pago_fallido" };
        throw e;
      }
    },

    async stock(productoId) {
      const r = await q(db, "SELECT stock FROM productos WHERE id = $1", [productoId]);
      return r.rows[0]?.stock ?? 0;
    },

    async fijarStock(productoId, n) {
      await q(db, "UPDATE productos SET stock = $1 WHERE id = $2", [n, productoId]);
    },

    async contar(tabla) {
      if (tabla !== "pedidos" && tabla !== "pagos") throw new Error(`tabla no permitida: ${tabla}`);
      const r = await q(db, `SELECT count(*)::int AS n FROM ${tabla}`);
      return r.rows[0].n;
    },

    async sembrarHistorial(n = 200) {
      const rnd = mulberry32(2026);
      const ahora = Date.now();
      const historicos = PRODUCTOS.filter((p) => p.id !== "zap-relampago");
      for (let i = 0; i < n; i++) {
        const p = historicos[Math.floor(rnd() * historicos.length)];
        const cantidad = 1 + Math.floor(rnd() * 3);
        const usuario = USUARIOS[Math.floor(rnd() * USUARIOS.length)];
        const creado = new Date(ahora - Math.floor(rnd() * 24 * 3600 * 1000));
        await q(
          db,
          "INSERT INTO pedidos (producto_id, usuario, cantidad, total_cents, estado, creado) VALUES ($1,$2,$3,$4,'pagado',$5)",
          [p.id, usuario, cantidad, p.precioCents * cantidad, creado.toISOString()],
        );
      }
    },

    async pedidosPagados() {
      const r = await q(
        db,
        `SELECT o.id AS pedido_id, o.producto_id, p.categoria, o.usuario, o.cantidad, o.total_cents, o.creado
           FROM pedidos o JOIN productos p ON p.id = o.producto_id
          WHERE o.estado = 'pagado' ORDER BY o.id`,
      );
      return r.rows;
    },
  };
}
