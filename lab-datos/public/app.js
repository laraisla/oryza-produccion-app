const $ = (id) => document.getElementById(id);
const pedir = async (ruta, opts) => {
  const r = await fetch(ruta, opts);
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(cuerpo.error ?? `Error ${r.status}`);
  return cuerpo;
};
const post = (ruta, body) =>
  pedir(ruta, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
const pesos = (cents) => "$" + Math.round(cents / 100).toLocaleString("es-AR");
const conBoton = async (btn, fn) => {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
};

/* ---------- consultas en vivo ---------- */
const MOTORES = {
  postgres: ["PostgreSQL", "--c-postgres"], redis: ["Redis", "--c-redis"],
  documentos: ["Documentos", "--c-docs"], warehouse: ["Warehouse", "--c-wh"],
};
const log = $("log");
const es = new EventSource("/api/eventos");
es.onmessage = (m) => {
  const ev = JSON.parse(m.data);
  const [nombre, color] = MOTORES[ev.motor] ?? [ev.motor, "--c-postgres"];
  const li = document.createElement("li");
  li.style.setProperty("--motor", `var(${color})`);
  const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = nombre;
  const texto = document.createElement("b"); texto.textContent = ev.text.length > 220 ? ev.text.slice(0, 220) + "…" : ev.text;
  const ms = document.createElement("span"); ms.className = "ms"; ms.textContent = ` ${ev.ms} ms`;
  li.append(tag, texto, ms);
  log.prepend(li);
  while (log.children.length > 150) log.lastChild.remove();
};

/* ---------- estado y ranking ---------- */
async function refrescar() {
  const [e, top] = await Promise.all([pedir("/api/estado"), pedir("/api/top-vistos")]);
  $("stock-pg").textContent = e.stockPostgres; $("stock-rd").textContent = e.stockRedis;
  $("pedidos").textContent = e.pedidos; $("pagos").textContent = e.pagos;
  const ol = $("ranking"); ol.replaceChildren();
  if (!top.length) { const li = document.createElement("li"); li.className = "vacio"; li.textContent = "Inicia una venta flash para llenar el ranking."; ol.append(li); }
  for (const t of top) { const li = document.createElement("li"); li.textContent = `${t.productoId} — ${t.vistas} vistas`; ol.append(li); }
}

$("btn-flash").onclick = (ev) => conBoton(ev.currentTarget, async () => {
  $("res-pg").textContent = "Compitiendo 50 compradores…";
  try {
    const r = await post("/api/venta-flash");
    $("res-pg").textContent = `Vendidos: ${r.vendidos} · Rechazados: ${r.rechazados} · Stock PostgreSQL: ${r.stockPostgres} · Stock Redis: ${r.stockRedis}`;
  } catch (e) { $("res-pg").textContent = e.message; }
  await refrescar();
});
$("btn-fallo").onclick = (ev) => conBoton(ev.currentTarget, async () => {
  try {
    const r = await post("/api/pago-fallido");
    $("res-pg").textContent = `Pago rechazado a mitad de la transacción → rollback. Stock de ${r.productoId}: antes ${r.antes}, después ${r.despues} (sin cambios).`;
  } catch (e) { $("res-pg").textContent = e.message; }
  await refrescar();
});

/* ---------- carrito con vencimiento ---------- */
let cuenta;
$("btn-carrito").onclick = async () => {
  const { ttl } = await post("/api/carrito", { usuario: "demo", ttl: 5 });
  clearInterval(cuenta);
  let resta = ttl;
  $("carrito").textContent = `1 ítem · vence en ${resta} s`;
  // Cuenta regresiva local (no inunda el registro); al vencer, Redis confirma que ya no existe.
  cuenta = setInterval(async () => {
    resta -= 1;
    if (resta > 0) { $("carrito").textContent = `1 ítem · vence en ${resta} s`; return; }
    clearInterval(cuenta);
    await new Promise((r) => setTimeout(r, 300));
    const c = await pedir("/api/carrito/demo");
    $("carrito").textContent = c.items === null ? "expiró" : "aún vigente";
  }, 1000);
};

/* ---------- documentos ---------- */
async function buscarDocs(filtro) {
  const cont = $("docs"); cont.replaceChildren();
  try {
    const docs = await pedir("/api/catalogo?filtro=" + encodeURIComponent(filtro));
    $("res-dc").textContent = `${docs.length} documento(s) encontrados`;
    for (const d of docs) { const pre = document.createElement("pre"); pre.textContent = JSON.stringify(d, null, 2); cont.append(pre); }
  } catch (e) { $("res-dc").textContent = e.message; }
}
$("form-doc").onsubmit = (ev) => { ev.preventDefault(); buscarDocs($("filtro").value); };
document.querySelectorAll(".chip").forEach((b) => (b.onclick = () => { $("filtro").value = b.dataset.f; buscarDocs(b.dataset.f); }));

/* ---------- warehouse ---------- */
$("btn-etl").onclick = (ev) => conBoton(ev.currentTarget, async () => {
  const etl = await post("/api/etl");
  $("res-wh").textContent = `ETL listo: ${etl.filas} pedidos copiados desde PostgreSQL a DuckDB.`;
  const [cat, hora, rot] = await Promise.all([
    pedir("/api/warehouse/categoria"), pedir("/api/warehouse/hora"), pedir("/api/warehouse/rotacion"),
  ]);
  const maxCat = Math.max(1, ...cat.map((c) => c.ingresos_cents));
  const cont = $("chart-cat"); cont.replaceChildren();
  for (const c of cat) {
    const fila = document.createElement("div"); fila.className = "fila";
    const nombre = document.createElement("span"); nombre.textContent = c.categoria;
    const pista = document.createElement("div"); pista.className = "pista";
    const barra = document.createElement("div"); barra.className = "barra"; barra.style.width = `${(c.ingresos_cents / maxCat) * 100}%`;
    const v = document.createElement("span"); v.textContent = `${pesos(c.ingresos_cents)} · ${c.unidades} u.`;
    barra.append(v); pista.append(barra); fila.append(nombre, pista); cont.append(fila);
  }
  const maxH = Math.max(1, ...hora.map((h) => h.pedidos));
  const cols = $("chart-hora"); cols.replaceChildren();
  for (const h of hora) {
    const col = document.createElement("div"); col.className = "col";
    col.style.height = `${(h.pedidos / maxH) * 100}%`;
    col.title = `${h.hora.slice(11, 16)} UTC — ${h.pedidos} pedidos, ${pesos(h.ingresos_cents)}`;
    cols.append(col);
  }
  $("chart-hora").setAttribute("aria-label", `Pedidos por hora: ${hora.map((h) => `${h.hora.slice(11, 13)} h ${h.pedidos}`).join(", ")}`);
  const ol = $("rotacion"); ol.replaceChildren();
  for (const r of rot) { const li = document.createElement("li"); li.textContent = `${r.producto_id} — ${r.unidades} unidades`; ol.append(li); }
});

refrescar();
