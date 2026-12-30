import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { principal } from '../src/cli.js';

export const EJEMPLOS = path.join(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), 'ejemplos');

/** Copia un ejemplo a una carpeta temporal: las rutas de .claude.json tienen que ser absolutas. */
export function preparar(t, nombre) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'specter-permisos-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  if (nombre) fs.cpSync(path.join(EJEMPLOS, nombre), dir, { recursive: true });
  for (const d of ['casa/.claude', 'proyecto/.git', 'empresa']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const rutas = { casa: path.join(dir, 'casa'), proyecto: path.join(dir, 'proyecto'), empresa: path.join(dir, 'empresa'), dir };
  for (const f of ['casa/.claude.json', 'casa/.claude/plugins/installed_plugins.json']) {
    const r = path.join(dir, f);
    if (fs.existsSync(r)) fs.writeFileSync(r, fs.readFileSync(r, 'utf8').replaceAll('__PROYECTO__', rutas.proyecto).replaceAll('__CASA__', rutas.casa));
  }
  return rutas;
}

export function escribir(ruta, datos) {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, typeof datos === 'string' ? datos : JSON.stringify(datos));
}

export async function correr(rutas, args = [], entorno = {}) {
  let salida = '';
  let error = '';
  const codigo = await principal([...args, rutas.proyecto], {
    salida: { write: (s) => { salida += s; } }, error: { write: (s) => { error += s; } },
    entorno: { PATH: process.env.PATH, HOME: rutas.casa, ...entorno }, gestionada: rutas.empresa,
  });
  return { codigo, salida, error };
}

export function huella(dir) {
  return fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
    const s = fs.statSync(path.join(dir, f));
    return `${f} ${s.isFile() ? fs.readFileSync(path.join(dir, f), 'utf8') : ''}`;
  }).join('\n');
}
