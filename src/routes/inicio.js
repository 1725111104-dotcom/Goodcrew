'use strict';
// Inicio del estudiante y del docente (vista f01).
const { html } = require('../http/html');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const { fechaCorta, diaMes } = require('../logic/fechas');
const proyectos = require('../services/proyectos');
const evaluaciones = require('../services/evaluaciones');
const { nombreCorto, nombreDocente } = require('../services/comun');

function modalUnirse(ctx) {
  return html`<dialog class="modal" id="modal-unirse">
    <form method="post" action="/actividades/unirse" data-unirse>
      ${c.csrf(ctx)}
      <div class="cabeza"><div class="icono-cuadro">${icono('llave')}</div><h2>Unirme a una actividad</h2><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('x')}</button></div>
      <p class="texto-suave mb">Escribe el código que te compartió tu docente o abre la invitación que llegó a tu correo.</p>
      <div class="campo"><label for="codigo">Código de acceso</label><input type="text" id="codigo" name="codigo" class="entrada entrada-codigo" maxlength="9" autocomplete="off" required data-codigo></div>
      <div data-vista-codigo></div>
      <div class="fila fin"><button type="button" class="boton contorno" data-cerrar>Cancelar</button><button class="boton" type="submit">Unirme</button></div>
    </form>
  </dialog>`;
}

async function tarjetaEstudiante(ctx, p) {
  const yo = ctx.usuario;
  const equipo = await proyectos.equipoDe(p.id_proyecto, yo.id_usuario);
  const companeros = equipo ? equipo.integrantes.filter((u) => u.id_usuario !== yo.id_usuario) : [];
  let accion;
  if (p.estado === 'finalizado' && equipo) {
    const co = await evaluaciones.coevaluacionesPendientes(yo, p);
    const pendientes = co.companeros.filter((x) => !x.completa).length;
    const abierto = evaluaciones.periodoAbierto(p, 'coevaluacion_dura') || evaluaciones.periodoAbierto(p, 'coevaluacion_blanda');
    const cierre = [p.periodo.coevaluacion_dura, p.periodo.coevaluacion_blanda].filter(Boolean).map((x) => x.fecha_fin).sort().pop();
    if (pendientes && abierto) {
      accion = html`<a class="accion-tarjeta naranja" href="/actividades/${p.id_proyecto}/evaluar?tab=co"><span class="boton-icono">${icono('usuarios')}</span><strong>Coevaluar a mi equipo</strong><span>${pendientes} de ${co.companeros.length} pendientes · cierra ${diaMes(cierre)}</span></a>`;
    }
  }
  if (!accion && p.estado === 'activo') {
    const permiso = await evaluaciones.permisoAutoevaluacion(p, yo.id_usuario);
    const hechas = await evaluaciones.autoevaluacionesDe(p.id_proyecto, yo.id_usuario);
    if (permiso.permitido && !hechas.length) {
      accion = html`<a class="accion-tarjeta" href="/actividades/${p.id_proyecto}/evaluar?tab=auto"><span class="boton-icono">${icono('usuario')}</span><strong>Autoevaluarme</strong><span>cierra ${diaMes(p.periodo.autoevaluacion_dura?.fecha_fin)}</span></a>`;
    }
  }
  if (!accion) {
    accion = html`<a class="accion-tarjeta" href="/actividades/${p.id_proyecto}"><span class="boton-icono">${icono('usuarios')}</span><strong>Ver actividad</strong><span>${equipo ? `Equipo ${equipo.numero} · sin evaluaciones pendientes` : 'Aún sin equipo'}</span></a>`;
  }
  const miembros = companeros.length
    ? companeros.map((u) => html`<a class="integrante" href="/usuarios/${u.id_usuario}">${c.avatar(u)}<strong>${nombreCorto(u)}</strong><span>${u.disciplina || ''}</span></a>`)
    : html`<div class="integrante" style="grid-column: span 3;justify-content:center">${icono('usuarios')}<strong>${equipo ? 'Equipo sin más integrantes' : 'Aún sin equipo'}</strong><span>${equipo ? '' : 'Tu docente formará los equipos con ayuda de la IA.'}</span></div>`;
  return html`<section class="tarjeta proyecto-tarjeta ${p.estado === 'finalizado' ? 'franja-secundaria' : 'franja'}">
    <div class="proyecto-cabeza"><h2><a href="/actividades/${p.id_proyecto}" style="color:inherit">${p.nombre}</a></h2>${c.insigniaProyecto(p.estado)}<span class="docente">${nombreDocente(p.docente)}</span></div>
    <div class="integrantes">${miembros}${accion}</div>
    <p class="fecha-fin">${icono('calendario')}<strong>Finalización:</strong> ${fechaCorta(p.fechaFinal)}</p>
  </section>`;
}

async function tarjetaDocente(ctx, p) {
  const parts = await proyectos.participantes(p.id_proyecto);
  const equipos = await proyectos.equiposConIntegrantes(p.id_proyecto);
  let accion;
  if (p.estado === 'activo' && !p.equipos_confirmados) {
    accion = html`<a class="accion-tarjeta" href="/actividades/${p.id_proyecto}/equipos"><span class="boton-icono">${icono('chispa')}</span><strong>Generar equipos</strong><span>${parts.length} participantes</span></a>`;
  } else if (p.estado === 'finalizado') {
    const seg = await evaluaciones.seguimiento(p);
    const pend = seg.estudiantes.filter((e) => e.equipo && !evaluaciones.completo(e.docente)).length;
    accion = pend && evaluaciones.periodoAbierto(p, 'docente_dura')
      ? html`<a class="accion-tarjeta naranja" href="/actividades/${p.id_proyecto}/evaluacion-docente"><span class="boton-icono">${icono('portapapeles')}</span><strong>Evaluar a mis estudiantes</strong><span>${pend} pendientes · cierra ${diaMes(p.periodo.docente_dura?.fecha_fin)}</span></a>`
      : html`<a class="accion-tarjeta" href="/actividades/${p.id_proyecto}/seguimiento"><span class="boton-icono">${icono('grafica')}</span><strong>Ver seguimiento</strong><span>${pend ? `${pend} evaluaciones docentes pendientes` : 'Evaluación docente completa'}</span></a>`;
  } else {
    const sinEquipo = parts.filter((x) => !x.equipo).length;
    accion = html`<a class="accion-tarjeta ${sinEquipo ? 'naranja' : ''}" href="/actividades/${p.id_proyecto}"><span class="boton-icono">${icono('usuarios')}</span><strong>Ver actividad</strong><span>${sinEquipo ? `${sinEquipo} participantes sin equipo` : `${equipos.length} equipos confirmados`}</span></a>`;
  }
  const datos = [
    ['usuarios', parts.length, 'Participantes'],
    ['chispa', equipos.length, 'Equipos'],
    ['llave', p.codigo_acceso, 'Código de acceso'],
  ];
  return html`<section class="tarjeta proyecto-tarjeta ${p.estado === 'finalizado' ? 'franja-secundaria' : 'franja'}">
    <div class="proyecto-cabeza"><h2><a href="/actividades/${p.id_proyecto}" style="color:inherit">${p.nombre}</a></h2>${c.insigniaProyecto(p.estado)}<span class="docente">Equipos de ${p.tamano_equipo} integrantes</span></div>
    <div class="integrantes">${datos.map(([ic, valor, texto]) => html`<div class="integrante" style="justify-content:center"><span class="icono-cuadro" style="margin-bottom:14px">${icono(ic)}</span><strong style="font-size:26px">${valor}</strong><span>${texto}</span></div>`)}${accion}</div>
    <p class="fecha-fin">${icono('calendario')}<strong>Finalización:</strong> ${fechaCorta(p.fechaFinal)}</p>
  </section>`;
}

module.exports = (r) => {
  r.get('/inicio', { roles: ['estudiante', 'docente'] }, async (ctx) => {
    const u = ctx.usuario;
    if (u.rol === 'estudiante') {
      const lista = await proyectos.listarEstudiante(u.id_usuario, { estados: ['activo', 'finalizado'] });
      const tarjetas = [];
      for (const p of lista) tarjetas.push(await tarjetaEstudiante(ctx, p));
      return ctx.pagina({
        titulo: 'Inicio', seccion: 'inicio',
        contenido: html`${c.encabezado('Inicio', 'inicio', html`<button type="button" class="boton" data-abrir="modal-unirse">${icono('llave')} Unirme a una actividad</button><span class="pildora-estado"><span class="punto"></span>${lista.length} ${lista.length === 1 ? 'actividad' : 'actividades'} en curso</span>`)}
          ${tarjetas.length ? tarjetas : html`<section class="tarjeta vacio">${icono('cohete')}<h3>Aún no participas en actividades</h3><p>Únete con el código que te compartió tu docente.</p><button type="button" class="boton mt" data-abrir="modal-unirse">Unirme a una actividad</button></section>`}
          ${modalUnirse(ctx)}`,
      });
    }
    const lista = await proyectos.listarDocente(u.id_usuario, { estados: ['activo', 'finalizado'] });
    const tarjetas = [];
    for (const p of lista) tarjetas.push(await tarjetaDocente(ctx, p));
    ctx.pagina({
      titulo: 'Inicio', seccion: 'inicio',
      contenido: html`${c.encabezado('Inicio', 'inicio', html`<a class="boton" href="/actividades/nueva">${icono('mas')} Nueva actividad</a><span class="pildora-estado"><span class="punto"></span>${lista.length} ${lista.length === 1 ? 'actividad' : 'actividades'} en curso</span>`)}
        ${tarjetas.length ? tarjetas : html`<section class="tarjeta vacio">${icono('cohete')}<h3>Crea tu primera actividad</h3><p>Configura las habilidades, el tamaño de los equipos y los periodos de evaluación.</p><a class="boton mt" href="/actividades/nueva">Nueva actividad</a></section>`}`,
    });
  });
};

module.exports.modalUnirse = modalUnirse;
