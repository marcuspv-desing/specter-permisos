import fs from 'node:fs';
import path from 'node:path';
import { leerConfiguracion, ErrorDeUso } from './config.js';
import { leerHerramientas } from './herramientas.js';
import { pedirHerramientas, ErrorDeConexion } from './conectar.js';
import { revisar } from './revisar.js';
import { comoTexto } from './informe.js';
import { limpio, resumirComando, resumirUrl } from './ocultar.js';
import { MODOS } from './reglas.js';

const AYUDA = `specter-permisos: qué puede hacer cada conexión de tu Claude Code y qué entra sin preguntarte.

Uso:
  specter-permisos [explicar] [carpeta]   Explica las conexiones de ese proyecto y las tuyas
  specter-permisos reglas [carpeta]       Muestra solo las reglas propuestas, en JSON

Opciones:
  --herramientas <archivo|->  Lista de herramientas (mcp__servidor__nombre), una por línea o en JSON
  --modo <modo>               Explica otro modo: ${MODOS.join(', ')}
  --conectar <conexión> --yes Arranca esa conexión para pedirle su lista. ES CÓDIGO AJENO
  --limite <segundos>         Espera máxima de --conectar (30)
  --json                      Salida para programas
  --ayuda, --version

Sin --conectar no usa la red ni arranca nada. Nunca modifica archivos.
Códigos de salida: 0 sin avisos, 1 con avisos, 2 error de la herramienta.`;

function leerArgumentos(args) {
  const o = { orden: 'explicar', ruta: null, conectar: [], limite: 30 };
  const lista = [...args];
  if (['explicar', 'reglas'].includes(lista[0])) o.orden = lista.shift();
  const valor = (a) => {
    const v = lista.shift();
    if (v === undefined || (v.startsWith('-') && v !== '-')) throw new ErrorDeUso(`Falta el valor de ${a}.`);
    return v;
  };
  while (lista.length) {
    const a = lista.shift();
    if (a === '--json') o.json = true;
    else if (a === '--yes') o.yes = true;
    else if (a === '--ayuda' || a === '--help' || a === '-h') o.ayuda = true;
    else if (a === '--version') o.version = true;
    else if (a === '--herramientas') o.herramientas = valor(a);
    else if (a === '--conectar') o.conectar.push(valor(a));
    else if (a === '--modo') {
      o.modo = valor(a);
      if (!MODOS.includes(o.modo)) throw new ErrorDeUso(`Modo desconocido. Usa uno de estos: ${MODOS.join(', ')}.`);
    } else if (a === '--limite') {
      o.limite = Number(valor(a));
      if (!(o.limite > 0 && o.limite <= 600)) throw new ErrorDeUso('--limite debe ser un número entre 1 y 600.');
    } else if (a.startsWith('-')) throw new ErrorDeUso(`Opción desconocida: ${limpio(a.split('=')[0], 40)}. Usa --ayuda.`);
    else if (o.ruta === null) o.ruta = a;
    else throw new ErrorDeUso('Solo se admite una carpeta.');
  }
  return o;
}

export async function principal(args, { salida = process.stdout, error = process.stderr, entorno = process.env, gestionada } = {}) {
  const di = (t) => salida.write(`${t}\n`);
  const avisa = (t) => error.write(`${t}\n`);
  try {
    const o = leerArgumentos(args);
    if (o.ayuda) { di(AYUDA); return 0; }
    if (o.version) { di(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); return 0; }
    const cfg = leerConfiguracion(path.resolve(o.ruta ?? '.'), { entorno, gestionada });

    let lista = [];
    if (o.herramientas) {
      let texto;
      try {
        texto = fs.readFileSync(o.herramientas === '-' ? 0 : o.herramientas, 'utf8');
      } catch (e) {
        throw new ErrorDeUso(`No se puede leer la lista de herramientas (${e.code}).`);
      }
      const leida = leerHerramientas(texto);
      if (!leida.herramientas.length) throw new ErrorDeUso('La lista no contiene ninguna herramienta con la forma mcp__servidor__nombre.');
      lista = leida.herramientas;
      if (leida.ignoradas) cfg.notas.push(`De la lista se ignoró lo que no es de una conexión (${leida.ignoradas}).`);
    }

    const completas = new Set();
    if (o.conectar.length) {
      const elegidos = o.conectar.map((n) => {
        const s = cfg.servidores.find((x) => x.nombre === n && x.estado === 'activa') ?? cfg.servidores.find((x) => x.nombre === n);
        if (!s) throw new ErrorDeUso(`No hay ninguna conexión llamada "${limpio(n, 60)}" en tus archivos.`);
        if (s.estado === 'apagada') throw new ErrorDeUso(`La conexión "${limpio(n, 60)}" está apagada.`);
        return s;
      });
      avisa('ATENCIÓN: conectarse arranca o llama a código ajeno, con tus permisos y tus claves. Puede tener efectos.');
      for (const s of elegidos) {
        const donde = s.def.command ? `arranca ${resumirComando(s.def.command, s.def.args).programa}` : `llama a ${resumirUrl(s.def.url)}`;
        avisa(`  ${limpio(s.nombre)}: ${donde}${s.estado === 'pendiente' ? ' (viene con el proyecto y aún no la has aprobado)' : ''}`);
      }
      if (!o.yes) { avisa('No se ha arrancado nada. Si te fías, repite la orden con --yes.'); return 2; }
      for (const s of elegidos) {
        try {
          const hs = await pedirHerramientas(s, { entorno, carpeta: cfg.proyecto, limite: o.limite });
          const nuevas = new Set(hs.map((h) => h.completo));
          lista = [...lista.filter((h) => !nuevas.has(h.completo)), ...hs];
          completas.add(s.clave);
        } catch (e) {
          if (e instanceof ErrorDeConexion) throw new ErrorDeUso(`La conexión "${limpio(s.nombre)}" ${e.message}.`);
          throw e;
        }
      }
    }

    const r = revisar(cfg, { lista, completas, modo: o.modo });
    if (o.orden === 'reglas') di(JSON.stringify(r.propuesta ?? {}, null, 2));
    else if (o.json) di(JSON.stringify(r, null, 2));
    else di(comoTexto(r));
    return r.problemas.length ? 1 : 0;
  } catch (e) {
    if (e instanceof ErrorDeUso) avisa(`Error: ${e.message}`);
    // Un fallo inesperado puede citar la configuración: solo se dice el tipo.
    else avisa(`Error interno (${e?.name ?? 'desconocido'}). No se muestra el detalle porque podría contener claves.`);
    return 2;
  }
}
