'use strict';
// Módulos 6 y 7: cuestionario inicial, autoevaluación, coevaluaciones y evaluación docente (vistas m06a, m06b, m07).
const { html, seguro } = require('../http/html');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const { fechaHora, fechaCorta } = require('../logic/fechas');
const { etiquetaDeNivel } = require('../logic/escala');
const ev = require('../services/evaluaciones');
const proyectos = require('../services/proyectos');
const habilidades = require('../services/habilidades');
const { nombreCorto, nombreCompleto } = require('../services/comun');

const notaNiveles = html`<p class="texto-suave mb">Muy bueno = 100 · Bueno = 75 · Regular = 50 · Malo = 25</p>`;

function descripcionHabilidad(h) {
  if (!h.version) return '';
  return html`<small> · v${h.version.numero} · ${h.version.criterios}</small>`;
}

module.exports = (r) => {
  // ---------- Cuestionario inicial (RF-58 a RF-61) ----------
  r.get('/cuestionario', { roles: ['estudiante'], sinCuestionario: true }, async (ctx) => {
    const estado = await ev.estadoCuestionario(ctx.usuario.id_usuario);
    const enc = c.encabezado('Cuestionario inicial', 'corazon');
    if (!estado.disponible) {
      return ctx.pagina({ titulo: 'Cuestionario inicial', seccion: 'inicio', contenido: html`${enc}<section class="tarjeta">${c.alerta('info', 'El cuestionario inicial aún no está disponible. El equipo de soporte debe cargar los 45 reactivos oficiales del BESSI-45. Mientras tanto puedes usar GoodCrew normalmente.')}<a class="boton" href="/inicio">Ir al inicio</a></section>` });
    }
    if (estado.completo) {
      return ctx.pagina({ titulo: 'Cuestionario inicial', seccion: 'inicio', contenido: html`${enc}<section class="tarjeta">${c.alerta('exito', 'Ya respondiste el cuestionario inicial. Tus resultados aparecen en tu perfil como punto de partida de tus habilidades blandas.')}<div class="fila"><a class="boton" href="/perfil">Ver mi perfil</a><a class="boton contorno" href="/inicio">Ir al inicio</a></div></section>` });
    }
    const paginas = Math.ceil(ev.TOTAL_REACTIVOS / ev.POR_PAGINA);
    const primeraPendiente = Math.min(paginas, Math.floor(Array.from({ length: ev.TOTAL_REACTIVOS }, (_, i) => i + 1).findIndex((id) => !estado.respuestas.has(id)) / ev.POR_PAGINA) + 1 || 1);
    let pagina = Number(ctx.query.pagina) || primeraPendiente;
    pagina = Math.max(1, Math.min(paginas, pagina));
    const desde = (pagina - 1) * ev.POR_PAGINA + 1;
    const hasta = Math.min(pagina * ev.POR_PAGINA, ev.TOTAL_REACTIVOS);
    const lista = (await ev.reactivos()).filter((x) => x.id_reactivo >= desde && x.id_reactivo <= hasta);
    const porcentaje = Math.round((100 * estado.respondidos) / ev.TOTAL_REACTIVOS);
    ctx.pagina({
      titulo: 'Cuestionario inicial', seccion: 'inicio',
      contenido: html`${enc}
      ${c.alerta('info', 'Antes de usar GoodCrew responde los 45 reactivos. Indica qué tan bien realizas cada conducta; no hay respuestas correctas.')}
      <section class="tarjeta">
        <div class="fila entre mb"><strong style="font-size:18px">Página ${pagina} de ${paginas} · reactivos ${desde} a ${hasta}</strong><span class="texto-suave">${estado.respondidos} de ${ev.TOTAL_REACTIVOS} respondidos</span></div>
        <div class="barra-progreso grande mb"><span style="width:${Math.max(6, porcentaje)}%">${porcentaje}%</span></div>
        <form method="post" action="/cuestionario" data-cuestionario>
          ${c.csrf(ctx)}<input type="hidden" name="pagina" value="${pagina}">
          ${lista.map((x) => html`<fieldset class="bloque-escala" style="border:0;padding:0 0 22px;margin:0 0 22px;border-bottom:1px solid var(--borde)">
            <legend style="font-size:18px;margin-bottom:14px;padding:0"><strong>${x.id_reactivo}.</strong> ${x.texto}</legend>
            <div class="escala cinco">${ev.OPCIONES_BESSI.map((o) => html`<input type="radio" id="r${x.id_reactivo}_${o.valor}" name="r${x.id_reactivo}" value="${o.valor}" ${estado.respuestas.get(x.id_reactivo) === o.valor ? seguro('checked') : ''}><label for="r${x.id_reactivo}_${o.valor}">${o.etiqueta}</label>`)}</div>
          </fieldset>`)}
          <div class="oculto" data-faltan>${c.alerta('error', 'Responde todos los reactivos de esta página para continuar.')}</div>
          <div class="fila entre">
            ${pagina > 1 ? html`<a class="boton contorno" href="/cuestionario?pagina=${pagina - 1}">Anterior</a>` : html`<span></span>`}
            <button class="boton" type="submit">${pagina === paginas ? 'Guardar y terminar' : 'Guardar y continuar'}</button>
          </div>
        </form>
      </section>`,
    });
  });

  r.post('/cuestionario', { roles: ['estudiante'], sinCuestionario: true }, async (ctx) => {
    const pagina = Math.max(1, Math.min(5, Number(ctx.cuerpo.pagina) || 1));
    const res = await ev.guardarPaginaCuestionario(ctx.usuario.id_usuario, pagina, ctx.cuerpo);
    if (res.completo) return ctx.redirigir('/perfil', 'exito', '¡Listo! Calculamos tu nivel inicial en las cinco habilidades blandas.');
    ctx.redirigir(`/cuestionario?pagina=${Math.min(5, pagina + 1)}`);
  });

  // ---------- Autoevaluación y coevaluación del estudiante (vista m06a) ----------
  r.get('/actividades/:id/evaluar', { roles: ['estudiante'] }, async (ctx) => {
    const yo = ctx.usuario;
    const p = await proyectos.delEstudiante(ctx.params.id, yo);
    const tab = ctx.query.tab === 'co' ? 'co' : 'auto';
    const duras = await habilidades.delProyecto(p.id_proyecto);
    const pestanas = html`<div class="pestanas">
      <a class="pestana ${tab === 'auto' ? 'activa' : ''}" href="?tab=auto">${icono('usuario')} Autoevaluación</a>
      <a class="pestana ${tab === 'co' ? 'activa' : ''}" href="?tab=co">${icono('usuarios')} Coevaluación</a></div>`;
    let cuerpo;
    let cierre = null;
    if (tab === 'auto') {
      const permiso = await ev.permisoAutoevaluacion(p, yo.id_usuario);
      const hechas = await ev.autoevaluacionesDe(p.id_proyecto, yo.id_usuario);
      const porHab = new Map(hechas.map((x) => [x.id_habilidad, x.nivel]));
      cierre = p.periodo.autoevaluacion_dura?.fecha_fin;
      const listo = hechas.length >= duras.length && duras.length > 0;
      cuerpo = html`<section class="tarjeta">
        <h2 class="titulo-seccion">Mi autoevaluación de habilidades duras</h2>
        ${!duras.length ? c.alerta('info', 'Esta actividad no tiene habilidades duras para autoevaluar.') : ''}
        ${listo ? c.alerta('exito', 'Ya registraste tu autoevaluación. Cada evaluación se guarda una sola vez.') : ''}
        ${!listo && !permiso.permitido && duras.length ? c.alerta('info', permiso.motivo) : ''}
        ${duras.length ? html`<form method="post" action="/actividades/${p.id_proyecto}/autoevaluacion">${c.csrf(ctx)}
          <p class="texto-suave mb">Elige un nivel por cada habilidad, según los criterios de tu docente.</p>
          ${duras.map((h) => html`<div class="bloque-escala"><h4>${h.nombre}${descripcionHabilidad(h)}</h4>${c.escala(`n_${h.id_habilidad}`, porHab.get(h.id_habilidad), { deshabilitado: listo || !permiso.permitido })}</div>`)}
          ${notaNiveles}
          ${!listo && permiso.permitido ? html`<div class="fila fin"><a class="boton contorno" href="/actividades/${p.id_proyecto}">Cancelar</a><button class="boton">Enviar autoevaluación</button></div>` : ''}
        </form>` : ''}
      </section>`;
    } else {
      const co = p.estado === 'finalizado' ? await ev.coevaluacionesPendientes(yo, p) : null;
      if (!co || !co.equipo) {
        cuerpo = html`<section class="tarjeta">${c.alerta('info', p.estado === 'activo' ? 'Las coevaluaciones se abren cuando la actividad pasa a Finalizada.' : p.estado === 'cerrado' ? 'La actividad está cerrada: ya no se aceptan evaluaciones.' : 'No perteneces a un equipo de esta actividad.')}</section>`;
      } else {
        const cat = ctx.query.cat === 'blandas' || (!co.duras.length && co.blandas.length) ? 'blandas' : 'duras';
        const seleccionado = co.companeros.find((x) => String(x.usuario.id_usuario) === String(ctx.query.companero))
          || co.companeros.find((x) => !(cat === 'duras' ? x.durasCompleta : x.blandasCompleta)) || co.companeros[0];
        const completos = co.companeros.filter((x) => x.completa).length;
        const tipo = cat === 'duras' ? 'coevaluacion_dura' : 'coevaluacion_blanda';
        cierre = p.periodo[tipo]?.fecha_fin;
        const abierto = ev.periodoAbierto(p, tipo);
        const lista = cat === 'duras' ? co.duras.map((h) => ({ id: h.id_habilidad, nombre: h.nombre, extra: descripcionHabilidad(h) })) : co.blandas.map((b) => ({ id: b.id_blanda, nombre: b.nombre, extra: '' }));
        const dadas = seleccionado ? (cat === 'duras' ? seleccionado.duras : seleccionado.blandas) : {};
        const hecha = seleccionado && (cat === 'duras' ? seleccionado.durasCompleta : seleccionado.blandasCompleta);
        cuerpo = html`<div class="rejilla lateral-izq">
          <section class="tarjeta">
            <h2 class="titulo-seccion" style="font-size:26px">Mi equipo</h2>
            ${co.companeros.map((x) => html`<a class="companero ${seleccionado && x.usuario.id_usuario === seleccionado.usuario.id_usuario ? 'actual' : ''}" href="?tab=co&cat=${cat}&companero=${x.usuario.id_usuario}">${c.avatar(x.usuario)}<span><strong>${nombreCorto(x.usuario)}</strong>${x.completa ? c.insignia('Completada', 'completa') : c.insignia('Pendiente', 'pendiente')}</span></a>`)}
            <p class="texto-suave mt">No puedes coevaluarte. Tu compañero verá el promedio, nunca quién lo evaluó.</p>
            <div class="barra-progreso mt"><span style="width:${co.companeros.length ? (100 * completos) / co.companeros.length : 0}%"></span></div>
            <p class="texto-suave mt-sm">${completos} de ${co.companeros.length} compañeros</p>
          </section>
          <section class="tarjeta">
            ${seleccionado ? html`<div class="fila mb">${c.avatar(seleccionado.usuario, 'md')}<div style="flex:1"><strong style="font-size:24px">${nombreCorto(seleccionado.usuario)}</strong><p class="texto-suave">${seleccionado.usuario.disciplina || ''}</p></div>
              ${co.duras.length ? html`<a class="pestana ${cat === 'duras' ? 'activa' : ''}" href="?tab=co&cat=duras&companero=${seleccionado.usuario.id_usuario}">${icono('dura')} Duras</a>` : ''}
              ${co.blandas.length ? html`<a class="pestana ${cat === 'blandas' ? 'activa' : ''}" href="?tab=co&cat=blandas&companero=${seleccionado.usuario.id_usuario}">${icono('corazon')} Blandas</a>` : ''}</div>
            ${hecha ? c.alerta('exito', `Ya enviaste esta coevaluación de habilidades ${cat}.`) : ''}
            ${!hecha && !abierto ? c.alerta('info', `El periodo de coevaluación de habilidades ${cat} no está abierto.`) : ''}
            <form method="post" action="/actividades/${p.id_proyecto}/coevaluacion">${c.csrf(ctx)}
              <input type="hidden" name="companero" value="${seleccionado.usuario.id_usuario}"><input type="hidden" name="cat" value="${cat}">
              ${lista.map((h) => html`<div class="bloque-escala"><h4>${h.nombre}${h.extra}</h4>${c.escala(`n_${h.id}`, dadas[h.id], { deshabilitado: hecha || !abierto })}</div>`)}
              ${notaNiveles}
              ${!hecha && abierto ? html`<div class="fila fin"><a class="boton contorno" href="/actividades/${p.id_proyecto}">Cancelar</a><button class="boton">Enviar evaluación</button></div>` : ''}
            </form>` : html`<p class="texto-suave">Tu equipo no tiene más integrantes.</p>`}
          </section>
        </div>`;
      }
    }
    ctx.pagina({
      titulo: `Evaluaciones · ${p.nombre}`, seccion: 'actividades',
      contenido: html`${c.encabezado(`Evaluaciones · ${p.nombre}`, 'portapapeles')}
        <div class="fila entre mb">${pestanas}${cierre ? html`<span class="pildora-estado">${icono('calendario')} Cierra ${fechaHora(cierre)}</span>` : ''}</div>
        ${cuerpo}`,
    });
  });

  r.post('/actividades/:id/autoevaluacion', { roles: ['estudiante'] }, async (ctx) => {
    const p = await proyectos.delEstudiante(ctx.params.id, ctx.usuario);
    await ev.guardarAutoevaluacion(ctx.usuario, p, ctx.cuerpo);
    ctx.redirigir(`/actividades/${p.id_proyecto}`, 'exito', 'Tu autoevaluación se registró.');
  });

  r.post('/actividades/:id/coevaluacion', { roles: ['estudiante'] }, async (ctx) => {
    const p = await proyectos.delEstudiante(ctx.params.id, ctx.usuario);
    const cat = ctx.cuerpo.cat === 'blandas' ? 'blandas' : 'duras';
    if (cat === 'duras') await ev.guardarCoevaluacionDura(ctx.usuario, p, ctx.cuerpo.companero, ctx.cuerpo);
    else await ev.guardarCoevaluacionBlanda(ctx.usuario, p, ctx.cuerpo.companero, ctx.cuerpo);
    // Lleva a la siguiente coevaluación pendiente.
    const co = await ev.coevaluacionesPendientes(ctx.usuario, p);
    const sig = co.companeros.find((x) => !x.durasCompleta) ? { cat: 'duras', x: co.companeros.find((x) => !x.durasCompleta) }
      : co.companeros.find((x) => !x.blandasCompleta) ? { cat: 'blandas', x: co.companeros.find((x) => !x.blandasCompleta) } : null;
    if (!sig) return ctx.redirigir(`/actividades/${p.id_proyecto}`, 'exito', 'Completaste todas tus coevaluaciones. ¡Gracias!');
    ctx.redirigir(`/actividades/${p.id_proyecto}/evaluar?tab=co&cat=${sig.cat}&companero=${sig.x.usuario.id_usuario}`, 'exito', 'Coevaluación enviada.');
  });

  // ---------- Evaluación docente (vista m06b, RF-49) ----------
  r.get('/actividades/:id/evaluacion-docente', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    const seg = await ev.seguimiento(p);
    const conEquipo = seg.estudiantes.filter((e) => e.equipo).sort((a, b) => a.equipo.numero - b.equipo.numero);
    const pendientes = conEquipo.filter((e) => !ev.completo(e.docente)).length;
    const abierto = ev.periodoAbierto(p, 'docente_dura');
    const sel = conEquipo.find((e) => String(e.usuario.id_usuario) === String(ctx.query.estudiante)) || conEquipo.find((e) => !ev.completo(e.docente)) || conEquipo[0];
    const aviso = p.estado !== 'finalizado' ? c.alerta('info', p.estado === 'activo' ? 'La evaluación docente se abre cuando la actividad pasa a Finalizada.' : 'La actividad está cerrada: ya no se aceptan evaluaciones.')
      : !abierto ? c.alerta('info', `El periodo de evaluación docente está ${proyectos.ETIQUETA_ESTADO_PERIODO[proyectos.estadoPeriodo(p.periodo.docente_dura, p)].toLowerCase()}. Puedes ampliarlo desde la actividad.`) : '';
    ctx.pagina({
      titulo: 'Evaluación docente', seccion: 'seguimiento',
      contenido: html`${c.encabezado('Evaluación docente', 'portapapeles')}
      <div class="fila entre mb"><div class="fila"><a class="pestana" href="/actividades/${p.id_proyecto}">${p.nombre}</a>${c.insigniaProyecto(p.estado)}</div>${p.periodo.docente_dura ? html`<span class="pildora-estado">${icono('calendario')} Cierra ${fechaCorta(p.periodo.docente_dura.fecha_fin)}</span>` : ''}</div>
      ${aviso}
      <section class="tarjeta">
        <h2 class="titulo-seccion">Estudiantes por evaluar ${pendientes ? c.insignia(`${pendientes} pendientes`, 'pendiente') : c.insignia('Completa', 'completa')}</h2>
        ${conEquipo.length ? html`<div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Estudiante</th><th>Equipo</th>${seg.duras.map((h) => html`<th>${h.nombre}</th>`)}<th>Estado</th><th></th></tr></thead><tbody>
          ${conEquipo.map((e) => html`<tr><td><span class="persona">${c.avatar(e.usuario)}${nombreCorto(e.usuario)}</span></td><td>Equipo ${e.equipo.numero}</td>
            ${seg.duras.map((h) => html`<td>${e.docentePorHabilidad[h.id_habilidad] ? c.insignia(etiquetaDeNivel(e.docentePorHabilidad[h.id_habilidad]), e.docentePorHabilidad[h.id_habilidad]) : c.insignia('—')}</td>`)}
            <td>${ev.completo(e.docente) ? c.insignia('Completa', 'completa') : c.insignia('Pendiente', 'pendiente')}</td>
            <td><a class="enlace" href="?estudiante=${e.usuario.id_usuario}#evaluar">Evaluar</a></td></tr>`)}
        </tbody></table></div>` : html`<p class="texto-suave">No hay estudiantes en equipos todavía.</p>`}
      </section>
      ${sel ? html`<section class="tarjeta" id="evaluar">
        <div class="fila mb">${c.avatar(sel.usuario, 'md')}<div><strong style="font-size:24px">${nombreCompleto(sel.usuario)}</strong><p class="texto-suave">Equipo ${sel.equipo.numero} · ${sel.usuario.disciplina || ''}</p></div></div>
        <form method="post" action="/actividades/${p.id_proyecto}/evaluacion-docente">${c.csrf(ctx)}<input type="hidden" name="estudiante" value="${sel.usuario.id_usuario}">
          <div class="rejilla dos">${seg.duras.map((h) => {
            const hecho = sel.docentePorHabilidad[h.id_habilidad];
            return html`<div class="bloque-escala"><h4>${h.nombre}${descripcionHabilidad(h)}</h4>${c.escala(`n_${h.id_habilidad}`, hecho, { deshabilitado: Boolean(hecho) || !abierto || p.estado !== 'finalizado', requerido: false })}</div>`;
          })}</div>
          <div class="fila entre"><p class="texto-suave">Cada evaluación se guarda una sola vez por estudiante y habilidad.</p>
            ${abierto && p.estado === 'finalizado' && !ev.completo(sel.docente) ? html`<button class="boton">Guardar evaluación</button>` : ''}</div>
        </form>
      </section>` : ''}`,
    });
  });

  r.post('/actividades/:id/evaluacion-docente', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    await ev.guardarEvaluacionDocente(ctx.usuario, p, Number(ctx.cuerpo.estudiante), ctx.cuerpo);
    const seg = await ev.seguimiento(p);
    const sig = seg.estudiantes.find((e) => e.equipo && !ev.completo(e.docente));
    ctx.redirigir(`/actividades/${p.id_proyecto}/evaluacion-docente${sig ? `?estudiante=${sig.usuario.id_usuario}#evaluar` : ''}`, 'exito', 'Evaluación guardada.');
  });
};
