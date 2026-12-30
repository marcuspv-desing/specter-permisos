// Lee la configuración local de Claude Code. Solo lectura: nunca escribe ni arranca nada.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leerRegla, normalizar, MODOS } from './reglas.js';

export class ErrorDeUso extends Error {}

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const textos = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

function leerJson(ruta) {
  let texto;
  try {
    texto = fs.readFileSync(ruta, 'utf8');
  } catch (e) {
    if (['ENOENT', 'ENOTDIR'].includes(e.code)) return null;
    throw new ErrorDeUso(`No se puede leer ${ruta} (${e.code}).`);
  }
  let datos;
  try {
    datos = JSON.parse(texto.replace(/^\uFEFF/, ''));
  } catch {
    // El mensaje de JSON.parse cita el contenido, que puede llevar claves.
    throw new ErrorDeUso(`${ruta} no es JSON válido.`);
  }
  if (!esObjeto(datos)) throw new ErrorDeUso(`${ruta} debe contener un objeto JSON.`);
  return datos;
}

export function carpetaGestionada(plataforma = process.platform) {
  if (plataforma === 'darwin') return '/Library/Application Support/ClaudeCode';
  if (plataforma === 'win32') return 'C:\\Program Files\\ClaudeCode';
  return '/etc/claude-code';
}

function raizGit(desde) {
  for (let d = desde; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return null;
  }
}

function leerAjustes(proyecto, casaClaude, gestionada) {
  const fuentes = [];
  const anadir = (ambito, ruta) => {
    const datos = leerJson(ruta);
    if (datos) fuentes.push({ ambito, ruta, datos });
  };
  anadir('empresa', path.join(gestionada, 'managed-settings.json'));
  let extra = [];
  try {
    extra = fs.readdirSync(path.join(gestionada, 'managed-settings.d')).filter((f) => f.endsWith('.json') && !f.startsWith('.')).sort();
  } catch { /* no hay carpeta */ }
  // El último archivo gana en los valores sueltos: va antes en la lista.
  for (const f of extra) {
    const datos = leerJson(path.join(gestionada, 'managed-settings.d', f));
    if (datos) fuentes.unshift({ ambito: 'empresa', ruta: f, datos });
  }
  anadir('local', path.join(proyecto, '.claude', 'settings.local.json'));
  // Si el proyecto es la carpeta personal, su .claude/settings.json ya es el del usuario.
  if (path.join(proyecto, '.claude') !== casaClaude) anadir('proyecto', path.join(proyecto, '.claude', 'settings.json'));
  anadir('usuario', path.join(casaClaude, 'settings.json'));
  return fuentes;
}

function leerModo(fuentes, notas) {
  for (const { ambito, datos } of fuentes) {
    const modo = datos.permissions?.defaultMode;
    if (modo === undefined) continue;
    const normal = modo === 'manual' ? 'default' : modo;
    if (!MODOS.includes(normal)) {
      notas.push(`El modo de inicio de los ajustes (${ambito}) no se reconoce. Se explica como modo normal.`);
      continue;
    }
    if (['auto', 'bypassPermissions'].includes(normal) && ['proyecto', 'local'].includes(ambito)) {
      notas.push(`El modo "${normal}" está en los ajustes del proyecto (${ambito}): Claude Code no lo aplica desde ahí.`);
      continue;
    }
    const apagado = { auto: 'disableAutoMode', bypassPermissions: 'disableBypassPermissionsMode' }[normal];
    if (apagado && fuentes.some((f) => f.datos.permissions?.[apagado] === 'disable')) {
      notas.push(`El modo "${normal}" está desactivado en los ajustes. Se explica como modo normal.`);
      return { modo: 'default', ambito: null };
    }
    return { modo: normal, ambito };
  }
  return { modo: 'default', ambito: null };
}

/** El archivo de un proyecto exige "mcpServers"; el de un plugin también vale sin él. */
function servidoresDe(datos, { envoltorio }) {
  const s = esObjeto(datos?.mcpServers) ? datos.mcpServers : envoltorio ? {} : datos ?? {};
  return Object.entries(s).filter(([, v]) => esObjeto(v));
}

function servidoresDePlugins(fuentes, casaClaude, proyecto) {
  const activos = {};
  for (const f of [...fuentes].reverse()) if (esObjeto(f.datos.enabledPlugins)) Object.assign(activos, f.datos.enabledPlugins);
  const instalados = leerJson(path.join(casaClaude, 'plugins', 'installed_plugins.json'))?.plugins ?? {};
  const salida = [];
  for (const [id, activo] of Object.entries(activos)) {
    if (activo !== true) continue;
    const copias = Array.isArray(instalados[id]) ? instalados[id] : [];
    const copia = copias.find((c) => c.projectPath === proyecto) ?? copias.find((c) => !c.projectPath);
    if (typeof copia?.installPath !== 'string') continue;
    const manifiesto = leerJson(path.join(copia.installPath, '.claude-plugin', 'plugin.json')) ?? {};
    const plugin = typeof manifiesto.name === 'string' ? manifiesto.name : id.split('@')[0];
    const juntos = new Map(servidoresDe(leerJson(path.join(copia.installPath, '.mcp.json')), { envoltorio: false }));
    for (const parte of [manifiesto.mcpServers].flat()) {
      if (typeof parte === 'string') {
        const ruta = path.resolve(copia.installPath, parte);
        if (!ruta.startsWith(copia.installPath + path.sep) || !ruta.endsWith('.json')) continue;
        for (const [n, v] of servidoresDe(leerJson(ruta), { envoltorio: false })) juntos.set(n, v);
      } else if (esObjeto(parte)) {
        for (const [n, v] of servidoresDe({ mcpServers: parte }, { envoltorio: true })) juntos.set(n, v);
      }
    }
    for (const [n, v] of juntos) salida.push({ nombre: `plugin:${plugin}:${n}`, origen: 'plugin', def: v, raizPlugin: copia.installPath });
  }
  return salida;
}

const destino = (def) => (def.url ? `url ${def.url}` : `cmd ${JSON.stringify([def.command, ...(Array.isArray(def.args) ? def.args : [])])}`);

/** Reúne servidores, reglas y modo para una carpeta de proyecto. */
export function leerConfiguracion(ruta, { entorno = process.env, gestionada = carpetaGestionada() } = {}) {
  let proyecto;
  try {
    proyecto = fs.realpathSync(ruta);
  } catch {
    throw new ErrorDeUso(`No existe la carpeta ${ruta}.`);
  }
  if (!fs.statSync(proyecto).isDirectory()) throw new ErrorDeUso(`${ruta} no es una carpeta.`);

  const casa = entorno.HOME || entorno.USERPROFILE || os.homedir();
  const casaClaude = entorno.CLAUDE_CONFIG_DIR ? path.resolve(entorno.CLAUDE_CONFIG_DIR) : path.join(casa, '.claude');
  // Comprobado con la CLI 2.1.358: con CLAUDE_CONFIG_DIR, .claude.json también vive ahí.
  const global = leerJson(path.join(entorno.CLAUDE_CONFIG_DIR ? casaClaude : casa, '.claude.json')) ?? {};
  const raiz = raizGit(proyecto) ?? proyecto;
  const claves = [raiz, raiz.replaceAll('\\', '/')];
  const delProyecto = claves.map((c) => global.projects?.[c]).find(esObjeto) ?? {};

  const notas = [];
  const fuentes = leerAjustes(proyecto, casaClaude, gestionada);
  const confiado = delProyecto.hasTrustDialogAccepted === true;

  const soloEmpresa = fuentes.some((f) => f.ambito === 'empresa' && f.datos.allowManagedPermissionRulesOnly === true);
  if (soloEmpresa) notas.push('Tu empresa solo permite sus propias reglas: las demás no se cuentan.');
  const reglas = [];
  for (const { ambito, datos } of fuentes) {
    if (soloEmpresa && ambito !== 'empresa') continue;
    for (const lista of ['deny', 'ask', 'allow']) {
      for (const t of textos(datos.permissions?.[lista])) {
        const r = leerRegla(t, lista, ambito);
        if (r) reglas.push(r);
      }
    }
  }
  if (!confiado && reglas.some((r) => r.ambito === 'proyecto' && r.lista === 'allow')) {
    notas.push('Aún no has aceptado confiar en esta carpeta. Las reglas "allow" del proyecto empezarán a valer cuando lo hagas; aquí se explican como si ya valieran.');
  }

  const { modo, ambito: ambitoModo } = leerModo(fuentes, notas);

  const servidores = [];
  const exclusiva = leerJson(path.join(gestionada, 'managed-mcp.json'));
  if (exclusiva) {
    notas.push('Tu empresa fija la lista de conexiones: las tuyas, las del proyecto y las de plugins no se cargan.');
    for (const [nombre, def] of servidoresDe(exclusiva, { envoltorio: true })) servidores.push({ nombre, origen: 'empresa', def, estado: 'activa' });
  } else {
    const todos = fuentes.map((f) => f.datos);
    const rechazados = new Set([...todos.flatMap((d) => textos(d.disabledMcpjsonServers)), ...textos(delProyecto.disabledMcpjsonServers)]);
    // Las aprobaciones que trae el propio proyecto solo valen tras confiar en la carpeta.
    const fiables = fuentes.filter((f) => f.ambito !== 'proyecto' || confiado).map((f) => f.datos);
    const aprobados = new Set([...fiables.flatMap((d) => textos(d.enabledMcpjsonServers)), ...textos(delProyecto.enabledMcpjsonServers)]);
    const todosAprobados = fiables.some((d) => d.enableAllProjectMcpServers === true) || delProyecto.enableAllProjectMcpServers === true;
    const apagados = new Set(textos(delProyecto.disabledMcpServers));

    const candidatos = [];
    for (const [nombre, def] of servidoresDe({ mcpServers: delProyecto.mcpServers }, { envoltorio: true })) candidatos.push({ nombre, origen: 'local', def });
    const vistos = new Set();
    for (let d = proyecto; ; d = path.dirname(d)) {
      for (const [nombre, def] of servidoresDe(leerJson(path.join(d, '.mcp.json')), { envoltorio: true })) {
        if (vistos.has(nombre)) continue; // gana el más cercano
        vistos.add(nombre);
        const estado = rechazados.has(nombre) ? 'apagada' : aprobados.has(nombre) || todosAprobados ? 'activa' : 'pendiente';
        candidatos.push({ nombre, origen: 'proyecto', def, estado, sinAprobar: estado === 'activa' && !aprobados.has(nombre) });
      }
      if (path.dirname(d) === d) break;
    }
    for (const [nombre, def] of servidoresDe({ mcpServers: global.mcpServers }, { envoltorio: true })) candidatos.push({ nombre, origen: 'usuario', def });
    candidatos.push(...servidoresDePlugins(fuentes, casaClaude, proyecto));

    const ganadores = new Map();
    const destinos = new Set();
    for (const c of candidatos) {
      if (!c.estado) c.estado = apagados.has(c.nombre) ? 'apagada' : 'activa';
      // Un plugin que apunta al mismo sitio que otra conexión activa no se carga dos veces.
      if (c.origen === 'plugin' && destinos.has(destino(c.def))) continue;
      const previo = ganadores.get(c.nombre);
      if (previo) {
        c.tapadaPor = previo.origen;
        previo.tapa = [...(previo.tapa ?? []), c.origen];
        continue;
      }
      // Una conexión del proyecto sin aprobar todavía no sustituye a la tuya del mismo nombre.
      if (c.estado === 'activa') { ganadores.set(c.nombre, c); destinos.add(destino(c.def)); }
      servidores.push(c);
    }
  }

  const vetados = fuentes.flatMap((f) => (Array.isArray(f.datos.deniedMcpServers) ? f.datos.deniedMcpServers : [])).filter(esObjeto);
  for (const s of servidores) if (vetados.some((v) => v.serverName === s.nombre)) s.estado = 'apagada';
  if (vetados.some((v) => !v.serverName) || fuentes.some((f) => Array.isArray(f.datos.allowedMcpServers))) {
    notas.push('Hay listas de conexiones permitidas o prohibidas (allowedMcpServers o deniedMcpServers) que esta herramienta no evalúa del todo: alguna conexión de abajo puede estar bloqueada.');
  }
  // Archivo no documentado: solo se mira si contiene algo, para no callar que faltan reglas.
  let remotas = null;
  try { remotas = leerJson(path.join(casaClaude, 'remote-settings.json')); } catch { remotas = { ilegible: true }; }
  if (remotas && Object.keys(remotas).length) notas.push('Tu organización envía ajustes desde claude.ai. Esta herramienta no los interpreta: el resultado real puede ser distinto.');

  for (const s of servidores) s.clave = normalizar(s.nombre);
  return {
    proyecto, ajustesUsuario: path.join(casaClaude, 'settings.json'), servidores, reglas, modo, ambitoModo, notas,
    conectoresApagados: fuentes.some((f) => f.datos.disableClaudeAiConnectors === true) || entorno.ENABLE_CLAUDEAI_MCP_SERVERS === 'false',
  };
}
