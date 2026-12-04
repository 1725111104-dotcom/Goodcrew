'use strict';
// Módulos 4 y 5: actividades, periodos, participantes, invitaciones y equipos.
const { html, seguro } = require('../http/html');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const { fechaCorta, valorInputFecha, diaMes } = require('../logic/fechas');
const { etiquetaPromedio } = require('../logic/escala');
const proyectos = require('../services/proyectos');
const habilidades = require('../services/habilidades');
const equiposSrv = require('../services/equipos');
const evaluaciones = require('../services/evaluaciones');
const resultados = require('../services/resultados');
const tareas = require('../services/tareas');
const { ErrorNegocio, nombreCompleto, nombreCorto, nombreDocente } = require('../services/comun');
const { modalUnirse } = require('./inicio');
const { panelSeguimiento, tablaEstudiantes } = require('./seguimiento-vista');

const ESTADO_PERIODO_CLASE = { abierto: 'abierto', programado: 'programado', vencido: '', cerrado: '', al_finalizar: '' };

function insigniaPeriodo(periodo, proyecto) {
  const e = proyectos.estadoPeriodo(periodo, proyecto);
  return c.insignia(proyectos.ETIQUETA_ESTADO_PERIODO[e], ESTADO_PERIODO_CLASE[e]);
}

// ---------- Formulario de actividad nueva (vista f05) ----------
async function vistaNueva(ctx, { errores = {}, datos = {} } = {}) {
  const [blandas, duras] = await Promise.all([habilidades.blandas(), habilidades.propias(ctx.usuario.id_usuario, { soloHabilitadas: true })]);
  const marcadas = (lista, id) => [].concat(lista || []).map(String).includes(String(id));
  const valorFecha = (k) => datos[k] || '';
  ctx.pagina({
    titulo: 'Nueva actividad', seccion: 'actividades',
    contenido: html`${c.encabezado('Actividades', 'usuarios', html`<a class="boton pildora" href="/actividades">${icono('lista')} Ver actividades</a>`)}
    <section class="tarjeta">
      ${c.erroresForm(errores)}
      <form method="post" action="/actividades/nueva" novalidate>
        ${c.csrf(ctx)}
        ${c.campo({ nombre: 'nombre', etiqueta: 'Nombre de la actividad', valor: datos.nombre, requerido: true, error: errores.nombre, atributos: 'maxlength="120"' })}
        <div class="campo ${errores.descripcion ? 'error' : ''}"><label for="c_desc">Objetivo<span class="req">*</span></label><textarea id="c_desc" name="descripcion" maxlength="2000" required>${datos.descripcion || ''}</textarea>${errores.descripcion ? html`<span class="mensaje-error">${errores.descripcion}</span>` : ''}</div>
        <div class="habilidades-lista mb" style="padding:30px">
          <div class="fila mb"><span style="color:var(--primario)">${icono('chispa')}</span><h3 style="font-size:26px">Habilidades<span class="req">*</span></h3></div>
          <div class="rejilla dos" style="gap:24px">
            <div class="tarjeta compacta" style="box-shadow:none">
              <div class="fila entre mb"><strong class="fila" style="gap:10px"><span style="color:var(--secundario)">${icono('corazon')}</span> Blandas</strong><span class="texto-suave">Catálogo fijo</span></div>
              <div class="chips">${blandas.map((b) => html`<span class="chip-check blanda"><input type="checkbox" id="b_${b.id_blanda}" name="blandas" value="${b.id_blanda}" ${marcadas(datos.blandas, b.id_blanda) ? seguro('checked') : ''}><label for="b_${b.id_blanda}">${b.nombre}</label></span>`)}</div>
            </div>
            <div class="tarjeta compacta" style="box-shadow:none">
              <div class="fila entre mb"><strong class="fila" style="gap:10px"><span style="color:var(--primario)">${icono('dura')}</span> Duras</strong><a class="texto-suave" href="/habilidades">Mi catálogo</a></div>
              ${duras.length ? html`<div class="chips">${duras.map((h) => html`<span class="chip-check dura"><input type="checkbox" id="h_${h.id_habilidad}" name="duras" value="${h.id_habilidad}" ${marcadas(datos.duras, h.id_habilidad) ? seguro('checked') : ''}><label for="h_${h.id_habilidad}">${h.nombre}</label></span>`)}</div>` : html`<p class="texto-suave">Tu catálogo no tiene habilidades duras habilitadas. <a href="/habilidades">Agrega una</a>.</p>`}
            </div>
          </div>
          ${errores.habilidades ? html`<p class="mensaje-error mt-sm">${errores.habilidades}</p>` : ''}
        </div>
        <div class="rejilla lateral-izq">
          <div>
            <h3 style="font-size:26px" class="mb">Equipos<span class="req">*</span></h3>
            ${c.campo({ nombre: 'tamano', etiqueta: 'Integrantes por equipo', tipo: 'number', valor: datos.tamano || 4, requerido: true, error: errores.tamano, ayuda: 'Número entero mayor o igual a 2.', atributos: 'min="2" max="50" step="1"' })}
          </div>
          <div>
            <h3 style="font-size:26px" class="mb">Periodos de evaluación<span class="req">*</span></h3>
            <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Periodo</th><th>Inicio</th><th>Fin</th></tr></thead><tbody>
              ${proyectos.TIPOS_PERIODO.map((t) => html`<tr><td>${t.etiqueta}${errores[t.tipo] ? html`<span class="mensaje-error" style="display:block">${errores[t.tipo]}</span>` : ''}</td>
                <td><input class="entrada" type="date" name="${t.tipo}_inicio" value="${valorFecha(`${t.tipo}_inicio`)}" aria-label="Inicio de ${t.etiqueta}" required></td>
                <td><input class="entrada" type="date" name="${t.tipo}_fin" value="${valorFecha(`${t.tipo}_fin`)}" aria-label="Fin de ${t.etiqueta}" required></td></tr>`)}
            </tbody></table></div>
            ${errores.periodos ? html`<p class="mensaje-error mt-sm">${errores.periodos}</p>` : ''}
          </div>
        </div>
        <div class="mt">${c.alerta('info', 'Al crear la actividad se genera su código de acceso. Los equipos se generan con IA cuando los estudiantes se unan y completen su autoevaluación.')}</div>
        <div class="fila fin"><a class="boton contorno" href="/actividades">Cancelar</a><button class="boton" type="submit">${icono('bandera')} Crear actividad</button></div>
      </form>
    </section>`,
  });
}

// ---------- Lista de actividades ----------
async function vistaLista(ctx) {
  const u = ctx.usuario;
  const lista = u.rol === 'docente' ? await proyectos.listarDocente(u.id_usuario) : await proyectos.listarEstudiante(u.id_usuario);
  const acciones = u.rol === 'docente'
    ? html`<a class="boton" href="/actividades/nueva">${icono('mas')} Nueva actividad</a>`
    : html`<button type="button" class="boton" data-abrir="modal-unirse">${icono('llave')} Unirme a una actividad</button>`;
  const grupos = [['activo', 'En curso'], ['finalizado', 'Finalizadas · en evaluación'], ['cerrado', 'Cerradas']];
  ctx.pagina({
    titulo: 'Actividades', seccion: 'actividades',
    contenido: html`${c.encabezado('Actividades', 'usuarios', acciones)}
      ${lista.length ? grupos.filter(([e]) => lista.some((p) => p.estado === e)).map(([e, t]) => html`<section class="tarjeta">
        <h2 class="titulo-seccion ${e === 'finalizado' ? 'naranja' : ''}">${t}</h2>
        <div class="lista-actividades">${lista.filter((p) => p.estado === e).map((p) => html`<div class="item">
          <span class="icono-item">${icono(e === 'cerrado' ? 'carpeta' : 'usuarios')}</span>
          <div class="info"><h3><a href="/actividades/${p.id_proyecto}" style="color:inherit">${p.nombre}</a> ${c.insigniaProyecto(p.estado)}</h3><p>${p.descripcion || ''}</p>
            <p class="texto-pequeno">${u.rol === 'docente' ? `Código ${p.codigo_acceso} · equipos de ${p.tamano_equipo}` : nombreDocente(p.docente)}</p></div>
          <div class="meta"><span class="fecha-chip">${icono('calendario')} Fin: ${fechaCorta(p.fechaFinal)}</span><a class="boton pequeno contorno" href="/actividades/${p.id_proyecto}">Abrir ${icono('flecha')}</a></div>
        </div>`)}</div>
      </section>`) : html`<section class="tarjeta vacio">${icono('usuarios')}<h3>${u.rol === 'docente' ? 'Aún no tienes actividades' : 'Aún no participas en actividades'}</h3><p>${u.rol === 'docente' ? 'Crea una actividad para formar equipos y evaluar habilidades.' : 'Pide a tu docente el código de acceso.'}</p></section>`}
      ${u.rol === 'estudiante' ? modalUnirse(ctx) : ''}`,
  });
}

// ---------- Detalle para el docente (vista m04a) ----------
async function vistaDocente(ctx, p, { enlaces } = {}) {
  const [parts, duras, blandas, equipos] = await Promise.all([
    proyectos.participantes(p.id_proyecto),
    habilidades.delProyecto(p.id_proyecto),
    habilidades.blandasDelProyecto(p.id_proyecto),
    proyectos.equiposConIntegrantes(p.id_proyecto),
  ]);
  const bloqueados = await proyectos.bloqueadosPor(ctx.usuario.id_usuario);
  const sinEquipo = parts.filter((x) => !x.equipo);
  const botonEstado = {
    activo: html`<form method="post" action="/actividades/${p.id_proyecto}/finalizar" data-confirmar="La actividad pasará a Finalizada: se abren las coevaluaciones y la evaluación docente y los equipos ya no se podrán modificar.">${c.csrf(ctx)}<button class="boton naranja">${icono('bandera')} Finalizar actividad</button></form>`,
    finalizado: html`<form method="post" action="/actividades/${p.id_proyecto}/cerrar" data-confirmar="Al cerrar se calculan los resultados con las evaluaciones recibidas y ya no se aceptan evaluaciones nuevas. Las habilidades sin evaluación docente quedarán pendientes.">${c.csrf(ctx)}<button class="boton naranja">${icono('candado')} Cerrar actividad</button></form>`,
    cerrado: html`<a class="boton" href="/actividades/${p.id_proyecto}/resultados">${icono('grafica')} Ver resultados</a>`,
  }[p.estado];
  const accionesEquipo = p.estado === 'activo' && !p.equipos_confirmados
    ? html`<a class="boton contorno" href="/actividades/${p.id_proyecto}/equipos">${icono('recargar')} Generar equipos</a>`
    : html`<a class="boton contorno" href="/actividades/${p.id_proyecto}/equipos">${icono('usuarios')} Ver equipos</a>`;
  const opcionesEquipo = html`${equipos.map((e) => html`<option value="${e.id_equipo}">Equipo ${e.numero} (${e.integrantes.length})</option>`)}<option value="nuevo">Equipo nuevo (mínimo 2 sin equipo)</option>`;
  ctx.pagina({
    titulo: p.nombre, seccion: 'actividades',
    contenido: html`${c.encabezado(`Actividad · ${p.nombre}`, 'usuarios', html`<span class="pildora-estado"><span class="punto"></span>Finaliza ${fechaCorta(p.fechaFinal)}</span>`)}
    ${enlaces ? html`<section class="tarjeta compacta mb">${c.alerta('exito', `Se registraron ${enlaces.length} invitaciones. Quien ya tiene cuenta las ve en sus notificaciones; comparte estos enlaces personales con el resto (cada uno funciona solo con su correo):`)}
      <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Correo</th><th>Enlace de invitación</th><th></th></tr></thead><tbody>${enlaces.map((e) => html`<tr><td>${e.email}</td><td style="word-break:break-all">${e.enlace}</td><td><button type="button" class="boton pequeno contorno" data-copiar="${e.enlace}">${icono('copiar')} Copiar</button></td></tr>`)}</tbody></table></div></section>` : ''}
    <section class="tarjeta franja">
      <div class="fila entre" style="align-items:flex-start">
        <div>
          <div class="fila"><h2 style="font-size:30px">${p.nombre}</h2>${c.insigniaProyecto(p.estado)}${p.cierre_excepcional ? c.insignia('Cierre excepcional', 'naranja') : ''}</div>
          <p class="texto-suave mt-sm" style="font-size:18px">${p.descripcion} · Equipos de ${p.tamano_equipo} integrantes</p>
        </div>
        <div style="text-align:right"><p class="texto-suave mb" style="margin-bottom:8px">Código de acceso</p><span class="codigo-acceso" data-copiar="${p.codigo_acceso}" title="Copiar">${p.codigo_acceso}</span></div>
      </div>
      <div class="chips mt">${blandas.map((b) => c.insignia(b.nombre, 'naranja'))}${duras.map((h) => c.insignia(`${h.nombre} · v${h.version ? h.version.numero : 1}`, 'morado'))}</div>
      <div class="fila entre mt">
        <div class="fila">
          ${p.estado === 'activo' ? html`<button type="button" class="boton contorno" data-abrir="modal-invitar">${icono('correo')} Invitar por correo</button>` : ''}
          ${accionesEquipo}
          ${p.estado !== 'activo' ? html`<a class="boton contorno" href="/actividades/${p.id_proyecto}/seguimiento">${icono('grafica')} Seguimiento</a>` : ''}
          ${p.estado === 'finalizado' ? html`<a class="boton contorno" href="/actividades/${p.id_proyecto}/evaluacion-docente">${icono('portapapeles')} Evaluación docente</a><a class="boton contorno" href="/actividades/${p.id_proyecto}/resultados">${icono('grafica')} Vista previa de resultados</a>` : ''}
        </div>
        ${botonEstado}
      </div>
    </section>
    <div class="rejilla lateral mt">
      <section class="tarjeta" id="periodos">
        <h2 class="titulo-seccion">Periodos de evaluación</h2>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Periodo</th><th>Inicio</th><th>Fin</th><th>Estado</th><th></th></tr></thead><tbody>
          ${p.periodos.map((x) => html`<tr><td>${proyectos.ETIQUETA_PERIODO[x.tipo]}${x.reabierto ? html`<span class="secundario">Reabierto</span>` : ''}</td><td>${fechaCorta(x.fecha_inicio)}</td><td>${fechaCorta(x.fecha_fin)}</td><td>${insigniaPeriodo(x, p)}</td>
            <td>${p.estado !== 'cerrado' && !(x.tipo === 'autoevaluacion_dura' && p.estado !== 'activo') ? html`<button type="button" class="enlace" data-abrir="modal-ampliar-${x.id_periodo}">Ampliar</button>` : ''}</td></tr>`)}
        </tbody></table></div>
        <div class="mt">${c.alerta('info', 'Las coevaluaciones y la evaluación docente se abren cuando la actividad pasa a Finalizada.')}</div>
      </section>
      <section class="tarjeta">
        <h2 class="titulo-seccion naranja">Participantes <span class="contador-chip">${parts.length}</span></h2>
        ${p.equipos_confirmados && sinEquipo.length ? c.alerta('aviso', `${sinEquipo.length} ${sinEquipo.length === 1 ? 'estudiante se unió' : 'estudiantes se unieron'} después de confirmar los equipos.`) : ''}
        ${parts.length ? parts.map((x) => html`<div class="persona-fila">
          <a href="/usuarios/${x.id_estudiante}">${c.avatar(x.usuario)}</a>
          <div class="info"><a href="/usuarios/${x.id_estudiante}" style="color:inherit"><strong>${nombreCompleto(x.usuario)}</strong></a><span>${x.equipo ? `Equipo ${x.equipo.numero} · ${x.usuario.disciplina || ''}` : `Sin equipo · se unió el ${diaMes(x.fecha_union)}`}${bloqueados.has(x.id_estudiante) ? ' · desactivado para tus actividades' : ''}</span></div>
          ${p.equipos_confirmados && !x.equipo && p.estado === 'activo' ? html`<button type="button" class="boton pequeno" data-abrir="modal-asignar" data-marcar="${x.id_estudiante}">Asignar</button>` : html`<form method="post" action="/estudiantes/${x.id_estudiante}/bloqueo" data-confirmar="${bloqueados.has(x.id_estudiante) ? '¿Permitir que vuelva a unirse a tus actividades?' : '¿Desactivar a este estudiante solo para tus actividades futuras? Su cuenta y sus actividades actuales no cambian.'}">${c.csrf(ctx)}<input type="hidden" name="bloquear" value="${bloqueados.has(x.id_estudiante) ? '0' : '1'}"><button class="accion-discreta">${bloqueados.has(x.id_estudiante) ? 'Reactivar para mis actividades' : 'Desactivar para mis actividades'}</button></form>`}
        </div>`) : html`<p class="texto-suave">Comparte el código <strong>${p.codigo_acceso}</strong> o invita por correo para que los estudiantes se unan.</p>`}
      </section>
    </div>
    <dialog class="modal" id="modal-invitar"><form method="post" action="/actividades/${p.id_proyecto}/invitar">${c.csrf(ctx)}
      <div class="cabeza"><div class="icono-cuadro">${icono('correo')}</div><h2>Invitar por correo</h2><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('x')}</button></div>
      <div class="campo"><label for="correos">Correos de los estudiantes</label><textarea id="correos" name="correos" placeholder="uno@escuela.mx, otro@escuela.mx" required></textarea><span class="ayuda">Sepáralos con comas, espacios o saltos de línea. Cada invitación vence en 7 días.</span></div>
      <div class="fila fin"><button type="button" class="boton contorno" data-cerrar>Cancelar</button><button class="boton">Enviar invitaciones</button></div></form></dialog>
    ${p.periodos.map((x) => html`<dialog class="modal" id="modal-ampliar-${x.id_periodo}"><form method="post" action="/actividades/${p.id_proyecto}/periodos/${x.id_periodo}/ampliar">${c.csrf(ctx)}
      <div class="cabeza"><div class="icono-cuadro">${icono('calendario')}</div><h2>Ampliar · ${proyectos.ETIQUETA_PERIODO[x.tipo]}</h2><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('x')}</button></div>
      <p class="texto-suave mb">Fin actual: ${fechaCorta(x.fecha_fin)}. Si el periodo ya terminó, se reabrirá hasta la nueva fecha.</p>
      <div class="campo"><label for="fin_${x.id_periodo}">Nueva fecha de finalización</label><input class="entrada" type="date" id="fin_${x.id_periodo}" name="fin" value="${valorInputFecha(x.fecha_fin)}" required></div>
      ${new Date(x.fecha_inicio) > new Date() ? html`<label class="fila mb"><input type="checkbox" name="abrir_ahora" value="1"> Abrir desde hoy</label>` : ''}
      <div class="fila fin"><button type="button" class="boton contorno" data-cerrar>Cancelar</button><button class="boton">Guardar fecha</button></div></form></dialog>`)}
    ${sinEquipo.length && p.equipos_confirmados ? html`<dialog class="modal" id="modal-asignar"><form method="post" action="/actividades/${p.id_proyecto}/equipos/asignar">${c.csrf(ctx)}
      <div class="cabeza"><div class="icono-cuadro">${icono('usuarios')}</div><h2>Asignar a un equipo</h2><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('x')}</button></div>
      <p class="texto-suave mb">Elige a los estudiantes sin equipo y su destino. Un equipo nuevo necesita al menos 2 estudiantes.</p>
      <div class="pila mb">${sinEquipo.map((x) => html`<label class="fila"><input type="checkbox" name="estudiantes" value="${x.id_estudiante}" data-asignable="${x.id_estudiante}"> ${nombreCompleto(x.usuario)}</label>`)}</div>
      <div class="campo"><label for="destino">Equipo</label><select id="destino" name="destino">${opcionesEquipo}</select></div>
      <div class="fila fin"><button type="button" class="boton contorno" data-cerrar>Cancelar</button><button class="boton">Asignar</button></div></form></dialog>` : ''}`,
  });
}

// ---------- Detalle para el estudiante ----------
async function vistaEstudiante(ctx, p) {
  const yo = ctx.usuario;
  const [equipo, duras, blandas, permiso, autos, docente] = await Promise.all([
    proyectos.equipoDe(p.id_proyecto, yo.id_usuario),
    habilidades.delProyecto(p.id_proyecto),
    habilidades.blandasDelProyecto(p.id_proyecto),
    evaluaciones.permisoAutoevaluacion(p, yo.id_usuario),
    evaluaciones.autoevaluacionesDe(p.id_proyecto, yo.id_usuario),
    require('../services/usuarios').obtener(p.id_docente),
  ]);
  let co = null;
  if (p.estado === 'finalizado' && equipo) co = await evaluaciones.coevaluacionesPendientes(yo, p);
  const acciones = [];
  if (permiso.permitido && autos.length < duras.length) acciones.push(html`<a class="boton" href="/actividades/${p.id_proyecto}/evaluar?tab=auto">${icono('usuario')} Autoevaluarme</a>`);
  if (co && co.companeros.some((x) => !x.completa)) acciones.push(html`<a class="boton naranja" href="/actividades/${p.id_proyecto}/evaluar?tab=co">${icono('usuarios')} Coevaluar a mi equipo</a>`);
  if (p.estado === 'cerrado') acciones.push(html`<a class="boton" href="/historial?proyecto=${p.id_proyecto}">${icono('grafica')} Ver mis resultados</a>`);
  ctx.pagina({
    titulo: p.nombre, seccion: 'actividades',
    contenido: html`${c.encabezado(`Actividad · ${p.nombre}`, 'usuarios', html`<span class="pildora-estado"><span class="punto"></span>Finaliza ${fechaCorta(p.fechaFinal)}</span>`)}
    <section class="tarjeta ${p.estado === 'finalizado' ? 'franja-secundaria' : 'franja'}">
      <div class="fila"><h2 style="font-size:30px">${p.nombre}</h2>${c.insigniaProyecto(p.estado)}</div>
      <p class="texto-suave mt-sm" style="font-size:18px">${p.descripcion}</p>
      <p class="mt-sm">Docente responsable: <a href="/usuarios/${p.id_docente}">${nombreDocente(docente)}</a></p>
      <div class="chips mt">${blandas.map((b) => c.insignia(b.nombre, 'naranja'))}${duras.map((h) => c.insignia(h.nombre, 'morado'))}</div>
      ${acciones.length ? html`<div class="fila mt">${acciones}</div>` : ''}
      ${!permiso.permitido && p.estado === 'activo' && autos.length < duras.length ? html`<div class="mt">${c.alerta('info', permiso.motivo)}</div>` : ''}
      ${autos.length && p.estado === 'activo' ? html`<div class="mt">${c.alerta('exito', 'Ya registraste tu autoevaluación.')}</div>` : ''}
    </section>
    <div class="rejilla lateral mt">
      <section class="tarjeta">
        <h2 class="titulo-seccion">${equipo ? `Mi equipo · Equipo ${equipo.numero}` : 'Mi equipo'}</h2>
        ${equipo ? html`<div class="miembros">${equipo.integrantes.map((u) => html`<a class="miembro" href="/usuarios/${u.id_usuario}" style="color:inherit">${c.avatar(u)}<strong>${nombreCorto(u)}${u.id_usuario === yo.id_usuario ? ' (tú)' : ''}</strong><span>${u.disciplina || ''}</span></a>`)}</div>`
          : html`<p class="texto-suave">Aún no tienes equipo. Tu docente lo asignará ${p.equipos_confirmados ? 'en cuanto revise a quienes se unieron después.' : 'cuando genere los equipos.'}</p>`}
        ${co ? html`<div class="mt">${co.companeros.map((x) => html`<div class="persona-fila">${c.avatar(x.usuario)}<div class="info"><strong>${nombreCorto(x.usuario)}</strong><span>Coevaluación</span></div>${x.completa ? c.insignia('Completada', 'completa') : c.insignia('Pendiente', 'pendiente')}</div>`)}</div>` : ''}
      </section>
      <section class="tarjeta">
        <h2 class="titulo-seccion naranja">Periodos</h2>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Periodo</th><th>Fin</th><th>Estado</th></tr></thead><tbody>
          ${p.periodos.map((x) => html`<tr><td>${proyectos.ETIQUETA_PERIODO[x.tipo]}</td><td>${fechaCorta(x.fecha_fin)}</td><td>${insigniaPeriodo(x, p)}</td></tr>`)}
        </tbody></table></div>
      </section>
    </div>`,
  });
}

// ---------- Equipos (vista m05) ----------
async function vistaEquipos(ctx, p, { errores } = {}) {
  const editar = ctx.query.editar === '1';
  if (p.equipos_confirmados) {
    const equipos = await proyectos.equiposConIntegrantes(p.id_proyecto);
    const parts = await proyectos.participantes(p.id_proyecto);
    const sin = parts.filter((x) => !x.equipo);
    return ctx.pagina({
      titulo: `Equipos · ${p.nombre}`, seccion: 'actividades',
      contenido: html`${c.encabezado(`Equipos · ${p.nombre}`, 'usuarios', html`<a class="boton pildora" href="/actividades/${p.id_proyecto}">Volver a la actividad</a>`)}
      ${c.alerta('exito', `Equipos confirmados (${equipos.length}). Cada estudiante pertenece a un solo equipo.`)}
      ${sin.length ? c.alerta('aviso', html`${sin.length} participantes sin equipo: ${sin.map((x) => nombreCompleto(x.usuario)).join(', ')}. <a href="/actividades/${p.id_proyecto}">Asígnalos desde la actividad.</a>`) : ''}
      <section class="tarjeta">
        <h2 class="titulo-seccion">Equipos confirmados</h2>
        ${equipos.map((e) => html`<div class="equipo-bloque"><div class="cabeza"><h3><span class="punto"></span> EQUIPO ${e.numero}</h3><span class="derecha">${c.insignia({ agente: 'Agente de IA', respaldo: 'Algoritmo de respaldo', manual: 'Manual' }[e.origen], 'morado')}</span></div>
          <div class="miembros">${e.integrantes.map((u) => html`<a class="miembro" href="/usuarios/${u.id_usuario}" style="color:inherit">${c.avatar(u)}<strong>${nombreCompleto(u)}</strong><span>${u.disciplina || ''}</span></a>`)}</div></div>`)}
      </section>`,
    });
  }
  const propuesta = await equiposSrv.propuestaActual(p);
  const parts = await proyectos.participantes(p.id_proyecto);
  if (!propuesta) {
    return ctx.pagina({
      titulo: `Equipos · ${p.nombre}`, seccion: 'actividades',
      contenido: html`${c.encabezado(`Equipos · ${p.nombre}`, 'usuarios', html`<a class="boton pildora" href="/actividades/${p.id_proyecto}">Volver a la actividad</a>`)}
      <section class="tarjeta vacio">${icono('chispa')}<h3>Genera la propuesta de equipos</h3>
        <p>El agente de IA considera las autoevaluaciones, el cuestionario inicial y el historial con tus actividades. ${parts.length} participantes · equipos de ${p.tamano_equipo}.</p>
        <form method="post" action="/actividades/${p.id_proyecto}/equipos/generar" class="mt">${c.csrf(ctx)}<button class="boton" ${parts.length < 2 ? seguro('disabled') : ''}>${icono('chispa')} Generar equipos</button></form>
        ${parts.length < 2 ? html`<p class="mt-sm">Se necesitan al menos 2 participantes.</p>` : ''}
      </section>`,
    });
  }
  const g = propuesta.generacion;
  const titulo = { agente: 'Propuesta del agente de IA', respaldo: 'Propuesta del algoritmo de respaldo', manual: 'Propuesta editada' }[g.origen];
  const numEquipos = propuesta.equipos.length;
  const bloque = (e) => html`<div class="equipo-bloque">
    <div class="cabeza"><h3><span class="punto"></span> EQUIPO ${e.numero}</h3>
      <span class="derecha">${e.resumen.map((r) => (r.promedio === null ? c.insignia(`${r.nombre} —`) : c.insignia(`${r.nombre} ${Math.round(r.promedio)}`, Math.round(r.promedio) >= 63 ? 'morado' : 'naranja')))}
      ${!editar ? html`<a href="?editar=1" aria-label="Editar equipos" title="Editar">${icono('lapiz')}</a>` : ''}</span></div>
    <div class="miembros">${e.integrantes.map(({ usuario: u, datos }) => {
      const mejor = datos && Object.entries(datos.duras || {}).sort((a, b) => b[1] - a[1])[0];
      const hab = mejor ? propuesta.duras.find((h) => String(h.id_habilidad) === String(mejor[0])) : null;
      return html`<div class="miembro">${c.avatar(u)}<strong>${nombreCorto(u)}</strong><span>${hab ? hab.nombre : u.disciplina || ''}</span>
        ${editar ? html`<label class="sr" for="eq_${u.id_usuario}">Equipo de ${nombreCompleto(u)}</label><select id="eq_${u.id_usuario}" name="eq_${u.id_usuario}">${Array.from({ length: numEquipos + 1 }, (_, i) => html`<option value="${i + 1}" ${i + 1 === e.numero ? seguro('selected') : ''}>Equipo ${i + 1}${i === numEquipos ? ' (nuevo)' : ''}</option>`)}<option value="sin">Sin equipo</option></select>` : ''}</div>`;
    })}</div>
    ${e.justificacion ? html`<p class="texto-suave mt-sm texto-pequeno">${e.justificacion}</p>` : ''}
    ${e.resumen.filter((r) => r.sinNivelBueno).map((r) => html`<div class="mt">${c.alerta('aviso', `Ningún integrante con nivel Bueno o superior en ${r.nombre}.`)}</div>`)}
  </div>`;
  ctx.pagina({
    titulo: `Equipos · ${p.nombre}`, seccion: 'actividades',
    contenido: html`${c.encabezado(`Equipos · ${p.nombre}`, 'usuarios', html`<a class="boton pildora" href="/actividades/${p.id_proyecto}">Volver a la actividad</a>`)}
    ${errores ? c.erroresForm(errores) : ''}
    ${propuesta.validacion.valida ? c.alerta('exito', 'Propuesta válida: cada estudiante está en un solo equipo y ningún equipo tiene menos de 2 integrantes.') : c.alerta('error', html`La propuesta ya no es válida: ${propuesta.validacion.errores.join(' ')} Genera de nuevo o edítala.`)}
    ${g.origen === 'respaldo' ? c.alerta('aviso', `Esta propuesta no proviene del agente de IA: se usó el algoritmo de respaldo que reparte a los estudiantes según su nivel. Motivo: ${g.propuesta.motivo_respaldo || 'el agente no respondió'}.`) : ''}
    ${propuesta.sinAutoevaluacion.length ? c.alerta('aviso', `${propuesta.sinAutoevaluacion.map(nombreCompleto).join(', ')} no ${propuesta.sinAutoevaluacion.length === 1 ? 'completó su' : 'completaron su'} autoevaluación; se usaron su historial y su cuestionario inicial.`) : ''}
    ${propuesta.sinDatos.length ? c.alerta('aviso', `${propuesta.sinDatos.map(nombreCompleto).join(', ')} no ${propuesta.sinDatos.length === 1 ? 'tiene' : 'tienen'} información de habilidades duras; se ${propuesta.sinDatos.length === 1 ? 'asignó' : 'asignaron'} sin ella.`) : ''}
    ${propuesta.sinEquipo.length ? c.alerta('aviso', `Sin equipo en esta propuesta: ${propuesta.sinEquipo.map(nombreCompleto).join(', ')}.`) : ''}
    <section class="tarjeta">
      <h2 class="titulo-seccion">${titulo}<span class="derecha">Promedio del equipo por habilidad requerida (25–100)</span></h2>
      ${editar ? html`<form method="post" action="/actividades/${p.id_proyecto}/equipos/editar">${c.csrf(ctx)}<input type="hidden" name="num_equipos" value="${numEquipos + 1}">
        ${propuesta.equipos.map(bloque)}
        ${propuesta.sinEquipo.length ? html`<div class="equipo-bloque"><div class="cabeza"><h3>SIN EQUIPO</h3></div><div class="miembros">${propuesta.sinEquipo.map((u) => html`<div class="miembro">${c.avatar(u)}<strong>${nombreCorto(u)}</strong><select name="eq_${u.id_usuario}" aria-label="Equipo de ${nombreCompleto(u)}">${Array.from({ length: numEquipos + 1 }, (_, i) => html`<option value="${i + 1}">Equipo ${i + 1}${i === numEquipos ? ' (nuevo)' : ''}</option>`)}<option value="sin" selected>Sin equipo</option></select></div>`)}</div></div>` : ''}
        <div class="fila fin mt"><a class="boton contorno" href="/actividades/${p.id_proyecto}/equipos">Cancelar</a><button class="boton">${icono('check')} Guardar cambios</button></div>
      </form>` : html`${propuesta.equipos.map(bloque)}
        <div class="fila entre mt">
          <p class="texto-suave" style="max-width:640px">Los datos se enviaron al agente con alias (E01, E02…), sin nombres ni correos.</p>
          <div class="fila">
            <a class="boton contorno" href="?editar=1">${icono('lapiz')} Editar</a>
            <form method="post" action="/actividades/${p.id_proyecto}/equipos/generar">${c.csrf(ctx)}<button class="boton contorno">${icono('recargar')} Generar de nuevo</button></form>
            <form method="post" action="/actividades/${p.id_proyecto}/equipos/confirmar" data-confirmar="Se guardarán los equipos y se avisará a cada estudiante. ¿Confirmas la distribución?">${c.csrf(ctx)}<button class="boton" ${propuesta.validacion.valida ? '' : seguro('disabled')}>${icono('check')} Confirmar equipos</button></form>
          </div>
        </div>`}
    </section>`,
  });
}

module.exports = (r) => {
  r.get('/actividades', { roles: ['estudiante', 'docente'] }, vistaLista);

  r.get('/actividades/codigo', { roles: ['estudiante'] }, async (ctx) => {
    const v = await proyectos.vistaPreviaCodigo(ctx.query.c);
    ctx.res.json(v || { error: 'No encontramos una actividad con ese código.' }, v ? 200 : 404);
  });

  r.post('/actividades/unirse', { roles: ['estudiante'] }, async (ctx) => {
    const p = await proyectos.unirsePorCodigo(ctx.usuario, ctx.cuerpo.codigo);
    ctx.redirigir(`/actividades/${p.id_proyecto}`, 'exito', `Te uniste a ${p.nombre}.`);
  });

  r.get('/actividades/nueva', { roles: ['docente'] }, (ctx) => vistaNueva(ctx));

  r.post('/actividades/nueva', { roles: ['docente'] }, async (ctx) => {
    const res = await proyectos.crear(ctx.usuario, ctx.cuerpo);
    if (res.errores) {
      ctx.res.statusCode = 400;
      return vistaNueva(ctx, { errores: res.errores, datos: ctx.cuerpo });
    }
    ctx.redirigir(`/actividades/${res.id}`, 'exito', 'Actividad creada. Comparte el código de acceso con tus estudiantes.');
  });

  r.get('/actividades/:id', { roles: ['estudiante', 'docente'] }, async (ctx) => {
    if (ctx.usuario.rol === 'docente') return vistaDocente(ctx, await proyectos.delDocente(ctx.params.id, ctx.usuario));
    return vistaEstudiante(ctx, await proyectos.delEstudiante(ctx.params.id, ctx.usuario));
  });

  r.post('/actividades/:id/invitar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    const enlaces = await proyectos.invitar(ctx.usuario, p, ctx.cuerpo.correos);
    return vistaDocente(ctx, p, { enlaces });
  });

  r.post('/actividades/:id/finalizar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    await proyectos.finalizar(ctx.usuario, p);
    tareas.revisarProyecto(await proyectos.obtener(p.id_proyecto), new Date()).catch(() => {});
    ctx.redirigir(`/actividades/${p.id_proyecto}`, 'exito', 'La actividad está Finalizada: se habilitaron las coevaluaciones y la evaluación docente según sus fechas.');
  });

  r.post('/actividades/:id/cerrar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    await resultados.cerrarProyecto(ctx.usuario, p);
    ctx.redirigir(`/actividades/${p.id_proyecto}/resultados`, 'exito', 'Actividad cerrada: los resultados se calcularon y se avisó a los estudiantes.');
  });

  r.post('/actividades/:id/cierre-excepcional', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    await resultados.cerrarProyecto(ctx.usuario, p, { excepcional: true });
    ctx.redirigir(`/actividades/${p.id_proyecto}/resultados`, 'exito', 'Cierre excepcional autorizado: los resultados se calcularon con las evaluaciones válidas recibidas.');
  });

  r.post('/actividades/:id/periodos/:idp/ampliar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    await proyectos.ampliarPeriodo(ctx.usuario, p, ctx.params.idp, ctx.cuerpo.fin, ctx.cuerpo.abrir_ahora === '1');
    tareas.revisarProyecto(await proyectos.obtener(p.id_proyecto), new Date()).catch(() => {});
    ctx.redirigir(`/actividades/${p.id_proyecto}#periodos`, 'exito', 'Se actualizó la fecha del periodo.');
  });

  r.get('/actividades/:id/equipos', { roles: ['docente'] }, async (ctx) => vistaEquipos(ctx, await proyectos.delDocente(ctx.params.id, ctx.usuario)));

  r.post('/actividades/:id/equipos/generar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    const r2 = await equiposSrv.generar(ctx.usuario, p);
    ctx.redirigir(`/actividades/${p.id_proyecto}/equipos`, r2.origen === 'agente' ? 'exito' : 'aviso', r2.origen === 'agente' ? 'El agente de IA generó una propuesta de equipos.' : 'El agente de IA no estuvo disponible; la propuesta se generó con el algoritmo de respaldo.');
  });

  r.post('/actividades/:id/equipos/editar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    const asignacion = {};
    for (const [k, v] of Object.entries(ctx.cuerpo)) if (k.startsWith('eq_')) asignacion[Number(k.slice(3))] = v;
    const r2 = await equiposSrv.editar(ctx.usuario, p, asignacion, ctx.cuerpo.num_equipos);
    if (r2.errores) {
      ctx.query.editar = '1';
      ctx.res.statusCode = 400;
      return vistaEquipos(ctx, p, { errores: r2.errores });
    }
    ctx.redirigir(`/actividades/${p.id_proyecto}/equipos`, 'exito', 'Se guardaron los cambios en la propuesta.');
  });

  r.post('/actividades/:id/equipos/confirmar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    await equiposSrv.confirmar(ctx.usuario, p);
    ctx.redirigir(`/actividades/${p.id_proyecto}`, 'exito', 'Equipos confirmados. Cada estudiante recibió el aviso de su equipo.');
  });

  r.post('/actividades/:id/equipos/asignar', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    await equiposSrv.asignarTardios(ctx.usuario, p, ctx.cuerpo.estudiantes, ctx.cuerpo.destino);
    ctx.redirigir(`/actividades/${p.id_proyecto}`, 'exito', 'Estudiantes asignados y notificados.');
  });

  r.get('/actividades/:id/seguimiento', { roles: ['docente'] }, async (ctx) => {
    const p = await proyectos.delDocente(ctx.params.id, ctx.usuario);
    ctx.pagina({
      titulo: `Seguimiento · ${p.nombre}`, seccion: 'seguimiento',
      contenido: html`${c.encabezado(`Seguimiento · ${p.nombre}`, 'grafica', html`<a class="boton pildora" href="/actividades/${p.id_proyecto}">Volver a la actividad</a>`)}
        ${await panelSeguimiento(ctx, p)}
        <section class="tarjeta"><h2 class="titulo-seccion">Estado por estudiante</h2>${await tablaEstudiantes(p)}</section>`,
    });
  });

  r.get('/seguimiento', { roles: ['docente'] }, async (ctx) => {
    const lista = await proyectos.listarDocente(ctx.usuario.id_usuario, { estados: ['activo', 'finalizado'] });
    const filas = [];
    for (const p of lista) {
      const seg = await evaluaciones.seguimiento(p);
      filas.push({ p, seg });
    }
    const pct = (x) => `${evaluaciones.porcentaje(x)}%`;
    ctx.pagina({
      titulo: 'Seguimiento', seccion: 'seguimiento',
      contenido: html`${c.encabezado('Seguimiento', 'grafica')}
      <section class="tarjeta">
        <h2 class="titulo-seccion">Actividades en curso</h2>
        ${filas.length ? html`<div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Actividad</th><th>Estado</th><th>Autoevaluación</th><th>Co. duras</th><th>Co. blandas</th><th>Docente</th><th></th></tr></thead><tbody>
          ${filas.map(({ p, seg }) => html`<tr><td><strong>${p.nombre}</strong></td><td>${c.insigniaProyecto(p.estado)}</td><td>${pct(seg.totales.auto)}</td><td>${pct(seg.totales.coDuras)}</td><td>${pct(seg.totales.coBlandas)}</td><td>${pct(seg.totales.docente)}</td>
            <td><div class="fila">${p.estado === 'finalizado' ? html`<a class="boton pequeno" href="/actividades/${p.id_proyecto}/evaluacion-docente">Evaluar</a>` : ''}<a class="boton pequeno contorno" href="/actividades/${p.id_proyecto}/seguimiento">Detalle</a></div></td></tr>`)}
        </tbody></table></div>` : html`<div class="vacio">${icono('grafica')}<h3>Sin actividades en curso</h3></div>`}
      </section>`,
    });
  });
};
