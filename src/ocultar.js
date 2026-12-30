// Nada de lo que sale por pantalla puede contener valores de claves, cabeceras, argumentos o rutas de URL.
import path from 'node:path';

/** Quita códigos de terminal, saltos y marcas invisibles de textos ajenos. */
export const limpio = (t, max = 120) => {
  const s = String(t).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '\uFFFD');
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

const LANZADORES = new Set(['npx', 'bunx', 'uvx', 'pnpx', 'pipx', 'node', 'python', 'python3', 'bun', 'deno', 'uv']);
const PAQUETE = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(@[\w.-]{1,20})?$/i;

/** Programa y paquete, sin el resto de los argumentos: ahí suelen ir claves. */
export function resumirComando(comando, args = []) {
  const primero = String(comando ?? '').trim();
  const lista = Array.isArray(args) ? args : [];
  // Con espacios o "=", el comando puede llevar claves dentro.
  if (!primero || /[\s=]/.test(primero)) return { programa: 'un comando (oculto)', ocultos: lista.length };
  const programa = limpio(path.win32.basename(primero), 40);
  let pieza = null;
  if (LANZADORES.has(programa.replace(/\.(exe|cmd)$/i, ''))) {
    for (const a of lista) {
      if (['-y', '--yes', '-q', 'run', 'dlx', 'x', '-m'].includes(a)) continue;
      // Un parámetro desconocido puede llevar su valor detrás: no se mira más.
      if (typeof a !== 'string' || a.startsWith('-')) break;
      const corto = /[\\/]/.test(a) && !a.startsWith('@') ? path.win32.basename(a) : a;
      const pareceClave = /[A-Za-z0-9]{24,}/.test(corto) || /^(sk|pk|ghp|gho|xox[a-z])[-_]/i.test(corto);
      if (PAQUETE.test(corto) && !a.includes('://') && !pareceClave) pieza = limpio(corto, 80);
      break;
    }
  }
  const ocultos = lista.filter((a) => typeof a !== 'string' || !a.startsWith('-')).length - (pieza ? 1 : 0);
  return { programa: pieza ? `${programa} ${pieza}` : programa, ocultos: Math.max(0, ocultos) };
}

/** Solo el dominio: usuario, ruta y parámetros pueden llevar claves. */
export function resumirUrl(url) {
  if (/^[a-z]+:\/\/[^/]*\$\{/i.test(String(url)) || !/^[a-z]+:\/\//i.test(String(url))) return 'una dirección (oculta)';
  try {
    return limpio(new URL(url).hostname, 100);
  } catch {
    return 'una dirección (oculta)';
  }
}
