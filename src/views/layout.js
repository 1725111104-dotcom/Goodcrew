'use strict';
// Plantilla base: documento HTML, barra lateral por rol, tema y colores del usuario (RF-91, RF-92).
const { html, seguro } = require('../http/html');
const { icono } = require('./iconos');
const { avatar, alerta } = require('./componentes');
const { textoLegible } = require('../logic/validacion');
const { nombreCorto, nombreDocente } = require('../services/comun');

const NAV = {
  estudiante: [
    ['inicio', '/inicio', 'Inicio', 'inicio'],
    ['actividades', '/actividades', 'Actividades', 'usuarios'],
    ['historial', '/historial', 'Historial', 'carpeta'],
    ['notificaciones', '/notificaciones', 'Notificaciones', 'campana'],
  ],
  docente: [
    ['inicio', '/inicio', 'Inicio', 'inicio'],
    ['actividades', '/actividades', 'Actividades', 'usuarios'],
    ['habilidades', '/habilidades', 'Habilidades', 'dura'],
    ['seguimiento', '/seguimiento', 'Seguimiento', 'grafica'],
    ['historial', '/historial', 'Historial', 'carpeta'],
    ['notificaciones', '/notificaciones', 'Notificaciones', 'campana'],
  ],
  administrador: [
    ['usuarios', '/admin/usuarios', 'Usuarios', 'usuarios'],
    ['bitacora', '/admin/bitacora', 'Bitácora', 'lista'],
    ['notificaciones', '/notificaciones', 'Notificaciones', 'campana'],
  ],
};

function estiloUsuario(u) {
  const p = (u && u.color_principal) || '#5046E5';
  const s = (u && u.color_secundario) || '#F97316';
  return `:root{--primario:${p};--primario-texto:${textoLegible(p)};--secundario:${s};--secundario-texto:${textoLegible(s)};}`;
}

function documento({ titulo, cuerpo, usuario, claseBody = '' }) {
  const oscuro = usuario && usuario.tema === 'oscuro';
  return html`<!DOCTYPE html>
<html lang="es" class="${oscuro ? 'oscuro' : ''}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo ? `${titulo} · GoodCrew` : 'GoodCrew'}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Yellowtail&display=swap">
<link rel="stylesheet" href="/static/css/app.css?v=1">
<link rel="icon" href="/static/img/icono.svg" type="image/svg+xml">
<style>${seguro(estiloUsuario(usuario))}</style>
<script src="/static/js/app.js?v=1" defer></script>
</head>
<body class="${claseBody}">
${cuerpo}
</body>
</html>`;
}

function flashes(ctx) {
  if (!ctx.flash || !ctx.flash.length) return '';
  return html`<div class="lista-flash" data-flash>${ctx.flash.map((f) => alerta(f.tipo, f.texto))}</div>`;
}

function nombreMenu(u) {
  return u.rol === 'docente' ? nombreDocente(u) : nombreCorto(u);
}

// Página con barra lateral.
function pagina(ctx, { titulo, seccion, contenido }) {
  const u = ctx.usuario;
  const enlaces = NAV[u.rol] || [];
  const cuerpo = html`
<div class="app">
  <aside class="barra" aria-label="Navegación">
    <div class="barra-cabeza">
      <button type="button" class="boton-menu" data-menu aria-label="Menú">${icono('menu')}</button>
      <a class="logo" href="/">GoodCrew</a>
    </div>
    <nav class="nav">
      ${enlaces.map(([clave, href, texto, ic]) => html`<a href="${href}" class="${seccion === clave ? 'activo' : ''}" ${seccion === clave ? seguro('aria-current="page"') : ''}>${icono(ic)}<span>${texto}</span>${clave === 'notificaciones' && ctx.noLeidas ? html`<span class="contador" aria-label="${ctx.noLeidas} sin leer">${ctx.noLeidas > 99 ? '99+' : ctx.noLeidas}</span>` : ''}</a>`)}
    </nav>
    <div class="barra-pie">
      <nav class="nav"><a href="/perfil/editar" class="${seccion === 'ajustes' ? 'activo' : ''}">${icono('ajustes')}<span>Ajustes</span></a></nav>
      <details class="usuario-menu">
        <summary>${avatar(u)}<span class="datos"><strong>${nombreMenu(u)}</strong><span>${u.email}</span></span>${icono('abajo')}</summary>
        <div class="opciones">
          <a href="/perfil">${icono('usuario')} Mi perfil</a>
          <button type="button" data-tema-rapido>${icono(u.tema === 'oscuro' ? 'sol' : 'luna')} <span>${u.tema === 'oscuro' ? 'Modo claro' : 'Modo oscuro'}</span></button>
          <form method="post" action="/logout">${seguro(`<input type="hidden" name="_csrf" value="${ctx.sesion.csrf}">`)}<button type="submit">${icono('salir')} Cerrar sesión</button></form>
        </div>
      </details>
    </div>
  </aside>
  <main class="contenido" id="contenido">
    ${contenido}
  </main>
</div>
${flashes(ctx)}
<meta name="csrf" content="${ctx.sesion.csrf}">
<dialog class="modal" id="dialogo-confirmar">
  <form method="dialog">
    <div class="cabeza"><div class="icono-cuadro">${icono('alerta')}</div><h2 data-confirmar-titulo>¿Confirmas esta acción?</h2></div>
    <p class="texto-suave" data-confirmar-texto></p>
    <div class="fila fin mt"><button class="boton contorno" value="no">Cancelar</button><button class="boton" value="si" data-confirmar-boton>Confirmar</button></div>
  </form>
</dialog>`;
  return documento({ titulo, cuerpo, usuario: u });
}

// Páginas de acceso (iniciar sesión, registro, recuperación) con el panel morado.
function paginaAcceso(ctx, { titulo, contenido }) {
  const cuerpo = html`
<div class="auth">
  <section class="auth-arte">
    <a class="logo" href="/">GoodCrew</a>
    <h2>Equipos equilibrados,<br>evaluaciones justas.</h2>
    <p>Forma equipos con apoyo de inteligencia artificial y da seguimiento a tus habilidades duras y blandas en cada actividad.</p>
    <div class="chips-auth">
      <span>${icono('chispa')} Equipos con IA</span>
      <span>${icono('estrella')} Coevaluación anónima</span>
      <span>${icono('grafica')} Historial de habilidades</span>
    </div>
  </section>
  <main class="auth-panel"><div class="auth-form">${contenido}</div></main>
</div>
${flashes(ctx)}`;
  return documento({ titulo, cuerpo, usuario: null });
}

module.exports = { pagina, paginaAcceso, documento };
