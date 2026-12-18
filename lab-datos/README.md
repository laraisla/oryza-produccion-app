# TiendaRelámpago — laboratorio de datos

Un panel web local que muestra **funcionando** las tres familias de herramientas de datos
—base relacional (RDBMS), NoSQL y data warehouse— en una misma situación: una **venta flash
de zapatillas** donde 50 compradores compiten por 10 pares.

```bash
cd lab-datos
npm install
npm start          # abre http://localhost:4310
```

Requisitos: Node 22 y `redis-server` instalado (se lanza y se detiene solo). Sin Docker.
Pruebas: `npm test`.

## Qué demuestra cada panel

| Herramienta | Rol en la tienda | Qué se ve |
|---|---|---|
| **PostgreSQL** (PGlite) | Pedidos, pagos y stock con transacciones | 50 compradores concurrentes: se venden exactamente 10 y el stock nunca es negativo. «Probar pago fallido» deshace todo (rollback). |
| **Redis** | Carritos con vencimiento, contador de stock atómico, ranking de vistas, límite de intentos | Un carrito que expira solo a los 5 s; ranking en vivo. En la venta flash actúa de portero rápido y PostgreSQL confirma. |
| **Documentos estilo Mongo** | Catálogo con atributos distintos por producto | Búsqueda por campos anidados (`{"atributos":{"suela":"goma"}}`). |
| **DuckDB** (warehouse) | Análisis de ventas | «Ejecutar ETL» copia los pedidos desde PostgreSQL; ingresos por categoría, pedidos por hora y rotación. |

La columna **Consultas en vivo** muestra cada consulta que ejecuta cada motor, con su duración.

## Qué es real y qué es un equivalente

| En el panel | Qué es en realidad |
|---|---|
| PostgreSQL | **PGlite**: PostgreSQL real compilado a WebAssembly, embebido en el proceso. |
| Redis | **`redis-server` real**, lanzado como proceso hijo en el puerto 6390, sin persistencia. |
| Documentos estilo Mongo | **No es MongoDB.** Es PostgreSQL JSONB con consultas de contención (`@>`) e índice GIN. MongoDB real no se puede descargar en este entorno. |
| Data warehouse | **DuckDB hace de Redshift/Exadata a escala local**: base columnar analítica en memoria. Redshift, Exadata y Netezza son servicios de pago en la nube. |

No se incluyen Cassandra ni Neo4j. Los datos viven solo en memoria y se reinician al detener el servidor.

## Estructura

```
src/engines/relational.js   compra transaccional, historial de ejemplo
src/engines/cache.js        arranque de redis-server y operaciones Redis
src/engines/documents.js    catálogo JSONB
src/engines/warehouse.js    ETL y consultas analíticas (DuckDB)
src/simulador.js            venta flash concurrente
src/server.js               HTTP + SSE + API    src/main.js  arranque y cierre ordenado
public/                     panel (HTML/CSS/JS sin framework)
```
