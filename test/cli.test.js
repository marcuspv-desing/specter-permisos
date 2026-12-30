import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { preparar, escribir, correr } from './ayuda.js';
import { resumirComando, resumirUrl, limpio } from '../src/ocultar.js';
import { leerHerramientas } from '../src/herramientas.js';

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SERVIDOR = path.join(RAIZ, 'estudio', 'modos', 'servidor.cjs');

test('nunca enseña argumentos, rutas ni usuarios que puedan ser claves', () => {
  const p = (c, a) => resumirComando(c, a).programa;
  assert.equal(p('npx', ['-y', '@a/b@1.2.3', '--key', 'X']), 'npx @a/b@1.2.3');
  assert.equal(p('npx', ['--key', 'secreto', 'paquete']), 'npx');
  assert.equal(p('node', ['/ruta/servidor.js']), 'node servidor.js');
  assert.equal(p('programa', ['secreto']), 'programa');
  assert.equal(p('npx', ['ghp_abc']), 'npx');
  assert.equal(p('npx', ['postgres://u:c@h/d']), 'npx');
  assert.equal(p('KEY=secreto npx x', []), 'un comando (oculto)');
  assert.equal(p('C:\\x\\npx.cmd', ['paquete']), 'npx.cmd paquete');
  assert.equal(resumirUrl('https://u:c@h.example:8080/s/clave?k=1'), 'h.example');
  assert.equal(resumirUrl('https://${CLAVE:-secreto}/x'), 'una dirección (oculta)');
  assert.equal(resumirUrl('secreto'), 'una dirección (oculta)');
});
test('quita códigos de terminal de los nombres ajenos', () => assert.doesNotMatch(limpio('a\u001b[31mb\u202Ec\nd'), /[\u001b\u202E\n]/));

test('un JSON roto da 2 y no enseña su contenido', async (t) => {
  const r = preparar(t);
  escribir(path.join(r.casa, '.claude.json'), '{"mcpServers": CLAVE-FALSA');
  const s = await correr(r);
  assert.equal(s.codigo, 2);
  assert.doesNotMatch(s.salida + s.error, /CLAVE-FALSA/);
});
test('entradas raras no rompen la herramienta', async (t) => {
  const r = preparar(t);
  escribir(path.join(r.casa, '.claude.json'), { mcpServers: { a: null, b: [], c: {}, d: { url: 'x' }, e: { command: 5, args: 'x' } }, projects: [] });
  escribir(path.join(r.casa, '.claude/settings.json'), { permissions: { allow: 'x', deny: [null, 5], ask: {}, defaultMode: 'raro' }, enabledPlugins: { 'x@y': true } });
  const s = await correr(r);
  assert.equal(s.error, '');
  assert.equal(s.codigo, 0);
});
test('uso incorrecto da 2', async (t) => {
  const r = preparar(t);
  for (const a of [['--nada'], ['--modo', 'x'], ['--modo'], ['--herramientas', '/no/existe'], ['--conectar', 'nadie'], ['otra-carpeta']]) assert.equal((await correr(r, a)).codigo, 2, a.join(' '));
});
test('CLAUDE_CONFIG_DIR mueve también .claude.json', async (t) => {
  const r = preparar(t);
  escribir(path.join(r.casa, '.claude.json'), { mcpServers: { vieja: { command: 'x' } } });
  escribir(path.join(r.dir, 'otra/.claude.json'), { mcpServers: { nueva: { command: 'x' } } });
  const s = await correr(r, [], { CLAUDE_CONFIG_DIR: path.join(r.dir, 'otra') });
  assert.match(s.salida, /nueva/);
  assert.doesNotMatch(s.salida, /vieja/);
});
test('desde una subcarpeta encuentra .mcp.json y las conexiones de la raíz', async (t) => {
  const r = preparar(t);
  escribir(path.join(r.casa, '.claude.json'), { projects: { [r.proyecto]: { mcpServers: { local1: { command: 'x' } } } } });
  escribir(path.join(r.proyecto, '.mcp.json'), { mcpServers: { arriba: { command: 'x' } } });
  const sub = path.join(r.proyecto, 'sub');
  fs.mkdirSync(sub);
  const s = await correr({ ...r, proyecto: sub });
  assert.match(s.salida, /local1/);
  assert.match(s.salida, /arriba/);
});
test('"reglas" devuelve JSON que resuelve los avisos al aplicarlo', async (t) => {
  const r = preparar(t, '01-servidor-entero-permitido');
  const s = await correr({ ...r, proyecto: r.proyecto }, ['reglas']);
  const ask = JSON.parse(s.salida).permissions.ask;
  const ruta = path.join(r.casa, '.claude/settings.json');
  const ajustes = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  escribir(ruta, { permissions: { ...ajustes.permissions, ask } });
  const d = await correr(r, ['--json']);
  assert.equal(d.codigo, 0);
  assert.equal(JSON.parse(d.salida).propuesta, null);
});
test('lee listas en texto, con adornos, y en JSON', () => {
  const l = (x) => leerHerramientas(x).herramientas.map((h) => h.completo);
  assert.deepEqual(l('- `mcp__a__b`\n* mcp__a__c, Bash\r\nmcp__a__b'), ['mcp__a__b', 'mcp__a__c']);
  assert.deepEqual(l('{"tools":[{"name":"mcp__a__b"},{"x":1},null]}'), ['mcp__a__b']);
  assert.deepEqual(l('mcp__a__b; rm -rf /\nmcp__a'), []);
});

test('sin --conectar no arranca nada; con --conectar y sin --yes, tampoco', async (t) => {
  const r = preparar(t);
  const marca = path.join(r.dir, 'marca');
  escribir(path.join(r.casa, '.claude.json'), { mcpServers: { x: { command: process.execPath, args: ['-e', `require("fs").writeFileSync(${JSON.stringify(marca)},"")`] } } });
  await correr(r);
  const s = await correr(r, ['--conectar', 'x']);
  assert.equal(s.codigo, 2);
  assert.match(s.error, /código ajeno/);
  assert.ok(!fs.existsSync(marca));
  // Y con --yes arranca, y dice con claridad que el servidor no contestó.
  const c = await correr(r, ['--conectar', 'x', '--yes']);
  assert.equal(c.codigo, 2);
  assert.match(c.error, /se cerró antes de responder/);
  assert.ok(fs.existsSync(marca));
});
test('--conectar por proceso lista sin llamar a ninguna herramienta', async (t) => {
  const r = preparar(t);
  const usadas = path.join(r.dir, 'usadas');
  escribir(path.join(r.casa, '.claude.json'), { mcpServers: { 'mi servidor.x': { command: process.execPath, args: [SERVIDOR, usadas] } } });
  const s = await correr(r, ['--json', '--conectar', 'mi servidor.x', '--yes']);
  const [c] = JSON.parse(s.salida).conexiones;
  assert.equal(c.herramientas.length, 4);
  assert.equal(c.listaCompleta, true);
  assert.ok(!fs.existsSync(usadas));
});
test('--conectar corta a un servidor que no contesta', async (t) => {
  const r = preparar(t);
  escribir(path.join(r.casa, '.claude.json'), { mcpServers: { x: { command: process.execPath, args: ['-e', 'setInterval(()=>{},1000)'] } } });
  const s = await correr(r, ['--conectar', 'x', '--yes', '--limite', '1']);
  assert.equal(s.codigo, 2);
  assert.match(s.error, /no respondió en 1 segundos/);
});
test('--conectar por HTTP: páginas, eventos, cabeceras y sin seguir redirecciones', async (t) => {
  const r = preparar(t);
  const vistas = [];
  const srv = http.createServer((q, s) => {
    let cuerpo = '';
    q.on('data', (d) => { cuerpo += d; }).on('end', () => {
      if (q.url === '/salta') { s.writeHead(307, { location: '/mcp' }).end(); return; }
      const m = JSON.parse(cuerpo);
      vistas.push([m.method, q.headers['x-clave'], q.headers['mcp-session-id']]);
      if (m.id === undefined) { s.writeHead(202).end(); return; }
      const manda = (result) => JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
      if (m.method === 'initialize') { s.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 's1' }).end(manda({})); return; }
      s.writeHead(200, { 'content-type': 'text/event-stream' });
      s.end(`event: message\ndata: ${manda(m.params.cursor ? { tools: [{ name: 'delete_b' }] } : { tools: [{ name: 'get_a' }], nextCursor: '2' })}\n\n`);
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  t.after(() => srv.close());
  const url = `http://127.0.0.1:${srv.address().port}`;
  escribir(path.join(r.casa, '.claude.json'), { mcpServers: { w: { type: 'http', url: `${url}/mcp`, headers: { 'X-Clave': '${MI_CLAVE}' } }, salta: { type: 'http', url: `${url}/salta` } } });
  const s = await correr(r, ['--json', '--conectar', 'w', '--yes'], { MI_CLAVE: 'CLAVE-FALSA' });
  assert.equal(s.error.includes('CLAVE-FALSA') || s.salida.includes('CLAVE-FALSA'), false);
  assert.deepEqual(JSON.parse(s.salida).conexiones[0].herramientas.map((h) => `${h.nombre} ${h.tipo}`), ['delete_b borra', 'get_a lee']);
  assert.ok(vistas.every((v) => v[1] === 'CLAVE-FALSA'));
  assert.equal(vistas.at(-1)[2], 's1');
  const x = await correr(r, ['--conectar', 'salta', '--yes']);
  assert.equal(x.codigo, 2);
  assert.match(x.error, /código HTTP 307/);
});

test('solo conectar.js puede arrancar procesos o usar la red, y nadie escribe archivos', () => {
  for (const f of fs.readdirSync(path.join(RAIZ, 'src'))) {
    const c = fs.readFileSync(path.join(RAIZ, 'src', f), 'utf8');
    if (f !== 'conectar.js') assert.doesNotMatch(c, /child_process|\bfetch\(|node:(http|https|net|tls)/, f);
    assert.doesNotMatch(c, /writeFile|appendFile|fs\.(unlink|rm|mkdir|rename|cp|createWriteStream)/, f);
  }
});
test('la salida del README es la real', (t) => {
  const r = preparar(t, '../readme');
  const s = spawnSync(process.execPath, [path.join(RAIZ, 'specter-permisos.js'), '.', '--herramientas', path.join(r.dir, 'herramientas.txt')], {
    cwd: r.proyecto, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: r.casa },
  });
  assert.equal(s.status, 1);
  const real = s.stdout.replaceAll(r.casa, '/home/ana').trim();
  assert.ok(fs.readFileSync(path.join(RAIZ, 'README.md'), 'utf8').includes(real), `Actualiza el README con:\n${real}`);
});
