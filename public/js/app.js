// GoodCrew · mejoras progresivas en el navegador (todo funciona también sin JavaScript).
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var csrf = function () { var m = $('meta[name="csrf"]'); return m ? m.content : ''; };

  // Menú lateral en pantallas pequeñas
  $$('[data-menu]').forEach(function (b) {
    b.addEventListener('click', function () { document.body.classList.toggle('menu-abierto'); });
  });
  document.addEventListener('click', function (e) {
    if (document.body.classList.contains('menu-abierto') && !e.target.closest('.barra') && !e.target.closest('[data-menu]')) {
      document.body.classList.remove('menu-abierto');
    }
  });

  // Mostrar u ocultar contraseña
  $$('[data-ver-clave]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = b.parentNode.querySelector('input');
      i.type = i.type === 'password' ? 'text' : 'password';
      b.setAttribute('aria-label', i.type === 'password' ? 'Mostrar contraseña' : 'Ocultar contraseña');
    });
  });

  // Modales
  $$('[data-abrir]').forEach(function (b) {
    b.addEventListener('click', function () {
      var d = document.getElementById(b.getAttribute('data-abrir'));
      if (!d) return;
      var marcar = b.getAttribute('data-marcar');
      if (marcar) $$('[data-asignable]', d).forEach(function (c) { c.checked = c.getAttribute('data-asignable') === marcar; });
      d.showModal();
      var primero = d.querySelector('input:not([type=hidden]), textarea, select');
      if (primero) primero.focus();
    });
  });
  $$('dialog [data-cerrar]').forEach(function (b) {
    b.addEventListener('click', function () { b.closest('dialog').close(); });
  });
  $$('dialog[data-abrir-al-cargar]').forEach(function (d) { d.showModal(); });

  // Confirmaciones con diálogo propio
  var dialogo = document.getElementById('dialogo-confirmar');
  $$('form[data-confirmar]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if (f.dataset.confirmado === '1' || !dialogo) return;
      e.preventDefault();
      $('[data-confirmar-texto]', dialogo).textContent = f.getAttribute('data-confirmar');
      dialogo.returnValue = '';
      dialogo.showModal();
      dialogo.addEventListener('close', function alCerrar() {
        dialogo.removeEventListener('close', alCerrar);
        if (dialogo.returnValue === 'si') { f.dataset.confirmado = '1'; f.requestSubmit ? f.requestSubmit() : f.submit(); }
      });
    });
  });

  // Mensajes flotantes
  var flash = $('[data-flash]');
  if (flash) setTimeout(function () { flash.style.transition = 'opacity .4s'; flash.style.opacity = '0'; setTimeout(function () { flash.remove(); }, 450); }, 6000);

  // Formularios que se envían al cambiar un filtro
  $$('form[data-autoenvio] select').forEach(function (s) {
    s.addEventListener('change', function () { s.form.submit(); });
  });

  // Disciplina "Otra…"
  $$('[data-disciplina]').forEach(function (s) {
    var otra = s.parentNode.querySelector('[data-disciplina-otra]');
    var act = function () { if (otra) { otra.classList.toggle('oculto', s.value !== '__otra'); if (s.value === '__otra') otra.focus(); } };
    s.addEventListener('change', act);
  });

  // Registro: la disciplina es obligatoria solo para estudiantes
  var reg = $('form[data-registro]');
  if (reg) {
    $$('input[name=rol]', reg).forEach(function (r) {
      r.addEventListener('change', function () {
        var est = $('input[name=rol]:checked', reg).value === 'estudiante';
        var m = $('[data-req-disciplina]', reg);
        if (m) m.hidden = !est;
      });
    });
  }

  // Contador de caracteres de la frase
  $$('[data-contador]').forEach(function (t) {
    var salida = $('[data-contador-de="' + t.id + '"]');
    var act = function () { if (salida) salida.textContent = Array.from(t.value).length; };
    t.addEventListener('input', act);
  });

  // Subir foto al elegirla
  $$('[data-subir-foto]').forEach(function (i) {
    i.addEventListener('change', function () {
      if (!i.files.length) return;
      var f = i.files[0];
      if (['image/jpeg', 'image/png', 'image/webp'].indexOf(f.type) < 0) { alertaLocal('Formato no permitido: la foto debe ser JPG, PNG o WebP.'); i.value = ''; return; }
      if (f.size > 5 * 1024 * 1024) { alertaLocal('La foto supera 5 MB. Elige una imagen más ligera.'); i.value = ''; return; }
      i.form.submit();
    });
  });
  function alertaLocal(texto) {
    var cont = $('.lista-flash') || document.body.appendChild(Object.assign(document.createElement('div'), { className: 'lista-flash' }));
    var a = document.createElement('div');
    a.className = 'alerta error';
    a.setAttribute('role', 'alert');
    a.textContent = texto;
    cont.appendChild(a);
    setTimeout(function () { a.remove(); }, 6000);
  }

  // RF-91: modo claro u oscuro inmediato y guardado en el perfil
  function guardarTema(tema) {
    document.documentElement.classList.toggle('oscuro', tema === 'oscuro');
    var datos = new URLSearchParams({ tema: tema, _csrf: csrf() });
    return fetch('/perfil/tema', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: datos.toString(), credentials: 'same-origin' });
  }
  $$('input[data-tema]').forEach(function (r) {
    r.addEventListener('change', function () { if (r.checked) guardarTema(r.value); });
  });
  $$('[data-tema-rapido]').forEach(function (b) {
    b.addEventListener('click', function () {
      var nuevo = document.documentElement.classList.contains('oscuro') ? 'claro' : 'oscuro';
      guardarTema(nuevo).then(function () { location.reload(); });
    });
  });

  // RF-92: colores con vista previa y texto legible
  function legible(hex) {
    var canal = function (i) { var c = parseInt(hex.substr(i, 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    var L = 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5);
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? '#FFFFFF' : '#111827';
  }
  var valido = function (v) { return /^#[0-9A-Fa-f]{6}$/.test(v); };
  function aplicarColores() {
    var p = $('[data-color-texto="principal"]');
    var s = $('[data-color-texto="secundario"]');
    if (!p || !s) return;
    if (valido(p.value)) {
      $$('[data-prev-banner]').forEach(function (e) { e.style.background = p.value; });
      $$('[data-prev-boton]').forEach(function (e) { e.style.background = p.value; e.style.color = legible(p.value); });
    }
    if (valido(s.value)) {
      $$('[data-prev-etiqueta], [data-prev-menu]').forEach(function (e) { e.style.background = s.value; e.style.color = legible(s.value); });
    }
    p.setCustomValidity(valido(p.value) ? '' : 'Usa el formato #RRGGBB');
    s.setCustomValidity(valido(s.value) ? '' : 'Usa el formato #RRGGBB');
  }
  $$('[data-color-texto]').forEach(function (t) {
    var sel = $('[data-color-selector="' + t.getAttribute('data-color-texto') + '"]');
    t.addEventListener('input', function () { if (valido(t.value) && sel) sel.value = t.value; var r = $('[data-restablecer-valor]'); if (r) r.value = '0'; aplicarColores(); });
    if (sel) sel.addEventListener('input', function () { t.value = sel.value.toUpperCase(); var r = $('[data-restablecer-valor]'); if (r) r.value = '0'; aplicarColores(); });
  });
  var rest = $('[data-restablecer-colores]');
  if (rest) {
    rest.addEventListener('click', function () {
      var p = $('[data-color-texto="principal"]'); var s = $('[data-color-texto="secundario"]');
      p.value = rest.getAttribute('data-principal'); s.value = rest.getAttribute('data-secundario');
      $('[data-color-selector="principal"]').value = p.value; $('[data-color-selector="secundario"]').value = s.value;
      var r = $('[data-restablecer-valor]'); if (r) r.value = '1';
      aplicarColores();
    });
  }

  // Unirse con código: vista previa de la actividad
  var codigo = $('[data-codigo]');
  if (codigo) {
    var salida = $('[data-vista-codigo]');
    var t;
    codigo.addEventListener('input', function () {
      codigo.value = codigo.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      clearTimeout(t);
      salida.innerHTML = '';
      if (codigo.value.length !== 8) return;
      t = setTimeout(function () {
        fetch('/actividades/codigo?c=' + encodeURIComponent(codigo.value), { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            var a = document.createElement('div');
            if (d.error) { a.className = 'alerta error'; a.textContent = d.error; }
            else if (!d.activo) { a.className = 'alerta error'; a.textContent = d.nombre + ' · ' + d.docente + ' · ' + d.estado + ': ya no acepta participantes.'; }
            else { a.className = 'alerta exito'; a.textContent = '✓ ' + d.nombre + ' · ' + d.docente + ' · ' + d.estado; }
            salida.innerHTML = ''; salida.appendChild(a);
          }).catch(function () {});
      }, 250);
    });
  }

  // Cuestionario: aviso si falta algún reactivo en la página
  var cuest = $('form[data-cuestionario]');
  if (cuest) {
    cuest.addEventListener('submit', function (e) {
      var grupos = {};
      $$('input[type=radio]', cuest).forEach(function (r) { grupos[r.name] = grupos[r.name] || r.checked; });
      var faltan = Object.keys(grupos).filter(function (k) { return !grupos[k]; });
      if (faltan.length) {
        e.preventDefault();
        $('[data-faltan]', cuest).classList.remove('oculto');
        var primero = cuest.querySelector('input[name="' + faltan[0] + '"]');
        if (primero) primero.closest('fieldset').scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }

  // Copiar al portapapeles
  $$('[data-copiar]').forEach(function (b) {
    b.style.cursor = 'pointer';
    b.addEventListener('click', function () {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(b.getAttribute('data-copiar')).then(function () {
        var previo = b.getAttribute('title');
        b.setAttribute('title', 'Copiado');
        b.classList.add('copiado');
        setTimeout(function () { b.classList.remove('copiado'); if (previo) b.setAttribute('title', previo); }, 1500);
      });
    });
  });

  // Enlaces de Supabase: el resultado llega en el fragmento (#) de la URL
  var frag = new URLSearchParams(location.hash.slice(1));
  var conf = $('[data-confirmacion]');
  if (conf && frag.get('error')) {
    $('[data-titulo]', conf).textContent = 'El enlace no es válido';
    $('[data-texto]', conf).textContent = 'El enlace de verificación expiró o ya se usó. Inicia sesión para solicitar uno nuevo.';
  }
  var restab = $('form[data-restablecer]');
  if (restab) {
    if (frag.get('access_token')) $('[data-token-acceso]', restab).value = frag.get('access_token');
    if (frag.get('type')) $('[data-tipo]', restab).value = frag.get('type');
    if (frag.get('error') || (!frag.get('access_token') && !restab.querySelector('[name=token_hash]').value)) {
      $('[data-enlace-invalido]').classList.remove('oculto');
    }
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }
})();
