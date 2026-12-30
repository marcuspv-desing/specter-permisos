// Convierte el resultado en texto para una persona no técnica.
import { TIPOS } from './clasificar.js';

const ORIGEN = {
  local: 'tuya, solo en este proyecto', proyecto: 'viene con el proyecto', usuario: 'tuya, en todos tus proyectos', plugin: 'la trae un plugin',
  empresa: 'la pone tu empresa', conector: 'conector de claude.ai', 'sesión': 'vista en la sesión', 'solo en reglas': 'solo aparece en tus reglas',
};
export const NOMBRE_MODO = {
  default: 'normal (pregunta antes)', acceptEdits: 'acceptEdits (aprueba solo cambios de archivos)', plan: 'plan (planificar sin cambiar)',
  auto: 'auto (decide un clasificador)', dontAsk: 'dontAsk (rechaza sin preguntar)', bypassPermissions: 'bypassPermissions (sin preguntas)',
};
const ESTADOS = [
  ['entra', 'ENTRA SIN PREGUNTARTE'], ['decide', 'DECIDE CLAUDE, NO TÚ'], ['pregunta', 'TE PREGUNTA ANTES'], ['bloqueada', 'BLOQUEADO'],
];
const ROTULO = { borra: 'Borra', ejecuta: 'Ejecuta', 'envía': 'Envía', modifica: 'Cambia', desconocida: 'No se sabe', lee: 'Lee' };
export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const lista = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

function arranque(a) {
  if (a.donde === 'equipo') return `Arranca en tu equipo: ${a.programa}${a.ocultos ? ` (${plural(a.ocultos, 'argumento oculto', 'argumentos ocultos')})` : ''}`;
  if (a.donde === 'internet') return `Se conecta por internet a: ${a.dominio}`;
  return 'No se sabe cómo se conecta';
}

function envolver(prefijo, elementos, ancho = 100) {
  const lineas = [];
  let actual = prefijo;
  for (const [i, e] of elementos.entries()) {
    const trozo = e + (i < elementos.length - 1 ? ', ' : '');
    if (actual.length + trozo.length > ancho && actual.trim() && lineas.length + actual.length > prefijo.length) {
      lineas.push(actual.trimEnd());
      actual = ' '.repeat(prefijo.length);
    }
    actual += trozo;
  }
  return [...lineas, actual];
}

function bloqueConexion(c) {
  const estado = c.estado === 'apagada' ? ' · APAGADA' : c.estado === 'pendiente' ? ' · PENDIENTE DE QUE LA APRUEBES' : '';
  const l = [`${c.nombre}  [${ORIGEN[c.origen]}${estado}]`];
  if (c.arranque) {
    l.push(`  ${arranque(c.arranque)}`);
    if (c.arranque.guarda.length) l.push(...envolver('  Recibe datos que no se muestran: ', c.arranque.guarda));
    if (c.arranque.aviso) l.push(`  ${c.arranque.aviso}`);
  }
  if (c.tapa.length) l.push(`  Se usa esta y no la del mismo nombre que ${lista(c.tapa.map((o) => ORIGEN[o]))}.`);
  for (const o of c.otras ?? []) l.push(`  Hay otra con el mismo nombre (${ORIGEN[o.origen]}, ${o.estado}). ${arranque(o.arranque)}`);
  if (c.estado === 'apagada') return [...l, '  Claude no puede usarla.'];

  const hay = TIPOS.filter((t) => t !== 'desconocida' && c.herramientas.some((h) => h.tipo === t && h.estado !== 'bloqueada'));
  if (hay.length) l.push(`  En pocas palabras: ${lista(hay.map((t) => ({ borra: 'borra', ejecuta: 'ejecuta órdenes', 'envía': 'envía o publica', modifica: 'cambia cosas', lee: 'lee' }[t])))}.`);
  const dudas = c.herramientas.filter((h) => h.tipo === 'desconocida' && h.estado !== 'bloqueada').length;
  if (dudas) l.push(`  ${dudas === 1 ? 'Hay 1 herramienta que no se sabe qué hace' : `Hay ${dudas} herramientas que no se sabe qué hacen`}: trátalas con cuidado.`.replace('hace: trátalas', 'hace: trátala'));
  if (!c.listaCompleta) {
    const cola = { entra: 'ENTRA SIN PREGUNTARTE', decide: 'DECIDE CLAUDE, NO TÚ', pregunta: 'te pregunta antes', bloqueada: 'está bloqueado' }[c.resto.estado];
    l.push(c.herramientas.length
      ? '  Solo se conocen las herramientas que nombran tus reglas. Puede haber más.'
      : '  No se sabe qué herramientas ofrece: tus archivos no lo dicen.');
    l.push(`  Lo que no se conoce: ${cola}. Motivo: ${c.resto.motivo}.`);
  }
  for (const [clave, titulo] of ESTADOS) {
    const hs = c.herramientas.filter((h) => h.estado === clave);
    if (!hs.length) continue;
    l.push(`  ${titulo}`);
    for (const t of TIPOS) {
      const de = hs.filter((h) => h.tipo === t);
      if (de.length) l.push(...envolver(`    ${ROTULO[t].padEnd(12)}`, de.map((h) => h.nombre + (h.seguro || t === 'desconocida' ? '' : ' (?)'))));
    }
    const motivos = [...new Set(hs.map((h) => h.motivo))];
    l.push(`    Motivo: ${motivos.slice(0, 3).join('; ')}${motivos.length > 3 ? `; y ${motivos.length - 3} más` : ''}.`);
  }
  const partes = c.herramientas.flatMap((h) => h.parciales);
  for (const p of partes) l.push(`  Además, "${p.regla}" ${p.lista === 'deny' ? 'bloquea' : 'hace preguntar en'} algunos casos según sus datos.`);
  if (c.skills.estado !== 'sin-regla') l.push(`  Skills de esta conexión: ${{ bloqueada: 'bloqueadas', pregunta: 'preguntan antes', entra: 'ENTRAN SIN PREGUNTARTE' }[c.skills.estado]} (regla "${c.skills.regla}").`);
  return l;
}

export function comoTexto(r) {
  const l = [`specter-permisos: ${plural(r.conexiones.length, 'conexión', 'conexiones')}, modo ${NOMBRE_MODO[r.modo]}`, ''];
  for (const c of r.conexiones) l.push(...bloqueConexion(c), '');
  if (!r.conexiones.length) l.push('No hay conexiones en tus archivos locales.', '');

  if (r.problemas.length) {
    l.push('QUÉ VIGILAR');
    for (const p of r.problemas) l.push(`  [${p.regla}] ${p.motivo}`, `    Arreglo: ${p.arreglo}`);
    l.push('');
  }
  if (r.propuesta) {
    l.push('REGLAS PROPUESTAS', '  Hacen que Claude te pregunte antes. No se ha cambiado ningún archivo.',
      `  Añádelas a ${r.ajustesUsuario} sin borrar lo que ya tengas:`, '',
      ...JSON.stringify(r.propuesta, null, 2).split('\n').map((x) => `  ${x}`), '');
  }
  l.push('TEN EN CUENTA');
  for (const n of r.notas) l.push(`  - ${n}`);
  if (r.conexiones.some((c) => c.herramientas.length)) l.push('  - Borra, envía, lee... se deduce del nombre y de lo que declara el servidor. No demuestra lo que hace. (?) = menos seguro.');
  if (r.conectoresApagados) l.push('  - Los conectores de claude.ai están apagados en tus ajustes.');
  else if (!r.conexiones.some((c) => c.origen === 'conector' || c.origen === 'sesión')) l.push('  - Los conectores de claude.ai no aparecen en estos archivos. Para incluirlos, usa la skill desde Claude Code.');
  if (r.conexiones.length) l.push('  - Una conexión también puede entregar skills (instrucciones para Claude) y cambiarlas cuando quiera. Aquí no se ven.');
  l.push('  - No se ven las reglas dadas al arrancar Claude Code ni las que aceptes solo durante una sesión.');
  l.push('', r.problemas.length ? `${plural(r.problemas.length, 'aviso', 'avisos')}.` : 'Sin avisos. Eso no demuestra que una conexión sea segura.');
  return l.join('\n');
}
