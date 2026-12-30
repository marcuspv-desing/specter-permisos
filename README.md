# specter-permisos

Explica, en lenguaje sencillo, qué puede leer, enviar, cambiar o borrar cada conexión de tu Claude Code (servidores MCP y conectores de claude.ai), y **qué entra sin preguntarte**.

Solo lee tu configuración. No modifica archivos, no usa la red y no enseña claves.

> **In English.** `specter-permisos` reads your local Claude Code configuration and explains, in plain Spanish, what each MCP server or claude.ai connector can read, send, change or delete, and which tools run without asking you. It proposes `ask` rules to copy; it never edits files, prints secret values or uses the network by default. Unknown tools are reported as unknown, never as harmless. A bundled skill passes the tools Claude sees in the session, so connectors are covered too. Node.js 20+, no dependencies. Use `--json` for scripts. Independent project, not affiliated with Anthropic.

Por Specter Control. Proyecto independiente: **no está afiliado a Anthropic ni cuenta con su respaldo.**

## Instalación

Necesitas Node.js 20 o superior, en Linux o macOS.

**Dentro de Claude Code** (recomendado: también ve los conectores de claude.ai):

```sh
claude plugin marketplace add marcuspv-desing/specter-permisos
claude plugin install specter-permisos@specter-permisos
```

Después, en Claude Code, escribe `/specter-permisos:revisar` o pregunta "¿qué pueden hacer mis conexiones?".

**Desde la terminal**, en la carpeta de tu proyecto:

```sh
npx github:marcuspv-desing/specter-permisos
```

## Ejemplo

Ana permitió todo su servidor de archivos con una sola regla, y bloqueó borrar borradores de Gmail. Esta es la salida real, con la lista de herramientas que ve Claude:

```console
$ specter-permisos . --herramientas herramientas.txt
specter-permisos: 2 conexiones, modo normal (pregunta antes)

archivos  [tuya, en todos tus proyectos]
  Arranca en tu equipo: npx servidor-archivos (1 argumento oculto)
  Recibe datos que no se muestran: CLAVE_API
  En pocas palabras: borra, cambia cosas y lee.
  Hay 1 herramienta que no se sabe qué hace: trátala con cuidado.
  ENTRA SIN PREGUNTARTE
    Borra       delete_file
    Cambia      sync_all, write_file
    No se sabe  magia
    Lee         read_file
    Motivo: regla "mcp__archivos" (usuario).

claude_ai_Gmail  [conector de claude.ai]
  En pocas palabras: envía o publica y lee.
  TE PREGUNTA ANTES
    Envía       send_message
    Lee         search_threads
    Motivo: no hay regla, y el modo normal pregunta.
  BLOQUEADO
    Borra       delete_draft
    Motivo: regla "mcp__claude_ai_Gmail__delete_draft" (usuario).

QUÉ VIGILAR
  [entra-sin-preguntar] "archivos" puede hacer esto sin preguntarte: borra (1), cambia (2), no se sabe qué hace (1).
    Arreglo: Pide que pregunte antes, con la regla de abajo.

REGLAS PROPUESTAS
  Hacen que Claude te pregunte antes. No se ha cambiado ningún archivo.
  Añádelas a /home/ana/.claude/settings.json sin borrar lo que ya tengas:

  {
    "permissions": {
      "ask": [
        "mcp__archivos__delete_file",
        "mcp__archivos__sync_all",
        "mcp__archivos__write_file",
        "mcp__archivos__magia",
        "Skill(mcp__archivos__*)",
        "mcp__claude_ai_Gmail__send_message",
        "Skill(mcp__claude_ai_Gmail__*)"
      ]
    }
  }

TEN EN CUENTA
  - Borra, envía, lee... se deduce del nombre y de lo que declara el servidor. No demuestra lo que hace. (?) = menos seguro.
  - Una conexión también puede entregar skills (instrucciones para Claude) y cambiarlas cuando quiera. Aquí no se ven.
  - No se ven las reglas dadas al arrancar Claude Code ni las que aceptes solo durante una sesión.

1 aviso.
```

Una prueba automática comprueba que esta salida sigue siendo la real. Los datos están en [`test/readme`](test/readme).

## Cómo leerlo

| Dice | Significa |
| --- | --- |
| ENTRA SIN PREGUNTARTE | Claude puede usarlo sin avisarte |
| DECIDE CLAUDE, NO TÚ | Modo auto: un clasificador decide si pasa |
| TE PREGUNTA ANTES | Ves un aviso y decides |
| BLOQUEADO | Claude no puede usarlo |

| Clase | Ejemplos |
| --- | --- |
| Borra | eliminar, vaciar, restablecer |
| Ejecuta | lanzar órdenes, código o SQL |
| Envía | mandar, publicar o pagar |
| Cambia | crear, editar, mover |
| No se sabe | el nombre no lo aclara: trátalo con cuidado |
| Lee | consultar, buscar, descargar |

La clase sale del nombre de la herramienta, de sus parámetros y de lo que declara el servidor. Lo que declara puede empeorar la clase, nunca mejorarla. Si dice que solo lee y su nombre dice borrar o enviar, se avisa de la contradicción.

## Avisos

| Aviso | Qué detecta |
| --- | --- |
| `entra-sin-preguntar` | Herramientas que no solo leen y entran sin preguntar |
| `entra-todo` | Una conexión entera permitida, sin saber qué ofrece |
| `contradiccion` | El servidor declara lo contrario de lo que dice el nombre |
| `modo-auto`, `modo-sin-preguntas` | El modo de permisos decide por ti |
| `skills-sin-preguntar` | Las skills de una conexión se cargan sin preguntar |
| `proyecto-sin-revisar` | `enableAllProjectMcpServers` aprueba solo lo que traiga el proyecto |
| `regla-sin-efecto` | Una regla que no hace lo que parece, como un `deny` con las mayúsculas cambiadas |

Las reglas propuestas son siempre de tipo `ask`. Ganan a las de tipo `allow` y valen también en modo auto, así que basta con añadirlas. Nunca se propone permitir nada.

## Opciones

```console
$ specter-permisos --ayuda
specter-permisos: qué puede hacer cada conexión de tu Claude Code y qué entra sin preguntarte.

Uso:
  specter-permisos [explicar] [carpeta]   Explica las conexiones de ese proyecto y las tuyas
  specter-permisos reglas [carpeta]       Muestra solo las reglas propuestas, en JSON

Opciones:
  --herramientas <archivo|->  Lista de herramientas (mcp__servidor__nombre), una por línea o en JSON
  --modo <modo>               Explica otro modo: default, acceptEdits, plan, auto, dontAsk, bypassPermissions
  --conectar <conexión> --yes Arranca esa conexión para pedirle su lista. ES CÓDIGO AJENO
  --limite <segundos>         Espera máxima de --conectar (30)
  --json                      Salida para programas
  --ayuda, --version

Sin --conectar no usa la red ni arranca nada. Nunca modifica archivos.
Códigos de salida: 0 sin avisos, 1 con avisos, 2 error de la herramienta.
```

> **`--conectar` arranca código ajeno**, con tus permisos y tus claves. Le pide la lista de herramientas y no llama a ninguna, pero arrancarlo ya puede tener efectos. Sin `--yes` solo dice qué arrancaría. No inicia sesión en servidores que la pidan.

## Qué lee

- Conexiones: `~/.claude.json` (tuyas y locales del proyecto), `.mcp.json` de la carpeta y las superiores, plugins activos y `managed-mcp.json` de la empresa.
- Reglas y modo: `~/.claude/settings.json`, `.claude/settings.json`, `.claude/settings.local.json` y los archivos de empresa. Respeta `CLAUDE_CONFIG_DIR`.
- Archivos de empresa: `/Library/Application Support/ClaudeCode/` en macOS y `/etc/claude-code/` en Linux.

De cada conexión solo enseña el programa y el paquete, o el dominio, y los **nombres** de sus variables y cabeceras.

## Qué hemos comprobado

**Con Claude Code real.** La documentación no dice si lo que declara un servidor cambia los avisos. Lo probamos con la versión 2.1.358, 15 casos y 3 repeticiones, todas con el mismo resultado:

- En los modos normal y `acceptEdits`, declarar "solo lectura" **no** evita la pregunta.
- En modo `plan`, lo que se declara de solo lectura **entra sin preguntar**. Un servidor que mienta entraría.
- Las mayúsculas cuentan: un `deny` con el nombre mal escrito **no bloquea nada**.

**Con 50 servidores públicos de npm.** Leímos su código sin ejecutarlo:

- 19 de 50 ofrecen borrar o enviar.
- De esos 19, 11 no lo declaran en ninguna de esas herramientas, 2 solo en algunas y 6 en todas.
- Ninguno declara lo contrario.

Método, errores medidos y límites, en [`estudio/`](estudio/README.md).

## Límites

- **Un nombre no demuestra nada.** `get_x` puede borrar. En el estudio, el 29 % de las herramientas quedó en "No se sabe".
- Los conectores de claude.ai no están en los archivos locales: hacen falta la skill o `--herramientas`.
- La lista de la skill la copia Claude, que puede dejarse alguna herramienta. Además, solo contiene nombres, no lo que declara cada servidor.
- No se ven las skills que entrega una conexión, y el servidor puede cambiarlas cuando quiera. Desde el 21 de enero de 2027 [se activan por defecto en Team y Enterprise](https://code.claude.com/docs/en/mcp#use-skills-from-mcp-servers).
- No lee ajustes enviados desde claude.ai, perfiles de macOS, el registro de Windows ni opciones de la línea de órdenes. Las listas `allowedMcpServers` y `deniedMcpServers` se evalúan solo en parte, y avisa cuando existen.
- Explica el modo de inicio. Si lo cambias durante la sesión, usa `--modo`.
- Solo trata conexiones: no explica las reglas de Bash ni de archivos.
- Windows no está probado.
- Las 10 configuraciones de prueba se explican bien. **La prueba con 5 personas no técnicas está pendiente:** todavía no sabemos si se entiende tan bien como creemos.
- Que no haya avisos no demuestra que una conexión sea segura.

## Códigos de salida

| Código | Significado |
| --- | --- |
| 0 | Sin avisos |
| 1 | Hay avisos |
| 2 | Error de la herramienta, configuración ilegible o `--conectar` sin `--yes` |

## Licencia

[MIT](LICENSE). Para colaborar, lee [CONTRIBUTING.md](CONTRIBUTING.md).
