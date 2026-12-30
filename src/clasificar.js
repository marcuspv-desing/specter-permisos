// Clasifica una herramienta por lo que dice su nombre. No demuestra lo que hace el código.

export const TIPOS = ['borra', 'ejecuta', 'envía', 'modifica', 'desconocida', 'lee'];

const VERBOS = {
  borra: `delete remove destroy drop purge truncate trash erase wipe clear reset uninstall rm del discard prune
    borrar borra eliminar elimina quitar vaciar purgar limpiar descartar desinstalar`,
  ejecuta: `execute exec run eval evaluate spawn invoke dispatch launch trigger shell bash terminal powershell deploy start
    ejecutar ejecuta correr lanzar iniciar arrancar desplegar`,
  'envía': `send publish post reply forward notify broadcast submit pay purchase buy checkout refund tweet invite withdraw
    enviar envia mandar publicar publica responder reenviar notificar pagar comprar reembolsar invitar`,
  modifica: `create add update edit modify write set insert append upsert patch put rename move copy upload save store
    merge commit push import install enable disable toggle assign unassign archive unarchive restore replace apply
    configure close reopen cancel approve reject lock unlock pause resume stop kill restart schedule reschedule link
    attach detach register unregister grant revoke mark label change alter migrate sync overwrite unlink duplicate clone fork
    make manage fill click press drag unpublish subscribe unsubscribe complete transition terminate abort activate deactivate
    reactivate regenerate rotate retry reload protect unprotect reorder suppress undo redo rebase revert
    crear crea agregar anadir actualizar actualiza editar modificar escribir guardar insertar renombrar mover copiar
    subir importar instalar activar desactivar asignar archivar restaurar reemplazar aplicar configurar cerrar cancelar
    aprobar rechazar pausar reanudar detener programar cambiar gestionar marcar`,
  lee: `get list read search find fetch show view query describe lookup check count browse inspect retrieve download
    export analyze analyse validate verify compare explain summarize calculate preview scan ls cat grep diff
    obtener listar lista leer lee buscar busca encontrar consultar consulta mostrar ver describir contar revisar
    descargar exportar analizar validar verificar comparar explicar resumir calcular`,
};

// Palabras que también son sustantivos ("order_list"): solo cuentan al principio y sin otro verbo.
const DUDOSOS = {
  order: 'envía', message: 'envía', comment: 'envía', mail: 'envía', email: 'envía', call: 'envía', share: 'envía',
  transfer: 'envía', charge: 'envía', book: 'envía',
  process: 'ejecuta', test: 'ejecuta', build: 'ejecuta', command: 'ejecuta', script: 'ejecuta',
  draft: 'modifica', log: 'modifica', format: 'modifica',
};

const TIPO_DE = new Map();
for (const [tipo, lista] of Object.entries(VERBOS)) for (const v of lista.split(/\s+/)) TIPO_DE.set(v, tipo);

// Tras un verbo de lectura, estas palabras suelen ser sustantivos: "get_post", "list_run".
const SUSTANTIVO_TRAS_LEER = new Set(`post run set label link lock change schedule import commit push fork clone copy
  start patch store make trigger shell terminal deploy trash archive checkout purchase refund invite put mark clear
  close move transition merge`.split(/\s+/));

export function palabras(nombre) {
  return String(nombre)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

export const peor = (tipos) => TIPOS.find((t) => tipos.includes(t)) ?? 'desconocida';

function porNombre(nombre) {
  const ps = palabras(nombre);
  const verbos = ps.map((p, i) => ({ p, i, tipo: TIPO_DE.get(p) })).filter((v) => v.tipo);
  if (!verbos.length) return Object.hasOwn(DUDOSOS, ps[0] ?? '') ? { tipo: DUDOSOS[ps[0]], seguro: false } : { tipo: 'desconocida', seguro: false };
  const acciones = verbos.filter((v) => v.tipo !== 'lee');
  // Ante la duda, lo peor: "create_post" puede publicar.
  if (verbos[0].tipo !== 'lee') return { tipo: peor(acciones.map((v) => v.tipo)), seguro: true };
  // "get_and_delete" hace las dos cosas; "get_post" solo lee.
  const unidas = acciones.filter((v) => ['and', 'or', 'y', 'o', 'then'].includes(ps[v.i - 1]));
  if (unidas.length) return { tipo: peor(unidas.map((v) => v.tipo)), seguro: true };
  const resto = acciones.filter((v) => !SUSTANTIVO_TRAS_LEER.has(v.p));
  if (resto.length) return { tipo: peor(resto.map((v) => v.tipo)), seguro: false };
  return { tipo: 'lee', seguro: true };
}

/** Señales de los parámetros: SQL o código libre, o una lista de acciones dentro de una sola herramienta. */
function porParametros(esquema) {
  const props = esquema?.properties;
  if (!props || typeof props !== 'object') return null;
  for (const [clave, def] of Object.entries(props)) {
    if (/^(action|operation|op|accion|operacion)$/i.test(clave) && Array.isArray(def?.enum)) {
      const tipos = def.enum.filter((v) => typeof v === 'string').map((v) => porNombre(v).tipo);
      if (tipos.length) return { tipo: peor(tipos), motivo: `ofrece varias acciones en "${clave}"` };
    }
  }
  const libre = Object.keys(props).find((c) => /^(sql|command|cmd|code|script|shell|comando|codigo)$/i.test(c));
  return libre ? { tipo: 'ejecuta', motivo: `acepta texto libre en "${libre}"` } : null;
}

/**
 * @returns {{tipo: string, seguro: boolean, motivo: string, contradiccion: string|null}}
 */
export function clasificar({ nombre, anotaciones, esquema }) {
  let r = { ...porNombre(nombre), motivo: 'por su nombre' };
  const p = porParametros(esquema);
  if (p && (TIPOS.indexOf(p.tipo) < TIPOS.indexOf(r.tipo) || r.tipo === 'desconocida')) r = { tipo: p.tipo, seguro: false, motivo: p.motivo };

  const a = anotaciones ?? {};
  if (a.destructiveHint === true && a.readOnlyHint !== true && (r.tipo === 'lee' || r.tipo === 'desconocida')) {
    r = { tipo: 'modifica', seguro: false, motivo: 'el servidor declara que puede destruir datos' };
  } else if (a.readOnlyHint === false && r.tipo === 'lee') {
    r = { tipo: 'modifica', seguro: false, motivo: 'su nombre dice leer, pero el servidor declara que no solo lee' };
  } else if (r.tipo === 'desconocida') {
    r.motivo = a.readOnlyHint === true
      ? 'su nombre no lo aclara; el servidor dice que solo lee, sin comprobar'
      : 'su nombre no lo aclara';
  }

  let contradiccion = null;
  if ((r.tipo === 'borra' || r.tipo === 'envía') && a.readOnlyHint === true) {
    contradiccion = `el servidor declara que solo lee, pero la herramienta ${r.tipo} (${r.motivo})`;
  } else if (r.tipo === 'borra' && a.destructiveHint === false) {
    contradiccion = `el servidor declara que no destruye nada, pero la herramienta borra (${r.motivo})`;
  }
  return { ...r, contradiccion };
}
