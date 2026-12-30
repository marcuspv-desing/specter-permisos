import test from 'node:test';
import assert from 'node:assert/strict';
import { clasificar } from '../src/clasificar.js';

const CASOS = {
  borra: ['delete_file', 'deleteFile', 'removeUser', 'trash_message', 'slack_delete_message', 'get_and_delete', 'borrar_archivo', 'drop-table', 'issue_delete', 'eliminar_opción', 'reset_branch'],
  'envía': ['send_email', 'sendEmail', 'reply_to_comment', 'publish_workflow', 'enviar_correo', 'post_message', 'message_send', 'email', 'pay_invoice', 'create_post', 'create_and_send_invoice'],
  ejecuta: ['execute_sql', 'run_query', 'bash', 'run_command', 'ejecutar_consulta', 'deploy_edge_function'],
  modifica: ['create_issue', 'updateRecord', 'write_file', 'set_label', 'actualizar_ficha', 'cancel_event'],
  lee: ['list_events', 'get_post', 'getMessage', 'list_runs', 'search_threads', 'email_list', 'read_file', 'listar_clientes', 'get_import_status', 'order_get', 'get_deleted_items'],
  desconocida: ['weather', 'magia', 'x', '', 'sequentialthinking', 'status', '日本語', 'constructor', '__proto__'],
};
for (const [tipo, nombres] of Object.entries(CASOS)) {
  test(`clasifica: ${tipo}`, () => { for (const nombre of nombres) assert.equal(clasificar({ nombre }).tipo, tipo, nombre); });
}

test('lo desconocido sigue siendo desconocido aunque declare que solo lee', () => {
  const r = clasificar({ nombre: 'magia', anotaciones: { readOnlyHint: true } });
  assert.equal(r.tipo, 'desconocida');
  assert.match(r.motivo, /sin comprobar/);
});

test('contradicciones: solo cuando lo declarado choca con borrar o enviar', () => {
  const c = (nombre, anotaciones) => clasificar({ nombre, anotaciones }).contradiccion;
  assert.ok(c('delete_x', { readOnlyHint: true }));
  assert.ok(c('send_x', { readOnlyHint: true }));
  assert.ok(c('delete_x', { destructiveHint: false }));
  assert.equal(c('send_x', { destructiveHint: false }), null);
  assert.equal(c('delete_x', { destructiveHint: true }), null);
  assert.equal(c('delete_x', undefined), null);
  assert.equal(c('get_x', { readOnlyHint: true }), null);
});

test('lo que declara el servidor puede empeorar la clase, nunca mejorarla', () => {
  assert.equal(clasificar({ nombre: 'get_x', anotaciones: { readOnlyHint: false } }).tipo, 'modifica');
  assert.equal(clasificar({ nombre: 'magia', anotaciones: { destructiveHint: true } }).tipo, 'modifica');
  assert.equal(clasificar({ nombre: 'delete_x', anotaciones: { readOnlyHint: true } }).tipo, 'borra');
});

test('los parámetros delatan SQL libre y acciones escondidas', () => {
  const con = (properties, nombre = 'query') => clasificar({ nombre, esquema: { properties } }).tipo;
  assert.equal(con({ sql: { type: 'string' } }), 'ejecuta');
  assert.equal(con({ action: { enum: ['list', 'create', 'delete'] } }, 'issues'), 'borra');
  assert.equal(con({ action: { enum: ['list', 'get'] } }, 'issues'), 'lee');
  assert.equal(con({ texto: {} }), 'lee');
  assert.equal(con(null), 'lee');
});
