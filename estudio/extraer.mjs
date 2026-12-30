// Lee el JavaScript de un paquete, sin ejecutarlo, y busca las herramientas MCP que registra.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'acorn';
import { simple, base as BASE } from 'acorn-walk';

const MAX_ARCHIVO = 15e6;
const OMITIR = /(^|\/)(node_modules|test|tests|__tests__|examples?|docs?|coverage)(\/|$)|\.(test|spec|min)\.[cm]?js$/i;

function* archivos(dir, rel = '') {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (OMITIR.test(r)) continue;
    if (e.isDirectory()) yield* archivos(dir, r); // los enlaces simbólicos no son ni carpeta ni archivo
    else if (e.isFile() && /\.[cm]?js$/.test(e.name)) yield r;
  }
}

function analizar(codigo) {
  for (const sourceType of ['module', 'script']) {
    try { return parse(codigo, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true }); } catch { /* prueba el otro */ }
  }
  return null;
}

const clave = (p) => (p.type === 'Property' && !p.computed ? p.key.name ?? p.key.value : undefined);
const propiedad = (o, n) => o.properties.find((p) => clave(p) === n);

export function extraer(dir) {
  const arboles = [];
  let ilegibles = 0;
  let servidorMcp = false; // señales de que el paquete ofrece herramientas MCP, y no de otro tipo
  for (const f of archivos(dir)) {
    const ruta = path.join(dir, f);
    if (fs.statSync(ruta).size > MAX_ARCHIVO) { ilegibles++; continue; }
    const codigo = fs.readFileSync(ruta, 'utf8');
    servidorMcp ||= /ListToolsRequestSchema|McpServer\b|FastMCP|['"`]tools\/list['"`]/.test(codigo);
    const arbol = analizar(codigo);
    if (arbol) arboles.push(arbol); else ilegibles++;
  }

  // Constantes: primero las del archivo; si no están, las de otro archivo cuando solo hay una con ese nombre.
  const globales = new Map();
  const porArbol = new Map();
  for (const a of arboles) {
    const propias = new Map();
    simple(a, { VariableDeclarator(n) {
      if (n.id.type !== 'Identifier' || !n.init) return;
      const anota = (m) => m.set(n.id.name, m.has(n.id.name) ? null : n.init); // repetida: ambigua
      anota(propias); anota(globales);
    } }, BASE);
    porArbol.set(a, propias);
  }

  const herramientas = [];
  const usados = new Set(); // objetos de anotaciones que ya pertenecen a una herramienta
  const todosLosAvisos = new Set();
  for (const a of arboles) {
    const resolver = (n, tope = 8) => {
      if (!n || tope === 0) return null;
      if (n.type === 'Identifier') {
        const propias = porArbol.get(a);
        return resolver(propias.has(n.name) ? propias.get(n.name) : globales.get(n.name), tope - 1);
      }
      if (n.type === 'MemberExpression' && !n.computed) {
        const o = resolver(n.object, tope - 1);
        return o?.type === 'ObjectExpression' ? resolver(propiedad(o, n.property.name)?.value, tope - 1) : null;
      }
      if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.property.name === 'freeze') return resolver(n.arguments[0], tope - 1);
      return n;
    };
    const texto = (n) => {
      const r = resolver(n);
      if (r?.type === 'Literal' && typeof r.value === 'string') return r.value;
      if (r?.type === 'TemplateLiteral' && !r.expressions.length) return r.quasis[0].value.cooked;
      return null;
    };
    const logico = (n) => {
      const r = resolver(n);
      if (r?.type === 'Literal' && typeof r.value === 'boolean') return r.value;
      if (r?.type === 'UnaryExpression' && r.operator === '!' && r.argument.type === 'Literal') return !r.argument.value; // !0 y !1
      return 'dudoso';
    };
    /** null = no declara; { dudoso: true } = declara algo que no se pudo leer. */
    const anotaciones = (n) => {
      if (!n) return null;
      const r = resolver(n);
      if (r?.type !== 'ObjectExpression') return { dudoso: true };
      const s = {};
      usados.add(r);
      for (const p of r.properties) {
        if (p.type === 'SpreadElement') Object.assign(s, anotaciones(p.argument));
        else if (/Hint$/.test(clave(p) ?? '')) s[clave(p)] = logico(p.value);
      }
      return s;
    };
    const guardar = (nombre, nota, forma) => herramientas.push({ nombre: texto(nombre), anotaciones: anotaciones(nota), forma });
    const pareceAnotacion = (n) => {
      const r = resolver(n);
      return r?.type === 'ObjectExpression' && r.properties.some((p) => /^(readOnly|destructive|idempotent|openWorld)Hint$/.test(clave(p) ?? ''));
    };

    const enAddTool = new Set();
    simple(a, {
      CallExpression(n) {
        if (n.callee.type === 'MemberExpression' && n.callee.property.name === 'addTool') enAddTool.add(resolver(n.arguments[0]));
      },
      ObjectExpression(n) {
        // Los esquemas de la propia librería (z.boolean()) no son declaraciones.
        if (n.properties.some((p) => /^(readOnly|destructive)Hint$/.test(clave(p) ?? '') && !['CallExpression', 'ObjectExpression'].includes(p.value.type))) todosLosAvisos.add(n);
      },
      AssignmentExpression(n) {
        if (/^(readOnly|destructive)Hint$/.test(n.left.property?.name ?? '')) todosLosAvisos.add(n);
      },
    }, BASE);
    simple(a, {
      CallExpression(n) {
        const m = n.callee.type === 'MemberExpression' && !n.callee.computed ? n.callee.property.name : null;
        const [uno, dos] = n.arguments;
        const ultimo = resolver(n.arguments.at(-1));
        if (m === 'registerTool' && n.arguments.length >= 3) {
          const cfg = resolver(dos);
          const esObjeto = cfg?.type === 'ObjectExpression';
          const p = esObjeto ? propiedad(cfg, 'annotations') : null;
          const abierto = !esObjeto || (!p && cfg.properties.some((x) => x.type === 'SpreadElement'));
          herramientas.push({ nombre: texto(uno), anotaciones: p ? anotaciones(p.value) : abierto ? { dudoso: true } : null, forma: 'registerTool' });
        } else if (m === 'tool' && n.arguments.length >= 2 && texto(uno) !== null && /Function/.test(ultimo?.type ?? '')) {
          guardar(uno, n.arguments.slice(1, -1).find(pareceAnotacion), 'tool');
        } else if (/regist|addtool/i.test(m ?? n.callee.name ?? '') && !/prompt|resource/i.test(m ?? n.callee.name)) {
          // Funciones propias que envuelven a registerTool: (servidor?, "nombre", { description, ... }, función)
          const i = n.arguments.findIndex((x) => texto(x) !== null);
          const cfg = i >= 0 && i <= 1 ? resolver(n.arguments[i + 1]) : null;
          if (cfg?.type === 'ObjectExpression' && propiedad(cfg, 'description') && ['inputSchema', 'annotations', 'title'].some((c) => propiedad(cfg, c)) && n.arguments[i + 2]) {
            guardar(n.arguments[i], propiedad(cfg, 'annotations')?.value, 'envuelta');
          }
        }
      },
      ObjectExpression(n) {
        const nombre = propiedad(n, 'name');
        const forma = ['inputSchema', 'parameters', 'input_schema'].find((c) => propiedad(n, c));
        // La descripción puede venir dentro de un "...".
        if (!nombre || !forma || !(propiedad(n, 'description') || n.properties.some((p) => p.type === 'SpreadElement'))) return;
        // "parameters" también lo usan otros sistemas: solo vale dentro de addTool (FastMCP).
        if (forma === 'parameters' && !enAddTool.has(n)) return;
        if (forma === 'input_schema') return; // formato de la API de Claude, no de MCP
        const nota = propiedad(n, 'annotations')?.value;
        const objetos = n.properties.filter((p) => p.type === 'SpreadElement').map((p) => resolver(p.argument)).filter((o) => o?.type === 'ObjectExpression');
        guardar(nombre.value, nota ?? objetos.map((o) => propiedad(o, 'annotations')?.value).find(Boolean), forma);
      },
    }, BASE);
  }

  // El mismo nombre puede salir en varias compilaciones (cjs y esm): cuenta una vez, con lo mejor declarado.
  const unicas = new Map();
  let sinNombre = 0;
  for (const h of herramientas) {
    if (h.nombre === null) { sinNombre++; continue; }
    const previa = unicas.get(h.nombre);
    if (!previa || (!previa.anotaciones && h.anotaciones) || (previa.anotaciones?.dudoso && h.anotaciones && !h.anotaciones.dudoso)) unicas.set(h.nombre, h);
  }
  // Si el paquete tiene anotaciones que no se pudieron unir a una herramienta, no se puede decir "no declara".
  const sueltas = [...todosLosAvisos].filter((n) => !usados.has(n)).length;
  if (sueltas) for (const h of unicas.values()) if (!h.anotaciones) h.anotaciones = { dudoso: true };
  return { servidorMcp, avisosSueltos: sueltas, herramientas: [...unicas.values()], sinNombre, archivos: arboles.length, ilegibles };
}
