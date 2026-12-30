// Modo opcional: se conecta a un servidor y le pide la lista de herramientas. No llama a ninguna.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { detalles } from './herramientas.js';
import { normalizar } from './reglas.js';

export class ErrorDeConexion extends Error {}
const VERSION = '2025-06-18';
const MAX_PAGINAS = 50;

const expandir = (v, entorno) => (typeof v === 'string'
  ? v.replace(/\$\{([A-Za-z_]\w*)(?::-([^}]*))?\}/g, (t, n, d) => entorno[n] ?? d ?? t)
  : v);
const expandirTodo = (o, entorno) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, String(expandir(v, entorno))]));

function porProceso(def, entorno, carpeta) {
  const hijo = spawn(expandir(def.command, entorno), (def.args ?? []).map((a) => expandir(a, entorno)), {
    cwd: carpeta, env: { ...entorno, ...expandirTodo(def.env, entorno) }, stdio: ['pipe', 'pipe', 'ignore'],
    detached: process.platform !== 'win32',
  });
  const espera = new Map();
  let fallo = null;
  const romper = (texto) => {
    fallo ??= new ErrorDeConexion(texto);
    for (const { mal } of espera.values()) mal(fallo);
    espera.clear();
  };
  hijo.on('error', (e) => romper(`no arranca (${e.code ?? 'error'})`));
  hijo.on('exit', () => romper('se cerró antes de responder'));
  hijo.stdin.on('error', () => {});
  createInterface({ input: hijo.stdout }).on('line', (linea) => {
    let m;
    try { m = JSON.parse(linea); } catch { return; }
    const e = espera.get(m?.id);
    if (!e || !('result' in m || 'error' in m)) return;
    espera.delete(m.id);
    if (m.error) e.mal(new ErrorDeConexion(`respondió con un error (${Number(m.error.code) || 'sin código'})`));
    else e.bien(m.result);
  });
  return {
    enviar(mensaje) {
      if (fallo) return Promise.reject(fallo);
      const linea = `${JSON.stringify(mensaje)}\n`;
      if (mensaje.id === undefined) { hijo.stdin.write(linea); return Promise.resolve(); }
      return new Promise((bien, mal) => { espera.set(mensaje.id, { bien, mal }); hijo.stdin.write(linea); });
    },
    cerrar() {
      // npx y similares dejan hijos: se cierra el grupo entero que hemos creado.
      try { if (process.platform === 'win32') hijo.kill(); else process.kill(-hijo.pid, 'SIGKILL'); } catch { /* ya terminó */ }
    },
  };
}

function porHttp(def, entorno) {
  const url = expandir(def.url, entorno);
  const cabeceras = { ...expandirTodo(def.headers, entorno), 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const corte = new AbortController();
  return {
    async enviar(mensaje) {
      let r;
      try {
        // Sin seguir redirecciones: las cabeceras pueden llevar claves.
        r = await fetch(url, { method: 'POST', headers: cabeceras, body: JSON.stringify(mensaje), redirect: 'manual', signal: corte.signal });
      } catch {
        throw new ErrorDeConexion('no se pudo conectar');
      }
      const sesion = r.headers.get('mcp-session-id');
      if (sesion) cabeceras['mcp-session-id'] = sesion;
      if (r.status === 401 || r.status === 403) throw new ErrorDeConexion('pide iniciar sesión, y esta herramienta no lo hace');
      if (!r.ok) throw new ErrorDeConexion(`respondió con el código HTTP ${r.status}`);
      if (mensaje.id === undefined) { await r.body?.cancel(); return undefined; }
      let respuesta;
      try {
        respuesta = /event-stream/.test(r.headers.get('content-type') ?? '') ? await deEventos(r, mensaje.id) : await r.json();
      } catch {
        throw new ErrorDeConexion('dio una respuesta que no se entiende');
      }
      if (!respuesta || respuesta.error) throw new ErrorDeConexion('respondió con un error');
      return respuesta.result;
    },
    cerrar() { corte.abort(); },
  };
}

async function deEventos(r, id) {
  const lector = new TextDecoder();
  let resto = '';
  for await (const trozo of r.body) {
    resto += lector.decode(trozo, { stream: true });
    const partes = resto.split(/\r?\n\r?\n/);
    resto = partes.pop();
    for (const p of partes) {
      const datos = p.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (!datos) continue;
      const m = JSON.parse(datos);
      if (m.id === id) return m;
    }
  }
  return null;
}

export async function pedirHerramientas(servidor, { entorno = process.env, carpeta, limite = 30 } = {}) {
  const { def } = servidor;
  const env = servidor.raizPlugin ? { ...entorno, CLAUDE_PLUGIN_ROOT: servidor.raizPlugin } : { ...entorno };
  if (carpeta) env.CLAUDE_PROJECT_DIR ??= carpeta;
  let via;
  if (def.command) via = porProceso(def, env, carpeta);
  else if (['http', 'streamable-http'].includes(def.type)) {
    if (def.headersHelper) throw new ErrorDeConexion('usa un programa para crear sus cabeceras (headersHelper), y no se ejecuta');
    via = porHttp(def, env);
  } else throw new ErrorDeConexion('usa un tipo de conexión que esta herramienta no admite');

  let reloj;
  const tope = new Promise((_, mal) => { reloj = setTimeout(() => mal(new ErrorDeConexion(`no respondió en ${limite} segundos`)), limite * 1000); });
  const charla = (async () => {
    await via.enviar({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'specter-permisos', version: '0.1.0' } } });
    await via.enviar({ jsonrpc: '2.0', method: 'notifications/initialized' });
    const lista = [];
    let cursor;
    for (let i = 0; i < MAX_PAGINAS; i++) {
      const r = await via.enviar({ jsonrpc: '2.0', id: 2 + i, method: 'tools/list', params: cursor ? { cursor } : {} });
      if (Array.isArray(r?.tools)) lista.push(...r.tools);
      cursor = r?.nextCursor;
      if (!cursor) return lista;
    }
    throw new ErrorDeConexion('su lista de herramientas no termina');
  })();
  charla.catch(() => {});
  try {
    const lista = await Promise.race([charla, tope]);
    return lista.filter((h) => typeof h?.name === 'string').map((h) => ({ completo: `mcp__${servidor.clave}__${normalizar(h.name)}`, ...detalles(h) }));
  } finally {
    clearTimeout(reloj);
    via.cerrar();
  }
}
