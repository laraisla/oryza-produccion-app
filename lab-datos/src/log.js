import { EventEmitter } from "node:events";

/** Bus compartido: cada motor publica aquí cada consulta que ejecuta. */
export const bus = new EventEmitter();
bus.setMaxListeners(0);

/**
 * @param {'postgres'|'redis'|'documentos'|'warehouse'} motor
 * @param {string} text consulta o comando ejecutado
 * @param {number} ms duración
 */
export function logQuery(motor, text, ms) {
  bus.emit("query", {
    motor,
    text: String(text).replace(/\s+/g, " ").trim(),
    ms: Math.round(ms * 100) / 100,
    t: Date.now(),
  });
}
