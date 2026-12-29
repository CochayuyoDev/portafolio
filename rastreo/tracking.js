(function () {
    'use strict';

    var CFG = window.TRACKING;
    var $ = function (id) { return document.getElementById(id); };
    var TEXTOS = {
        client: {
            pasos: ['Asignado', 'En camino', 'Tu turno', 'Entregado'],
            etiquetaEta: 'Llega a las',
            punto: 'Tu dirección',
            no_location: ['Tu envío no tiene ubicación para poder llegar', 'Escríbenos por WhatsApp con el botón de abajo y te ayudamos.', 'map-marker-alt', 'aviso'],
            unassigned: ['Preparando tu pedido', 'Pronto asignaremos un motorizado para ti.', 'hourglass-half', ''],
            waiting_turn: ['Tu pedido va en camino', 'El motorizado está entregando otros pedidos antes que el tuyo. Cuando sea tu turno verás dónde está.', 'motorcycle', ''],
            approaching: ['El motorizado va hacia ti', 'Míralo en el mapa: viene directo a tu dirección.', 'motorcycle', ''],
            completed: ['¡Pedido entregado!', 'Gracias por tu compra.', 'check-circle', 'ok'],
            rescheduled: ['Tu pedido fue reprogramado', 'Te lo llevaremos en la nueva fecha.', 'calendar-alt', ''],
            failed: ['No pudimos entregar tu pedido', 'Comunícate con la tienda para reprogramar.', 'exclamation-triangle', 'aviso']
        },
        provider: {
            pasos: ['Asignado', 'En camino', 'Llegando', 'Recogido'],
            etiquetaEta: 'Pasa a recoger a las',
            punto: 'Punto de recojo',
            no_location: ['Tu pedido no tiene punto de recojo', 'Escríbenos por WhatsApp con el botón de abajo y te ayudamos.', 'map-marker-alt', 'aviso'],
            unassigned: ['Aún sin motorizado', 'Te avisaremos cuando un motorizado vaya a recoger.', 'hourglass-half', ''],
            waiting_turn: ['Un motorizado va a recoger', 'Está atendiendo otras paradas antes de la tuya. Verás dónde está cuando sea tu turno.', 'motorcycle', ''],
            approaching: ['El motorizado viene a recoger', 'Va directo a tu punto de recojo. Ten el pedido listo.', 'motorcycle', ''],
            completed: ['Pedido recogido', 'El motorizado ya se llevó el pedido.', 'check-circle', 'ok'],
            rescheduled: ['El recojo fue reprogramado', 'Pasaremos en la nueva fecha.', 'calendar-alt', ''],
            failed: ['No se pudo recoger', 'Comunícate con el courier para coordinar de nuevo.', 'exclamation-triangle', 'aviso']
        }
    };
    var T = TEXTOS[CFG.audience] || TEXTOS.client;
    var PASO_DE_FASE = { no_location: -1, unassigned: -1, waiting_turn: 1, approaching: 2, completed: 3, rescheduled: -1, failed: -1 };
    var LIMA = L.latLngBounds([-12.55, -77.25], [-11.55, -76.6]);
    var mapa = L.map('mapa', { zoomControl: false, maxBounds: LIMA, maxBoundsViscosity: 1, minZoom: 10 }).setView([-12.0464, -77.0428], 12);
    /* OpenStreetMap exige saber desde qué página se pide el mapa; abierto como archivo local ese dato no existe. */
    if (location.protocol === 'file:') {
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Mapa &copy; Esri y colaboradores' }).addTo(mapa);
    } else {
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; OpenStreetMap' }).addTo(mapa);
    }

    var mkChofer = null, mkPunto = null, mkZona = null, circZona = null, lineaRuta = null, pos = null, zonaPos = null, zonaNombre = '', animId = 0, calKey = '';
    var siguiendo = true, primeraVez = true, ultimaRutaTs = 0, ultimaRutaKey = '';
    var reajustarHoja = function () { };
    mapa.on('dragstart', function () { siguiendo = false; });

    function iconoChofer(tenue) {
        return L.divIcon({
            className: '', iconSize: [52, 52], iconAnchor: [26, 26],
            html: '<div class="mk-chofer' + (tenue ? ' tenue' : '') + '"><div class="halo"></div><div class="cuerpo"><i class="fas fa-motorcycle"></i></div></div>'
        });
    }
    function iconoPunto(txt) {
        var d = document.createElement('div'); d.textContent = txt;
        return L.divIcon({
            className: '', iconSize: [10, 10], iconAnchor: [5, 38],
            html: '<div class="mk-destino casa"><div class="globo"><i class="fas fa-house"></i>' + d.innerHTML + '</div><div class="pico"></div></div>'
        });
    }
    function margenInferior() {
        var h = $('hoja').getBoundingClientRect();
        return window.innerWidth >= 900 ? 40 : Math.min(h.height, window.innerHeight * .6) + 30;
    }
    function centrarVisible(lat, lng, zoom) {
        var z = zoom || mapa.getZoom(), pt = mapa.project(L.latLng(lat, lng), z);
        pt.y += margenInferior() / 2 - 20;
        mapa.setView(mapa.unproject(pt, z), z, { animate: false });
    }
    function encuadrar() {
        if (!mkPunto) return;
        var c = mkPunto.getLatLng(), otro = pos || zonaPos;
        if (!otro) { centrarVisible(c.lat, c.lng, 16); return; }
        var dLat = Math.abs(otro.lat - c.lat) || .002, dLng = Math.abs(otro.lng - c.lng) || .002;
        mapa.fitBounds(L.latLngBounds([c.lat - dLat, c.lng - dLng], [c.lat + dLat, c.lng + dLng]), {
            paddingTopLeft: [window.innerWidth >= 900 ? 460 : 40, 90],
            paddingBottomRight: [40, margenInferior()], maxZoom: 17, animate: false
        });
    }

    function moverChofer(lat, lng, stale) {
        if (!mkChofer) {
            mkChofer = L.marker([lat, lng], { icon: iconoChofer(stale), zIndexOffset: 1000, interactive: false }).addTo(mapa);
            pos = { lat: lat, lng: lng };
            return;
        }
        mkChofer.setIcon(iconoChofer(stale));
        cancelAnimationFrame(animId);
        var d = { lat: pos.lat, lng: pos.lng }, t0 = performance.now(), dur = Math.min(CFG.pollMs, 3500);
        (function paso(t) {
            var k = Math.min(1, (t - t0) / dur);
            k = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            pos = { lat: d.lat + (lat - d.lat) * k, lng: d.lng + (lng - d.lng) * k };
            mkChofer.setLatLng([pos.lat, pos.lng]);
            if (k < 1) animId = requestAnimationFrame(paso);
            else if (siguiendo) encuadrar();
        })(t0);
    }
    function quitarZona() {
        if (mkZona) { mapa.removeLayer(mkZona); mkZona = null; }
        if (circZona) { mapa.removeLayer(circZona); circZona = null; }
        zonaPos = null; zonaNombre = '';
    }
    function ponerZona(z) {
        var cambio = zonaNombre !== z.name;
        zonaPos = { lat: z.lat, lng: z.lng }; zonaNombre = z.name;
        if (!mkZona) {
            mkZona = L.marker([z.lat, z.lng], { icon: iconoChofer(true), zIndexOffset: 900, interactive: false }).addTo(mapa);
            circZona = L.circle([z.lat, z.lng], { radius: 1400, color: '#e60000', weight: 1, opacity: .5, fillOpacity: .08, interactive: false }).addTo(mapa);
        } else {
            mkZona.setLatLng([z.lat, z.lng]); circZona.setLatLng([z.lat, z.lng]);
        }
        if (cambio && siguiendo) encuadrar();
    }
    function quitarChofer() {
        cancelAnimationFrame(animId);
        if (mkChofer) { mapa.removeLayer(mkChofer); mkChofer = null; }
        if (lineaRuta) { mapa.removeLayer(lineaRuta); lineaRuta = null; }
        pos = null;
    }
    function dibujarRuta(desde, hasta) {
        var key = desde.lat.toFixed(3) + ',' + desde.lng.toFixed(3) + '>' + hasta.lat.toFixed(4);
        if (Date.now() - ultimaRutaTs < 15000 && key === ultimaRutaKey) return;
        ultimaRutaTs = Date.now(); ultimaRutaKey = key;
        var recta = [[desde.lat, desde.lng], [hasta.lat, hasta.lng]];
        function poner(pts) {
            if (lineaRuta) mapa.removeLayer(lineaRuta);
            lineaRuta = L.polyline(pts, { color: getComputedStyle(document.documentElement).getPropertyValue('--marca').trim() || '#e60000', weight: 6, opacity: .9, lineCap: 'round' }).addTo(mapa);
        }
        if (!lineaRuta) poner(recta);
        fetch('https://router.project-osrm.org/route/v1/driving/' + desde.lng + ',' + desde.lat + ';' + hasta.lng + ',' + hasta.lat + '?overview=full&geometries=geojson')
            .then(function (r) { return r.json(); })
            .then(function (j) { if (j.routes && j.routes[0]) poner(j.routes[0].geometry.coordinates.map(function (c) { return [c[1], c[0]]; })); })
            .catch(function () { });
    }
    (function hoja() {
        var h = $('hoja'), a = $('agarre'), y0 = null, bajada = false;
        function altoBajada() {
            var ll = $('llegada'), hasta = ll.classList.contains('oculto') ? document.querySelector('.estado-fila') : ll;
            return Math.ceil(hasta.getBoundingClientRect().bottom - h.getBoundingClientRect().top) + 16;
        }
        function poner(b) {
            bajada = b;
            if (b) h.querySelector('.hoja-scroll').scrollTop = 0;
            h.style.transform = b ? 'translateY(' + Math.max(0, h.offsetHeight - altoBajada()) + 'px)' : '';
            setTimeout(function () { mapa.invalidateSize(); }, 380);
        }
        a.addEventListener('click', function () { poner(!bajada); });
        a.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; }, { passive: true });
        a.addEventListener('touchend', function (e) {
            if (y0 === null) return;
            var dy = e.changedTouches[0].clientY - y0; y0 = null;
            if (Math.abs(dy) > 30) poner(dy > 0);
        });
        $('btnCentrar').addEventListener('click', function () { siguiendo = true; poner(false); encuadrar(); });
        reajustarHoja = function () { if (bajada) poner(true); };
    })();
    function enviar(url, datos) {
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(datos) })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); });
    }
    var ubicar = (function () {
        var caja = $('bloqueUbicar'), visible = false, cand = null, mk = null, origen = 'map', marcando = false;
        var modo = null, puedeCambiar = false, confirmando = false;
        var TXT_MAPA = 'Toca el mapa donde está tu puerta. Acerca el mapa para ser más exacto.';
        if (!caja) return { estado: function () { } };

        function error(t) { $('ubError').textContent = t || ''; }
        function sinConfirmar() { confirmando = false; $('ubGuardar').textContent = 'Guardar este punto'; }
        function quitar() {
            if (mk) { mapa.removeLayer(mk); mk = null; }
            cand = null; $('ubGuardar').disabled = true; sinConfirmar();
        }
        function panel(id) {
            ['ubOpciones', 'ubPegar', 'ubPunto'].forEach(function (p) { $(p).classList.toggle('oculto', p !== id); });
            marcando = id === 'ubPunto';
            if (!marcando) quitar();
            error('');
            reajustarHoja();
        }
        function poner(lat, lng, centrar) {
            if (!LIMA.contains([lat, lng])) return false;
            cand = { lat: lat, lng: lng };
            sinConfirmar();
            if (!mk) {
                mk = L.marker([lat, lng], { icon: iconoPunto(modo === 'cambiar' ? 'Punto nuevo' : 'Tu punto'), draggable: true, zIndexOffset: 1200 }).addTo(mapa);
                mk.on('dragend', function () {
                    var p = mk.getLatLng();
                    if (poner(p.lat, p.lng, false)) { origen = 'map'; } else { mk.setLatLng([cand.lat, cand.lng]); error('Ese punto está fuera de la zona de reparto.'); }
                });
            } else {
                mk.setLatLng([lat, lng]);
            }
            $('ubGuardar').disabled = false; error('');
            if (centrar) centrarVisible(lat, lng, 17);
            return true;
        }
        function marcar(texto, src) { origen = src; $('ubTexto').textContent = texto; panel('ubPunto'); }

        mapa.on('click', function (e) {
            if (!visible || !marcando) return;
            if (poner(e.latlng.lat, e.latlng.lng, false)) { origen = 'map'; } else { error('Ese punto está fuera de la zona de reparto.'); }
        });
        $('ubMapa').addEventListener('click', function () { marcar(TXT_MAPA, 'map'); });
        $('ubLink').addEventListener('click', function () { panel('ubPegar'); $('ubUrl').focus(); });
        Array.prototype.forEach.call(caja.querySelectorAll('.ub-volver'), function (b) {
            b.addEventListener('click', function () { panel('ubOpciones'); });
        });
        $('ubGps').addEventListener('click', function () {
            var b = this;
            function sinGps() {
                b.disabled = false;
                marcar(TXT_MAPA, 'map');
                error('No pudimos leer tu ubicación. Márcala en el mapa o pega el link de tu casa.');
            }
            if (!navigator.geolocation) { sinGps(); return; }
            b.disabled = true;
            navigator.geolocation.getCurrentPosition(function (p) {
                b.disabled = false;
                marcar('Según tu celular estás aquí. Si no es exacto, toca el mapa o arrastra el pin.', 'gps');
                if (!poner(p.coords.latitude, p.coords.longitude, true)) {
                    $('ubTexto').textContent = TXT_MAPA;
                    error('Tu ubicación actual está fuera de la zona de reparto. Marca tu punto en el mapa.');
                }
            }, sinGps, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
        });
        $('ubUsarLink').addEventListener('click', function () {
            var b = this, url = $('ubUrl').value.trim();
            if (!url) { error('Pega el link de Google Maps.'); return; }
            b.disabled = true; error('');
            enviar(CFG.resolveLinkUrl, { url: url }).then(function (x) {
                b.disabled = false;
                if (x.status === 200 && x.j.data) {
                    marcar('Este es el punto del link. Si no es exacto, toca el mapa o arrastra el pin.', 'link');
                    if (!poner(x.j.data.lat, x.j.data.lng, true)) error('Ese punto está fuera de la zona de reparto.');
                } else {
                    error((x.j && x.j.message) || 'No pudimos leer ese link. Márcalo en el mapa.');
                }
            }).catch(function () { b.disabled = false; error('Sin conexión. Inténtalo otra vez.'); });
        });
        $('ubGuardar').addEventListener('click', function () {
            if (!cand) return;
            var b = this, cambio = modo === 'cambiar';
            if (cambio && !confirmando) {
                confirmando = true; b.textContent = 'Sí, cambiar mi ubicación';
                error('Tu pedido irá a este punto y ya no al anterior.');
                return;
            }
            b.disabled = true; error('');
            enviar(CFG.locationUrl, { lat: cand.lat, lng: cand.lng, source: origen, mode: cambio ? 'change' : 'register' }).then(function (x) {
                if (x.status === 201 || (x.status === 409 && !cambio)) {
                    panel('ubOpciones');
                    if (cambio) ponerModo(null);
                    consultar();
                    return;
                }
                if (x.status === 409) consultar();
                b.disabled = false;
                error((x.j && x.j.message) || 'No pudimos guardar tu ubicación. Inténtalo otra vez.');
            }).catch(function () { b.disabled = false; error('Sin conexión. Inténtalo otra vez.'); });
        });

        function ponerModo(m) {
            if (m === modo) return;
            modo = m; visible = m !== null;
            caja.classList.toggle('oculto', !visible);
            $('ubSalir').classList.toggle('oculto', m !== 'cambiar');
            $('bloqueCambiar').classList.toggle('oculto', !puedeCambiar || m !== null);
            panel('ubOpciones');
        }
        $('btnCambiar').addEventListener('click', function () { ponerModo('cambiar'); });
        $('ubSalir').addEventListener('click', function () { ponerModo(null); });

        return {
            estado: function (puedeRegistrar, l) {
                puedeCambiar = !!(l && l.can_change);
                $('cambiarTexto').textContent = puedeCambiar && l.change_until ? 'Puedes cambiarla hasta las ' + l.change_until + '.' : '';
                if (puedeRegistrar) { ponerModo('registrar'); } else if (modo === 'registrar' || !puedeCambiar) { ponerModo(null); }
                $('bloqueCambiar').classList.toggle('oculto', !puedeCambiar || modo !== null);
            }
        };
    })();

    function banda(vivo, texto) {
        $('bandaVivo').classList.toggle('sin', !vivo);
        $('bandaTexto').textContent = texto;
    }
    function telefono(t) {
        var d = (t || '').replace(/\D/g, '');
        return d ? (d.length === 9 ? '51' + d : d) : '';
    }
    function pintar(s) {
        var tx = (T[s.phase] || T.unassigned).slice();
        if (s.phase === 'waiting_turn' && s.zone) {
            tx[0] = 'El motorizado está por ' + s.zone.name;
            tx[1] = CFG.audience === 'provider'
                ? 'Está atendiendo otras paradas en la zona y luego irá a tu punto de recojo.'
                : 'Está entregando otros pedidos por la zona y luego irá a tu dirección. Cuando sea tu turno lo verás avanzar hacia ti.';
        }
        if (s.phase === 'unassigned' && s.driver) {
            tx[1] = 'Ya tienes un motorizado asignado. Pronto saldrá a ruta.';
        }
        if (s.phase === 'rescheduled' && s.rescheduled_to) {
            tx[0] += ' para el ' + s.rescheduled_to;
        }
        var sinUbi = s.phase === 'no_location';
        var puedeUbicar = sinUbi && !!(s.location && s.location.can_set);
        if (puedeUbicar) {
            tx[0] = (CFG.brand || 'Tu courier') + ' no tiene tu ubicación';
            tx[1] = 'Regístrala aquí para poder recibir tu pedido.' + (s.location.change_until ? ' Si luego deseas cambiarla, puedes hacerlo hasta las ' + s.location.change_until + '.' : '');
        }
        $('estTitulo').textContent = tx[0];
        $('estDetalle').textContent = tx[1];

        ubicar.estado(puedeUbicar, s.location);

        var cu = s.contact && s.contact.whatsapp_url;
        $('btnContacto').classList.toggle('oculto', !cu || s.phase === 'completed');
        if (cu) {
            $('btnContacto').href = cu;
            $('btnContactoTexto').textContent = 'Escribir ' + (s.contact.to === 'driver' ? 'al motorizado' : 'a ' + (CFG.brand || 'tu courier')) + ' por WhatsApp';
        }

        pintarCalificacion(s);
        $('estIcono').className = 'estado-icono ' + tx[3];
        $('estIcono').innerHTML = '<i class="fas fa-' + tx[2] + '"></i>';
        var idx = PASO_DE_FASE[s.phase], html = '';
        if (idx >= 0) {
            T.pasos.forEach(function (n, i) {
                var c = (i < idx || s.phase === 'completed') ? 'hecho' : (i === idx ? 'actual' : '');
                html += '<div class="paso ' + c + '"><div class="punto">' + (c === 'hecho' ? '<i class="fas fa-check"></i>' : '') + '</div><small>' + n + '</small></div>';
            });
        }
        $('progreso').innerHTML = html;
        if (s.eta && (s.phase === 'waiting_turn' || s.phase === 'approaching')) {
            $('llegadaEtiqueta').textContent = T.etiquetaEta;
            $('llegadaHora').textContent = s.eta.arrives_at_label;
            $('llegadaMin').textContent = 'en ' + duracion(s.eta.minutes);
            $('llegadaPara').textContent = CFG.audience === 'provider' ? antesDeTi(s.stops_before || 0) : '';
            $('llegada').classList.remove('oculto');
        } else {
            $('llegada').classList.add('oculto');
        }
        var nombre = s.driver && s.driver.name;
        $('tarjetaChofer').classList.toggle('oculto', !nombre);
        if (nombre) {
            $('chNombre').textContent = nombre;
            $('chAvatar').textContent = nombre.charAt(0).toUpperCase();
            $('chAcciones').innerHTML = '';
        }
        $('btnCentrar').classList.toggle('oculto', !s.stop);
        if (s.stop) {
            $('puntoEtiqueta').textContent = T.punto;
            $('puntoTexto').textContent = s.stop.address || s.stop.label || '';
            $('puntoPropio').classList.remove('oculto');
            if (!mkPunto) {
                mkPunto = L.marker([s.stop.lat, s.stop.lng], { icon: iconoPunto(CFG.audience === 'provider' ? 'Recojo' : 'Tu entrega'), interactive: false }).addTo(mapa);
            } else {
                mkPunto.setLatLng([s.stop.lat, s.stop.lng]);
            }
        }
        if (s.phase === 'approaching' && s.position) {
            quitarZona();
            var primera = !mkChofer;
            moverChofer(s.position.lat, s.position.lng, s.position.stale);
            if (s.stop) dibujarRuta(s.position, s.stop);
            banda(!s.position.stale, s.position.stale ? 'Buscando señal del motorizado…' : 'En vivo');
            if (primera || primeraVez) { siguiendo = true; encuadrar(); }
        } else {
            quitarChofer();
            if (s.phase === 'waiting_turn' && s.zone) { ponerZona(s.zone); } else { quitarZona(); }
            var msg = {
                no_location: 'Falta la ubicación de este pedido',
                unassigned: s.driver ? 'El motorizado todavía no sale a ruta' : 'Esperando que se asigne un motorizado',
                waiting_turn: s.zone ? 'Motorizado por la zona de ' + s.zone.name : 'Verás al motorizado cuando sea tu turno',
                approaching: 'Esperando la señal del motorizado…',
                completed: 'Todo listo',
                rescheduled: 'Entrega reprogramada',
                failed: 'Entrega no completada'
            }[s.phase];
            banda(false, msg);
            if (s.stop && primeraVez) { centrarVisible(s.stop.lat, s.stop.lng, 15); }
        }
        primeraVez = false;
        reajustarHoja();
    }
    function duracion(min) {
        if (min < 60) return min + ' min';
        var h = Math.floor(min / 60), r = min % 60;
        return h + ' h' + (r ? ' ' + r + ' min' : '');
    }
    function antesDeTi(n) {
        var cosa = CFG.audience === 'provider' ? ['parada', 'paradas'] : ['entrega', 'entregas'];
        if (n <= 0) return 'Eres la siguiente ' + cosa[0];
        return 'Hay ' + n + ' ' + (n === 1 ? cosa[0] : cosa[1]) + ' antes de la tuya';
    }
    function pintarCalificacion(s) {
        var box = $('bloqueCalif'), r = s.rating;
        if (!r || s.phase === 'no_location') { box.classList.add('oculto'); calKey = ''; return; }
        var key = s.phase + '|' + (r.can_rate ? 'f' : (r.stars || 0));
        if (key === calKey) return;
        calKey = key;
        box.classList.remove('oculto');

        if (r.stars) {
            box.innerHTML = '<b>Tu calificación</b><div class="estrellas fija">' + estrellas(r.stars) + '</div>' + (r.comment ? '<p></p>' : '');
            if (r.comment) box.querySelector('p').textContent = r.comment;
        } else if (r.can_rate) {
            box.innerHTML = '<b>¿Cómo fue tu entrega?</b><div class="estrellas" id="estrellas">' +
                [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" data-n="' + n + '" aria-label="' + n + ' estrellas"><i class="fas fa-star"></i></button>'; }).join('') +
                '</div><textarea id="calComentario" maxlength="500" placeholder="Cuéntanos tu experiencia (opcional)"></textarea>' +
                '<button type="button" id="calEnviar" class="btn-enviar" disabled>Enviar calificación</button><div id="calError" class="cal-error"></div>';
            var nota = 0, bs = box.querySelectorAll('#estrellas button');
            bs.forEach(function (b) {
                b.addEventListener('click', function () {
                    nota = +b.getAttribute('data-n');
                    bs.forEach(function (x) { x.classList.toggle('on', +x.getAttribute('data-n') <= nota); });
                    $('calEnviar').disabled = false;
                });
            });
            $('calEnviar').addEventListener('click', function () {
                var btn = this; btn.disabled = true;
                fetch(CFG.ratingUrl, {
                    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({ stars: nota, comment: $('calComentario').value })
                }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
                    .then(function (x) {
                        if (x.ok || (x.j && /ya fue calificado/.test(x.j.message || ''))) { calKey = ''; consultar(); }
                        else { $('calError').textContent = (x.j && x.j.message) || 'No se pudo enviar. Inténtalo otra vez.'; btn.disabled = false; }
                    }).catch(function () { $('calError').textContent = 'Sin conexión. Inténtalo otra vez.'; btn.disabled = false; });
            });
        } else {
            box.innerHTML = '<p class="cal-nota"><i class="fas fa-star"></i> Cuando tu pedido sea entregado podrás calificar la entrega del 1 al 5 y dejar un comentario.</p>';
        }
    }
    function estrellas(n) {
        var h = ''; for (var i = 1; i <= 5; i++) h += '<i class="fas fa-star' + (i <= n ? ' on' : '') + '"></i>'; return h;
    }
    var fallos = 0, fase = null, temporizador = null;
    function siguiente() {
        clearTimeout(temporizador);
        if (fase === 'completed' || document.hidden) return;
        temporizador = setTimeout(consultar, fase === 'failed' ? 60000 : CFG.pollMs);
    }
    function consultar() {
        clearTimeout(temporizador);
        fetch(CFG.stateUrl, { headers: { Accept: 'application/json' } })
            .then(function (r) {
                if (r.status === 410 || r.status === 404) { location.reload(); throw new Error('fin'); }
                if (!r.ok) throw new Error('http');
                return r.json();
            })
            .then(function (j) { fallos = 0; fase = j.data.phase; pintar(j.data); siguiente(); })
            .catch(function (e) {
                if (e.message === 'fin') return;
                fallos++;
                if (fallos >= 2) banda(false, 'Reconectando…');
                siguiente();
            });
    }
    (function () {
        var b = $('btnActualizar');
        if (!b) return;
        b.addEventListener('click', function () {
            if (b.disabled) return;
            b.disabled = true; b.classList.add('girando');
            consultar();
            setTimeout(function () { b.disabled = false; b.classList.remove('girando'); }, 2500);
        });
    })();
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) { clearTimeout(temporizador); return; }
        if (fase !== 'completed') consultar();
    });
    consultar();
})();
