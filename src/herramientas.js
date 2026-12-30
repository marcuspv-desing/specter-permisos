// Lee la lista de herramientas que ve Claude: texto (un nombre por línea) o JSON.
import { ErrorDeUso } from './config.js';

const VALIDO = /^mcp__[A-Za-z0-9_-]+$/;

function delJson(datos) {
  const lista = Array.isArray(datos) ? datos : datos?.tools ?? datos?.herramientas;
  if (!Array.isArray(lista)) throw new ErrorDeUso('El JSON de herramientas debe ser una lista, o un objeto con "tools".');
  return lista.map((h) => (typeof h === 'string' ? { name: h } : h)).filter((h) => typeof h?.name === 'string');
}

export function leerHerramientas(texto) {
  const t = texto.replace(/^\uFEFF/, '').trim();
  let lista;
  if (/^[[{]/.test(t)) {
    let datos;
    try { datos = JSON.parse(t); } catch { throw new ErrorDeUso('La lista de herramientas parece JSON, pero no es válida.'); }
    lista = delJson(datos);
  } else {
    // Admite listas con guiones, comas o comillas de código.
    lista = t.split(/[\r\n,]+/).map((l) => l.replace(/^[\s\-*•`"']+|[\s`"']+$/g, '')).filter(Boolean).map((name) => ({ name }));
  }
  const salida = new Map();
  let ignoradas = 0;
  for (const h of lista) {
    if (!VALIDO.test(h.name) || !h.name.slice(5).includes('__')) { ignoradas++; continue; }
    salida.set(h.name, { completo: h.name, ...detalles(h) });
  }
  return { herramientas: [...salida.values()], ignoradas };
}

/** Datos útiles de una herramienta MCP, venga de la lista o de una conexión. */
export function detalles(h) {
  const a = h.annotations ?? h.anotaciones;
  return {
    anotaciones: a && typeof a === 'object' ? a : null,
    esquema: h.inputSchema ?? null,
    obligaPregunta: h._meta?.['anthropic/requiresUserInteraction'] === true,
  };
}
