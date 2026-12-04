'use strict';
// Módulo 8: resultados por actividad (vista m08), exportación e historial (vista f06).
const { html } = require('../http/html');
const { db } = require('../supabase/rest');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const { fechaCorta } = require('../logic/fechas');
const { etiquetaPromedio, claveEtiqueta } = require('../logic/escala');
const proyectos = require('../services/proyectos');
const resultados = require('../services/resultados');
const { ErrorNegocio, nombreCorto, nombreCompleto, nombreDocente, agruparPor } = require('../services/comun');

const ICONOS_HIST = ['cohete', 'grafica', 'chispa', 'estrella', 'libro'];

function celdaFinal(v) {
  return v === null || v === undefined ? html`<strong>—</strong>` : html`<strong>${Number(v).toFixed(2)}</strong>`;
}

async function fechaCalculo(idProyecto) {
  const f = await db.from('resultados_proyecto_duras').select('fecha_calculo').eq('id_proyecto', idProyecto).order('fecha_calculo', { asc: false }).limit(1);
  return f.length ? f[0].fecha_calculo : null;
}

function csvCampo(v) {
  const s = v === null || v === undefined ? '' : String(v);
  const seguro = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // evita fórmulas al abrir en hojas de cálculo
  return /[",\n;]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

module.exports = (r) => {
  // RF-74: resultados de los integrantes de los equipos que supervisa el docente.
  r.get('/actividades/:id/resultados', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    const cat = ctx.query.cat === 'blandas' ? 'blandas' : 'duras';
    const datos = await resultados.calcularFilas(p);
    const calculado = p.estado === 'cerrado' ? await fechaCalculo(p.id_proyecto) : null;
    const porEquipo = agruparPor(cat === 'duras' ? datos.filasDuras : datos.filasBlandas, (f) => f.equipo.id_equipo);
    const etiquetaEstado = p.estado === 'cerrado' ? `Cerrada · calculado ${fechaCorta(calculado)}` : p.estado === 'finalizado' ? 'Vista previa · la actividad sigue Finalizada' : 'Vista previa · actividad Activa';
    const tablas = datos.equipos.map((eq) => {
      const filas = porEquipo.get(eq.id_equipo) || [];
      if (cat === 'duras') {
        return html`<section class="tarjeta"><h2 class="titulo-seccion">Equipo ${eq.numero} <span class="texto-suave" style="font-size:16px;font-weight:400">· 15% auto + 50% coevaluación + 35% docente</span></h2>
          <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Integrante</th><th>Habilidad</th><th>Auto</th><th>Prom. co</th><th>Docente</th><th>Final</th><th>Nivel</th><th>Estado</th></tr></thead><tbody>
          ${filas.map((f) => html`<tr><td><a class="persona" href="/usuarios/${f.usuario.id_usuario}" style="color:inherit">${c.avatar(f.usuario)}${nombreCorto(f.usuario)}</a></td><td>${f.habilidad.nombre}</td><td>${f.autoevaluacion ?? '—'}</td><td>${f.prom_coevaluacion === null ? '—' : Number(f.prom_coevaluacion).toFixed(2)}${f.numCo ? html`<span class="secundario">${f.numCo} ${f.numCo === 1 ? 'evaluación' : 'evaluaciones'}</span>` : ''}</td><td>${f.eval_docente ?? '—'}</td><td>${celdaFinal(f.calificacion)}</td><td>${f.calificacion === null ? '—' : etiquetaPromedio(f.calificacion)}</td><td>${c.insigniaEstado(f.estado)}</td></tr>`)}
          </tbody></table></div>
          <p class="nota-tabla">Parcial: faltó un componente y su peso se repartió (RF-54 a RF-56). Pendiente: falta la evaluación docente. Nunca se muestra quién coevaluó.</p></section>`;
      }
      return html`<section class="tarjeta"><h2 class="titulo-seccion">Equipo ${eq.numero} <span class="texto-suave" style="font-size:16px;font-weight:400">· promedio de coevaluaciones de sus compañeros</span></h2>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Integrante</th><th>Habilidad</th><th>Coevaluaciones</th><th>Promedio</th><th>Nivel</th></tr></thead><tbody>
        ${filas.map((f) => html`<tr><td><a class="persona" href="/usuarios/${f.usuario.id_usuario}" style="color:inherit">${c.avatar(f.usuario)}${nombreCorto(f.usuario)}</a></td><td>${f.blanda.nombre}</td><td>${f.num}</td><td>${celdaFinal(f.promedio)}</td><td>${f.promedio === null ? c.insignia('pendiente', 'pendiente') : etiquetaPromedio(f.promedio)}</td></tr>`)}
        </tbody></table></div>
        <p class="nota-tabla">Las coevaluaciones sin registrar no cuentan como cero (RF-71). Al cerrar, el promedio se acumula con el cuestionario inicial dentro de tu catálogo (RF-68).</p></section>`;
    });
    ctx.pagina({
      titulo: `Resultados · ${p.nombre}`, seccion: 'historial',
      contenido: html`${c.encabezado(`Resultados · ${p.nombre}`, 'grafica', html`<a class="boton naranja" href="/actividades/${p.id_proyecto}/resultados.csv">${icono('descargar')} Exportar</a>`)}
        <div class="fila entre mb"><div class="pestanas"><a class="pestana ${cat === 'blandas' ? 'activa' : ''}" href="?cat=blandas">${icono('corazon')} Blandas</a><a class="pestana ${cat === 'duras' ? 'activa' : ''}" href="?cat=duras">${icono('dura')} Duras</a></div><span class="insignia" style="font-size:15px;padding:10px 18px">${etiquetaEstado}</span></div>
        ${p.cierre_excepcional ? c.alerta('aviso', 'Cierre excepcional autorizado: los resultados se calcularon con las evaluaciones válidas recibidas (RF-31, RF-56).') : ''}
        ${tablas.length ? tablas : html`<section class="tarjeta vacio">${icono('usuarios')}<h3>Sin equipos</h3><p>Los resultados aparecen cuando hay equipos confirmados.</p></section>`}`,
    });
  });

  r.get('/actividades/:id/resultados.csv', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    const datos = await resultados.calcularFilas(p);
    const lineas = [['Equipo', 'Integrante', 'Correo', 'Categoría', 'Habilidad', 'Autoevaluación', 'Promedio coevaluación', 'Evaluación docente', 'Final', 'Nivel', 'Estado'].join(',')];
    for (const f of datos.filasDuras) {
      lineas.push([f.equipo.numero, nombreCompleto(f.usuario), f.usuario.email, 'Dura', f.habilidad.nombre, f.autoevaluacion, f.prom_coevaluacion, f.eval_docente, f.calificacion, f.calificacion === null ? '' : etiquetaPromedio(f.calificacion), f.estado].map(csvCampo).join(','));
    }
    for (const f of datos.filasBlandas) {
      lineas.push([f.equipo.numero, nombreCompleto(f.usuario), f.usuario.email, 'Blanda', f.blanda.nombre, '', f.promedio, '', f.promedio, f.promedio === null ? '' : etiquetaPromedio(f.promedio), f.promedio === null ? 'pendiente' : ''].map(csvCampo).join(','));
    }
    const nombre = `resultados-${p.nombre.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || p.id_proyecto}.csv`;
    ctx.res.archivo('﻿' + lineas.join('\r\n'), 'text/csv; charset=utf-8', nombre);
  });

  // RF-73: historial. El estudiante ve todo su historial; el docente, sus actividades cerradas.
  r.get('/historial', { roles: ['estudiante', 'docente'] }, async (ctx) => {
    const u = ctx.usuario;
    if (u.rol === 'docente') {
      const lista = await proyectos.listarDocente(u.id_usuario, { estados: ['cerrado'] });
      return ctx.pagina({
        titulo: 'Historial', seccion: 'historial',
        contenido: html`${c.encabezado('Historial', 'carpeta')}
        <section class="tarjeta"><h2 class="titulo-seccion">Actividades cerradas</h2>
          ${lista.length ? html`<div class="lista-actividades">${lista.map((p, i) => html`<div class="item"><span class="icono-item">${icono(ICONOS_HIST[i % ICONOS_HIST.length])}</span>
            <div class="info"><h3>${p.nombre} ${c.insignia('Cerrada')}</h3><p>${p.descripcion}</p><div class="fila mt-sm"><a class="boton pequeno contorno" href="/actividades/${p.id_proyecto}/resultados">Resultados ${icono('flecha')}</a><a class="boton pequeno contorno" href="/actividades/${p.id_proyecto}">Actividad</a></div></div>
            <div class="meta"><span class="fecha-chip">${icono('calendario')} Fin: ${fechaCorta(p.fechaFinal)}</span>${p.cierre_excepcional ? c.insignia('Cierre excepcional', 'naranja') : ''}</div></div>`)}</div>`
            : html`<div class="vacio">${icono('carpeta')}<h3>Sin actividades cerradas</h3><p>Cuando cierres una actividad, sus resultados quedarán aquí.</p></div>`}
        </section>`,
      });
    }
    const lista = await resultados.historial(u.id_usuario);
    const sel = lista.find((p) => String(p.id_proyecto) === String(ctx.query.proyecto)) || lista[0];
    const cat = ctx.query.cat === 'blandas' ? 'blandas' : 'duras';
    let detalle = '';
    if (sel) {
      const d = await resultados.detalleHistorial(u.id_usuario, sel);
      const base = `/historial?proyecto=${sel.id_proyecto}`;
      const col = (titulo, ic, etiqueta, claseEtq, sub, lineas, nota) => html`<div class="eval-col"><div class="cabeza"><span style="color:var(--primario)">${icono(ic)}</span><h3>${titulo}</h3>${c.insignia(etiqueta, claseEtq)}</div>
        <div class="cuerpo"><p class="texto-suave">${sub}</p>${lineas}<p class="nota">${nota}</p></div></div>`;
      const linea = (nombre, valor, extra = '') => html`<div class="linea"><span>${nombre}${extra}</span>${c.insigniaValor(valor)}</div>`;
      if (cat === 'duras') {
        const maxCo = Math.max(0, ...d.duras.map((x) => x.numCo));
        detalle = html`<div class="rejilla tres">
          ${col('Coevaluación', 'usuarios', 'Pares · anónima', 'morado', `Promedio de ${maxCo} ${maxCo === 1 ? 'compañero' : 'compañeros'}`, d.duras.map((x) => linea(x.habilidad.nombre, x.co, x.coValores.length ? html`<span class="secundario texto-pequeno">${x.coValores.join(' · ')}</span>` : '')), 'No se muestra quién te evaluó.')}
          ${col('Evaluación', 'portapapeles', 'Docente', 'naranja', nombreDocente(d.docente), d.duras.map((x) => linea(x.habilidad.nombre, x.docente)), 'Docente responsable de la actividad.')}
          ${col('Autoevaluación', 'usuario', 'Personal', 'verde', 'Tu evaluación', d.duras.map((x) => linea(x.habilidad.nombre, x.auto)), 'Registrada antes de formar equipos.')}
        </div>
        <div class="calificacion-final"><strong>Calificación final</strong><span class="texto-suave">(15% auto + 50% co + 35% docente)</span>
          ${d.duras.map((x) => html`<span class="fila" style="gap:8px"><span class="texto-suave">${x.habilidad.nombre}</span>${x.final === null ? c.insignia('pendiente', 'pendiente') : c.insignia(`${etiquetaPromedio(x.final)} · ${Math.round(x.final)}`, claveEtiqueta(etiquetaPromedio(x.final)))}${x.estado === 'parcial' ? c.insignia('parcial', 'parcial') : ''}</span>`)}</div>`;
      } else {
        detalle = html`<div class="eval-col"><div class="cabeza"><span style="color:var(--primario)">${icono('corazon')}</span><h3>Coevaluación de habilidades blandas</h3>${c.insignia('Pares · anónima', 'morado')}</div>
          <div class="cuerpo">${d.blandas.length ? d.blandas.map((x) => linea(x.blanda.nombre, x.promedio, x.valores.length ? html`<span class="secundario texto-pequeno">${x.num} ${x.num === 1 ? 'evaluación' : 'evaluaciones'}: ${x.valores.join(' · ')}</span>` : html`<span class="secundario texto-pequeno">Sin coevaluaciones</span>`)) : html`<p class="texto-suave">Esta actividad no evaluó habilidades blandas.</p>`}
          <p class="nota">Promedio de las coevaluaciones de tus compañeros. No se muestra quién te evaluó.</p></div></div>`;
      }
      detalle = html`<section class="tarjeta">
        <div class="fila entre mb"><h2 class="titulo-seccion naranja" style="margin:0">Evaluaciones · ${sel.nombre}</h2>
          <div class="pestanas"><a class="pestana ${cat === 'blandas' ? 'activa' : ''}" href="${base}&cat=blandas">${icono('corazon')} Blandas</a><a class="pestana ${cat === 'duras' ? 'activa' : ''}" href="${base}&cat=duras">${icono('dura')} Duras</a></div></div>
        ${detalle}</section>`;
    }
    ctx.pagina({
      titulo: 'Historial', seccion: 'historial',
      contenido: html`${c.encabezado('Historial', 'carpeta', html`<a class="boton" href="/perfil/detalles">${icono('filtro')} Ver estadísticas</a>`)}
      <section class="tarjeta"><h2 class="titulo-seccion">Actividades cerradas</h2>
        ${lista.length ? html`<div class="lista-actividades">${lista.map((p, i) => html`<div class="item ${sel && sel.id_proyecto === p.id_proyecto ? 'seleccionado' : ''}"><span class="icono-item" style="color:${i % 2 ? 'var(--secundario)' : 'var(--primario)'}">${icono(ICONOS_HIST[i % ICONOS_HIST.length])}</span>
          <div class="info"><h3>${p.nombre} ${c.insignia('Cerrada')}</h3><p>${p.descripcion}</p>
            <div class="fila mt-sm"><a class="boton pequeno contorno" href="/historial?proyecto=${p.id_proyecto}">Detalles ${icono('flecha')}</a><span class="texto-suave">${nombreDocente(p.docente)} · Equipo de ${p.tamanoEquipo} integrantes</span></div></div>
          <div class="meta"><span class="fecha-chip">${icono('calendario')} Fin: ${fechaCorta(p.fechaFinal)}</span><span>Promedio de habilidades duras: <strong style="color:var(--texto)">${p.promedioDuras === null ? '—' : `${Math.round(p.promedioDuras)} · ${etiquetaPromedio(p.promedioDuras)}`}</strong></span></div></div>`)}</div>`
          : html`<div class="vacio">${icono('carpeta')}<h3>Aún no tienes actividades cerradas</h3><p>Cuando tu docente cierre una actividad, verás aquí tus evaluaciones.</p></div>`}
      </section>
      ${detalle}`,
    });
  });
};
