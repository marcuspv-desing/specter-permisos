// Las 10 configuraciones de referencia: cada una debe explicarse exactamente como dice su esperado.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EJEMPLOS, preparar, correr, huella } from './ayuda.js';

const nombres = fs.readdirSync(EJEMPLOS).sort();
test('hay 10 configuraciones', () => assert.equal(nombres.length, 10));

for (const nombre of nombres) {
  test(nombre, async (t) => {
    const rutas = preparar(t, nombre);
    const esperado = JSON.parse(fs.readFileSync(path.join(EJEMPLOS, nombre, 'esperado.json'), 'utf8'));
    const lista = path.join(rutas.dir, 'herramientas.json');
    const args = fs.existsSync(lista) ? ['--herramientas', lista] : [];
    const antes = huella(rutas.dir);
    const json = await correr(rutas, ['--json', ...args]);
    const texto = await correr(rutas, args);
    assert.equal(huella(rutas.dir), antes, 'no debe tocar ningún archivo');
    assert.equal(json.error + texto.error, '');
    assert.equal(json.codigo, esperado.codigo);
    assert.equal(texto.codigo, esperado.codigo);

    const r = JSON.parse(json.salida);
    assert.equal(r.modo, esperado.modo);
    if (esperado.conexiones) assert.deepEqual(Object.fromEntries(r.conexiones.map((c) => [c.nombre, `${c.origen} ${c.estado}`])), esperado.conexiones);
    for (const [n, e] of Object.entries(esperado.resto ?? {})) assert.equal(r.conexiones.find((c) => c.nombre === n).resto.estado, e, n);
    const vistas = Object.fromEntries(r.conexiones.flatMap((c) => c.herramientas.map((h) => [`${c.nombre}/${h.nombre}`, `${h.estado} ${h.tipo}`])));
    assert.deepEqual(vistas, esperado.herramientas ?? {});
    assert.deepEqual(r.problemas.map((p) => p.regla).sort(), [...esperado.problemas].sort());
    if (esperado.propuesta) assert.deepEqual(r.propuesta.permissions.ask, esperado.propuesta);
    for (const trozo of esperado.texto) assert.ok(texto.salida.includes(trozo), `falta: ${trozo}\n${texto.salida}`);
    for (const trozo of [...(esperado.noTexto ?? []), 'CLAVE-FALSA']) {
      assert.ok(!texto.salida.includes(trozo), `sobra: ${trozo}\n${texto.salida}`);
      if (trozo === 'CLAVE-FALSA') assert.ok(!json.salida.includes(trozo));
    }
  });
}
