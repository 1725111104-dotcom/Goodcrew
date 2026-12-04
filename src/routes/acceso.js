'use strict';
// Módulo 1: iniciar sesión, registro, verificación del correo, recuperación de contraseña e invitaciones.
const { html, seguro } = require('../http/html');
const { icono } = require('../views/iconos');
const { campo, alerta, erroresForm, csrf } = require('../views/componentes');
const usuarios = require('../services/usuarios');
const sesiones = require('../services/sesiones');
const proyectos = require('../services/proyectos');
const { nombreDocente, ErrorNegocio } = require('../services/comun');
const { INICIO_POR_ROL } = require('../app');

const destinoSeguro = (s) => (typeof s === 'string' && /^\/(?!\/)[\w\-/?=&%.]*$/.test(s) ? s : null);

function vistaLogin(ctx, { error, email = '', sinVerificar = false } = {}) {
  const siguiente = destinoSeguro(ctx.query.siguiente || ctx.cuerpo.siguiente) || '';
  return ctx.paginaAcceso({
    titulo: 'Iniciar sesión',
    contenido: html`
      <h1>Iniciar sesión</h1>
      <p class="subtitulo texto-suave">Ingresa con tu correo electrónico verificado.</p>
      ${error ? alerta('error', error) : ''}
      ${sinVerificar ? html`<form method="post" action="/registro/reenviar" class="mb"><input type="hidden" name="email" value="${email}"><button class="enlace" type="submit">Reenviar enlace de verificación</button></form>` : ''}
      <form method="post" action="/login" novalidate>
        <input type="hidden" name="siguiente" value="${siguiente}">
        ${campo({ nombre: 'email', etiqueta: 'Correo electrónico', tipo: 'email', valor: email, iconoNombre: 'correo', atributos: 'autocomplete="email" autofocus' })}
        ${campo({ nombre: 'password', etiqueta: 'Contraseña', tipo: 'password', iconoNombre: 'candado', atributos: 'autocomplete="current-password"' })}
        <p class="derecha"><a href="/recuperar">¿Olvidaste tu contraseña?</a></p>
        <button class="boton bloque" type="submit">Iniciar sesión</button>
      </form>
      <p class="pie">¿No tienes cuenta? <a href="/registro${siguiente ? `?siguiente=${encodeURIComponent(siguiente)}` : ''}">Crear cuenta</a></p>`,
  });
}

function vistaRegistro(ctx, { errores = {}, datos = {} } = {}) {
  const rol = datos.rol === 'docente' ? 'docente' : 'estudiante';
  const otra = datos.disciplina === '__otra' || (datos.disciplina && !usuarios.DISCIPLINAS.includes(datos.disciplina));
  const siguiente = destinoSeguro(ctx.query.siguiente || datos.siguiente) || '';
  return ctx.paginaAcceso({
    titulo: 'Crear cuenta',
    contenido: html`
      <h1>Crear cuenta</h1>
      <p class="subtitulo texto-suave">Regístrate libremente como estudiante o docente.</p>
      ${errores.general ? alerta('error', errores.general) : ''}
      <form method="post" action="/registro" enctype="multipart/form-data" novalidate data-registro>
        <input type="hidden" name="siguiente" value="${siguiente}">
        <div class="campo ${errores.rol ? 'error' : ''}">
          <span class="etiqueta">Rol<span class="req">*</span></span>
          <div class="selector-segmentado" role="radiogroup">
            <input type="radio" id="rol_est" name="rol" value="estudiante" ${rol === 'estudiante' ? seguro('checked') : ''}><label for="rol_est">${icono('usuario')} Estudiante</label>
            <input type="radio" id="rol_doc" name="rol" value="docente" ${rol === 'docente' ? seguro('checked') : ''}><label for="rol_doc">${icono('libro')} Docente</label>
          </div>
          ${errores.rol ? html`<span class="mensaje-error">${errores.rol}</span>` : ''}
        </div>
        <div class="dos-columnas">
          ${campo({ nombre: 'nombre', etiqueta: 'Nombre', valor: datos.nombre, requerido: true, error: errores.nombre, atributos: 'autocomplete="given-name" maxlength="80"' })}
          ${campo({ nombre: 'apellidos', etiqueta: 'Apellidos', valor: datos.apellidos, requerido: true, error: errores.apellidos, atributos: 'autocomplete="family-name" maxlength="120"' })}
        </div>
        ${campo({ nombre: 'email', etiqueta: 'Correo electrónico', tipo: 'email', valor: datos.email, requerido: true, error: errores.email, atributos: 'autocomplete="email" maxlength="254"' })}
        <div class="campo ${errores.disciplina ? 'error' : ''}">
          <label for="c_disciplina">Disciplina académica<span class="req" data-req-disciplina ${rol === 'docente' ? seguro('hidden') : ''}>*</span></label>
          <select id="c_disciplina" name="disciplina" data-disciplina>
            <option value="">Selecciona tu disciplina</option>
            ${usuarios.DISCIPLINAS.map((d) => html`<option ${datos.disciplina === d ? seguro('selected') : ''}>${d}</option>`)}
            <option value="__otra" ${otra ? seguro('selected') : ''}>Otra…</option>
          </select>
          <input type="text" name="disciplina_otra" class="entrada ${otra ? '' : 'oculto'}" data-disciplina-otra placeholder="Escribe tu disciplina" maxlength="120" value="${otra ? datos.disciplina_otra || (datos.disciplina !== '__otra' ? datos.disciplina : '') : ''}">
          ${errores.disciplina ? html`<span class="mensaje-error">${errores.disciplina}</span>` : ''}
        </div>
        <div class="dos-columnas">
          ${campo({ nombre: 'telefono', etiqueta: 'Teléfono (opcional)', tipo: 'tel', valor: datos.telefono, error: errores.telefono, atributos: 'placeholder="55 0000 0000" autocomplete="tel" maxlength="15"' })}
          ${campo({ nombre: 'password', etiqueta: 'Contraseña', tipo: 'password', requerido: true, error: errores.password, atributos: 'autocomplete="new-password" minlength="8"' })}
        </div>
        <div class="campo ${errores.foto ? 'error' : ''}">
          <label for="c_foto">Foto de perfil (opcional)</label>
          <input type="file" id="c_foto" name="foto" accept="image/jpeg,image/png,image/webp" class="entrada">
          ${errores.foto ? html`<span class="mensaje-error">${errores.foto}</span>` : html`<span class="ayuda">JPG, PNG o WebP de máximo 5 MB. Si no subes una, usaremos una predeterminada.</span>`}
        </div>
        <p class="ayuda mb">Mínimo 8 caracteres. Te enviaremos un enlace para verificar tu correo.</p>
        <button class="boton bloque" type="submit">Crear cuenta</button>
      </form>
      <p class="pie">¿Ya tienes cuenta? <a href="/login${siguiente ? `?siguiente=${encodeURIComponent(siguiente)}` : ''}">Iniciar sesión</a></p>`,
  });
}

module.exports = (r) => {
  r.get('/', { publica: true }, (ctx) => ctx.redirigir(ctx.usuario ? INICIO_POR_ROL[ctx.usuario.rol] : '/login'));

  r.get('/login', { publica: true }, (ctx) => (ctx.usuario ? ctx.redirigir(INICIO_POR_ROL[ctx.usuario.rol]) : vistaLogin(ctx)));

  r.post('/login', { publica: true, sinCsrf: true }, async (ctx) => {
    const { email, password } = ctx.cuerpo;
    try {
      const u = await usuarios.iniciarSesion(email, password);
      await sesiones.crearSesion(ctx.res, u.id_usuario);
      const destino = destinoSeguro(ctx.cuerpo.siguiente) || INICIO_POR_ROL[u.rol];
      ctx.redirigir(destino);
    } catch (e) {
      if (!(e instanceof ErrorNegocio)) throw e;
      ctx.res.statusCode = 400;
      vistaLogin(ctx, { error: e.message, email: String(email || '').slice(0, 254), sinVerificar: e.campo === 'sin_verificar' });
    }
  });

  r.post('/logout', { sinCuestionario: true }, async (ctx) => {
    await sesiones.cerrarSesion(ctx.cookies, ctx.res);
    ctx.redirigir('/login');
  });

  r.get('/registro', { publica: true }, (ctx) => (ctx.usuario ? ctx.redirigir(INICIO_POR_ROL[ctx.usuario.rol]) : vistaRegistro(ctx)));

  r.post('/registro', { publica: true, sinCsrf: true }, async (ctx) => {
    const datos = ctx.cuerpo;
    const r2 = await usuarios.registrar(datos, ctx.archivos.foto, destinoSeguro(datos.siguiente));
    if (r2.errores) {
      ctx.res.statusCode = 400;
      return vistaRegistro(ctx, { errores: r2.errores, datos: { ...datos, password: '' } });
    }
    ctx.redirigir(`/registro/enviado?email=${encodeURIComponent(r2.usuario.email)}`);
  });

  r.get('/registro/enviado', { publica: true }, (ctx) => ctx.paginaAcceso({
    titulo: 'Verifica tu correo',
    contenido: html`
      <h1>Revisa tu correo</h1>
      <p class="subtitulo texto-suave">Enviamos un enlace de verificación a <strong>${ctx.query.email || 'tu correo'}</strong>. Ábrelo para activar tu cuenta y después inicia sesión.</p>
      ${alerta('info', 'Si no lo encuentras, revisa la carpeta de correo no deseado. El enlace caduca después de un tiempo.')}
      <form method="post" action="/registro/reenviar" class="mb"><input type="hidden" name="email" value="${ctx.query.email || ''}"><button class="boton contorno bloque" type="submit">Reenviar enlace</button></form>
      <a class="boton bloque" href="/login">Ir a iniciar sesión</a>`,
  }));

  r.post('/registro/reenviar', { publica: true, sinCsrf: true }, async (ctx) => {
    await usuarios.reenviarVerificacion(ctx.cuerpo.email);
    ctx.redirigir(`/registro/enviado?email=${encodeURIComponent(String(ctx.cuerpo.email || '').slice(0, 254))}`, 'exito', 'Si la cuenta existe y no está verificada, enviamos un nuevo enlace.');
  });

  // Destino del enlace de verificación (RF-04). Supabase agrega el resultado en el fragmento (#) de la URL.
  r.get('/auth/confirmado', { publica: true }, (ctx) => ctx.paginaAcceso({
    titulo: 'Correo verificado',
    contenido: html`
      <div data-confirmacion>
        <h1 data-titulo>¡Correo verificado!</h1>
        <p class="subtitulo texto-suave" data-texto>Tu cuenta quedó habilitada. Ya puedes iniciar sesión con tu correo y contraseña.</p>
        <a class="boton bloque" href="/login${destinoSeguro(ctx.query.siguiente) ? `?siguiente=${encodeURIComponent(ctx.query.siguiente)}` : ''}">Iniciar sesión</a>
      </div>`,
  }));

  r.get('/recuperar', { publica: true }, (ctx) => ctx.paginaAcceso({
    titulo: 'Recuperar contraseña',
    contenido: html`
      <h1>Recuperar contraseña</h1>
      <p class="subtitulo texto-suave">Escribe el correo de tu cuenta y te enviaremos un enlace para crear una contraseña nueva.</p>
      <form method="post" action="/recuperar" novalidate>
        ${campo({ nombre: 'email', etiqueta: 'Correo electrónico', tipo: 'email', iconoNombre: 'correo', requerido: true, atributos: 'autocomplete="email" autofocus' })}
        <button class="boton bloque" type="submit">Enviar enlace</button>
      </form>
      <p class="pie"><a href="/login">Volver a iniciar sesión</a></p>`,
  }));

  r.post('/recuperar', { publica: true, sinCsrf: true }, async (ctx) => {
    await usuarios.solicitarRecuperacion(ctx.cuerpo.email);
    ctx.redirigir('/login', 'exito', 'Si el correo está registrado, te enviamos un enlace para restablecer tu contraseña.');
  });

  // RF-08: formulario de contraseña nueva (también lo usan las cuentas creadas por el administrador).
  const vistaRestablecer = (ctx, error) => ctx.paginaAcceso({
    titulo: 'Nueva contraseña',
    contenido: html`
      <h1>Nueva contraseña</h1>
      <p class="subtitulo texto-suave">Elige una contraseña de al menos 8 caracteres.</p>
      ${error ? alerta('error', error) : ''}
      <div class="oculto" data-enlace-invalido>${alerta('error', 'El enlace no es válido o ya expiró. Solicita uno nuevo.')}</div>
      <form method="post" action="/restablecer" novalidate data-restablecer>
        <input type="hidden" name="token_acceso" data-token-acceso>
        <input type="hidden" name="token_hash" value="${ctx.query.token_hash || ''}">
        <input type="hidden" name="tipo" value="${ctx.query.tipo || ctx.query.type || ''}" data-tipo>
        ${campo({ nombre: 'password', etiqueta: 'Contraseña nueva', tipo: 'password', iconoNombre: 'candado', requerido: true, atributos: 'autocomplete="new-password" minlength="8"' })}
        ${campo({ nombre: 'confirmacion', etiqueta: 'Confirma la contraseña', tipo: 'password', iconoNombre: 'candado', requerido: true, atributos: 'autocomplete="new-password" minlength="8"' })}
        <button class="boton bloque" type="submit">Guardar contraseña</button>
      </form>
      <p class="pie"><a href="/recuperar">Solicitar otro enlace</a></p>`,
  });

  r.get('/restablecer', { publica: true }, (ctx) => vistaRestablecer(ctx));

  r.post('/restablecer', { publica: true, sinCsrf: true }, async (ctx) => {
    const { token_acceso: tokenAcceso, token_hash: tokenHash, tipo, password, confirmacion } = ctx.cuerpo;
    try {
      await usuarios.restablecerPassword({ tokenAcceso, tokenHash, tipo }, password, confirmacion);
    } catch (e) {
      if (!(e instanceof ErrorNegocio)) throw e;
      ctx.res.statusCode = 400;
      return vistaRestablecer(ctx, e.message);
    }
    ctx.redirigir('/login', 'exito', 'Tu contraseña se actualizó. Inicia sesión con ella.');
  });

  // RF-24: invitación por correo.
  r.get('/invitacion/:token', { publica: true, sinCuestionario: true }, async (ctx) => {
    const inv = await proyectos.buscarInvitacion(ctx.params.token);
    const valida = inv && inv.proyecto && inv.estado === 'enviada';
    const contenido = html`
      <div class="icono-cuadro mb">${icono('correo')}</div>
      <h1>Invitación</h1>
      ${!inv || !inv.proyecto ? alerta('error', 'La invitación no existe.') : html`
        <p class="subtitulo texto-suave">${nombreDocente(inv.docente)} te invitó a <strong>${inv.proyecto.nombre}</strong>.</p>
        ${inv.estado === 'expirada' ? alerta('error', 'La invitación expiró. Pide una nueva a tu docente o usa el código de acceso.') : ''}
        ${inv.estado === 'aceptada' ? alerta('info', 'Esta invitación ya fue usada.') : ''}
        ${valida && inv.proyecto.estado !== 'activo' ? alerta('error', 'La actividad ya no acepta participantes.') : ''}`}
      ${valida && ctx.usuario ? html`
        <form method="post" action="/invitacion/${ctx.params.token}">${csrf(ctx)}<button class="boton bloque" type="submit">Unirme a la actividad</button></form>
        <p class="pie"><a href="/">Ir al inicio</a></p>` : ''}
      ${valida && !ctx.usuario ? html`
        <a class="boton bloque" href="/login?siguiente=${encodeURIComponent(`/invitacion/${ctx.params.token}`)}">Iniciar sesión para aceptar</a>
        <p class="pie">¿No tienes cuenta? <a href="/registro?siguiente=${encodeURIComponent(`/invitacion/${ctx.params.token}`)}">Crear cuenta</a></p>` : ''}`;
    if (ctx.usuario) {
      return ctx.pagina({ titulo: 'Invitación', contenido: html`<section class="tarjeta compacta" style="max-width:720px">${contenido}</section>` });
    }
    ctx.paginaAcceso({ titulo: 'Invitación', contenido });
  });

  r.post('/invitacion/:token', { roles: ['estudiante'] }, async (ctx) => {
    const p = await proyectos.aceptarInvitacion(ctx.usuario, ctx.params.token);
    ctx.redirigir(`/actividades/${p.id_proyecto}`, 'exito', `Te uniste a ${p.nombre}.`);
  });
};
