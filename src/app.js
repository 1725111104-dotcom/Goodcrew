'use strict';
// Aplicación: arma el contexto de cada petición, aplica permisos por rol (RF-82) y despacha las rutas.
const path = require('node:path');
const { Router, ErrorHttp, leerCookies, leerCuerpo, servirEstatico, decorarRespuesta } = require('./http/kit');
const { html } = require('./http/html');
const { config } = require('./config');
const sesiones = require('./services/sesiones');
const { ErrorNegocio } = require('./services/comun');
const notificaciones = require('./services/notificaciones');
const evaluaciones = require('./services/evaluaciones');
const { pagina, paginaAcceso } = require('./views/layout');
const { encabezado, alerta } = require('./views/componentes');

const RAIZ_PUBLICA = path.join(__dirname, '..', 'public');
const COOKIE_FLASH = 'gc_flash';

const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "script-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
].join('; ');

function leerFlash(cookies) {
  const v = cookies[COOKIE_FLASH];
  if (!v) return [];
  try {
    const lista = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'));
    return Array.isArray(lista) ? lista.slice(0, 4).filter((f) => f && typeof f.texto === 'string') : [];
  } catch {
    return [];
  }
}

function crearContexto(req, res, params, url) {
  const cookies = leerCookies(req.headers.cookie);
  const ctx = {
    req, res, params, cookies,
    ruta: url.pathname,
    query: Object.fromEntries(url.searchParams),
    cuerpo: {}, archivos: {},
    sesion: null, usuario: null, noLeidas: 0,
    flash: leerFlash(cookies),
    flashNuevo: [],
  };
  if (ctx.flash.length) res.borrarCookie(COOKIE_FLASH);
  ctx.avisar = (tipo, texto) => ctx.flashNuevo.push({ tipo, texto: String(texto).slice(0, 400) });
  ctx.redirigir = (destino, tipo, texto) => {
    if (tipo) ctx.avisar(tipo, texto);
    if (ctx.flashNuevo.length) res.ponerCookie(COOKIE_FLASH, Buffer.from(JSON.stringify(ctx.flashNuevo)).toString('base64url'), { maxAge: 60 });
    res.redirigir(destino);
  };
  ctx.render = (contenidoHtml, estado = 200) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.html(contenidoHtml, estado);
  };
  ctx.pagina = (opciones, estado) => ctx.render(pagina(ctx, opciones), estado);
  ctx.paginaAcceso = (opciones, estado) => ctx.render(paginaAcceso(ctx, opciones), estado);
  ctx.volver = (respaldo) => {
    const ref = req.headers.referer;
    try {
      const u = new URL(ref);
      if (u.host === req.headers.host) return u.pathname + u.search;
    } catch { /* sin referer válido */ }
    return respaldo;
  };
  return ctx;
}

const INICIO_POR_ROL = { estudiante: '/inicio', docente: '/inicio', administrador: '/admin/usuarios' };

/*
 * Opciones de ruta:
 *   publica: no requiere sesión.
 *   roles: lista de roles permitidos (RF-82).
 *   sinCuestionario: el estudiante puede entrar aunque no haya respondido el cuestionario inicial.
 */
function crearApp() {
  const router = new Router();
  const registrar = (metodo) => (ruta, opciones, manejador) => router.agregar(metodo, ruta, { opciones, manejador });
  const rutas = { get: registrar('GET'), post: registrar('POST') };

  require('./routes/acceso')(rutas);
  require('./routes/perfil')(rutas);
  require('./routes/inicio')(rutas);
  require('./routes/habilidades')(rutas);
  require('./routes/actividades')(rutas);
  require('./routes/evaluaciones')(rutas);
  require('./routes/resultados')(rutas);
  require('./routes/notificaciones')(rutas);
  require('./routes/admin')(rutas);

  async function manejar(req, res) {
    decorarRespuesta(res, { cookieSegura: config.cookieSegura });
    if (servirEstatico(RAIZ_PUBLICA, req, res)) return;
    const url = new URL(req.url, 'http://local');
    const encontrada = router.buscar(req.method === 'HEAD' ? 'GET' : req.method, url.pathname);
    const ctx = crearContexto(req, res, encontrada ? encontrada.params : {}, url);
    try {
      if (!encontrada) throw new ErrorHttp(404, 'No encontramos esta página.');
      const { opciones, manejador } = encontrada.manejadores[0];
      ctx.sesion = await sesiones.cargarSesion(ctx.cookies);
      ctx.usuario = ctx.sesion ? ctx.sesion.usuario : null;
      if (!ctx.sesion && ctx.cookies[sesiones.COOKIE]) res.borrarCookie(sesiones.COOKIE);

      if (!opciones.publica) {
        if (!ctx.usuario) {
          if (req.method === 'GET') return ctx.redirigir(`/login?siguiente=${encodeURIComponent(url.pathname + url.search)}`);
          throw new ErrorHttp(401, 'Tu sesión terminó. Vuelve a iniciar sesión.');
        }
        if (opciones.roles && !opciones.roles.includes(ctx.usuario.rol)) throw new ErrorHttp(403, 'No tienes permiso para entrar a esta sección.');
      }
      if (req.method === 'POST') {
        const { cuerpo, archivos } = await leerCuerpo(req);
        ctx.cuerpo = cuerpo;
        ctx.archivos = archivos;
        if (ctx.sesion && !opciones.sinCsrf && !sesiones.csrfValido(ctx.sesion, cuerpo._csrf || req.headers['x-csrf'])) {
          throw new ErrorHttp(403, 'El formulario expiró. Recarga la página e intenta de nuevo.');
        }
      }
      if (ctx.usuario) {
        // RF-58: el estudiante responde el cuestionario inicial antes de usar la plataforma.
        if (ctx.usuario.rol === 'estudiante' && !opciones.sinCuestionario && !opciones.publica) {
          const est = await evaluaciones.estadoCuestionario(ctx.usuario.id_usuario);
          if (est.disponible && !est.completo) return ctx.redirigir('/cuestionario');
        }
        ctx.noLeidas = await notificaciones.contarNoLeidas(ctx.usuario.id_usuario);
      }
      await manejador(ctx);
    } catch (e) {
      manejarError(ctx, e);
    }
  }

  return { manejar, router };
}

function paginaError(ctx, estado, titulo, mensaje) {
  if (ctx.usuario && ctx.sesion) {
    return ctx.pagina({
      titulo,
      contenido: html`${encabezado(titulo, 'alerta')}<section class="tarjeta">${alerta(estado >= 500 ? 'error' : 'aviso', mensaje)}<a class="boton" href="${INICIO_POR_ROL[ctx.usuario.rol] || '/'}">Volver al inicio</a></section>`,
    }, estado);
  }
  return ctx.paginaAcceso({ titulo, contenido: html`<h1>${titulo}</h1><p class="subtitulo texto-suave">${mensaje}</p><a class="boton bloque" href="/login">Ir a iniciar sesión</a>` }, estado);
}

function manejarError(ctx, e) {
  const { req, res } = ctx;
  if (res.headersSent) return;
  const quiereJson = (req.headers.accept || '').includes('application/json');
  if (e instanceof ErrorNegocio) {
    if (e.campo === 'no_encontrado') return paginaError(ctx, 404, 'No encontrado', e.message);
    if (quiereJson) return res.json({ error: e.message }, 400);
    if (req.method === 'POST') return ctx.redirigir(ctx.volver('/'), 'error', e.message);
    return paginaError(ctx, 400, 'No se pudo completar', e.message);
  }
  if (e instanceof ErrorHttp) {
    if (quiereJson) return res.json({ error: e.message }, e.estado);
    if (e.estado === 401) return ctx.redirigir('/login', 'error', e.message);
    const titulos = { 403: 'Sin permiso', 404: 'Página no encontrada', 413: 'Archivo muy grande', 400: 'Solicitud inválida' };
    if (e.estado === 413 && req.method === 'POST') return ctx.redirigir(ctx.volver('/'), 'error', 'El archivo supera 5 MB. Elige una imagen más ligera.');
    return paginaError(ctx, e.estado, titulos[e.estado] || 'Error', e.message);
  }
  console.error(`[error] ${req.method} ${req.url}:`, e);
  if (quiereJson) return res.json({ error: 'Ocurrió un error inesperado.' }, 500);
  return paginaError(ctx, 500, 'Algo salió mal', 'Ocurrió un error inesperado. Intenta de nuevo en unos minutos.');
}

module.exports = { crearApp, INICIO_POR_ROL };
