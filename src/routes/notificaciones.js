'use strict';
// Módulo 10: bandeja de notificaciones y panel de seguimiento (vista m10).
const { html } = require('../http/html');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const { relativa } = require('../logic/fechas');
const { config } = require('../config');
const notificaciones = require('../services/notificaciones');
const proyectos = require('../services/proyectos');
const evaluaciones = require('../services/evaluaciones');
const { panelSeguimiento } = require('./seguimiento-vista');

const ICONO = {
  recordatorio_48h: ['alerta', 'aviso'], recordatorio_24h: ['alerta', 'aviso'], pendientes: ['portapapeles', ''],
  participante_sin_equipo: ['usuarios', 'verde'], nuevo_participante: ['usuarios', 'verde'], asignacion: ['usuarios', 'verde'],
  resultados: ['grafica', ''], apertura: ['calendario', ''], invitacion: ['correo', ''],
};

// Convierte enlaces de la propia plataforma en enlaces clicables, escapando todo lo demás.
function mensajeConEnlaces(texto) {
  const partes = String(texto).split(/(https?:\/\/[^\s]+)/g);
  return partes.map((p, i) => (i % 2 && p.startsWith(`${config.appUrl}/`) ? html`<a href="${p}">${p}</a>` : html`${p}`));
}

module.exports = (r) => {
  r.get('/notificaciones', { sinCuestionario: true }, async (ctx) => {
    const lista = await notificaciones.listar(ctx.usuario.id_usuario);
    let panel = '';
    if (ctx.usuario.rol === 'docente') {
      const ps = await proyectos.listarDocente(ctx.usuario.id_usuario, { estados: ['finalizado', 'activo'] });
      const p = ps.find((x) => x.estado === 'finalizado') || ps[0];
      if (p) panel = await panelSeguimiento(ctx, await proyectos.obtener(p.id_proyecto), { compacto: true });
    }
    const bandeja = html`<section class="tarjeta compacta">
      <h2 class="titulo-seccion">Recientes <span class="derecha">${lista.some((n) => !n.leida) ? html`<form method="post" action="/notificaciones/leer-todas" style="display:inline">${c.csrf(ctx)}<button class="enlace">Marcar todas como leídas</button></form>` : 'Al día'}</span></h2>
      ${lista.length ? lista.map((n) => {
        const [ic, clase] = ICONO[n.tipo] || ['campana', ''];
        return html`<article class="notif ${n.leida ? 'leida' : ''}">
          <span class="icono-n ${clase}">${icono(ic)}</span>
          <div class="cuerpo"><strong>${n.titulo}</strong><p>${mensajeConEnlaces(n.mensaje)}</p>
            <div class="fila mt-sm">${n.id_proyecto ? html`<a class="enlace texto-pequeno" href="/actividades/${n.id_proyecto}">Ver actividad</a>` : ''}${!n.leida ? html`<form method="post" action="/notificaciones/${n.id_notificacion}/leer">${c.csrf(ctx)}<button class="enlace texto-pequeno">Marcar como leída</button></form>` : ''}</div>
          </div>
          <time datetime="${n.fecha}">${relativa(n.fecha)}</time>
        </article>`;
      }) : html`<div class="vacio">${icono('campana')}<h3>Sin notificaciones</h3><p>Aquí verás aperturas de evaluaciones, recordatorios y resultados.</p></div>`}
    </section>`;
    ctx.pagina({
      titulo: 'Notificaciones', seccion: 'notificaciones',
      contenido: html`${c.encabezado('Notificaciones', 'campana')}${panel ? html`<div class="rejilla lateral">${bandeja}${panel}</div>` : bandeja}`,
    });
  });

  r.post('/notificaciones/:id/leer', { sinCuestionario: true }, async (ctx) => {
    await notificaciones.marcarLeida(ctx.usuario.id_usuario, Number(ctx.params.id));
    ctx.redirigir(ctx.volver('/notificaciones'));
  });

  r.post('/notificaciones/leer-todas', { sinCuestionario: true }, async (ctx) => {
    await notificaciones.marcarTodas(ctx.usuario.id_usuario);
    ctx.redirigir('/notificaciones');
  });
};
