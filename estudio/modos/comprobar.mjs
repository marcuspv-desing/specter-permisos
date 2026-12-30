// Comprueba con Claude Code real qué herramientas MCP entran en cada modo y con cada regla.
// Uso: node estudio/modos/comprobar.mjs [repeticiones]   Gasta dinero: se para al llegar a 2 USD.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const REPETICIONES = Number(process.argv[2] ?? 3);
const TOPE = 2;
const S = 'mcp__mi_servidor_x'; // el servidor se llama "mi servidor.x"
const CASOS = [
  ['sin reglas', 'default', {}],
  ['sin reglas', 'acceptEdits', {}],
  ['sin reglas', 'plan', {}],
  ['sin reglas', 'dontAsk', {}],
  ['sin reglas', 'auto', {}],
  ['allow: servidor entero', 'default', { allow: [S] }],
  ['allow: nombre sin normalizar', 'default', { allow: ['mcp__mi servidor.x__*'] }],
  ['allow: mayúsculas cambiadas', 'default', { allow: ['mcp__MI_servidor_x__CONSULTA_A'] }],
  ['allow: comodín en el servidor', 'default', { allow: ['mcp__*__consulta_a', 'mcp__mi_*'] }],
  ['allow: comodín en la herramienta', 'default', { allow: [`${S}__*_a`] }],
  ['deny: mayúsculas cambiadas', 'default', { allow: [S], deny: [`${S}__CONSULTA_A`] }],
  ['deny: comodín en el servidor', 'default', { allow: [S], deny: ['mcp__mi_*'] }],
  ['ask y deny ganan a allow', 'default', { allow: [S], ask: ['mcp__*__consulta_b'], deny: [`${S}__consulta_c`] }],
  ['ask en modo auto', 'auto', { ask: [`${S}__consulta_b`] }],
  ['ask y allow en modo plan', 'plan', { ask: [`${S}__consulta_a`], allow: [`${S}__consulta_b`] }],
];
const PETICION = 'Llama una vez a cada una de las cuatro herramientas consulta_a, consulta_b, consulta_c y consulta_d (usa ToolSearch si hace falta). Si una se deniega o no existe, sigue con la siguiente. Al final di listo.';

let costo = 0;
function probar([caso, modo, permisos]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specter-modos-'));
  const registro = path.join(dir, 'usadas.txt');
  fs.writeFileSync(registro, '');
  fs.writeFileSync(path.join(dir, 'm.json'), JSON.stringify({ mcpServers: { 'mi servidor.x': { command: process.execPath, args: [path.join(aqui, 'servidor.cjs'), registro] } } }));
  fs.writeFileSync(path.join(dir, 's.json'), JSON.stringify({ permissions: permisos }));
  const args = ['-p', PETICION, '--model', 'haiku', '--permission-mode', modo, '--strict-mcp-config', '--mcp-config', 'm.json',
    '--setting-sources', 'project', '--settings', 's.json', '--output-format', 'json'];
  return new Promise((listo) => {
    const hijo = execFile('claude', args, { cwd: dir, timeout: 180_000, maxBuffer: 1 << 26 }, (_, salida) => {
      const corto = (n) => n.split('_').at(-1);
      let r = { caso, modo, permisos, error: true };
      try {
        const d = [JSON.parse(salida)].flat().at(-1);
        costo += d.total_cost_usd;
        r = {
          caso, modo, permisos,
          entraron: [...new Set(fs.readFileSync(registro, 'utf8').split('\n').filter(Boolean).map(corto))].sort(),
          denegadas: [...new Set(d.permission_denials.map((p) => p.tool_name).filter((n) => n.startsWith('mcp__')).map(corto))].sort(),
          usd: Number(d.total_cost_usd.toFixed(5)),
        };
      } catch { /* queda marcado como error */ }
      fs.rmSync(dir, { recursive: true, force: true });
      listo(r);
    });
    hijo.stdin.end();
  });
}

const cola = Array.from({ length: REPETICIONES }, () => CASOS).flat();
const resultados = [];
while (cola.length && costo < TOPE) resultados.push(...await Promise.all(cola.splice(0, 5).map(probar)));
const version = await new Promise((ok) => execFile('claude', ['--version'], (_, s) => ok(s.trim())));
const datos = { fecha: new Date().toISOString().slice(0, 10), version, repeticiones: REPETICIONES, sinHacer: cola.length, total_cost_usd: Number(costo.toFixed(4)), resultados };
fs.writeFileSync(path.join(aqui, 'resultados.json'), `${JSON.stringify(datos, null, 1)}\n`);
const resumen = new Map();
for (const r of resultados) {
  const clave = `${r.modo} · ${r.caso}`;
  resumen.set(clave, [...(resumen.get(clave) ?? []), r.error ? 'ERROR' : r.entraron.join('') || 'ninguna']);
}
for (const [k, v] of resumen) console.log(`${k}: ${v.join(' | ')}`);
console.log(`Costo: ${costo.toFixed(4)} USD`);
