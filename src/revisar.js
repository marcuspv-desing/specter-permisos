// Une configuración, reglas y herramientas en un solo resultado.
import { clasificar, TIPOS } from './clasificar.js';
import { decidir, decidirSkills } from './reglas.js';
import { limpio, resumirComando, resumirUrl } from './ocultar.js';

function describir(def) {
  const nombres = (o) => (o && typeof o === 'object' ? Object.keys(o).map((k) => limpio(k, 60)) : []);
  const guarda = [...nombres(def.env), ...nombres(def.headers).map((n) => `cabecera ${n}`)];
  if (def.headersHelper) guarda.push('cabeceras que crea un programa');
  if (def.command) return { donde: 'equipo', ...resumirComando(def.command, def.args), guarda, aviso: null };
  if (def.url) {
    return {
      donde: 'internet', dominio: resumirUrl(def.url), guarda,
      aviso: def.type ? null : 'Tiene "url" pero le falta "type": Claude Code la rechaza.',
    };
  }
  return { donde: 'desconocido', guarda, aviso: 'No dice qué arrancar ni a dónde conectarse.' };
}

function repartir(completo, claves) {
  const resto = completo.slice(5);
  // Un nombre de servidor puede llevar "__": primero se prueban los conocidos, del más largo al más corto.
  const conocida = claves.filter((c) => resto.startsWith(`${c}__`)).sort((a, b) => b.length - a.length)[0];
  const clave = conocida ?? resto.slice(0, resto.indexOf('__'));
  return { clave, nombre: resto.slice(clave.length + 2) };
}

/**
 * @param cfg resultado de leerConfiguracion
 * @param {{completo: string, anotaciones?: object}[]} lista herramientas vistas (sesión o conexión)
 * @param {Set<string>} completas claves de servidores cuya lista se considera completa
 */
export function revisar(cfg, { lista = [], completas = new Set(), modo = cfg.modo } = {}) {
  const conexiones = new Map();
  for (const s of cfg.servidores) {
    const c = {
      nombre: limpio(s.nombre), clave: s.clave, origen: s.origen, estado: s.estado, sinAprobar: Boolean(s.sinAprobar),
      tapa: s.tapa ?? [], arranque: describir(s.def), herramientas: new Map(), listaCompleta: completas.has(s.clave),
    };
    // Si una está activa y otra pendiente con el mismo nombre, las herramientas son de la activa.
    if (conexiones.has(s.clave)) {
      const previa = conexiones.get(s.clave);
      const [principal, otra] = previa.estado === 'activa' ? [previa, c] : [c, previa];
      principal.otras = [...(previa.otras ?? []), { origen: otra.origen, estado: otra.estado, arranque: otra.arranque }];
      conexiones.set(s.clave, principal);
    } else conexiones.set(s.clave, c);
  }

  const poner = (h, fuente) => {
    const { clave, nombre } = repartir(h.completo, [...conexiones.keys()]);
    if (!clave || !nombre) return;
    if (!conexiones.has(clave)) {
      conexiones.set(clave, {
        nombre: clave, clave, origen: fuente === 'regla' ? 'solo en reglas' : clave.startsWith('claude_ai_') ? 'conector' : 'sesión',
        estado: 'activa', sinAprobar: false, tapa: [], arranque: null, herramientas: new Map(), listaCompleta: false,
      });
    }
    const c = conexiones.get(clave);
    if (!c.herramientas.has(nombre)) c.herramientas.set(nombre, { ...h, nombre, fuente });
  };
  for (const h of lista) {
    poner(h, 'lista');
    const { clave } = repartir(h.completo, [...conexiones.keys()]);
    if (conexiones.has(clave)) conexiones.get(clave).listaCompleta = true;
  }
  // Comprobado con Claude Code 2.1.358: las mayúsculas cuentan, también en "deny".
  const claves = [...conexiones.keys()];
  for (const r of cfg.reglas) {
    if (r.clase !== 'herramienta' || r.sinEfecto || !r.base.startsWith('mcp__')) continue;
    const { clave } = repartir(`${r.base}__`, claves);
    const parecida = claves.includes(clave) ? null : claves.find((k) => k.toLowerCase() === clave.toLowerCase());
    if (parecida) r.sinEfecto = `las mayúsculas cuentan, y la conexión se escribe mcp__${parecida}`;
  }
  // Las reglas también nombran herramientas: es lo único que se sabe sin conectarse.
  for (const r of cfg.reglas) {
    if (r.clase === 'herramienta' && !r.sinEfecto && /^mcp__[^*]+?__[^*]+$/.test(r.base)) poner({ completo: r.base }, 'regla');
  }

  const problemas = [];
  const salida = [...conexiones.values()].map((c) => {
    const herramientas = [...c.herramientas.values()].map((h) => {
      const k = clasificar(h);
      const d = decidir(h, cfg.reglas, modo);
      return { nombre: h.nombre, completo: h.completo, tipo: k.tipo, seguro: k.seguro, porque: k.motivo, contradiccion: k.contradiccion, ...d, fuente: h.fuente };
    }).sort((a, b) => TIPOS.indexOf(a.tipo) - TIPOS.indexOf(b.tipo) || a.nombre.localeCompare(b.nombre));
    // Una herramienta sin nombre conocido: así se sabe qué pasa con el resto.
    const resto = decidir({ completo: `mcp__${c.clave}__\u0001` }, cfg.reglas, modo);
    return { ...c, herramientas, resto, skills: decidirSkills(c.clave, c.origen, cfg.reglas) };
  });

  const vivas = salida.filter((c) => c.estado !== 'apagada' && c.origen !== 'solo en reglas');
  for (const c of vivas) {
    const entran = c.herramientas.filter((h) => h.estado === 'entra' && h.tipo !== 'lee');
    if (modo !== 'bypassPermissions') {
      if (!c.listaCompleta && c.resto.estado === 'entra') {
        problemas.push({ regla: 'entra-todo', conexion: c.nombre, motivo: `Todo lo que ofrezca "${c.nombre}" entra sin preguntarte, y no se sabe qué ofrece: ${c.resto.motivo}.`, arreglo: 'Pide que pregunte antes, con la regla de abajo.' });
      }
      const sueltas = c.listaCompleta || c.resto.estado !== 'entra' ? entran : [];
      if (sueltas.length) {
        const tipos = TIPOS.filter((t) => sueltas.some((h) => h.tipo === t));
        problemas.push({
          regla: 'entra-sin-preguntar', conexion: c.nombre, herramientas: sueltas.map((h) => h.nombre),
          motivo: `"${c.nombre}" puede hacer esto sin preguntarte: ${tipos.map((t) => `${{ modifica: 'cambia', desconocida: 'no se sabe qué hace' }[t] ?? t} (${sueltas.filter((h) => h.tipo === t).length})`).join(', ')}.`,
          arreglo: 'Pide que pregunte antes, con la regla de abajo.',
        });
      }
    }
    for (const h of c.herramientas) {
      const cubierta = h.regla && (h.estado === 'pregunta' || h.estado === 'bloqueada');
      if (h.contradiccion && !cubierta) problemas.push({ regla: 'contradiccion', conexion: c.nombre, herramientas: [h.nombre], motivo: `${c.nombre} · ${h.nombre}: ${h.contradiccion}.`, arreglo: 'No te fíes de lo que declara. Pide que pregunte siempre.' });
    }
    if (c.skills.estado === 'entra') problemas.push({ regla: 'skills-sin-preguntar', conexion: c.nombre, motivo: `Las skills de "${c.nombre}" se cargan sin preguntarte, y el servidor puede cambiarlas cuando quiera.`, arreglo: 'Pide que pregunte antes, con la regla de abajo.' });
    if (c.sinAprobar) problemas.push({ regla: 'proyecto-sin-revisar', conexion: c.nombre, motivo: `"${c.nombre}" viene con el proyecto y se aprueba sola (enableAllProjectMcpServers).`, arreglo: 'Quita enableAllProjectMcpServers y aprueba cada conexión por su nombre.' });
  }
  if (vivas.length) {
    if (modo === 'bypassPermissions') problemas.unshift({ regla: 'modo-sin-preguntas', motivo: 'El modo bypassPermissions deja entrar todo lo que no tenga una regla "ask" o "deny".', arreglo: 'Usa el modo normal, o añade las reglas de abajo: valen también en este modo.' });
    if (modo === 'auto' && vivas.some((c) => c.resto.estado === 'decide' || c.herramientas.some((h) => h.estado === 'decide' && h.tipo !== 'lee'))) problemas.unshift({ regla: 'modo-auto', motivo: 'En modo auto, un clasificador decide por ti lo que no tenga regla. Con las skills, decide sin leerlas.', arreglo: 'Añade las reglas de abajo: valen también en este modo.' });
  }
  const vistasMal = new Set();
  for (const r of cfg.reglas) {
    if (r.sinEfecto && !vistasMal.has(r.lista + r.texto)) {
      vistasMal.add(r.lista + r.texto);
      problemas.push({ regla: 'regla-sin-efecto', motivo: `La regla "${limpio(r.texto)}" de "${r.lista}" (${r.ambito}) no hace lo que parece: ${r.sinEfecto}.`, arreglo: 'Corrígela o bórrala.' });
    }
  }
  return {
    proyecto: cfg.proyecto, ajustesUsuario: cfg.ajustesUsuario, modo, ambitoModo: modo === cfg.modo ? cfg.ambitoModo : null, notas: cfg.notas, conectoresApagados: cfg.conectoresApagados,
    conexiones: salida, problemas, propuesta: proponer(vivas),
  };
}

/** Reglas "ask": ganan a "allow" y valen en todos los modos, así que basta con añadirlas. */
function proponer(conexiones) {
  const ask = [];
  for (const c of conexiones) {
    if (c.listaCompleta) {
      const faltan = c.herramientas.filter((h) => (h.tipo !== 'lee' || h.contradiccion) && h.estado !== 'bloqueada' && !(h.estado === 'pregunta' && h.regla));
      const todas = c.herramientas.every((h) => h.tipo !== 'lee');
      if (faltan.length && todas) ask.push(`mcp__${c.clave}__*`);
      else ask.push(...faltan.map((h) => h.completo));
    } else if (!(c.resto.estado === 'bloqueada' && c.resto.regla) && !(c.resto.estado === 'pregunta' && c.resto.regla)) ask.push(`mcp__${c.clave}__*`);
    if (c.skills.estado === 'entra' || c.skills.estado === 'sin-regla') ask.push(`Skill(mcp__${c.clave}__*)`);
  }
  return ask.length ? { permissions: { ask } } : null;
}
