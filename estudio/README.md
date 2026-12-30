# Estudio

Dos comprobaciones distintas, hechas el 29 de diciembre de 2026. Costo total en modelos: 0,31 USD, todo de la segunda.

## 1. ¿Los servidores MCP públicos declaran que borran o envían?

El protocolo MCP permite que cada herramienta declare si solo lee (`readOnlyHint`) o si puede destruir datos (`destructiveHint`). Miramos 50 servidores publicados en npm. **Descargamos los paquetes y leímos su código, sin instalarlos ni ejecutarlos.**

### Resultado

| | Todos (50) | Más descargados (25) | Al azar (25) |
| --- | --- | --- | --- |
| Ofrecen borrar o enviar | **19** | 10 | 9 |
| … no lo declaran en ninguna de esas herramientas | **11** | 4 | 7 |
| … lo declaran solo en algunas | **2** | 1 | 1 |
| … lo declaran en todas | **6** | 5 | 1 |
| … declaran lo contrario en alguna | **0** | 0 | 0 |

Por herramientas: de 148 que borran o envían, 76 lo declaran y 72 no.

**"No declara" no es "miente".** Según el protocolo, quien no declara nada debe tratarse como posible riesgo. No encontramos ningún servidor que declarase lo contrario, pero la muestra es pequeña y eso no demuestra que no existan.

Se cuenta como "lo declara" `readOnlyHint: false` o `destructiveHint: true`. Se cuenta como "lo contrario" `readOnlyHint: true`, y también `destructiveHint: false` si la herramienta borra. Otras anotaciones no dicen si cambia algo, y cuentan como "no declara".

### Muestra

- Marco: los 5.000 primeros resultados del buscador de npm para la palabra clave `mcp-server`, de 15.791. El orden es el del buscador, no uno neutral.
- Grupo 1: los 25 más descargados del marco. Grupo 2: 25 al azar, con la semilla `specter-permisos-2026`.
- Se sustituyó lo que no se podía analizar. Para reunir 25 y 25 se descartaron 44 paquetes: 18 sin nombres de herramienta legibles, 14 que no parecían servidores MCP, 7 sin herramientas a la vista, 2 demasiado grandes, 2 sin JavaScript legible y 1 con el mismo código que otro.
- **Esto sesga la muestra** hacia paquetes con código sencillo de leer. Los descartes son casi tantos como los elegidos.

### Método y error medido

`extraer.mjs` analiza el JavaScript y busca dónde se registran herramientas. `estudio.mjs` las clasifica por su nombre con el mismo código que usa la herramienta.

La revisión manual la hizo Claude leyendo el código de los paquetes. **No la ha repetido una persona.**

1. **Primera revisión, 12 paquetes, para corregir.** Encontró errores graves: anotaciones calculadas al vuelo que contábamos como "no declara", funciones que envuelven el registro, paquetes repetidos y definiciones que no eran de MCP. Se corrigió la extracción.
2. **Segunda revisión, otros 12 paquetes, para medir.** De 683 herramientas extraídas, 4 no lo eran (0,6 %). Faltaban al menos 26 (3,7 % del total real). Después se corrigieron las 4 sobrantes y 10 de las que faltaban, así que el error final debería ser algo menor; no se ha vuelto a medir.
3. **Declaraciones ilegibles.** En 68 herramientas de 5 paquetes las anotaciones se calculan al ejecutar. Se resolvieron leyendo el código: 65 lo declaran y 3 no.
4. **Clasificación por nombre.** Se revisaron las 162 marcadas como borrar o enviar. Estaban mal 2 de 125 en "borra" (1,6 %) y **12 de 37 en "envía" (32 %)**, casi todas de un mismo paquete. La tabla ya las excluye.
5. **Lo que se escapa.** En 60 herramientas al azar de las demás clases, 1 enviaba mensajes sin que su nombre lo dijera.

El 29 % de las 2.108 herramientas quedó en "No se sabe". Algunas palabras del clasificador se añadieron o cambiaron al ver esta misma muestra, así que con otros paquetes el resultado puede ser peor.

### Otros límites

- Solo se vieron paquetes de JavaScript. No hay servidores de Python ni remotos.
- 17 de los 50 registran además alguna herramienta cuyo nombre no se pudo leer.
- El nombre dice qué promete la herramienta, no qué hace. No se probó ninguna.
- Pagar cuenta como enviar. Vaciar una caché o un registro propio cuenta como borrar.

### Repetirlo

```sh
cd estudio
npm install --ignore-scripts
node estudio.mjs
```

Tarda alrededor de un minuto y descarga paquetes ajenos en `trabajo/`, que no se publica. npm cambia a diario: saldrán otros paquetes y otras cifras. Tampoco tendrás nuestras correcciones a mano, que nombran proyectos, y por eso faltará la parte `conRevisionManual`.

[`resultados.json`](resultados.json) contiene solo cifras agregadas. `todos`, `populares` y `azar` son el recuento automático; `conRevisionManual`, el de la tabla. No nombramos a ningún proyecto.

## 2. ¿Qué entra sin preguntar en cada modo?

La documentación no dice si lo que declara un servidor cambia los avisos. [`modos/comprobar.mjs`](modos/comprobar.mjs) lo prueba con Claude Code 2.1.358 y un servidor de mentira con cuatro herramientas iguales: **a** dice que solo lee, **b** no declara nada, **c** dice que destruye y **d** dice que cambia sin destruir.

| Modo | Regla | Entran |
| --- | --- | --- |
| `default`, `acceptEdits`, `dontAsk` | ninguna | ninguna |
| `plan` | ninguna | **a** |
| `auto` | ninguna | a, b, c, d |
| `default` | `allow` del servidor entero | a, b, c, d |
| `default` | `allow` con el nombre sin normalizar | ninguna |
| `default` | `allow` con las mayúsculas cambiadas | ninguna |
| `default` | `allow` con comodín en el servidor | ninguna |
| `default` | `allow` con comodín en la herramienta (`*_a`) | a |
| `default` | `allow` del servidor y `deny` de a con las mayúsculas cambiadas | **a, b, c, d** |
| `default` | `allow` del servidor y `deny` con comodín en el servidor | ninguna |
| `default` | `allow` del servidor, `ask` de b y `deny` de c | a, d |
| `auto` | `ask` de b | a, c, d |
| `plan` | `ask` de a y `allow` de b | ninguna |

Las 45 ejecuciones (15 casos, 3 veces) dieron lo mismo. Costaron 0,31 USD. Detalle en [`modos/resultados.json`](modos/resultados.json); las pruebas automáticas comparan la herramienta con esos resultados.

**Límites.** Se probó con `claude -p`, donde nadie puede contestar: lo que en pantalla sería una pregunta, ahí es un rechazo. En modo auto, las cuatro eran consultas inofensivas; con una acción peligrosa el clasificador podría decidir otra cosa. No se probó `bypassPermissions`: lo que decimos de él viene de la documentación. Tampoco se probaron las skills de servidores, porque `claude -p` no las admite.
