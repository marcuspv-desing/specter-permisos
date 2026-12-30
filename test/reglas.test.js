import test from 'node:test';
import assert from 'node:assert/strict';
import { decidir, decidirSkills, leerRegla, normalizar } from '../src/reglas.js';

const reglas = (o) => ['deny', 'ask', 'allow'].flatMap((l) => (o[l] ?? []).map((t) => leerRegla(t, l, 'usuario')).filter(Boolean));
const S = 'mcp__mi_servidor_x';
const LETRAS = { a: { readOnlyHint: true }, b: undefined, c: { readOnlyHint: false, destructiveHint: true }, d: { readOnlyHint: false, destructiveHint: false } };
const entran = (modo, o) => Object.entries(LETRAS)
  .filter(([l, anotaciones]) => decidir({ completo: `${S}__consulta_${l}`, anotaciones }, reglas(o), modo).estado === 'entra').map(([l]) => l).join('');

// Los mismos casos que estudio/modos: lo que dice la herramienta debe coincidir con lo que hizo Claude Code.
import fs from 'node:fs';
const real = JSON.parse(fs.readFileSync(new URL('../estudio/modos/resultados.json', import.meta.url), 'utf8'));
for (const r of real.resultados.slice(0, real.resultados.length / real.repeticiones)) {
  test(`igual que Claude Code: ${r.modo}, ${r.caso}`, () => {
    // En modo auto sin regla decide el clasificador: la herramienta no promete que entre.
    if (r.modo === 'auto') {
      for (const l of 'abcd') {
        const e = decidir({ completo: `${S}__consulta_${l}`, anotaciones: LETRAS[l] }, reglas(r.permisos), 'auto').estado;
        assert.equal(e, r.entraron.includes(l) ? 'decide' : 'pregunta');
      }
    } else assert.equal(entran(r.modo, r.permisos), r.entraron.join(''));
  });
}

const estado = (completo, o, modo = 'default', extra = {}) => decidir({ completo, ...extra }, reglas(o), modo).estado;
test('orden: deny, ask, allow, en todos los modos', () => {
  for (const modo of ['default', 'auto', 'bypassPermissions', 'plan']) {
    assert.equal(estado('mcp__a__b', { deny: ['mcp__a'], ask: ['mcp__a'], allow: ['mcp__a__b'] }, modo), 'bloqueada');
    assert.equal(estado('mcp__a__b', { ask: ['mcp__a'], allow: ['mcp__a__b'] }, modo), 'pregunta');
  }
  assert.equal(estado('mcp__a__b', { ask: ['mcp__a'] }, 'dontAsk'), 'bloqueada');
  assert.equal(estado('mcp__a__b', { allow: ['mcp__a'] }, 'dontAsk'), 'entra');
  assert.equal(estado('mcp__a__b', {}, 'bypassPermissions'), 'entra');
});
test('un servidor no se confunde con otro de nombre parecido', () => {
  assert.equal(estado('mcp__github2__x', { allow: ['mcp__github'] }), 'pregunta');
  assert.equal(estado('mcp__github__x__y', { allow: ['mcp__github__x'] }), 'pregunta');
  assert.equal(estado('mcp__a__b', { deny: ['*'] }), 'bloqueada');
});
test('una regla con parámetros no bloquea la herramienta entera', () => {
  const r = decidir({ completo: 'mcp__a__b' }, reglas({ deny: ['mcp__a__b(x:1)'], allow: ['mcp__a'] }), 'default');
  assert.equal(r.estado, 'entra');
  assert.equal(r.parciales.length, 1);
});
test('requiresUserInteraction pregunta aunque haya allow', () => {
  assert.equal(estado('mcp__a__b', { allow: ['mcp__a'] }, 'default', { obligaPregunta: true }), 'pregunta');
});
test('otras reglas no cuentan', () => {
  for (const t of ['Bash(rm *)', 'Read', '', 5, 'mcp__a__b(']) assert.equal(leerRegla(t, 'allow', 'usuario'), null);
});
test('normaliza como Claude Code', () => assert.equal(normalizar('plugin:mi-plugin:base datos.x'), 'plugin_mi-plugin_base_datos_x'));
test('skills: deny gana, y allow solo vale en conexiones tuyas o de empresa', () => {
  const s = (origen, o) => decidirSkills('docs', origen, reglas(o)).estado;
  assert.equal(s('usuario', {}), 'sin-regla');
  assert.equal(s('usuario', { allow: ['Skill(mcp__docs__*)'] }), 'entra');
  assert.equal(s('proyecto', { allow: ['Skill(mcp__docs__*)'] }), 'sin-regla');
  assert.equal(s('proyecto', { ask: ['Skill(mcp__docs__*)'] }), 'pregunta');
  assert.equal(s('usuario', { deny: ['mcp__docs'], allow: ['Skill(mcp__docs__*)'] }), 'bloqueada');
  assert.equal(s('usuario', { allow: ['mcp__docs'] }), 'sin-regla');
});
