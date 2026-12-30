// Estudio: ¿cuántos servidores MCP públicos de npm ofrecen borrar o enviar, y cuántos lo declaran?
// Descarga los paquetes y lee su código. No los instala ni los ejecuta. No usa modelos: cuesta 0 USD.
// Uso: npm install --ignore-scripts && node estudio.mjs [semilla]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extraer } from './extraer.mjs';
import { clasificar } from '../src/clasificar.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const TRABAJO = path.join(aqui, 'trabajo'); // fuera de git: contiene nombres de proyectos
const SEMILLA = process.argv[2] ?? 'specter-permisos-2026';
const POR_GRUPO = 25;
const PAGINAS = 20; // de 250
const MAX_TGZ = 30e6;
fs.mkdirSync(TRABAJO, { recursive: true });

async function json(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    if (i === 4) throw new Error(`HTTP ${r.status}`);
    await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i));
  }
}
const orden = (n) => createHash('sha256').update(`${SEMILLA}:${n}`).digest('hex');

// 1. Marco: lo que devuelve el buscador de npm para la palabra clave "mcp-server".
const rutaMarco = path.join(TRABAJO, 'marco.json');
if (!fs.existsSync(rutaMarco)) {
  const marco = new Map();
  let total = 0;
  for (let p = 0; p < PAGINAS; p++) {
    const d = await json(`https://registry.npmjs.org/-/v1/search?text=keywords:mcp-server&size=250&from=${p * 250}`);
    total = d.total;
    for (const o of d.objects) marco.set(o.package.name, { nombre: o.package.name, version: o.package.version, mes: o.downloads?.monthly ?? 0 });
    if (d.objects.length < 250) break;
  }
  fs.writeFileSync(rutaMarco, JSON.stringify({ fecha: new Date().toISOString().slice(0, 10), total, paquetes: [...marco.values()] }));
}
const marco = JSON.parse(fs.readFileSync(rutaMarco, 'utf8'));

// 2. Dos grupos: los más descargados y otros al azar. Se sustituye lo que no es un servidor legible.
const descartes = { populares: {}, azar: {} };
async function mirar(p, grupo) {
  const fuera = (motivo) => { descartes[grupo][motivo] = (descartes[grupo][motivo] ?? 0) + 1; return null; };
  const dir = path.join(TRABAJO, 'paquetes', createHash('sha256').update(p.nombre).digest('hex').slice(0, 16));
  if (!fs.existsSync(path.join(dir, 'listo'))) {
    let meta;
    try { meta = await json(`https://registry.npmjs.org/${p.nombre.replace('/', '%2F')}/${p.version}`); } catch { return fuera('no se pudo descargar'); }
    const r = await fetch(meta.dist.tarball);
    if (!r.ok) return fuera('no se pudo descargar');
    const tgz = Buffer.from(await r.arrayBuffer());
    if (tgz.length > MAX_TGZ) return fuera('demasiado grande');
    if (meta.dist.integrity?.startsWith('sha512-') && meta.dist.integrity !== `sha512-${createHash('sha512').update(tgz).digest('base64')}`) return fuera('no coincide la firma');
    fs.mkdirSync(path.join(dir, 'c'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'p.tgz'), tgz);
    try {
      execFileSync('tar', ['-xzf', path.join(dir, 'p.tgz'), '-C', path.join(dir, 'c'), '--no-same-owner', '--no-same-permissions'], { stdio: 'ignore' });
    } catch { return fuera('no se pudo abrir'); }
    fs.writeFileSync(path.join(dir, 'listo'), '');
  }
  const x = extraer(path.join(dir, 'c'));
  if (!x.archivos) return fuera('no trae JavaScript legible');
  if (!x.servidorMcp) return fuera('no parece un servidor MCP');
  if (!x.herramientas.length) return fuera(x.sinNombre ? 'ninguna herramienta con nombre legible' : 'no se encontraron herramientas');
  return { grupo, paquete: p.nombre, version: p.version, dir, ...x };
}
const yaVistos = [];
/** Varios paquetes publican el mismo código: cuenta solo el primero. */
function repetido(r) {
  const n = new Set(r.herramientas.map((h) => h.nombre));
  const igual = yaVistos.some((v) => { const c = [...n].filter((x) => v.has(x)).length; return c / Math.min(n.size, v.size) >= 0.8 && Math.min(n.size, v.size) >= 3; });
  if (igual) descartes[r.grupo]['mismo código que otro ya elegido'] = (descartes[r.grupo]['mismo código que otro ya elegido'] ?? 0) + 1;
  else yaVistos.push(n);
  return igual;
}
async function elegir(candidatos, grupo) {
  const elegidos = [];
  for (let i = 0; i < candidatos.length && elegidos.length < POR_GRUPO; i += 5) {
    for (const r of await Promise.all(candidatos.slice(i, i + 5).map((p) => mirar(p, grupo)))) {
      if (r && elegidos.length < POR_GRUPO && !repetido(r)) elegidos.push(r);
    }
  }
  return elegidos;
}
const porDescargas = [...marco.paquetes].sort((a, b) => b.mes - a.mes);
const populares = await elegir(porDescargas, 'populares');
const usados = new Set(populares.map((p) => p.paquete));
const alAzar = marco.paquetes.filter((p) => !usados.has(p.nombre)).sort((a, b) => (orden(a.nombre) < orden(b.nombre) ? -1 : 1));
const muestra = [...populares, ...await elegir(alAzar, 'azar')];
fs.writeFileSync(path.join(TRABAJO, 'muestra.json'), JSON.stringify(muestra, null, 1));

// 3. Clasificar por nombre (con el mismo código que la herramienta) y comparar con lo declarado.
function declara(h) {
  const a = h.anotaciones;
  const k = clasificar({ nombre: h.nombre });
  if (!a || !Object.keys(a).length) return 'no declara';
  if (a.dudoso || a.readOnlyHint === 'dudoso' || a.destructiveHint === 'dudoso') return 'no se pudo leer';
  if (a.readOnlyHint === true || (k.tipo === 'borra' && a.destructiveHint === false)) return 'declara lo contrario';
  if (a.readOnlyHint === false || a.destructiveHint === true) return 'lo declara';
  return 'no declara'; // tiene anotaciones, pero ninguna dice si cambia algo
}
// Lo que se resolvió a mano leyendo el código. Vive en trabajo/ porque nombra proyectos; quien repita el estudio puede no tenerlo.
const rutaManual = path.join(TRABAJO, 'manual.json');
const manual = fs.existsSync(rutaManual) ? JSON.parse(fs.readFileSync(rutaManual, 'utf8')) : null;
function conRevision(ss) {
  const casos = ss.map((s) => s.herramientas.filter((h) => ['borra', 'envía'].includes(clasificar({ nombre: h.nombre }).tipo)).map((h) => {
    const m = manual[s.paquete] ?? {};
    let d = declara(h);
    if (d === 'no se pudo leer') d = m.declara?.[h.nombre] ?? m.declara?.['*'] ?? d;
    return { d, malClasificada: (m.malClasificadas ?? []).includes(h.nombre), tipo: clasificar({ nombre: h.nombre }).tipo };
  })).map((c) => ({ todas: c, reales: c.filter((x) => !x.malClasificada) }));
  const todas = casos.flatMap((c) => c.todas);
  const reales = casos.map((c) => c.reales.map((x) => x.d)).filter((c) => c.length);
  const cuenta = (f) => reales.filter(f).length;
  return {
    clasificadasComoBorraOEnvia: todas.length,
    malClasificadas: { borra: todas.filter((x) => x.malClasificada && x.tipo === 'borra').length, 'envía': todas.filter((x) => x.malClasificada && x.tipo === 'envía').length },
    clasificadas: contar(todas.map((x) => x.tipo)),
    servidoresQueLoOfrecen: reales.length,
    servidores: {
      'lo declara en todas': cuenta((c) => c.every((d) => d === 'lo declara')),
      'lo declara en algunas': cuenta((c) => c.includes('lo declara') && !c.every((d) => d === 'lo declara') && !c.includes('declara lo contrario')),
      'no declara en ninguna': cuenta((c) => c.every((d) => d === 'no declara')),
      'declara lo contrario en alguna': cuenta((c) => c.includes('declara lo contrario')),
      'sin resolver': cuenta((c) => !c.includes('lo declara') && !c.includes('declara lo contrario') && c.includes('no se pudo leer')),
    },
    herramientas: contar(reales.flat()),
  };
}
const contar = (xs) => xs.reduce((s, x) => ({ ...s, [x]: (s[x] ?? 0) + 1 }), {});
function resumir(ss) {
  const hs = ss.flatMap((s) => s.herramientas.map((h) => ({ ...h, tipo: clasificar({ nombre: h.nombre }).tipo, declara: declara(h) })));
  const conTipo = (s, ts) => s.herramientas.filter((h) => ts.includes(clasificar({ nombre: h.nombre }).tipo));
  const de = (ts) => {
    const sers = ss.filter((s) => conTipo(s, ts).length);
    const modos = sers.map((s) => conTipo(s, ts).map(declara));
    return {
      servidoresQueLoOfrecen: sers.length,
      servidores: {
        'lo declara en todas': modos.filter((m) => m.every((d) => d === 'lo declara')).length,
        'no declara en ninguna': modos.filter((m) => m.every((d) => d === 'no declara')).length,
        'declara lo contrario en alguna': modos.filter((m) => m.includes('declara lo contrario')).length,
        'mezcla o no se pudo leer': modos.filter((m) => !m.includes('declara lo contrario') && !m.every((d) => d === 'lo declara') && !m.every((d) => d === 'no declara')).length,
      },
      herramientas: contar(hs.filter((h) => ts.includes(h.tipo)).map((h) => h.declara)),
    };
  };
  const n = ss.map((s) => s.herramientas.length).sort((a, b) => a - b);
  return {
    servidores: ss.length, herramientas: hs.length, medianaPorServidor: (n[(n.length - 1) >> 1] + n[n.length >> 1]) / 2,
    herramientasPorTipo: contar(hs.map((h) => h.tipo)),
    servidoresConAlgunaAnotacion: ss.filter((s) => s.herramientas.some((h) => h.anotaciones && Object.keys(h.anotaciones).length)).length,
    servidoresConNombresSinLeer: ss.filter((s) => s.sinNombre).length, registrosConNombreSinLeer: ss.reduce((t, s) => t + s.sinNombre, 0),
    borrar: de(['borra']), enviar: de(['envía']), borrarOEnviar: de(['borra', 'envía']),
  };
}
const resultado = {
  fecha: marco.fecha, semilla: SEMILLA, totalEnNpm: marco.total, marcoDescargado: marco.paquetes.length, descartes,
  todos: resumir(muestra), populares: resumir(muestra.filter((s) => s.grupo === 'populares')), azar: resumir(muestra.filter((s) => s.grupo === 'azar')),
};
if (manual) {
  resultado.conRevisionManual = {
    todos: conRevision(muestra), populares: conRevision(muestra.filter((s) => s.grupo === 'populares')), azar: conRevision(muestra.filter((s) => s.grupo === 'azar')),
  };
}
fs.writeFileSync(path.join(aqui, 'resultados.json'), `${JSON.stringify(resultado, null, 2)}\n`);
console.log(`Listo: ${muestra.length} servidores. Mira resultados.json.`);
