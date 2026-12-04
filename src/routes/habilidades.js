'use strict';
// Módulo 3: catálogo propio, catálogo global y catálogo fijo de blandas (vista m03).
const { html } = require('../http/html');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const habilidades = require('../services/habilidades');

const DESCRIPCION_BLANDAS = {
  'Autogestión': 'Organizar el propio trabajo, cumplir metas y administrar el tiempo.',
  'Interacción social': 'Comunicarse, expresar ideas y relacionarse con los demás.',
  'Cooperación': 'Colaborar, apoyar al equipo y resolver desacuerdos.',
  'Resiliencia emocional': 'Manejar el estrés y mantener la calma ante dificultades.',
  'Innovación': 'Proponer ideas nuevas y abordar los problemas con creatividad.',
};

function formulario(ctx, { titulo, accion, datos = {}, errores = {}, coincidencias, editando }) {
  return html`<section class="tarjeta compacta">
    <h2 class="titulo-seccion naranja" style="font-size:26px">${titulo}</h2>
    ${errores.nombre && errores.nombre.startsWith('Ya tienes') ? c.alerta('aviso', errores.nombre) : ''}
    ${coincidencias ? c.alerta('info', html`Otros docentes ya tienen una habilidad con este nombre. Puedes copiarla a tu catálogo o continuar con la tuya.
      ${coincidencias.map((h) => html`<div class="mt-sm"><strong>${h.nombre}</strong> · ${h.docente}<br><span class="texto-pequeno">${h.version ? h.version.criterios : ''}</span>
        <form method="post" action="/habilidades/${h.id_habilidad}/copiar" class="mt-sm">${c.csrf(ctx)}<button class="boton pequeno">${icono('copiar')} Copiar a mi catálogo</button></form></div>`)}`) : ''}
    <form method="post" action="${accion}" novalidate>
      ${c.csrf(ctx)}
      ${coincidencias ? html`<input type="hidden" name="continuar" value="1">` : ''}
      ${c.campo({ nombre: 'nombre', etiqueta: 'Nombre', valor: datos.nombre, requerido: true, error: errores.nombre && !errores.nombre.startsWith('Ya tienes') ? errores.nombre : null, atributos: 'maxlength="80"' })}
      <div class="campo ${errores.descripcion ? 'error' : ''}"><label for="c_descripcion">Descripción<span class="req">*</span></label><textarea id="c_descripcion" name="descripcion" maxlength="2000" required>${datos.descripcion || ''}</textarea>${errores.descripcion ? html`<span class="mensaje-error">${errores.descripcion}</span>` : ''}</div>
      <div class="campo ${errores.criterios ? 'error' : ''}"><label for="c_criterios">Criterios de evaluación<span class="req">*</span></label><textarea id="c_criterios" name="criterios" maxlength="2000" required>${datos.criterios || ''}</textarea>${errores.criterios ? html`<span class="mensaje-error">${errores.criterios}</span>` : ''}</div>
      ${editando ? html`<p class="ayuda mb">Si esta versión ya tiene calificaciones, el cambio de descripción o criterios se guarda como versión nueva y las calificaciones anteriores conservan la suya.</p>` : ''}
      <div class="fila fin"><a class="boton contorno" href="/habilidades">Cancelar</a><button class="boton">${coincidencias ? 'Crear la mía de todos modos' : 'Guardar'}</button></div>
    </form>
  </section>`;
}

async function vista(ctx, extra = {}) {
  const u = ctx.usuario;
  const tab = ['global', 'blandas'].includes(ctx.query.tab) ? ctx.query.tab : 'mi';
  const pestanas = html`<div class="pestanas">
    <a class="pestana ${tab === 'mi' ? 'activa' : ''}" href="/habilidades">${icono('dura')} Mi catálogo</a>
    <a class="pestana ${tab === 'global' ? 'activa' : ''}" href="/habilidades?tab=global">${icono('libro')} Catálogo global</a>
    <a class="pestana ${tab === 'blandas' ? 'activa' : ''}" href="/habilidades?tab=blandas">${icono('corazon')} Blandas</a></div>`;
  let cuerpo;
  if (tab === 'global') {
    const lista = await habilidades.global(u.id_usuario, ctx.query.q);
    cuerpo = html`<section class="tarjeta">
      <h2 class="titulo-seccion">Catálogo global</h2>
      <form method="get" action="/habilidades" class="fila mb"><input type="hidden" name="tab" value="global"><input class="entrada" type="search" name="q" value="${ctx.query.q || ''}" placeholder="Buscar por nombre…" style="flex:1" aria-label="Buscar habilidad"><button class="boton">${icono('buscar')} Buscar</button></form>
      ${lista.length ? html`<div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Habilidad</th><th>Criterios</th><th>Creada por</th><th></th></tr></thead><tbody>
        ${lista.map((h) => html`<tr><td><strong>${h.nombre}</strong><span class="secundario">${h.version ? h.version.descripcion : ''}</span></td><td class="texto-suave">${h.version ? h.version.criterios : ''}</td><td>${h.docente}</td>
          <td><form method="post" action="/habilidades/${h.id_habilidad}/copiar">${c.csrf(ctx)}<button class="boton pequeno">${icono('copiar')} Agregar a mi catálogo</button></form></td></tr>`)}
      </tbody></table></div>` : html`<div class="vacio">${icono('buscar')}<h3>Sin resultados</h3><p>Prueba con otro nombre.</p></div>`}
      <p class="nota-tabla">Al agregarla obtienes una copia independiente: puedes usarla tal cual o modificarla sin afectar a su autor.</p>
    </section>`;
  } else if (tab === 'blandas') {
    const lista = await habilidades.blandas();
    cuerpo = html`<section class="tarjeta">
      <h2 class="titulo-seccion">Habilidades blandas · catálogo fijo</h2>
      ${c.alerta('info', 'Son las cinco habilidades que mide el cuestionario inicial (BESSI-45). Nadie puede editarlas; en cada actividad eliges cuáles coevaluarán los compañeros, y las calificaciones se acumulan por separado para cada docente.')}
      <div class="pila">${lista.map((b) => html`<div class="persona-fila"><span class="icono-cuadro" style="width:50px;height:50px">${icono('corazon')}</span><div class="info"><strong>${b.nombre}</strong><span>${DESCRIPCION_BLANDAS[b.nombre] || ''}</span></div></div>`)}</div>
    </section>`;
  } else {
    const lista = await habilidades.propias(u.id_usuario);
    let panel = '';
    const idEditar = extra.idEditar || (ctx.query.editar && Number(ctx.query.editar));
    if (idEditar) {
      const h = await habilidades.obtenerPropia(u.id_usuario, idEditar);
      if (h) {
        panel = formulario(ctx, {
          titulo: `Editar · ${h.nombre}`, accion: `/habilidades/${h.id_habilidad}`, editando: true, errores: extra.errores,
          datos: extra.datos || { nombre: h.nombre, descripcion: h.version?.descripcion, criterios: h.version?.criterios },
        });
        if (h.versiones.length > 1) panel = html`${panel}<section class="tarjeta compacta"><h3 class="mb">Versiones</h3>${h.versiones.map((v) => html`<p class="mb"><strong>v${v.numero}</strong> ${v.vigente ? c.insignia('vigente', 'verde') : ''}<br><span class="texto-suave">${v.criterios}</span></p>`)}</section>`;
      }
    }
    if (!panel && (ctx.query.nueva === '1' || extra.errores || extra.coincidencias || !lista.length)) {
      panel = formulario(ctx, { titulo: 'Nueva habilidad dura', accion: '/habilidades', datos: extra.datos, errores: extra.errores, coincidencias: extra.coincidencias });
    }
    cuerpo = html`<div class="rejilla ${panel ? 'lateral' : ''}">
      <section class="tarjeta">
        <h2 class="titulo-seccion">Mis habilidades duras <span class="contador-chip">${lista.length}</span></h2>
        ${lista.length ? html`<div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Habilidad</th><th>Versión</th><th>Estado</th><th></th></tr></thead><tbody>
          ${lista.map((h) => html`<tr><td><strong>${h.nombre}</strong><span class="secundario">${h.version ? h.version.criterios : ''}</span></td><td>v${h.version ? h.version.numero : 1}</td>
            <td><form method="post" action="/habilidades/${h.id_habilidad}/estado">${c.csrf(ctx)}<input type="hidden" name="habilitada" value="${h.habilitada ? '0' : '1'}"><button class="insignia ${h.habilitada ? 'verde' : ''}" style="border:0;cursor:pointer" title="${h.habilitada ? 'Deshabilitar' : 'Habilitar'}">${h.habilitada ? 'Habilitada' : 'Deshabilitada'}</button></form></td>
            <td><a href="/habilidades?editar=${h.id_habilidad}" aria-label="Editar ${h.nombre}">${icono('lapiz')}</a></td></tr>`)}
        </tbody></table></div>` : html`<p class="texto-suave">Tu catálogo está vacío. Crea una habilidad o cópiala del catálogo global.</p>`}
        <p class="nota-tabla">Deshabilitar una habilidad la conserva en las actividades que ya la usan; solo deja de mostrarse al crear actividades nuevas. Haz clic en el estado para cambiarlo.</p>
      </section>
      ${panel}
    </div>`;
  }
  ctx.pagina({
    titulo: 'Habilidades', seccion: 'habilidades',
    contenido: html`${c.encabezado('Habilidades', 'dura')}
      <div class="fila entre mb">${pestanas}<a class="boton" href="/habilidades?nueva=1">${icono('mas')} Nueva habilidad</a></div>
      ${cuerpo}`,
  });
}

module.exports = (r) => {
  r.get('/habilidades', { roles: ['docente'] }, (ctx) => vista(ctx));

  r.post('/habilidades', { roles: ['docente'] }, async (ctx) => {
    const res = await habilidades.crear(ctx.usuario.id_usuario, ctx.cuerpo);
    if (res.errores || res.coincidencias) {
      ctx.res.statusCode = res.errores ? 400 : 200;
      return vista(ctx, { errores: res.errores, coincidencias: res.coincidencias, datos: ctx.cuerpo });
    }
    ctx.redirigir('/habilidades', 'exito', 'Habilidad agregada a tu catálogo.');
  });

  r.post('/habilidades/:id', { roles: ['docente'] }, async (ctx) => {
    const id = Number(ctx.params.id);
    const res = await habilidades.editar(ctx.usuario.id_usuario, id, ctx.cuerpo);
    if (res.errores) {
      ctx.res.statusCode = 400;
      return vista(ctx, { idEditar: id, errores: res.errores, datos: ctx.cuerpo });
    }
    ctx.redirigir('/habilidades', 'exito', res.nuevaVersion ? 'Se guardó una versión nueva; las calificaciones anteriores conservan la versión con la que se evaluaron.' : 'Habilidad actualizada.');
  });

  r.post('/habilidades/:id/estado', { roles: ['docente'] }, async (ctx) => {
    await habilidades.cambiarEstado(ctx.usuario.id_usuario, Number(ctx.params.id), ctx.cuerpo.habilitada === '1');
    ctx.redirigir('/habilidades', 'exito', ctx.cuerpo.habilitada === '1' ? 'Habilidad habilitada.' : 'Habilidad deshabilitada: se conserva en las actividades que ya la usan.');
  });

  r.post('/habilidades/:id/copiar', { roles: ['docente'] }, async (ctx) => {
    await habilidades.copiar(ctx.usuario.id_usuario, Number(ctx.params.id));
    ctx.redirigir('/habilidades', 'exito', 'Copiaste la habilidad a tu catálogo. Puedes modificarla sin afectar a su autor.');
  });
};
