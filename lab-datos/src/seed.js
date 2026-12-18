// Datos de ejemplo del escenario «TiendaRelámpago». Datos puros, sin dependencias.

export const PRODUCTOS = [
  {
    id: "zap-relampago",
    nombre: "Zapatilla Relámpago (edición limitada)",
    categoria: "calzado",
    precioCents: 59900,
    stock: 10,
    atributos: { talla: [40, 41, 42], suela: "goma" },
  },
  {
    id: "zap-trail",
    nombre: "Zapatilla Trail",
    categoria: "calzado",
    precioCents: 48900,
    stock: 120,
    atributos: { talla: [38, 39, 40, 41, 42, 43], suela: "vibram" },
  },
  {
    id: "reloj-fit",
    nombre: "Reloj Fit",
    categoria: "relojes",
    precioCents: 89900,
    stock: 60,
    atributos: { bateria: "30 h", correa: "silicona" },
  },
  {
    id: "mochila-urbana",
    nombre: "Mochila Urbana",
    categoria: "accesorios",
    precioCents: 32900,
    stock: 80,
    atributos: { capacidad: "24 L", material: "poliéster reciclado" },
  },
  {
    id: "gorra-clasica",
    nombre: "Gorra Clásica",
    categoria: "accesorios",
    precioCents: 9900,
    stock: 200,
    atributos: { talle: "único", color: "azul" },
  },
  {
    id: "botella-termica",
    nombre: "Botella Térmica",
    categoria: "hogar",
    precioCents: 14900,
    stock: 150,
    atributos: { volumen: "750 ml", mantiene: "24 h frío" },
  },
];

export const USUARIOS = Array.from({ length: 60 }, (_, i) => `u${String(i + 1).padStart(2, "0")}`);
