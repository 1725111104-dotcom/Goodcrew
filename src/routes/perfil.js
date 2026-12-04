'use strict';
// Módulo 2 y Módulo 8: perfiles, edición, foto, tema, colores, estadísticas y detalles.
const { html, seguro } = require('../http/html');
const { db } = require('../supabase/rest');
const { storage } = require('../supabase/storage');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const { graficaBarras, leyenda, PALETA } = require('../views/grafica');
const { fechaCorta, mesAnioNumerico } = require('../logic/fechas');
const { textoLegible } = require('../logic/validacion');
const { etiquetaPromedio } = require('../logic/escala');
const usuariosSrv = require('../services/usuarios');
const resultados = require('../services/resultados');
const proyectos = require('../services/proyectos');
const { ErrorNegocio, nombreCompleto, nombreDocente, usuariosPorIds } = require('../services/comun');

const ROL = { estudiante: 'Estudiante', docente: 'Docente', administrador: 'Administrador' };
const ESTADO = { activo: 'Activo', pendiente: 'Pendiente', inactivo: 'Inactivo' };
const COLORES_BLANDAS = ['#5046E5', '#F97316', '#047857', '#C4B5FD', '#38BDF8'];

const telefonoBonito = (t) => (t && t.length === 10 ? `${t.slice(0, 2)} ${t.slice(2, 6)} ${t.slice(6)}` : t || '—');

function cabeceraPerfil(u, { mostrarEstado = true, extra = '' } = {}) {
  return html`
    <div class="perfil-banner" style="background:${u.color_principal}"></div>
    <div class="perfil-cuerpo">
      <div class="perfil-cabeza">
        ${c.avatar(u, 'xl')}
        <div class="nombre">
          <h2>${nombreCompleto(u)}</h2>
          <p>${[u.disciplina, u.email].filter(Boolean).join(' · ')}</p>
        </div>
        ${mostrarEstado ? html`<span class="insignia" style="background:${u.color_secundario};color:${textoLegible(u.color_secundario)}">${ESTADO[u.estado]}</span>` : ''}
      </div>
      ${u.frase ? html`<div class="frase">“${u.frase}”</div>` : ''}
      ${extra}`;
}

// Bloque de habilidades con selector de vista (RF-72) y pestañas Blandas/Duras.
function bloqueHabilidades(ctx, stats, { docentes, vistaDocente, base, cat, opcionesVista }) {
  const filas = cat === 'duras' ? stats.duras.map((d) => ({ nombre: d.nombre, valor: d.valor, estado: d.estado })) : stats.blandas;
  const qs = (extra) => {
    const p = new URLSearchParams({ ...(vistaDocente ? { docente: vistaDocente } : {}), cat, ...extra });
    return `${base}?${p}`;
  };
  return html`
    <div class="selector-vista">
      <h3>Habilidades</h3>
      <form method="get" action="${base}" data-autoenvio>
        <input type="hidden" name="cat" value="${cat}">
        <label class="sr" for="vista">Vista</label>
        <select id="vista" name="docente" class="entrada">${opcionesVista.map((o) => html`<option value="${o.valor}" ${String(o.valor) === String(vistaDocente || '') ? seguro('selected') : ''}>${o.texto}</option>`)}</select>
        <noscript><button class="boton pequeno">Ver</button></noscript>
      </form>
      <a class="pestana ${cat === 'blandas' ? 'activa' : ''}" href="${qs({ cat: 'blandas' })}">${icono('corazon')} Blandas</a>
      <a class="pestana ${cat === 'duras' ? 'activa' : ''}" href="${qs({ cat: 'duras' })}">${icono('dura')} Duras</a>
    </div>
    <div class="habilidades-lista">
      ${filas.length ? filas.map((f) => c.barraHabilidad(f)) : html`<p class="texto-suave">${cat === 'duras' ? 'Aún no hay calificaciones de habilidades duras en actividades cerradas.' : 'Aún no hay resultados de habilidades blandas.'}</p>`}
      <p class="nota-tabla">${c.notaEscala}</p>
    </div>`;
}

async function perfilEstudiante(ctx, u, { propio, vistaDocenteFija = null }) {
  const docentes = await resultados.docentesDe(u.id_usuario);
  let vistaDocente = ctx.query.docente && /^\d+$/.test(ctx.query.docente) ? Number(ctx.query.docente) : null;
  if (vistaDocente && !docentes.some((d) => d.id_usuario === vistaDocente)) vistaDocente = null;
  let opcionesVista = [{ valor: '', texto: 'Vista global' }, ...docentes.map((d) => ({ valor: d.id_usuario, texto: nombreDocente(d) }))];
  if (vistaDocenteFija) {
    // RF-12: el docente ve la vista global y la de sus propias actividades.
    opcionesVista = [{ valor: '', texto: 'Vista global' }, { valor: vistaDocenteFija.id_usuario, texto: 'Mis actividades' }];
    if (vistaDocente && vistaDocente !== vistaDocenteFija.id_usuario) vistaDocente = null;
  }
  const cat = ctx.query.cat === 'duras' ? 'duras' : 'blandas';
  const stats = await resultados.estadisticas(u.id_usuario, { idDocente: vistaDocente });
  return { docentes, vistaDocente, cat, stats, opcionesVista };
}

module.exports = (r) => {
  // RF-10: perfil propio.
  r.get('/perfil', { sinCuestionario: false }, async (ctx) => {
    const u = ctx.usuario;
    const datos = html`<div class="datos-perfil">
      <span><strong>Teléfono</strong>${telefonoBonito(u.telefono)}</span>
      <span><strong>Rol</strong>${ROL[u.rol]}</span>
      <span><strong>Miembro desde</strong>${mesAnioNumerico(u.fecha_registro)}</span>
    </div>`;
    let cuerpo = '';
    if (u.rol === 'estudiante') {
      const info = await perfilEstudiante(ctx, u, { propio: true });
      cuerpo = html`${bloqueHabilidades(ctx, info.stats, { ...info, base: '/perfil' })}
        <div class="fila entre mt"><a class="boton contorno" href="/perfil/editar">Editar</a><a class="boton" href="/perfil/detalles?cat=${info.cat}${info.vistaDocente ? `&docente=${info.vistaDocente}` : ''}">Detalles</a></div>`;
    } else if (u.rol === 'docente') {
      const lista = await proyectos.listarDocente(u.id_usuario);
      cuerpo = html`<h3 class="mb">Actividades que supervisa</h3>
        ${lista.length ? html`<div class="pila">${lista.map((p) => html`<a class="companero" href="/actividades/${p.id_proyecto}">${icono('usuarios')}<span style="flex:1"><strong>${p.nombre}</strong></span>${c.insigniaProyecto(p.estado)}</a>`)}</div>` : html`<p class="texto-suave">Aún no creas actividades.</p>`}
        <div class="fila entre mt"><a class="boton contorno" href="/perfil/editar">Editar</a></div>`;
    } else {
      cuerpo = html`<div class="fila mt"><a class="boton contorno" href="/perfil/editar">Editar</a></div>`;
    }
    ctx.pagina({
      titulo: 'Perfil', seccion: 'perfil',
      contenido: html`${c.encabezado('Perfil', 'usuario')}
        <section class="tarjeta perfil-tarjeta angosto">${cabeceraPerfil(u, { extra: html`${datos}${cuerpo}` })}</div></section>`,
    });
  });

  // RF-72: detalles con gráfica por actividad cerrada, filtros y tabla.
  r.get('/perfil/detalles', { roles: ['estudiante'] }, async (ctx) => {
    const u = ctx.usuario;
    const docentes = await resultados.docentesDe(u.id_usuario);
    let idDocente = ctx.query.docente && /^\d+$/.test(ctx.query.docente) ? Number(ctx.query.docente) : null;
    if (idDocente && !docentes.some((d) => d.id_usuario === idDocente)) idDocente = null;
    const anio = /^\d{4}$/.test(ctx.query.anio || '') ? Number(ctx.query.anio) : null;
    const cat = ctx.query.cat === 'duras' ? 'duras' : 'blandas';
    const stats = await resultados.estadisticas(u.id_usuario, { idDocente, anio });
    const todos = anio ? await resultados.estadisticas(u.id_usuario, { idDocente }) : stats;
    let claves;
    let series;
    if (cat === 'blandas') {
      claves = stats.blandas.map((b, i) => ({ clave: b.id, nombre: b.nombre, color: COLORES_BLANDAS[i % 5] }));
      series = stats.series.map((s) => ({ proyecto: s.proyecto, valores: s.blandas }));
    } else {
      const nombres = [...new Set(stats.series.flatMap((s) => Object.keys(s.duras)))].sort((a, b) => a.localeCompare(b, 'es'));
      claves = nombres.map((n, i) => ({ clave: n, nombre: n, color: PALETA[i % PALETA.length] }));
      series = stats.series.map((s) => ({ proyecto: s.proyecto, valores: s.duras }));
    }
    const enlaceCat = (k) => `/perfil/detalles?${new URLSearchParams({ cat: k, ...(idDocente ? { docente: idDocente } : {}), ...(anio ? { anio } : {}) })}`;
    const tabla = cat === 'blandas'
      ? html`<table class="tabla"><thead><tr><th>Habilidad</th><th>Cuestionario inicial</th><th>Prom. actividades cerradas</th><th>Calificación vigente</th><th>Nivel</th><th>Estado</th></tr></thead>
        <tbody>${stats.blandas.map((b) => html`<tr><td>${b.nombre}</td><td>${c.num(b.cuestionario)}</td><td>${c.num(b.promedioProyectos)}</td><td class="negrita">${c.num(b.valor)}</td><td>${b.nivel || '—'}</td><td>${c.insigniaEstado(b.estado)}</td></tr>`)}</tbody></table>
        <p class="nota-tabla">Calificación vigente = 20% cuestionario inicial + 80% promedio de las actividades cerradas (RF-68, RF-72). Sin actividades cerradas se conserva el cuestionario (estado inicial).</p>`
      : html`<table class="tabla"><thead><tr><th>Habilidad</th><th>Actividades evaluadas</th><th>Calificación acumulada</th><th>Nivel</th><th>Estado</th></tr></thead>
        <tbody>${stats.duras.length ? stats.duras.map((d) => html`<tr><td>${d.nombre}</td><td>${d.proyectos}</td><td class="negrita">${c.num(d.valor)}</td><td>${d.nivel || '—'}</td><td>${c.insigniaEstado(d.estado)}</td></tr>`) : html`<tr><td colspan="5" class="texto-suave">Sin calificaciones de habilidades duras todavía.</td></tr>`}</tbody></table>
        <p class="nota-tabla">Calificación acumulada = promedio de las calificaciones obtenidas en cada actividad cerrada (RF-75). ${idDocente ? '' : 'En la vista global, las habilidades con el mismo nombre se agrupan.'}</p>`;
    ctx.pagina({
      titulo: 'Detalles del perfil', seccion: 'perfil',
      contenido: html`${c.encabezado('Detalles del perfil', 'grafica')}
      <section class="tarjeta">
        <p class="mb"><a href="/perfil" class="fila" style="color:var(--texto);gap:8px">Volver ${icono('x')}</a></p>
        <div class="pestanas mb"><a class="pestana ${cat === 'blandas' ? 'activa' : ''}" href="${enlaceCat('blandas')}">${icono('corazon')} Blandas</a><a class="pestana ${cat === 'duras' ? 'activa' : ''}" href="${enlaceCat('duras')}">${icono('dura')} Duras</a></div>
        <hr class="separador" style="margin-top:0">
        <form class="filtros" method="get" action="/perfil/detalles" data-autoenvio>
          <input type="hidden" name="cat" value="${cat}">
          <span class="titulo">${icono('filtro')} Filtros</span>
          <select class="entrada" name="docente" aria-label="Vista">
            <option value="">Vista global · Docente: todos</option>
            ${docentes.map((d) => html`<option value="${d.id_usuario}" ${idDocente === d.id_usuario ? seguro('selected') : ''}>Docente: ${nombreDocente(d)}</option>`)}
          </select>
          <select class="entrada" name="anio" aria-label="Periodo">
            <option value="">Periodo: todos</option>
            ${todos.anios.map((a) => html`<option value="${a}" ${anio === a ? seguro('selected') : ''}>Periodo: ${a}</option>`)}
          </select>
          <noscript><button class="boton pequeno">Aplicar</button></noscript>
        </form>
        ${series.length && claves.length ? html`${leyenda(claves)}<div class="grafica">${graficaBarras(series, claves)}<p class="nota-tabla">${cat === 'blandas' ? 'Promedio de coevaluaciones por actividad cerrada' : 'Calificación por actividad cerrada'} (escala 25–100)</p></div>` : html`<div class="grafica vacio">${icono('grafica')}<h3>Sin actividades cerradas</h3><p>La gráfica aparece cuando tengas resultados de actividades cerradas.</p></div>`}
        <div class="tabla-envoltura mt">${tabla}</div>
      </section>`,
    });
  });

  // RF-14, RF-90, RF-91, RF-92: edición del perfil.
  const vistaEditar = (ctx, { errores = {}, datos } = {}) => {
    const u = ctx.usuario;
    const d = datos || { ...u };
    const otra = d.disciplina && !usuariosSrv.DISCIPLINAS.includes(d.disciplina) && d.disciplina !== '__otra';
    const p = d.color_principal || u.color_principal;
    const s = d.color_secundario || u.color_secundario;
    ctx.pagina({
      titulo: 'Editar perfil', seccion: 'ajustes',
      contenido: html`${c.encabezado('Editar Perfil', 'lapiz')}
      <section class="tarjeta" style="max-width:1240px;margin:0 auto">
        <div class="foto-editar">
          ${c.avatar(u, 'xl')}
          <div>
            <h2 style="font-size:32px">${nombreCompleto(u)}</h2>
            <p class="texto-suave">Foto JPG, PNG o WebP · máximo 5 MB</p>
            <div class="acciones-foto">
              <form method="post" action="/perfil/foto" enctype="multipart/form-data" data-foto>
                ${c.csrf(ctx)}
                <label class="boton pequeno" for="archivo-foto">Cambiar foto</label>
                <input class="sr" type="file" id="archivo-foto" name="foto" accept="image/jpeg,image/png,image/webp" data-subir-foto>
                <noscript><button class="boton pequeno contorno">Subir</button></noscript>
              </form>
              ${u.foto && u.foto !== usuariosSrv.FOTO_PREDETERMINADA ? html`<form method="post" action="/perfil/foto/eliminar">${c.csrf(ctx)}<button class="boton pequeno peligro" type="submit">Eliminar foto</button></form>` : ''}
            </div>
          </div>
        </div>
        <hr class="separador">
        ${c.erroresForm(errores)}
        <form method="post" action="/perfil/editar" novalidate data-editar-perfil>
          ${c.csrf(ctx)}
          <div class="dos-columnas">
            ${c.campo({ nombre: 'nombre', etiqueta: 'Nombre', valor: d.nombre, requerido: true, error: errores.nombre, atributos: 'maxlength="80"' })}
            ${c.campo({ nombre: 'apellidos', etiqueta: 'Apellidos', valor: d.apellidos, requerido: true, error: errores.apellidos, atributos: 'maxlength="120"' })}
            <div class="campo ${errores.disciplina ? 'error' : ''}">
              <label for="c_disciplina">Disciplina académica${u.rol === 'estudiante' ? html`<span class="req">*</span>` : ''}</label>
              <select id="c_disciplina" name="disciplina" data-disciplina>
                <option value="">Selecciona tu disciplina</option>
                ${usuariosSrv.DISCIPLINAS.map((x) => html`<option ${d.disciplina === x ? seguro('selected') : ''}>${x}</option>`)}
                <option value="__otra" ${otra || d.disciplina === '__otra' ? seguro('selected') : ''}>Otra…</option>
              </select>
              <input type="text" name="disciplina_otra" class="entrada ${otra || d.disciplina === '__otra' ? '' : 'oculto'}" data-disciplina-otra maxlength="120" placeholder="Escribe tu disciplina" value="${otra ? d.disciplina : d.disciplina_otra || ''}">
              ${errores.disciplina ? html`<span class="mensaje-error">${errores.disciplina}</span>` : ''}
            </div>
            ${c.campo({ nombre: 'telefono', etiqueta: 'Teléfono (opcional)', tipo: 'tel', valor: telefonoBonito(d.telefono) === '—' ? '' : (d.telefono && d.telefono.length === 10 ? telefonoBonito(d.telefono) : d.telefono), error: errores.telefono, atributos: 'maxlength="15" placeholder="55 0000 0000"' })}
          </div>
          <div class="campo"><span class="etiqueta">Correo electrónico</span><div class="entrada-bloqueada">${icono('candado')} ${u.email}</div></div>
          <div class="campo ${errores.frase ? 'error' : ''}">
            <label for="c_frase">Frase personal</label>
            <textarea id="c_frase" name="frase" maxlength="150" rows="2" data-contador="150" style="min-height:80px;font-style:italic">${d.frase || ''}</textarea>
            ${errores.frase ? html`<span class="mensaje-error">${errores.frase}</span>` : ''}
          </div>
          <p class="contador-caracteres"><span data-contador-de="c_frase">${[...(d.frase || '')].length}</span> / 150 caracteres</p>
          <h3 style="font-size:26px" class="mb">Modo</h3>
          <div class="selector-segmentado auto mb" role="radiogroup" aria-label="Modo de visualización">
            <input type="radio" id="tema_claro" name="tema" value="claro" ${d.tema !== 'oscuro' ? seguro('checked') : ''} data-tema><label for="tema_claro">${icono('sol')} Claro</label>
            <input type="radio" id="tema_oscuro" name="tema" value="oscuro" ${d.tema === 'oscuro' ? seguro('checked') : ''} data-tema><label for="tema_oscuro">${icono('luna')} Oscuro</label>
          </div>
          <h3 style="font-size:26px" class="mb mt">Diseño de perfil</h3>
          <div class="rejilla dos" style="align-items:start">
            <div>
              <div class="color-fila">
                <label class="etiqueta" for="c_color_principal">Color principal</label>
                <input type="text" id="c_color_principal" name="color_principal" value="${p}" maxlength="7" pattern="#[0-9A-Fa-f]{6}" data-color-texto="principal">
                <input type="color" class="muestra-color" value="${p}" aria-label="Elegir color principal" data-color-selector="principal">
              </div>
              ${errores.color_principal ? html`<p class="mensaje-error mb">${errores.color_principal}</p>` : ''}
              <div class="color-fila">
                <label class="etiqueta" for="c_color_secundario">Color secundario</label>
                <input type="text" id="c_color_secundario" name="color_secundario" value="${s}" maxlength="7" pattern="#[0-9A-Fa-f]{6}" data-color-texto="secundario">
                <input type="color" class="muestra-color" value="${s}" aria-label="Elegir color secundario" data-color-selector="secundario">
              </div>
              ${errores.color_secundario ? html`<p class="mensaje-error mb">${errores.color_secundario}</p>` : ''}
              <input type="hidden" name="restablecer_colores" value="0" data-restablecer-valor>
              <button type="button" class="enlace" data-restablecer-colores data-principal="${usuariosSrv.COLOR_PRINCIPAL}" data-secundario="${usuariosSrv.COLOR_SECUNDARIO}">Restablecer colores predeterminados</button>
            </div>
            <div class="vista-previa" data-vista-previa>
              <div class="banner" data-prev-banner style="background:${p}"></div>
              <div class="cuerpo">
                <div class="fila-nombre">${c.avatar(u, 'md')}<div style="flex:1;margin-top:14px"><strong>${nombreCompleto(u)}</strong><div class="texto-suave texto-pequeno">${u.disciplina || ROL[u.rol]}</div></div><span class="insignia" data-prev-etiqueta style="margin-top:14px;background:${s};color:${textoLegible(s)}">Activo</span></div>
                <div class="fila mt-sm"><span class="boton pequeno" data-prev-boton style="background:${p};color:${textoLegible(p)}">Botón</span><span class="boton pequeno" data-prev-menu style="background:${s};color:${textoLegible(s)};border-radius:20px">Menú activo</span></div>
              </div>
            </div>
          </div>
          ${c.alerta('info', 'Vista previa: el color principal se usa en el encabezado del perfil, los botones y el menú activo; el secundario en etiquetas y acentos. El texto cambia a blanco o negro para mantenerse legible.')}
          <div class="rejilla" style="grid-template-columns:1fr 2fr;gap:18px"><a class="boton contorno" href="/perfil">Cancelar</a><button class="boton" type="submit">Guardar</button></div>
        </form>
      </section>`,
    });
  };

  r.get('/perfil/editar', { sinCuestionario: true }, (ctx) => vistaEditar(ctx));

  r.post('/perfil/editar', { sinCuestionario: true }, async (ctx) => {
    const res = await usuariosSrv.actualizarPerfil(ctx.usuario, ctx.cuerpo);
    if (res.errores) {
      ctx.res.statusCode = 400;
      return vistaEditar(ctx, { errores: res.errores, datos: { ...ctx.usuario, ...ctx.cuerpo, disciplina: ctx.cuerpo.disciplina === '__otra' ? ctx.cuerpo.disciplina_otra || '__otra' : ctx.cuerpo.disciplina } });
    }
    ctx.redirigir('/perfil', 'exito', 'Tu perfil se actualizó.');
  });

  r.post('/perfil/foto', { sinCuestionario: true }, async (ctx) => {
    await usuariosSrv.cambiarFoto(ctx.usuario, ctx.archivos.foto);
    ctx.redirigir('/perfil/editar', 'exito', 'Tu foto se actualizó.');
  });

  r.post('/perfil/foto/eliminar', { sinCuestionario: true }, async (ctx) => {
    await usuariosSrv.eliminarFoto(ctx.usuario);
    ctx.redirigir('/perfil/editar', 'exito', 'Eliminaste tu foto; ahora se muestra la predeterminada.');
  });

  // RF-91: el modo se aplica de inmediato en el navegador y se guarda aquí.
  r.post('/perfil/tema', { sinCuestionario: true }, async (ctx) => {
    await usuariosSrv.cambiarTema(ctx.usuario, ctx.cuerpo.tema);
    ctx.res.json({ ok: true });
  });

  // Fotos de perfil: se leen del bucket privado y solo las ve quien tiene sesión.
  r.get('/foto/:id', { sinCuestionario: true }, async (ctx) => {
    const u = await usuariosSrv.obtener(ctx.params.id);
    const a = u && u.foto !== usuariosSrv.FOTO_PREDETERMINADA ? await storage.descargar(u.foto) : null;
    if (!a) {
      ctx.res.writeHead(302, { Location: '/static/img/perfil_predeterminado.png' });
      return ctx.res.end();
    }
    ctx.res.writeHead(200, { 'Content-Type': a.tipo, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    ctx.res.end(a.datos);
  });

  // RF-11, RF-12, RF-13: perfiles de otros usuarios según el rol de quien consulta.
  r.get('/usuarios/:id', {}, async (ctx) => {
    const yo = ctx.usuario;
    const u = await usuariosSrv.obtener(ctx.params.id);
    if (!u) throw new ErrorNegocio('El usuario no existe.', 'no_encontrado');
    if (u.id_usuario === yo.id_usuario) return ctx.redirigir('/perfil');
    let contenido = '';
    if (u.rol === 'estudiante' && yo.rol === 'estudiante') {
      const comunes = await resultados.proyectosCompartidos(yo.id_usuario, u.id_usuario);
      if (!comunes.length) throw new ErrorNegocio('Solo puedes ver el perfil de compañeros con quienes compartes una actividad.', 'no_encontrado');
      contenido = html`<h3 class="mb">Actividades en común</h3><div class="pila">${comunes.map((p) => html`<a class="companero" href="/actividades/${p.id_proyecto}">${icono('usuarios')}<strong style="flex:1;margin:0">${p.nombre}</strong>${c.insigniaProyecto(p.estado)}</a>`)}</div>`;
      return ctx.pagina({ titulo: nombreCompleto(u), contenido: html`${c.encabezado('Perfil', 'usuario')}<section class="tarjeta perfil-tarjeta angosto">${cabeceraPerfil({ ...u, email: '' }, { mostrarEstado: false, extra: html`<div class="mt">${contenido}</div>` })}</div></section>` });
    }
    if (u.rol === 'estudiante' && (yo.rol === 'docente' || yo.rol === 'administrador')) {
      let proysDocente = [];
      if (yo.rol === 'docente') {
        proysDocente = await resultados.participaConDocente(u.id_usuario, yo.id_usuario);
        if (!proysDocente.length) throw new ErrorNegocio('Solo puedes consultar a estudiantes que participan en tus actividades.', 'no_encontrado');
      }
      const info = await perfilEstudiante(ctx, u, { propio: false, vistaDocenteFija: yo.rol === 'docente' ? yo : null });
      const cuest = info.stats.blandas;
      const historial = await resultados.historial(u.id_usuario, { idDocente: yo.rol === 'docente' ? yo.id_usuario : null });
      const bloqueados = yo.rol === 'docente' ? await proyectos.bloqueadosPor(yo.id_usuario) : new Set();
      const equipos = [];
      for (const p of proysDocente) {
        const eq = await proyectos.equipoDe(p.id_proyecto, u.id_usuario);
        equipos.push({ p, eq });
      }
      contenido = html`
        <div class="datos-perfil"><span><strong>Rol</strong>Estudiante</span><span><strong>Disciplina</strong>${u.disciplina || '—'}</span><span><strong>Teléfono</strong>${telefonoBonito(u.telefono)}</span></div>
        ${yo.rol === 'docente' ? html`<form method="post" action="/estudiantes/${u.id_usuario}/bloqueo" class="mb" data-confirmar="${bloqueados.has(u.id_usuario) ? '¿Permitir que este estudiante vuelva a unirse a tus actividades?' : '¿Desactivar a este estudiante para tus actividades futuras? No afecta su cuenta ni las actividades en las que ya participa.'}">${c.csrf(ctx)}<input type="hidden" name="bloquear" value="${bloqueados.has(u.id_usuario) ? '0' : '1'}"><button class="boton pequeno ${bloqueados.has(u.id_usuario) ? '' : 'peligro'}">${icono('bloquear')} ${bloqueados.has(u.id_usuario) ? 'Reactivar para mis actividades' : 'Desactivar para mis actividades'}</button></form>` : ''}
        <h3 class="mb">Resultado del cuestionario inicial</h3>
        <div class="tabla-envoltura mb"><table class="tabla"><thead><tr><th>Habilidad</th><th>Cuestionario (25–100)</th><th>Nivel</th></tr></thead><tbody>${cuest.map((b) => html`<tr><td>${b.nombre}</td><td>${c.num(b.cuestionario)}</td><td>${b.cuestionario === null ? '—' : etiquetaPromedio(b.cuestionario)}</td></tr>`)}</tbody></table></div>
        ${bloqueHabilidades(ctx, info.stats, { ...info, base: `/usuarios/${u.id_usuario}` })}
        ${equipos.length ? html`<h3 class="mb mt">Equipos en mis actividades</h3><div class="pila">${equipos.map(({ p, eq }) => html`<div class="companero"><span style="flex:1"><strong>${p.nombre}</strong><span class="texto-suave">${eq ? `Equipo ${eq.numero}: ${eq.integrantes.map(nombreCompleto).join(', ')}` : 'Sin equipo'}</span></span>${c.insigniaProyecto(p.estado)}</div>`)}</div>` : ''}
        <h3 class="mb mt">Historial de desempeño</h3>
        ${historial.length ? html`<div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Actividad</th><th>Docente</th><th>Fin</th><th>Promedio de duras</th></tr></thead><tbody>${historial.map((h) => html`<tr><td><a href="/actividades/${h.id_proyecto}/resultados">${h.nombre}</a></td><td>${nombreDocente(h.docente)}</td><td>${fechaCorta(h.fechaFinal)}</td><td>${h.promedioDuras === null ? '—' : `${Math.round(h.promedioDuras)} · ${etiquetaPromedio(h.promedioDuras)}`}</td></tr>`)}</tbody></table></div>` : html`<p class="texto-suave">Sin actividades cerradas todavía.</p>`}`;
      return ctx.pagina({ titulo: nombreCompleto(u), contenido: html`${c.encabezado('Perfil del estudiante', 'usuario')}<section class="tarjeta perfil-tarjeta angosto">${cabeceraPerfil(u, { extra: html`<div class="mt">${contenido}</div>` })}</div></section>` });
    }
    if (u.rol === 'docente') {
      let lista = '';
      if (yo.rol === 'estudiante') {
        const ps = await resultados.participaConDocente(yo.id_usuario, u.id_usuario);
        const filas = [];
        for (const p of ps) filas.push({ p, eq: await proyectos.equipoDe(p.id_proyecto, yo.id_usuario) });
        lista = html`<h3 class="mb">Actividades y equipos que supervisa contigo</h3>${filas.length ? html`<div class="pila">${filas.map(({ p, eq }) => html`<a class="companero" href="/actividades/${p.id_proyecto}"><span style="flex:1"><strong>${p.nombre}</strong><span class="texto-suave">${eq ? `Equipo ${eq.numero}` : 'Sin equipo'}</span></span>${c.insigniaProyecto(p.estado)}</a>`)}</div>` : html`<p class="texto-suave">No participas en actividades de este docente.</p>`}`;
      } else if (yo.rol === 'administrador') {
        const ps = await proyectos.listarDocente(u.id_usuario);
        lista = html`<h3 class="mb">Actividades que supervisa</h3><div class="pila">${ps.map((p) => html`<div class="companero"><strong style="flex:1;margin:0">${p.nombre}</strong>${c.insigniaProyecto(p.estado)}</div>`)}</div>`;
      }
      return ctx.pagina({ titulo: nombreDocente(u), contenido: html`${c.encabezado('Perfil del docente', 'usuario')}<section class="tarjeta perfil-tarjeta angosto">${cabeceraPerfil(u, { mostrarEstado: false, extra: html`<div class="datos-perfil"><span><strong>Rol</strong>Docente</span>${u.disciplina ? html`<span><strong>Disciplina</strong>${u.disciplina}</span>` : ''}</div>${lista}` })}</div></section>` });
    }
    if (yo.rol !== 'administrador') throw new ErrorNegocio('No puedes consultar este perfil.', 'no_encontrado');
    return ctx.pagina({ titulo: nombreCompleto(u), contenido: html`${c.encabezado('Perfil', 'usuario')}<section class="tarjeta perfil-tarjeta angosto">${cabeceraPerfil(u, { extra: html`<div class="datos-perfil"><span><strong>Rol</strong>${ROL[u.rol]}</span></div>` })}</div></section>` });
  });

  // RF-79, RF-80: bloqueo del docente solo para sus actividades futuras.
  r.post('/estudiantes/:id/bloqueo', { roles: ['docente'] }, async (ctx) => {
    const bloquear = ctx.cuerpo.bloquear === '1';
    await proyectos.cambiarBloqueo(ctx.usuario, Number(ctx.params.id), bloquear);
    ctx.redirigir(ctx.volver(`/usuarios/${ctx.params.id}`), 'exito', bloquear ? 'El estudiante ya no podrá unirse a tus actividades nuevas.' : 'El estudiante puede volver a unirse a tus actividades.');
  });
};

