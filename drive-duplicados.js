'use strict';
// Selección local de archivos con igual nombre. Nunca renombra ni manda archivos a la papelera.
const SelectorArchivosDrive = (() => {
    const clave = (nombre) => 'driveArchivoElegido:' + nombre;
    const etiqueta = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
    const datosValidos = x => x !== null && typeof x === 'object' && !Array.isArray(x);
    const cantidades = x => datosValidos(x) && Object.values(x).some(n => typeof n === 'number' && Number.isFinite(n) && n > 0);
    const pedidoObrador = x => datosValidos(x) && Object.values(x).some(cantidades);
    const tiempo = f => Date.parse(f.modifiedTime);
    const base = 'https://www.googleapis.com/drive/v3/files';
    const fecha = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
    const elem = (tag, clase, texto) => {
        const n = document.createElement(tag);
        if (clase) n.className = clase;
        if (texto) n.textContent = texto;
        return n;
    };
    function contarObrador(semanas) {
        if (!datosValidos(semanas)) return null;
        let dias = 0, pedidos = 0;
        for (const semana of Object.values(semanas)) {
            if (!datosValidos(semana) || !datosValidos(semana.dias)) return null;
            for (const dia of Object.values(semana.dias)) {
                if (!datosValidos(dia) || !Object.values(dia).every(datosValidos)) return null;
                if (!pedidoObrador(dia)) continue;
                dias++;
                pedidos += Object.values(dia).filter(cantidades).length;
            }
        }
        return { dias, pedidos };
    }
    function contarPrecios(x) {
        if (!datosValidos(x)) return null;
        return Object.values(x).filter(p => typeof p === 'number' && Number.isFinite(p) && p >= 0).length;
    }
    function contarCuentas(copia) {
        if (!datosValidos(copia) || !datosValidos(copia.days)) return null;
        let pedidos = 0;
        for (const dia of Object.values(copia.days)) {
            if (!datosValidos(dia) || !Object.values(dia).every(datosValidos)) return null;
            for (const p of Object.values(dia)) {
                if (cantidades(p)) pedidos++;
            }
        }
        const precios = contarPrecios(copia.prices);
        return precios === null ? null : { pedidos, precios };
    }
    function contarCopiaObrador(copia) {
        const cuentas = copia && contarObrador(copia.semanas);
        const precios = copia && contarPrecios(copia.precios);
        return !cuentas || precios == null ? null : { pedidos: cuentas.pedidos, precios };
    }
    async function listar(token, nombre, pedir = fetch) {
        const archivos = new Map(), paginas = new Set();
        let pageToken;
        do {
            const query = new URLSearchParams({
                q: `name = '${nombre.replace(/['\\]/g, '\\$&')}' and trashed = false`,
                fields: 'files(id,name,modifiedTime,webViewLink),nextPageToken,incompleteSearch', pageSize: '100'
            });
            if (pageToken) query.set('pageToken', pageToken);
            const r = await pedir(`${base}?${query}`, {headers: { Authorization: `Bearer ${token}` }});
            if (!r.ok) throw { codigo: 'BUSQUEDA_FALLIDA', status: r.status };
            const datos = await r.json();
            if (!Array.isArray(datos.files) || datos.incompleteSearch || datos.files.some(f => !f || typeof f.id !== 'string' || !f.id)) {
                throw { codigo: 'BUSQUEDA_FALLIDA', mensaje: 'Drive devolvió una lista incompleta. No se ha creado otra copia.' };
            }
            datos.files.forEach(f => archivos.set(f.id, f));
            pageToken = datos.nextPageToken;
            if (pageToken && paginas.has(pageToken)) throw { codigo: 'BUSQUEDA_FALLIDA', mensaje: 'No se ha podido comprobar la lista completa.' };
            if (pageToken) paginas.add(pageToken);
        } while (pageToken);
        return [...archivos.values()];
    }
    function vistaSegura(enlace) {
        if (!enlace) return null;
        try {
            const u = new URL(enlace);
            return ['https://drive.google.com', 'https://docs.google.com'].includes(u.origin) && !u.username && !u.password ? u.href : null;
        } catch { return null; }
    }
    function titulo(tipo, n) {
        if (n === 2) return 'Hay dos archivos con el mismo nombre';
        if (n > 2) return 'Hay varios archivos con el mismo nombre';
        return 'No se encuentra el archivo elegido';
    }
    function mostrar(nombre, tipo, archivos) {
        const metricas = tipo === 'Excel de pedidos' ? ['dias', 'pedidos'] : ['pedidos', 'precios'];
        const completa = f => f.datos && metricas.every(k => Number.isInteger(f.datos[k]));
        const recomendada = archivos.length > 1 && archivos.every(completa) && archivos.find(f =>
            archivos.every(o => f === o || (metricas.every(k => f.datos[k] >= o.datos[k]) && metricas.some(k => f.datos[k] > o.datos[k]))));
        const fechas = archivos.map(tiempo).filter(Number.isFinite);
        const antigua = Math.min(...fechas), nueva = Math.max(...fechas);
        const panel = elem('dialog', 'selector-drive');
        const h = elem('h2', null, titulo(tipo, archivos.length));
        h.id = 'selector-drive-titulo'; h.tabIndex = -1; h.autofocus = true;
        panel.setAttribute('aria-labelledby', h.id);
        panel.append(h);
        const desc = elem('p', 'selector-drive-desc', `${tipo}: `);
        desc.append(elem('strong', null, nombre), document.createTextNode('.'), elem('br'), document.createTextNode('Elige cuál quieres usar en este móvil.'));
        panel.append(desc);
        return new Promise(resolve => {
            let elegido = null;
            for (const f of archivos) {
                const tarjeta = elem('article', 'selector-drive-card');
                const t = tiempo(f);
                let edad = '';
                if (antigua < nueva && t === nueva) edad = 'Más reciente';
                else if (antigua < nueva && t === antigua) edad = 'Más antiguo';
                if (edad) tarjeta.append(elem('span', 'selector-drive-edad', edad));
                let resumen = 'No se pudo contar';
                if (completa(f)) {
                    const d = f.datos;
                    resumen = tipo === 'Excel de pedidos'
                        ? `${etiqueta(d.dias, 'día con pedidos', 'días con pedidos')} · ${etiqueta(d.pedidos, 'pedido', 'pedidos')}`
                        : `${etiqueta(d.pedidos, 'pedido', 'pedidos')} · ${etiqueta(d.precios, 'precio', 'precios')}`;
                }
                tarjeta.append(elem('p', 'selector-drive-conteo', resumen));
                tarjeta.append(elem('p', 'selector-drive-fecha', Number.isFinite(t) ? 'Modificado: ' + fecha.format(t) : 'Fecha de modificación no disponible'));
                if (f === recomendada) tarjeta.append(elem('p','selector-drive-recomendado','Recomendado: es el que más datos tiene'));
                const botones = elem('div', 'selector-drive-botones');
                const link = vistaSegura(f.webViewLink);
                if (link) {
                    const ver = elem('a', 'selector-drive-ver', 'Ver archivo');
                    ver.href = link; ver.target = '_blank'; ver.rel = 'noopener noreferrer';
                    botones.append(ver);
                } else {
                    botones.append(elem('span', 'selector-drive-no-ver', 'Vista no disponible'));
                }
                const usar = elem('button', 'selector-drive-usar', 'Usar este archivo');
                usar.type = 'button'; usar.onclick = () => { elegido = f; panel.close(); };
                botones.append(usar);
                tarjeta.append(botones); panel.append(tarjeta);
            }
            const no = elem('button', 'selector-drive-no', 'Ahora no');
            no.type = 'button'; no.onclick = () => panel.close();
            panel.append(no, elem('p', 'selector-drive-pie', 'No se borra ningún archivo. Si no eliges ahora, estos archivos no se modifican.'));
            panel.addEventListener('close', () => { panel.remove(); resolve(elegido); }, { once: true });
            document.body.append(panel);
            panel.showModal(); h.focus();
        });
    }
    const consultas = new Map();
    async function elegir(nombre, tipo, archivos, contar) {
        let memoria;
        try { memoria = JSON.parse(localStorage.getItem(clave(nombre)) || 'null'); } catch { memoria = null; }
        const ids = archivos.map(f => f.id);
        const elegido = memoria && archivos.find(f => f.id === memoria.id);
        const conocidos = memoria && Array.isArray(memoria.vistos) ? memoria.vistos : [];
        const sinCambios = elegido && ids.every(id => conocidos.includes(id));
        if (sinCambios) return elegido;
        if (!archivos.length) {
            if (memoria && memoria.id) throw { codigo:'ARCHIVO_ELEGIDO_NO_DISPONIBLE' };
            return null;
        }
        if (archivos.length === 1 && (!memoria || elegido)) return archivos[0];
        const firma = JSON.stringify([nombre, [...ids].sort()]);
        if (!consultas.has(firma)) {
            const p = (async () => {
                const opciones = [];
                // Cargar de dos en dos: los Excel pueden ser grandes.
                for (let i = 0; i < archivos.length; i += 2) {
                    opciones.push(...await Promise.all(archivos.slice(i, i+2).map(async f => {
                        let datos = null;
                        try { datos = await contar(f); } catch { /* revisión no disponible */ }
                        return { ...f, datos };
                    })));
                }
                opciones.sort((a,b) => (Number.isFinite(tiempo(b)) ? tiempo(b) : -Infinity) - (Number.isFinite(tiempo(a)) ? tiempo(a) : -Infinity));
                return mostrar(nombre, tipo, opciones);
            })();
            consultas.set(firma, p);
        }
        let archivo;
        try { archivo = await consultas.get(firma); } finally { consultas.delete(firma); }
        if (!archivo) throw { codigo:'DUPLICADOS_SIN_ELEGIR' };
        return { ...archivo, recordar() {
            try { localStorage.setItem(clave(nombre), JSON.stringify({ id: archivo.id, vistos: ids })); } catch { /* puede elegir otra vez */ }
        }};
    }
    return { listar, elegir, contarObrador, contarCopiaObrador, contarCuentas };
})();
