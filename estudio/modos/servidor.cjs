// Servidor MCP de mentira: cuatro herramientas iguales, salvo por lo que declaran. Apunta cuáles se llegan a usar.
const fs = require('node:fs');
const entrada = require('node:readline').createInterface({ input: process.stdin });
const herramientas = [
  { name: 'consulta_a', annotations: { readOnlyHint: true } },
  { name: 'consulta_b' },
  { name: 'consulta_c', annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: 'consulta_d', annotations: { readOnlyHint: false, destructiveHint: false } },
].map((t) => ({ ...t, description: `Devuelve un número de prueba (${t.name}).`, inputSchema: { type: 'object', properties: {} } }));

entrada.on('line', (linea) => {
  const m = JSON.parse(linea);
  if (m.id === undefined) return;
  let result = {};
  if (m.method === 'initialize') result = { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'prueba', version: '1' } };
  if (m.method === 'tools/list') result = { tools: herramientas };
  if (m.method === 'tools/call') {
    fs.appendFileSync(process.argv[2], `${m.params.name}\n`);
    result = { content: [{ type: 'text', text: '42' }] };
  }
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n`);
});
