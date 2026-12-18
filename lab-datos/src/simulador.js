import { PRODUCTOS } from "./seed.js";

export const PRODUCTO_ESTRELLA = "zap-relampago";

/**
 * Venta flash: N compradores concurrentes por `stock` unidades.
 * Redis actúa de portero rápido (límite de intentos + reserva atómica) y PostgreSQL
 * es la fuente de verdad que confirma la compra con una transacción.
 */
export async function ventaFlash({ rel, cache }, { compradores = 50, stock = 10 } = {}) {
  await cache.limpiar(); // reinicia límites de intentos y ranking de esta venta
  await rel.fijarStock(PRODUCTO_ESTRELLA, stock);
  await cache.cargarStock(PRODUCTO_ESTRELLA, stock);

  const usuarios = Array.from({ length: compradores }, (_, i) => `u${String(i + 1).padStart(2, "0")}`);
  const resultados = await Promise.all(
    usuarios.map(async (usuario, i) => {
      await cache.registrarVista(PRODUCTO_ESTRELLA);
      await cache.registrarVista(PRODUCTOS[i % PRODUCTOS.length].id); // curiosea otro producto
      if (!(await cache.permitirIntento(usuario))) return false;
      if (!(await cache.reservarUnidad(PRODUCTO_ESTRELLA))) return false;
      const r = await rel.comprar({ usuario, productoId: PRODUCTO_ESTRELLA, cantidad: 1 });
      if (!r.ok) {
        await cache.liberarUnidad(PRODUCTO_ESTRELLA);
        return false;
      }
      return true;
    }),
  );

  const vendidos = resultados.filter(Boolean).length;
  return {
    vendidos,
    rechazados: compradores - vendidos,
    stockPostgres: await rel.stock(PRODUCTO_ESTRELLA),
    stockRedis: await cache.stock(PRODUCTO_ESTRELLA),
  };
}
