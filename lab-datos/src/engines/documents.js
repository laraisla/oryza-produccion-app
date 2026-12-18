import { logQuery } from "../log.js";
import { PRODUCTOS } from "../seed.js";

/**
 * Almacén de documentos «estilo Mongo» sobre PostgreSQL JSONB (misma instancia PGlite).
 * Todo valor del usuario viaja como parámetro; nunca se interpola en el SQL.
 */
export async function createDocumentStore(db) {
  const q = async (text, params = []) => {
    const t0 = performance.now();
    try {
      return await db.query(text, params);
    } finally {
      logQuery("documentos", text, performance.now() - t0);
    }
  };

  await db.exec(`
    CREATE TABLE catalogo (id text PRIMARY KEY, doc jsonb NOT NULL);
    CREATE INDEX catalogo_doc_gin ON catalogo USING gin (doc);`);

  return {
    async sembrarCatalogo() {
      for (const p of PRODUCTOS) {
        const doc = {
          id: p.id,
          nombre: p.nombre,
          categoria: p.categoria,
          precioCents: p.precioCents,
          atributos: p.atributos,
          resenas: [],
        };
        await q(
          "INSERT INTO catalogo (id, doc) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET doc = EXCLUDED.doc",
          [p.id, JSON.stringify(doc)],
        );
      }
    },

    async obtener(id) {
      const r = await q("SELECT doc FROM catalogo WHERE id = $1", [id]);
      return r.rows[0]?.doc ?? null;
    },

    async buscar(filtro) {
      const r = await q("SELECT doc FROM catalogo WHERE doc @> $1::jsonb ORDER BY id", [JSON.stringify(filtro)]);
      return r.rows.map((x) => x.doc);
    },

    async agregarResena(id, resena) {
      await q(
        "UPDATE catalogo SET doc = jsonb_set(doc, '{resenas}', COALESCE(doc->'resenas', '[]'::jsonb) || $2::jsonb) WHERE id = $1",
        [id, JSON.stringify(resena)],
      );
    },
  };
}
