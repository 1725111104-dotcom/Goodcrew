'use strict';
// Módulo 9: administración de cuentas (vista m09) y bitácora.
const { html, seguro } = require('../http/html');
const { icono } = require('../views/iconos');
const c = require('../views/componentes');
const { fechaHora } = require('../logic/fechas');
const admin = require('../services/admin');
const usuariosSrv = require('../services/usuarios');
const { nombreCompleto } = require('../services/comun');

const ROL = { estudiante: 'Estudiante', docente: 'Docente', administrador: 'Administrador' };
const ESTADO = { activo: 'Activo', pendiente: 'Pendiente', inactivo: 'Inactivo' };
const ACCION = { desactivar: 'Desactivó', reactivar: 'Reactivó', cambiar_rol: 'Cambió el rol de', modificar: 'Modificó', crear_cuenta: 'Creó la cuenta de' };

async function vistaUsuarios(ctx, { errores, datosNueva } = {}) {
  const { q = '', rol = '', estado = '' } = ctx.query;
  const lista = await admin.listar({ q, rol, estado });
  const editando = ctx.query.editar ? await usuariosSrv.obtener(ctx.query.editar) : null;
  const qs = (extra) => `/admin/usuarios?${new URLSearchParams({ ...(q ? { q } : {}), ...(rol ? { rol } : {}), ...(estado ? { estado } : {}), ...extra })}`;
  ctx.pagina({
    titulo: 'Usuarios', seccion: 'usuarios',
    contenido: html`${c.encabezado('Usuarios', 'escudo', html`<button type="button" class="boton" data-abrir="modal-crear">${icono('mas')} Crear cuenta</button>`)}
    <section class="tarjeta">
      <form method="get" action="/admin/usuarios" class="fila mb">
        <input class="entrada" type="search" name="q" value="${q}" placeholder="Buscar por nombre o correo…" style="flex:2;min-width:220px" aria-label="Buscar">
        <select class="entrada" name="rol" style="flex:1;width:auto" aria-label="Rol"><option value="">Rol: todos</option>${admin.ROLES.map((r) => html`<option value="${r}" ${rol === r ? seguro('selected') : ''}>${ROL[r]}</option>`)}</select>
        <select class="entrada" name="estado" style="flex:1;width:auto" aria-label="Estado"><option value="">Estado: todos</option>${admin.ESTADOS.map((e) => html`<option value="${e}" ${estado === e ? seguro('selected') : ''}>${ESTADO[e]}</option>`)}</select>
        <button class="boton">${icono('filtro')} Filtrar</button>
      </form>
      <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Usuario</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
        ${lista.map((u) => html`<tr><td><a class="persona" href="/usuarios/${u.id_usuario}" style="color:inherit">${c.avatar(u)}${u.rol === 'docente' ? 'Prof. ' : ''}${nombreCompleto(u)}</a></td><td>${u.email}</td><td>${ROL[u.rol]}</td><td>${c.insignia(ESTADO[u.estado], u.estado)}</td>
          <td><div class="fila"><a href="${qs({ editar: u.id_usuario })}#editar" aria-label="Editar">${icono('lapiz')}</a>
            ${u.id_usuario !== ctx.usuario.id_usuario ? html`<form method="post" action="/admin/usuarios/${u.id_usuario}" data-confirmar="${u.estado === 'inactivo' ? '¿Reactivar esta cuenta? Podrá iniciar sesión de nuevo.' : '¿Desactivar esta cuenta? Se conservan sus datos, calificaciones e historial y se cierran sus sesiones.'}">${c.csrf(ctx)}<input type="hidden" name="rol" value="${u.rol}"><input type="hidden" name="estado" value="${u.estado === 'inactivo' ? 'activo' : 'inactivo'}"><button class="enlace ${u.estado === 'inactivo' ? '' : 'rojo'}">${u.estado === 'inactivo' ? 'Reactivar' : 'Desactivar'}</button></form>` : html`<span class="texto-suave texto-pequeno">Tu cuenta</span>`}</div></td></tr>`)}
      </tbody></table></div>
      ${lista.length === 200 ? html`<p class="nota-tabla">Se muestran los 200 más recientes. Usa la búsqueda para encontrar otros.</p>` : ''}
    </section>
    ${editando ? html`<section class="tarjeta" id="editar" style="max-width:940px">
      <h2 class="titulo-seccion naranja">Editar cuenta · ${nombreCompleto(editando)}</h2>
      <form method="post" action="/admin/usuarios/${editando.id_usuario}">${c.csrf(ctx)}
        <div class="dos-columnas">
          <div class="campo"><label for="e_rol">Rol</label><select id="e_rol" name="rol">${admin.ROLES.map((r) => html`<option value="${r}" ${editando.rol === r ? seguro('selected') : ''}>${ROL[r]}</option>`)}</select></div>
          <div class="campo"><label for="e_estado">Estado</label><select id="e_estado" name="estado">${admin.ESTADOS.map((e) => html`<option value="${e}" ${editando.estado === e ? seguro('selected') : ''}>${ESTADO[e]}</option>`)}</select></div>
        </div>
        ${!editando.disciplina ? c.campo({ nombre: 'disciplina', etiqueta: 'Disciplina (necesaria si será estudiante)', valor: '' }) : ''}
        ${c.alerta('info', 'Desactivar conserva datos, calificaciones e historial y cierra sus sesiones. El cambio queda en la bitácora.')}
        <div class="fila fin"><a class="boton contorno" href="${qs({})}">Cancelar</a><button class="boton">Guardar cambios</button></div>
      </form></section>` : ''}
    <dialog class="modal" id="modal-crear" ${errores ? seguro('data-abrir-al-cargar') : ''}><form method="post" action="/admin/usuarios/nueva">${c.csrf(ctx)}
      <div class="cabeza"><div class="icono-cuadro">${icono('usuario')}</div><h2>Crear cuenta</h2><button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${icono('x')}</button></div>
      <p class="texto-suave mb">La persona recibirá un correo para definir su contraseña.</p>
      ${c.erroresForm(errores)}
      <div class="dos-columnas">${c.campo({ nombre: 'nombre', etiqueta: 'Nombre', valor: datosNueva?.nombre, requerido: true })}${c.campo({ nombre: 'apellidos', etiqueta: 'Apellidos', valor: datosNueva?.apellidos, requerido: true })}</div>
      ${c.campo({ nombre: 'email', etiqueta: 'Correo electrónico', tipo: 'email', valor: datosNueva?.email, requerido: true })}
      <div class="dos-columnas"><div class="campo"><label for="n_rol">Rol</label><select id="n_rol" name="rol">${admin.ROLES.map((r) => html`<option value="${r}" ${datosNueva?.rol === r ? seguro('selected') : ''}>${ROL[r]}</option>`)}</select></div>${c.campo({ nombre: 'disciplina', etiqueta: 'Disciplina (estudiantes)', valor: datosNueva?.disciplina, id: 'n_disc' })}</div>
      <div class="fila fin"><button type="button" class="boton contorno" data-cerrar>Cancelar</button><button class="boton">Crear e invitar</button></div></form></dialog>`,
  });
}

module.exports = (r) => {
  r.get('/admin/usuarios', { roles: ['administrador'] }, (ctx) => vistaUsuarios(ctx));

  r.post('/admin/usuarios/nueva', { roles: ['administrador'] }, async (ctx) => {
    const res = await admin.crearCuenta(ctx.usuario, ctx.cuerpo);
    if (res.errores) {
      ctx.res.statusCode = 400;
      return vistaUsuarios(ctx, { errores: res.errores, datosNueva: ctx.cuerpo });
    }
    ctx.redirigir('/admin/usuarios', 'exito', `Cuenta creada. Enviamos a ${res.usuario.email} un enlace para definir su contraseña.`);
  });

  r.post('/admin/usuarios/:id', { roles: ['administrador'] }, async (ctx) => {
    const cambio = await admin.modificar(ctx.usuario, Number(ctx.params.id), ctx.cuerpo);
    ctx.redirigir(ctx.volver('/admin/usuarios').replace(/[?&]editar=\d+/, '').replace(/#.*$/, ''), 'exito', cambio ? 'Cambios guardados y registrados en la bitácora.' : 'No hubo cambios.');
  });

  r.get('/admin/bitacora', { roles: ['administrador'] }, async (ctx) => {
    const filas = await admin.bitacora();
    ctx.pagina({
      titulo: 'Bitácora', seccion: 'bitacora',
      contenido: html`${c.encabezado('Bitácora', 'lista')}
      <section class="tarjeta"><h2 class="titulo-seccion">Cambios de administración</h2>
        ${filas.length ? html`<div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Fecha</th><th>Administrador</th><th>Acción</th><th>Cuenta</th><th>Detalle</th></tr></thead><tbody>
          ${filas.map((f) => html`<tr><td>${fechaHora(f.fecha)}</td><td>${nombreCompleto(f.admin)}</td><td>${ACCION[f.accion] || f.accion}</td><td>${nombreCompleto(f.afectado)}<span class="secundario">${f.afectado?.email || ''}</span></td>
            <td class="texto-suave">${f.detalle && f.detalle.antes ? `${ROL[f.detalle.antes.rol]} · ${ESTADO[f.detalle.antes.estado]} → ${ROL[f.detalle.despues.rol]} · ${ESTADO[f.detalle.despues.estado]}` : f.detalle && f.detalle.rol ? ROL[f.detalle.rol] : ''}</td></tr>`)}
        </tbody></table></div>` : html`<div class="vacio">${icono('lista')}<h3>Sin movimientos</h3></div>`}
      </section>`,
    });
  });
};
