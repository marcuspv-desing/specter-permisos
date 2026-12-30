// Reglas de permisos de Claude Code aplicadas a herramientas MCP.
// Fuente: https://code.claude.com/docs/en/permissions y las comprobaciones de estudio/modos.

/** Nombre del servidor tal como aparece en las herramientas y en las reglas. */
export const normalizar = (nombre) => String(nombre).replace(/[^A-Za-z0-9_-]/g, '_');

const aRegExp = (glob) => new RegExp(`^${glob.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's');

/** Lee una regla. Devuelve null si no afecta a conexiones (Bash, Read...). */
export function leerRegla(texto, lista, ambito) {
  if (typeof texto !== 'string') return null;
  const m = /^([^()]*)(?:\((.*)\))?$/s.exec(texto.trim());
  if (!m) return null;
  const [, base, parametro] = m;
  const r = { texto: texto.trim(), lista, ambito, base, parametro: parametro ?? null, clase: 'herramienta', sinEfecto: null };
  if (base === 'Skill') return { ...r, clase: 'skill' };
  if (!base.startsWith('mcp__') && !base.includes('*')) return null;

  const servidor = base.startsWith('mcp__') ? base.slice(5).split('__')[0] : '';
  if (lista === 'allow') {
    if (!base.startsWith('mcp__') || servidor.includes('*') || !servidor) {
      r.sinEfecto = 'en "allow", el comodín solo vale después de mcp__servidor__; Claude Code la ignora';
    } else if (parametro != null) {
      r.sinEfecto = 'en "allow", las herramientas MCP no admiten paréntesis; Claude Code la ignora';
    }
  } else if (parametro != null && (base.includes('*') || !/^mcp__.+?__./.test(base))) {
    // Solo está documentado para una herramienta concreta.
    r.sinEfecto = 'los paréntesis solo están documentados para una herramienta concreta; no cuentes con esta regla';
  }
  if (!r.sinEfecto && servidor && /[^A-Za-z0-9_*-]/.test(servidor)) {
    r.sinEfecto = `el nombre debe escribirse con "_": mcp__${normalizar(servidor)}`;
  }
  return r;
}

const coincide = (regla, completo) => {
  if (regla.clase !== 'herramienta' || regla.sinEfecto) return false;
  if (completo.startsWith(`${regla.base}__`) && !regla.base.slice(5).includes('__')) return true;
  return aRegExp(regla.base).test(completo);
};

const POR_MODO = {
  default: ['pregunta', 'no hay regla, y el modo normal pregunta'],
  acceptEdits: ['pregunta', 'no hay regla, y este modo solo aprueba cambios en archivos'],
  auto: ['decide', 'no hay regla: en modo auto decide un clasificador, no tú'],
  dontAsk: ['bloqueada', 'no hay regla, y el modo dontAsk rechaza todo lo que tendría que preguntar'],
  bypassPermissions: ['entra', 'el modo bypassPermissions se salta las preguntas'],
};
export const MODOS = ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions'];

/**
 * Qué pasa cuando Claude quiere usar la herramienta.
 * estado: entra | decide | pregunta | bloqueada
 */
export function decidir({ completo, anotaciones, obligaPregunta }, reglas, modo) {
  const de = (lista) => reglas.filter((r) => r.lista === lista && coincide(r, completo));
  const cita = (r) => `regla "${r.texto}" (${r.ambito})`;
  const parciales = [...de('deny'), ...de('ask')].filter((r) => r.parametro != null).map((r) => ({ lista: r.lista, regla: r.texto }));
  const sale = (estado, motivo, regla = null) => ({ estado, motivo, regla: regla?.texto ?? null, parciales });

  const deny = de('deny').find((r) => r.parametro == null);
  if (deny) return sale('bloqueada', cita(deny), deny);

  const ask = de('ask').find((r) => r.parametro == null);
  if (ask) {
    return modo === 'dontAsk'
      ? sale('bloqueada', `${cita(ask)}; el modo dontAsk no pregunta: rechaza`, ask)
      : sale('pregunta', cita(ask), ask);
  }
  if (obligaPregunta) {
    return sale(modo === 'dontAsk' ? 'bloqueada' : 'pregunta', 'el servidor exige que lo confirmes tú');
  }
  if (modo === 'plan') {
    return anotaciones?.readOnlyHint === true
      ? sale('entra', 'en modo plan entra lo que el servidor declara de solo lectura')
      : sale('bloqueada', 'en modo plan solo entra lo que el servidor declara de solo lectura');
  }
  const allow = de('allow')[0];
  if (allow) return sale('entra', cita(allow), allow);
  return sale(...POR_MODO[modo]);
}

/** Reglas sobre las skills que entrega un servidor. */
export function decidirSkills(servidor, origen, reglas) {
  const toca = (r) => {
    if (r.sinEfecto) return false;
    if (r.clase === 'skill') return r.parametro == null || r.parametro === `mcp__${servidor}__*` || r.parametro === '*';
    // Documentado: denegar mcp__srv bloquea también sus skills. Nada equivalente se dice de ask ni allow.
    return r.lista === 'deny' && r.parametro == null && (r.base === `mcp__${servidor}` || r.base === `mcp__${servidor}__*` || r.base === 'mcp__*' || r.base === '*');
  };
  for (const [lista, estado] of [['deny', 'bloqueada'], ['ask', 'pregunta'], ['allow', 'entra']]) {
    const r = reglas.find((x) => x.lista === lista && toca(x));
    if (!r) continue;
    // Según la documentación, permitir skills no vale para conectores, .mcp.json ni plugins.
    if (lista === 'allow' && !['usuario', 'local', 'empresa'].includes(origen)) continue;
    return { estado, regla: r.texto };
  }
  return { estado: 'sin-regla', regla: null };
}
