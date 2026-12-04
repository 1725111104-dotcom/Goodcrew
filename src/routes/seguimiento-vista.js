'use strict';
// Panel de seguimiento de evaluaciones (RF-57, RF-89) compartido por Notificaciones y Seguimiento.
const { html } = require('../http/html');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const evaluaciones = require('../services/evaluaciones');

const fraccion = (x) => (x.esperadas ? `${x.hechas}/${x.esperadas}` : '—');

async function panelSeguimiento(ctx, proyecto, { compacto = false } = {}) {
  const seg = await evaluaciones.seguimiento(proyecto);
  const lineas = [
    ['Autoevaluación (duras)', seg.totales.auto, ''],
    ['Coevaluación (duras)', seg.totales.coDuras, ''],
    ['Coevaluación (blandas)', seg.totales.coBlandas, ''],
    ['Evaluación docente', seg.totales.docente, 'naranja'],
  ];
  return html`<section class="tarjeta compacta">
    <h2 class="titulo-seccion naranja" style="font-size:24px">Seguimiento · ${proyecto.nombre}</h2>
    ${lineas.map(([t, x, clase]) => html`<div class="progreso-linea"><div class="cabeza"><span>${t}</span><strong>${evaluaciones.porcentaje(x)}%</strong></div><div class="barra-progreso ${clase}"><span style="width:${evaluaciones.porcentaje(x)}%"></span></div></div>`)}
    ${seg.porEquipo.length ? html`<div class="tabla-envoltura mt"><table class="tabla"><thead><tr><th>Equipo</th><th>Co. duras</th><th>Co. blandas</th><th>Docente</th></tr></thead>
      <tbody>${seg.porEquipo.map((e) => html`<tr><td>Equipo ${e.equipo.numero}</td><td>${fraccion(e.coDuras)}</td><td>${fraccion(e.coBlandas)}</td><td>${fraccion(e.docente)}</td></tr>`)}</tbody></table></div>` : html`<p class="texto-suave mt">Los equipos aún no están confirmados.</p>`}
    ${proyecto.estado === 'finalizado' ? html`<div class="fila mt">
      <a class="boton contorno pequeno" href="/actividades/${proyecto.id_proyecto}#periodos">Ampliar periodo</a>
      ${!proyecto.cierre_excepcional ? html`<form method="post" action="/actividades/${proyecto.id_proyecto}/cierre-excepcional" data-confirmar="Los resultados se calcularán con las evaluaciones válidas recibidas hasta ahora y quedarán como parciales. La actividad pasará a Cerrada. ¿Autorizas el cierre excepcional?">${c.csrf(ctx)}<button class="boton peligro pequeno">Autorizar cierre excepcional</button></form>` : ''}
    </div>` : ''}
    ${compacto ? html`<p class="mt"><a class="enlace" href="/actividades/${proyecto.id_proyecto}/seguimiento">Ver detalle por estudiante ${icono('flecha')}</a></p>` : ''}
  </section>`;
}

function estadoCelda(x) {
  if (!x.esperadas) return html`<span class="texto-suave">—</span>`;
  return evaluaciones.completo(x) ? c.insignia(`Completa · ${x.hechas}/${x.esperadas}`, 'completa') : c.insignia(`Pendiente · ${x.hechas}/${x.esperadas}`, 'pendiente');
}

async function tablaEstudiantes(proyecto) {
  const seg = await evaluaciones.seguimiento(proyecto);
  return html`<div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Estudiante</th><th>Equipo</th><th>Autoevaluación</th><th>Coevaluaciones duras</th><th>Coevaluaciones blandas</th><th>Evaluación docente</th></tr></thead>
    <tbody>${seg.estudiantes.map((e) => html`<tr>
      <td><a class="persona" href="/usuarios/${e.usuario.id_usuario}" style="color:inherit">${c.avatar(e.usuario)}<span>${e.usuario.nombre} ${e.usuario.apellidos}</span></a></td>
      <td>${e.equipo ? `Equipo ${e.equipo.numero}` : c.insignia('Sin equipo', 'naranja')}</td>
      <td>${estadoCelda(e.auto)}</td><td>${estadoCelda(e.coDuras)}</td><td>${estadoCelda(e.coBlandas)}</td><td>${estadoCelda(e.docente)}</td>
    </tr>`)}</tbody></table></div>
    <p class="nota-tabla">Las coevaluaciones cuentan las que cada estudiante ya registró. Nunca se muestra quién asignó cada coevaluación.</p>`;
}

module.exports = { panelSeguimiento, tablaEstudiantes };
