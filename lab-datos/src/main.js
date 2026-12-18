import { fileURLToPath } from "node:url";
import { startRedis, createCache } from "./engines/cache.js";
import { createRelational } from "./engines/relational.js";
import { createDocumentStore } from "./engines/documents.js";
import { createWarehouse } from "./engines/warehouse.js";
import { createServer } from "./server.js";

/** Arranca los cuatro motores y el servidor. `cerrar()` los detiene a todos, Redis incluido. */
export async function iniciar({ port = 4310, redisPort = 6390, historial = 200 } = {}) {
  const redis = await startRedis({ port: redisPort });
  let warehouse;
  try {
    const rel = await createRelational();
    if (historial > 0) await rel.sembrarHistorial(historial);
    const docs = await createDocumentStore(rel.db);
    await docs.sembrarCatalogo();
    warehouse = await createWarehouse();
    const cache = createCache(redis.client);
    const motores = { rel, cache, docs, warehouse };
    const servidor = await createServer(motores, { port });

    let cerrado = false;
    return {
      url: servidor.url,
      motores,
      async cerrar() {
        if (cerrado) return;
        cerrado = true;
        await servidor.close();
        warehouse.cerrar();
        await redis.stop();
      },
    };
  } catch (e) {
    warehouse?.cerrar();
    await redis.stop();
    throw e;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const app = await iniciar();
    console.log(`TiendaRelámpago — laboratorio de datos: ${app.url}`);
    const salir = async () => {
      await app.cerrar();
      process.exit(0);
    };
    process.on("SIGINT", salir);
    process.on("SIGTERM", salir);
  } catch (e) {
    console.error(`No se pudo iniciar el laboratorio: ${e.message}`);
    process.exit(1);
  }
}
