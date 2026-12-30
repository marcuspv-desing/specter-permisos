# Contribuir

1. Necesitas Node.js 20 o superior. No hay dependencias que instalar.
2. Ejecuta `npm test` antes de enviar cambios.
3. Si cambias cómo se clasifica o se decide algo, añade un caso que deba avisar y otro parecido que no deba.
4. Lo que afirme la herramienta debe estar en la [documentación oficial](https://code.claude.com/docs/en/permissions) o en `estudio/modos`. Si no, dilo como límite.
5. Lo desconocido se dice. Ningún cambio puede presentarlo como inofensivo.
6. La herramienta no escribe archivos, y solo `src/conectar.js` puede arrancar procesos o usar la red: hay una prueba que lo vigila.
7. Ningún valor de clave, cabecera, argumento o ruta de URL puede salir por pantalla, tampoco en los errores.

Al informar de un error, incluye la configuración mínima que lo reproduce, **sin claves**. No publiques nombres de servidores ajenos con fallos: avisa antes a sus autores.
