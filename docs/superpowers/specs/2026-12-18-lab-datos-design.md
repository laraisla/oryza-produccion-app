# Laboratorio de datos «TiendaRelámpago» — diseño

## Intención
Mostrar funcionando, con un escenario concreto y en desarrollo, las tres familias de
herramientas de datos: base relacional (RDBMS), NoSQL y data warehouse. Para demostrar o
defender que cada una resuelve un problema distinto sobre los mismos datos.

## Escenario
Tienda online en plena venta flash de zapatillas.

| Herramienta | Rol | Qué se demuestra |
|---|---|---|
| PostgreSQL (PGlite) | Pedidos, pagos, stock transaccional | 50 compradores concurrentes por 10 pares: se venden exactamente 10, stock nunca negativo; un pago que falla a mitad deshace todo (rollback) |
| Redis (real, `redis-server`) | Carritos con TTL, contador de stock rápido, ranking de vistos, límite de intentos | Carrito que expira solo; ranking que cambia en vivo |
| Documentos «estilo Mongo» (Postgres JSONB) | Catálogo con atributos heterogéneos y reseñas | Búsqueda por campos anidados (zapatilla: talla/suela; reloj: batería/correa) |
| DuckDB | Data warehouse local | ETL desde Postgres; ventas por categoría y por hora, rotación |

Un simulador de tráfico («Iniciar venta flash») mueve todo; un panel muestra en vivo la
consulta que ejecuta cada motor y su resultado.

## Objetivos
- Funcional de punta a punta con un solo comando.
- Comportamientos verificables por tests: no sobreventa, rollback, ETL correcto.
- Cada panel muestra la consulta real ejecutada.

## No objetivos
- No es producción ni escala real. No toca Supabase, Stellar ni la app AgroGlobal.
- No incluye MongoDB, Cassandra, Neo4j, Redshift, Exadata ni Netezza reales.

## Anti-objetivos
- Presentar un sustituto como si fuera el producto real: el almacén de documentos se rotula
  «estilo Mongo sobre JSONB» y DuckDB «hace de Redshift/Exadata a escala local».
- Afectar el despliegue de Vercel o la sincronización con Lovable.

## Restricciones
- Carpeta independiente `lab-datos/` con su propio `package.json`; no se modifica el resto del repo.
- Node 22; sin Docker; MongoDB/Neo4j no descargables en este entorno.
- Redis real vía `redis-server` ya instalado, arrancado y detenido por el script.

## Enfoques considerados
1. **Motores reales donde se pueda + sustitutos rotulados (elegido):** PGlite, Redis real, DuckDB, JSONB para documentos.
2. Todo simulado en memoria: más simple, pero no demuestra comportamiento real de los motores.
3. Docker Compose con motores reales: más fiel, pero no corre en este entorno.

## Diseño (decisiones del usuario aprobadas; el resto, decisión del autor)
- Servidor Node (`node:http`, SSE para el panel en vivo) + una página HTML estática sin framework. *(autor)*
- Dependencias: `@electric-sql/pglite`, `ioredis`, `@duckdb/node-api`; tests con `node:test`. *(autor)*
- Un comando (`npm start` en `lab-datos/`) levanta Redis, carga datos de ejemplo, sirve el panel.
- Tests: no sobreventa concurrente, rollback atómico, TTL de carrito, ETL y consultas del warehouse.
