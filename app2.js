
/* ============================================================================
   ULTIMATE AUTO SERVICE — app2.js
   Módulo independiente:
   1. Diagnóstico / Inspección con piezas externas + subida de PDF/Foto + Crédito
   2. Conversión directa de orden de diagnóstico a Factura normal (cliente limpio)
   3. Contabilidad mensual del taller (Fijos, Variables, Activos, Créditos proveedores)
   4. Historial privado del taller (solo dueño)
   5. Sincronización de calendario con Supabase (calendario_eventos)
   6. Guardado de email en tabla clientes
   ============================================================================ */

(function () {
    'use strict';

    const STORAGE_BUCKET = 'comprobantes-piezas';
    const TABLES = {
        clientes: 'clientes',
        calendario: 'calendario_eventos',
        ordenes: 'ordenes_diagnostico_piezas',
        comprobantes: 'comprobantes_piezas',
        cuentas: 'contabilidad_cuentas',
        movimientos: 'contabilidad_movimientos',
        abonos: 'facturas_abonos'
    };

    function db() {
        if (window.supabaseClient) return window.supabaseClient;
        if (
            typeof window.supabase !== 'undefined' &&
            typeof window.supabase.createClient === 'function' &&
            window.SUPABASE_URL &&
            window.SUPABASE_ANON_KEY
        ) {
            window.supabaseClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
            return window.supabaseClient;
        }
        return null;
    }

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function money(n) {
        const val = Number(n) || 0;
        return val.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    }

    function getCurrentMonthKey() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    function getTodayDate() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function showApp2Screen(screenId) {
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        const el = document.getElementById(screenId);
        if (el) el.classList.add('active');
    }

    function getClientsSafe() {
        try {
            if (typeof window.loadClients === 'function') return window.loadClients();
        } catch (e) {}
        try {
            const raw = localStorage.getItem('ultimateAutoHauzClientsCache');
            return raw ? JSON.parse(raw) : [];
        } catch (e) {
            return [];
        }
    }

    /* ------------------------------------------------------------------------
       1. INYECCIÓN DE BOTONES EN EL MENÚ PRINCIPAL Y PANTALLAS EN EL DOM
       ------------------------------------------------------------------------ */
    function ensureMenuButtonsAndScreens() {
        const menuGrid = document.querySelector('#main-menu .menu-grid');
        if (menuGrid && !document.getElementById('btn-app2-piezas')) {
            const btnPiezas = document.createElement('button');
            btnPiezas.type = 'button';
            btnPiezas.id = 'btn-app2-piezas';
            btnPiezas.className = 'menu-button';
            btnPiezas.style.backgroundColor = '#0f766e';
            btnPiezas.innerHTML = '🛠️ Diagnóstico & Piezas (PDF)';
            btnPiezas.onclick = () => window.openApp2PiezasScreen();
            menuGrid.appendChild(btnPiezas);

            const btnConta = document.createElement('button');
            btnConta.type = 'button';
            btnConta.id = 'btn-app2-contabilidad';
            btnConta.className = 'menu-button';
            btnConta.style.backgroundColor = '#1d4ed8';
            btnConta.innerHTML = '📊 Contabilidad & Créditos';
            btnConta.onclick = () => window.openApp2ContabilidadScreen();
            menuGrid.appendChild(btnConta);

            const btnHist = document.createElement('button');
            btnHist.type = 'button';
            btnHist.id = 'btn-app2-historial';
            btnHist.className = 'menu-button';
            btnHist.style.backgroundColor = '#334155';
            btnHist.innerHTML = '🔐 Historial Interno Taller';
            btnHist.onclick = () => window.openApp2HistorialScreen();
            menuGrid.appendChild(btnHist);
        }

        const appContainer = document.getElementById('app-container');
        if (!appContainer) return;

        // Pantalla: Diagnóstico y Piezas Externas
        if (!document.getElementById('app2-piezas-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-piezas-screen';
            sec.className = 'screen';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="showScreen('main-menu')">← Back to Menu</button>
                <h2 style="margin-bottom:10px;">🛠️ Diagnóstico y Piezas Externas (PDF / Escaneo)</h2>
                <p style="font-size:12px; color:#94a3b8; margin-bottom:14px;">
                    Registra el diagnóstico cuando hay que pedir piezas afuera (AutoZone, etc.). La orden queda <strong>pendiente</strong> hasta subir el comprobante/PDF. Luego puedes convertirla a una <strong>factura limpia para el cliente</strong> sin mostrar costos internos.
                </p>

                <div class="note-form-box" style="margin-bottom:16px;">
                    <h3 style="margin-bottom:10px; font-size:14px; color:#38bdf8;">+ Nueva orden de diagnóstico</h3>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:8px; margin-bottom:8px;">
                        <select id="a2-orden-cliente" class="cal-input"></select>
                        <input type="text" id="a2-orden-placa" class="cal-input" placeholder="Placa (ej. XYZ123)">
                        <input type="text" id="a2-orden-vin" class="cal-input" placeholder="VIN (opcional)">
                        <input type="text" id="a2-orden-vehiculo" class="cal-input" placeholder="Vehículo (ej. 2012 Camry)">
                        <input type="number" id="a2-orden-mano-obra" class="cal-input" step="0.01" placeholder="Mano de obra estimada ($)">
                    </div>
                    <textarea id="a2-orden-notas" rows="2" class="cal-input" style="width:100%; margin-bottom:8px;" placeholder="Diagnóstico y qué piezas se deben pedir..."></textarea>
                    <button type="button" onclick="window.app2CrearOrdenDiagnostico()" style="background:#059669; color:#fff; border:none; padding:9px 16px; border-radius:6px; font-weight:bold;">
                        💾 Guardar Diagnóstico Pendiente
                    </button>
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
                    <h3 style="font-size:14px; color:#e0f2fe;">Órdenes registradas</h3>
                    <select id="a2-filtro-estado" class="cal-input" onchange="window.app2CargarOrdenes()">
                        <option value="todas">Todas</option>
                        <option value="diagnostico">Diagnóstico</option>
                        <option value="esperando_pieza">Esperando pieza</option>
                        <option value="listo_para_facturar">Listo para facturar</option>
                        <option value="convertida">Convertidas a factura</option>
                    </select>
                </div>

                <div id="a2-ordenes-list"></div>
            `;
            appContainer.appendChild(sec);
        }

        // Pantalla: Contabilidad Mensual y Créditos de Proveedores
        if (!document.getElementById('app2-contabilidad-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-contabilidad-screen';
            sec.className = 'screen';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="showScreen('main-menu')">← Back to Menu</button>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
                    <h2 style="margin:0;">📊 Contabilidad Mensual y Créditos</h2>
                    <div style="display:flex; align-items:center; gap:8px;">
                        <label for="a2-conta-mes" style="font-size:12px; color:#94a3b8;">Mes:</label>
                        <input type="month" id="a2-conta-mes" class="cal-input" value="${getCurrentMonthKey()}" onchange="window.app2CargarContabilidad()">
                    </div>
                </div>

                <div id="a2-conta-resumen" class="debt-summary-banner" style="background:rgba(15,23,42,0.85)!important; border-color:#0284c7!important; color:#e0f2fe!important;"></div>

                <div class="note-form-box" style="margin-bottom:16px;">
                    <h3 style="margin-bottom:10px; font-size:14px; color:#38bdf8;">+ Registrar gasto o crédito del mes</h3>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:8px; margin-bottom:8px;">
                        <select id="a2-mov-cuenta" class="cal-input"></select>
                        <input type="date" id="a2-mov-fecha" class="cal-input" value="${getTodayDate()}">
                        <input type="text" id="a2-mov-concepto" class="cal-input" placeholder="Concepto (ej. Renta taller / AutoZone)">
                        <input type="text" id="a2-mov-proveedor" class="cal-input" placeholder="Proveedor (ej. AutoZone)">
                        <input type="number" id="a2-mov-monto" class="cal-input" step="0.01" placeholder="Monto ($)">
                        <select id="a2-mov-estado" class="cal-input">
                            <option value="pagado">Pagado</option>
                            <option value="credito_pendiente">Crédito pendiente (fiado)</option>
                            <option value="parcial">Pago parcial</option>
                        </select>
                    </div>
                    <textarea id="a2-mov-notas" rows="1" class="cal-input" style="width:100%; margin-bottom:8px;" placeholder="Notas opcionales..."></textarea>
                    <button type="button" onclick="window.app2GuardarMovimiento()" style="background:#0284c7; color:#fff; border:none; padding:9px 16px; border-radius:6px; font-weight:bold;">
                        + Registrar Movimiento
                    </button>
                </div>

                <h3 style="font-size:14px; margin-bottom:8px; color:#38bdf8;">Movimientos del mes seleccionado</h3>
                <div id="a2-movimientos-list"></div>
            `;
            appContainer.appendChild(sec);
        }

        // Pantalla: Historial Interno Privado del Taller
        if (!document.getElementById('app2-historial-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-historial-screen';
            sec.className = 'screen';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="showScreen('main-menu')">← Back to Menu</button>
                <h2 style="margin-bottom:8px;">🔐 Historial Interno Privado del Taller</h2>
                <p style="font-size:12px; color:#94a3b8; margin-bottom:14px;">
                    Solo para el dueño: muestra qué se hizo, fechas, proveedor de cada pieza, comprobante PDF/foto guardado y lo cobrado al cliente. Nunca aparece en el ticket del cliente.
                </p>
                <div style="margin-bottom:12px;">
                    <input type="text" id="a2-hist-buscar" class="cal-input" style="width:100%;" placeholder="Buscar por placa, folio, proveedor o vehículo..." oninput="window.app2CargarHistorial()">
                </div>
                <div id="a2-historial-list"></div>
            `;
            appContainer.appendChild(sec);
        }
    }

    /* ------------------------------------------------------------------------
       2. MÓDULO DE DIAGNÓSTICO, PIEZAS, PDF/FOTO Y CRÉDITO DE PROVEEDORES
       ------------------------------------------------------------------------ */
    window.openApp2PiezasScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-piezas-screen');
        app2PoblarSelectClientes();
        await window.app2CargarOrdenes();
    };

    function app2PoblarSelectClientes() {
        const sel = document.getElementById('a2-orden-cliente');
        if (!sel) return;
        const clients = getClientsSafe();
        sel.innerHTML = `<option value="">-- Cliente (opcional) --</option>` +
            clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    }

    window.app2CrearOrdenDiagnostico = async function () {
        const supabase = db();
        if (!supabase) return alert('Supabase no está disponible.');

        const clienteIdVal = document.getElementById('a2-orden-cliente')?.value || '';
        const placa = (document.getElementById('a2-orden-placa')?.value || '').trim().toUpperCase();
        const vin = (document.getElementById('a2-orden-vin')?.value || '').trim().toUpperCase();
        const vehiculo = (document.getElementById('a2-orden-vehiculo')?.value || '').trim();
        const manoObra = parseFloat(document.getElementById('a2-orden-mano-obra')?.value) || 0;
        const notas = (document.getElementById('a2-orden-notas')?.value || '').trim();

        if (!notas && !placa && !vehiculo) {
            return alert('Ingresa al menos la placa, vehículo o descripción del diagnóstico.');
        }

        const folio = 'DIAG-' + String(Date.now()).slice(-5);
        const payload = {
            folio_inspeccion: folio,
            cliente_id: clienteIdVal ? Number(clienteIdVal) : null,
            placa: placa || null,
            vin: vin || null,
            vehiculo: vehiculo || null,
            estado: 'esperando_pieza',
            diagnostico_notas: notas || null,
            mano_obra_estimada: manoObra
        };

        const { error } = await supabase.from(TABLES.ordenes).insert([payload]);
        if (error) {
            console.error(error);
            return alert('Error guardando la orden de diagnóstico: ' + error.message);
        }

        document.getElementById('a2-orden-placa').value = '';
        document.getElementById('a2-orden-vin').value = '';
        document.getElementById('a2-orden-vehiculo').value = '';
        document.getElementById('a2-orden-mano-obra').value = '';
        document.getElementById('a2-orden-notas').value = '';

        alert(`✅ Orden ${folio} guardada como pendiente de pieza.`);
        await window.app2CargarOrdenes();
    };

    window.app2CargarOrdenes = async function () {
        const listEl = document.getElementById('a2-ordenes-list');
        const supabase = db();
        if (!listEl || !supabase) return;

        const filtro = document.getElementById('a2-filtro-estado')?.value || 'todas';
        let query = supabase.from(TABLES.ordenes).select('*').order('created_at', { ascending: false });
        if (filtro !== 'todas') query = query.eq('estado', filtro);

        const { data: ordenes, error } = await query;
        if (error) {
            listEl.innerHTML = `<p style="color:#ff6b6b;">Error cargando órdenes: ${esc(error.message)}</p>`;
            return;
        }

        if (!ordenes || ordenes.length === 0) {
            listEl.innerHTML = `<p style="color:#94a3b8; text-align:center; padding:18px;">No hay órdenes de diagnóstico en este filtro.</p>`;
            return;
        }

        const { data: comprobantes } = await supabase.from(TABLES.comprobantes).select('*').order('subido_en', { ascending: false });
        const compByOrden = {};
        (comprobantes || []).forEach(c => {
            if (!compByOrden[c.orden_id]) compByOrden[c.orden_id] = [];
            compByOrden[c.orden_id].push(c);
        });

        listEl.innerHTML = ordenes.map(o => {
            const comps = compByOrden[o.id] || [];
            const totalPiezas = comps.reduce((s, c) => s + (Number(c.monto_pieza) || 0), 0);
            const compsHtml = comps.length === 0
                ? `<div style="font-size:11px; color:#fbbf24; margin-top:6px;">⏳ Sin comprobante/PDF subido todavía.</div>`
                : comps.map(c => `
                    <div style="font-size:11px; background:#040811; border:1px solid #1e3a5f; border-radius:6px; padding:6px 8px; margin-top:6px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
                        <span>
                            📎 <strong>${esc(c.proveedor)}</strong>
                            ${c.numero_factura_proveedor ? `#${esc(c.numero_factura_proveedor)}` : ''}
                            — ${money(c.monto_pieza)}
                            ${c.es_credito ? `<span style="color:#f87171; font-weight:bold;"> [CRÉDITO: debe ${money(c.saldo_pendiente_proveedor)}]</span>` : ''}
                        </span>
                        ${c.archivo_url ? `<a href="${esc(c.archivo_url)}" target="_blank" rel="noopener" style="color:#38bdf8; text-decoration:underline;">Ver PDF/Foto</a>` : ''}
                    </div>
                `).join('');

            const estadoColor = o.estado === 'convertida' ? '#22c55e' : (o.estado === 'listo_para_facturar' ? '#38bdf8' : '#f59e0b');

            return `
                <div class="month-group-card" style="padding:12px; margin-bottom:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
                        <div>
                            <strong style="color:#fff;">${esc(o.folio_inspeccion)}</strong>
                            <span style="margin-left:8px; color:#f87171; font-weight:bold;">${esc(o.placa || 'SIN PLACA')}</span>
                            <span style="margin-left:8px; color:#cbd5e1;">${esc(o.vehiculo || '')}</span>
                            <div style="font-size:11px; color:${estadoColor}; font-weight:bold; margin-top:3px;">Estado: ${esc(o.estado)}</div>
                        </div>
                        <div style="text-align:right; font-size:12px;">
                            <div>Mano obra est.: <strong>${money(o.mano_obra_estimada)}</strong></div>
                            <div>Piezas subidas: <strong>${money(totalPiezas)}</strong></div>
                        </div>
                    </div>
                    <div style="font-size:12px; color:#e2e8f0; margin-top:8px;">${esc(o.diagnostico_notas || 'Sin notas')}</div>
                    ${compsHtml}
                    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px;">
                        ${o.estado !== 'convertida' ? `
                            <button type="button" onclick="window.app2SubirComprobanteModal(${o.id})" class="btn-abonar-action">
                                📤 Subir PDF / Foto de Pieza
                            </button>
                            <button type="button" onclick="window.app2ConvertirAFactura(${o.id})" class="btn-pay-action">
                                ✅ Convertir a Factura Normal
                            </button>
                        ` : `<span style="font-size:11px; color:#4ade80; font-weight:bold;">✓ Ya convertida a factura #${esc(o.factura_convertida_id || '')}</span>`}
                    </div>
                </div>
            `;
        }).join('');
    };

    window.app2SubirComprobanteModal = function (ordenId) {
        let modal = document.getElementById('a2-upload-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'a2-upload-modal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.86); z-index:12500; display:flex; justify-content:center; align-items:center; padding:16px;';
            document.body.appendChild(modal);
        }

        modal.innerHTML = `
            <div style="background:#081224; border:1px solid #00d4ff; border-radius:12px; padding:20px; width:100%; max-width:460px; color:#e0f2fe;">
                <h3 style="margin:0 0 12px 0; color:#38bdf8;">📤 Subir Comprobante / PDF de Pieza</h3>
                <div style="display:grid; gap:8px; margin-bottom:12px;">
                    <input type="text" id="a2-comp-proveedor" class="cal-input" placeholder="Proveedor (ej. AutoZone, O'Reilly)" required>
                    <input type="text" id="a2-comp-factura" class="cal-input" placeholder="No. Factura proveedor (opcional)">
                    <input type="number" id="a2-comp-monto" class="cal-input" step="0.01" placeholder="Monto de la pieza ($)" required>
                    <label style="font-size:12px; display:flex; align-items:center; gap:6px; cursor:pointer;">
                        <input type="checkbox" id="a2-comp-credito"> ¿Sacado a CRÉDITO / FIADO en la tienda?
                    </label>
                    <input type="date" id="a2-comp-venc" class="cal-input" title="Fecha de vencimiento (si es crédito)">
                    <label style="font-size:12px; color:#94a3b8;">Archivo (PDF o foto/escaneo):</label>
                    <input type="file" id="a2-comp-file" accept=".pdf,image/*" class="cal-input">
                </div>
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                    <button type="button" class="timer-btn timer-btn-reset" onclick="document.getElementById('a2-upload-modal').style.display='none'">Cancelar</button>
                    <button type="button" class="btn-pay-action" onclick="window.app2GuardarComprobante(${ordenId})">Guardar Comprobante</button>
                </div>
            </div>
        `;
        modal.style.display = 'flex';
    };

    window.app2GuardarComprobante = async function (ordenId) {
        const supabase = db();
        if (!supabase) return alert('Supabase no disponible.');

        const proveedor = (document.getElementById('a2-comp-proveedor')?.value || '').trim();
        const numFac = (document.getElementById('a2-comp-factura')?.value || '').trim();
        const monto = parseFloat(document.getElementById('a2-comp-monto')?.value) || 0;
        const esCredito = Boolean(document.getElementById('a2-comp-credito')?.checked);
        const vencimiento = document.getElementById('a2-comp-venc')?.value || null;
        const fileInput = document.getElementById('a2-comp-file');
        const file = fileInput && fileInput.files ? fileInput.files[0] : null;

        if (!proveedor || monto <= 0) {
            return alert('Ingresa proveedor y monto mayor a 0.');
        }

        let archivoPath = null;
        let archivoUrl = null;
        let tipoArchivo = null;

        if (file) {
            const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
            archivoPath = `orden_${ordenId}/${Date.now()}_${safeName}`;
            tipoArchivo = file.type || 'application/octet-stream';

            const { error: upErr } = await supabase.storage
                .from(STORAGE_BUCKET)
                .upload(archivoPath, file, { upsert: true });

            if (upErr) {
                console.warn('Error subiendo archivo al bucket:', upErr.message);
                alert('No se pudo subir el archivo a Storage (' + upErr.message + '). Se guardarán los datos del comprobante sin archivo.');
                archivoPath = null;
            } else {
                const { data: pubData } = await supabase.storage
                    .from(STORAGE_BUCKET)
                    .createSignedUrl(archivoPath, 60 * 60 * 24 * 365);
                archivoUrl = pubData?.signedUrl || null;
            }
        }

        const { error: insErr } = await supabase.from(TABLES.comprobantes).insert([{
            orden_id: ordenId,
            proveedor,
            numero_factura_proveedor: numFac || null,
            monto_pieza: monto,
            es_credito: esCredito,
            saldo_pendiente_proveedor: esCredito ? monto : 0,
            fecha_vencimiento: vencimiento,
            archivo_path: archivoPath,
            archivo_url: archivoUrl,
            tipo_archivo: tipoArchivo
        }]);

        if (insErr) {
            return alert('Error guardando comprobante: ' + insErr.message);
        }

        // Si fue fiado / crédito, registrarlo automáticamente en contabilidad_movimientos como credito_pendiente
        if (esCredito) {
            const mes = getCurrentMonthKey();
            const { data: ctaData } = await supabase
                .from(TABLES.cuentas)
                .select('id')
                .ilike('categoria_tipo', 'por_pagar')
                .limit(1);

            await supabase.from(TABLES.movimientos).insert([{
                cuenta_id: ctaData && ctaData[0] ? ctaData[0].id : null,
                fecha_movimiento: getTodayDate(),
                mes_cierre: mes,
                concepto: `Pieza a crédito (Orden #${ordenId}) ${numFac ? '- Fac ' + numFac : ''}`.trim(),
                proveedor,
                monto,
                monto_pagado: 0,
                estado_pago: 'credito_pendiente',
                referencia_orden_id: ordenId,
                notas: vencimiento ? `Vence: ${vencimiento}` : null
            }]);
        }

        // Marcar orden como lista para facturar
        await supabase
            .from(TABLES.ordenes)
            .update({ estado: 'listo_para_facturar' })
            .eq('id', ordenId);

        const modal = document.getElementById('a2-upload-modal');
        if (modal) modal.style.display = 'none';

        alert('✅ Comprobante guardado. La orden ahora está lista para facturar.');
        await window.app2CargarOrdenes();
    };

    window.app2ConvertirAFactura = async function (ordenId) {
        const supabase = db();
        if (!supabase) return;

        const { data: orden } = await supabase
            .from(TABLES.ordenes)
            .select('*')
            .eq('id', ordenId)
            .single();
        if (!orden) return alert('Orden no encontrada.');

        if (!confirm(`¿Convertir ${orden.folio_inspeccion} a una factura normal? Se abrirá el formulario limpio para el cliente (sin mostrar costos internos de proveedor).`)) {
            return;
        }

        // Abrir pantalla de factura normal de app.js si el cliente existe
        if (orden.cliente_id && typeof window.startInvoiceForClient === 'function') {
            window.startInvoiceForClient(orden.cliente_id, 'paid');
        } else if (typeof window.showScreen === 'function') {
            window.showScreen('invoice-content');
        }

        // Prellenar datos visibles al cliente (sin exponer costos internos)
        setTimeout(() => {
            const setVal = (id, val) => {
                const el = document.getElementById(id);
                if (el && val) el.value = val;
            };
            setVal('car-plate', orden.placa || '');
            setVal('car-vin', orden.vin || '');
            if (orden.vehiculo) {
                const parts = orden.vehiculo.split(' ');
                if (parts[0] && /^\d{4}$/.test(parts[0])) {
                    setVal('car-year', parts[0]);
                    setVal('car-make', parts[1] || '');
                    setVal('car-model', parts.slice(2).join(' ') || '');
                } else {
                    setVal('car-make', orden.vehiculo);
                }
            }
        }, 150);

        await supabase
            .from(TABLES.ordenes)
            .update({ estado: 'convertida' })
            .eq('id', ordenId);
    };

    /* ------------------------------------------------------------------------
       3. CONTABILIDAD MENSUAL, CRÉDITOS PENDIENTES Y CIERRE
       ------------------------------------------------------------------------ */
    window.openApp2ContabilidadScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-contabilidad-screen');
        await window.app2CargarCuentasSelect();
        await window.app2CargarContabilidad();
    };

    window.app2CargarCuentasSelect = async function () {
        const sel = document.getElementById('a2-mov-cuenta');
        const supabase = db();
        if (!sel || !supabase) return;

        const { data: cuentas } = await supabase
            .from(TABLES.cuentas)
            .select('*')
            .eq('activo', true)
            .order('id', { ascending: true });

        sel.innerHTML = (cuentas || []).map(c =>
            `<option value="${c.id}">${c.codigo ? esc(c.codigo) + ' - ' : ''}${esc(c.nombre)} (${esc(c.categoria_tipo)})</option>`
        ).join('');
    };

    window.app2GuardarMovimiento = async function () {
        const supabase = db();
        if (!supabase) return;

        const cuentaId = document.getElementById('a2-mov-cuenta')?.value || null;
        const fecha = document.getElementById('a2-mov-fecha')?.value || getTodayDate();
        const mesCierre = fecha.slice(0, 7);
        const concepto = (document.getElementById('a2-mov-concepto')?.value || '').trim();
        const proveedor = (document.getElementById('a2-mov-proveedor')?.value || '').trim();
        const monto = parseFloat(document.getElementById('a2-mov-monto')?.value) || 0;
        const estadoPago = document.getElementById('a2-mov-estado')?.value || 'pagado';
        const notas = (document.getElementById('a2-mov-notas')?.value || '').trim();

        if (!concepto || monto <= 0) {
            return alert('Ingresa un concepto y un monto mayor a 0.');
        }

        const { error } = await supabase.from(TABLES.movimientos).insert([{
            cuenta_id: cuentaId ? Number(cuentaId) : null,
            fecha_movimiento: fecha,
            mes_cierre: mesCierre,
            concepto,
            proveedor: proveedor || null,
            monto,
            monto_pagado: estadoPago === 'pagado' ? monto : 0,
            estado_pago: estadoPago,
            fecha_pago: estadoPago === 'pagado' ? new Date().toISOString() : null,
            notas: notas || null
        }]);

        if (error) return alert('Error guardando movimiento: ' + error.message);

        document.getElementById('a2-mov-concepto').value = '';
        document.getElementById('a2-mov-proveedor').value = '';
        document.getElementById('a2-mov-monto').value = '';
        document.getElementById('a2-mov-notas').value = '';
        document.getElementById('a2-conta-mes').value = mesCierre;

        await window.app2CargarContabilidad();
    };

    window.app2MarcarMovimientoPagado = async function (movId, montoTotal) {
        const supabase = db();
        if (!supabase) return;
        if (!confirm('¿Marcar esta deuda/crédito como PAGADO en su totalidad?')) return;

        const { error } = await supabase
            .from(TABLES.movimientos)
            .update({
                estado_pago: 'pagado',
                monto_pagado: montoTotal,
                fecha_pago: new Date().toISOString()
            })
            .eq('id', movId);

        if (error) return alert('Error actualizando: ' + error.message);
        await window.app2CargarContabilidad();
    };

    window.app2CargarContabilidad = async function () {
        const supabase = db();
        const mes = document.getElementById('a2-conta-mes')?.value || getCurrentMonthKey();
        const resumenEl = document.getElementById('a2-conta-resumen');
        const listEl = document.getElementById('a2-movimientos-list');
        if (!supabase || !resumenEl || !listEl) return;

        const { data: movs, error } = await supabase
            .from(TABLES.movimientos)
            .select('*, contabilidad_cuentas(nombre, categoria_tipo, codigo)')
            .eq('mes_cierre', mes)
            .order('fecha_movimiento', { ascending: false });

        if (error) {
            listEl.innerHTML = `<p style="color:#ff6b6b;">Error cargando contabilidad: ${esc(error.message)}</p>`;
            return;
        }

        const totalGastosPagados = (movs || []).filter(m => m.estado_pago === 'pagado').reduce((s, m) => s + Number(m.monto), 0);
        const totalCreditosPendientes = (movs || []).filter(m => m.estado_pago !== 'pagado').reduce((s, m) => s + (Number(m.monto) - Number(m.monto_pagado || 0)), 0);

        resumenEl.innerHTML = `
            <div><strong>Mes:</strong> ${esc(mes)}</div>
            <div><strong>Pagado en el mes:</strong> <span style="color:#38bdf8;">${money(totalGastosPagados)}</span></div>
            <div><strong>Créditos / Deudas pendientes:</strong> <span style="color:#f87171;">${money(totalCreditosPendientes)}</span></div>
            <div><strong>Total proyectado:</strong> <span style="color:#fff;">${money(totalGastosPagados + totalCreditosPendientes)}</span></div>
        `;

        if (!movs || movs.length === 0) {
            listEl.innerHTML = `<p style="color:#94a3b8; text-align:center; padding:16px;">Sin movimientos registrados para ${esc(mes)}.</p>`;
            return;
        }

        listEl.innerHTML = movs.map(m => {
            const cta = m.contabilidad_cuentas ? m.contabilidad_cuentas.nombre : 'Sin cuenta';
            const pend = m.estado_pago !== 'pagado';
            return `
                <div class="month-group-card" style="padding:10px 12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div>
                        <div style="font-weight:bold; color:#fff;">${esc(m.concepto)} ${m.proveedor ? `<span style="color:#94a3b8;">(${esc(m.proveedor)})</span>` : ''}</div>
                        <div style="font-size:11px; color:#94a3b8; margin-top:2px;">
                            ${esc(m.fecha_movimiento)} • ${esc(cta)}
                            ${m.notas ? ` • ${esc(m.notas)}` : ''}
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <strong style="color:${pend ? '#f87171' : '#4ade80'};">${money(m.monto)}</strong>
                        ${pend ? `<button type="button" class="btn-pay-action" onclick="window.app2MarcarMovimientoPagado(${m.id}, ${Number(m.monto)})">Marcar pagado</button>` : `<span style="font-size:11px; color:#4ade80;">✓ Pagado</span>`}
                    </div>
                </div>
            `;
        }).join('');
    };

    /* ------------------------------------------------------------------------
       4. HISTORIAL INTERNO PRIVADO DEL TALLER
       ------------------------------------------------------------------------ */
    window.openApp2HistorialScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-historial-screen');
        await window.app2CargarHistorial();
    };

    window.app2CargarHistorial = async function () {
        const supabase = db();
        const listEl = document.getElementById('a2-historial-list');
        if (!supabase || !listEl) return;

        const q = (document.getElementById('a2-hist-buscar')?.value || '').toLowerCase().trim();
        const { data: ordenes } = await supabase.from(TABLES.ordenes).select('*').order('created_at', { ascending: false });
        const { data: comprobantes } = await supabase.from(TABLES.comprobantes).select('*');

        const compMap = {};
        (comprobantes || []).forEach(c => {
            if (!compMap[c.orden_id]) compMap[c.orden_id] = [];
            compMap[c.orden_id].push(c);
        });

        const filtradas = (ordenes || []).filter(o => {
            if (!q) return true;
            const compsTxt = (compMap[o.id] || []).map(c => c.proveedor).join(' ').toLowerCase();
            return (
                String(o.folio_inspeccion || '').toLowerCase().includes(q) ||
                String(o.placa || '').toLowerCase().includes(q) ||
                String(o.vehiculo || '').toLowerCase().includes(q) ||
                compsTxt.includes(q)
            );
        });

        if (filtradas.length === 0) {
            listEl.innerHTML = `<p style="color:#94a3b8; text-align:center; padding:16px;">No hay registros en el historial interno.</p>`;
            return;
        }

        listEl.innerHTML = filtradas.map(o => {
            const comps = compMap[o.id] || [];
            const fecha = o.created_at ? new Date(o.created_at).toLocaleString('en-US') : '';
            return `
                <div class="month-group-card" style="padding:12px; margin-bottom:10px;">
                    <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
                        <strong>${esc(o.folio_inspeccion)} — ${esc(o.placa || 'SIN PLACA')} ${esc(o.vehiculo || '')}</strong>
                        <span style="font-size:11px; color:#94a3b8;">${esc(fecha)}</span>
                    </div>
                    <div style="font-size:12px; color:#e2e8f0; margin-top:6px;">${esc(o.diagnostico_notas || '')}</div>
                    ${comps.map(c => `
                        <div style="font-size:11px; margin-top:6px; color:#bae6fd;">
                            🔧 Pieza de <strong>${esc(c.proveedor)}</strong> — Costo: ${money(c.monto_pieza)}
                            ${c.archivo_url ? ` • <a href="${esc(c.archivo_url)}" target="_blank" rel="noopener" style="color:#38bdf8;">Abrir comprobante PDF/Foto</a>` : ''}
                        </div>
                    `).join('')}
                </div>
            `;
        }).join('');
    };

    /* ------------------------------------------------------------------------
       5. UTILIDADES PARA SINCRONIZAR CALENDARIO Y EMAIL DE CLIENTES CON SUPABASE
       ------------------------------------------------------------------------ */
    window.app2SyncCalendarioDesdeSupabase = async function () {
        const supabase = db();
        if (!supabase) return [];
        const { data, error } = await supabase
            .from(TABLES.calendario)
            .select('*')
            .order('fecha', { ascending: true });
        if (error || !data) return [];

        const mapped = data.map(ev => ({
            id: ev.id,
            date: ev.fecha,
            time: (ev.hora || '09:00:00').slice(0, 5),
            title: ev.titulo,
            done: Boolean(ev.completado)
        }));
        try {
            localStorage.setItem('ultimateAutoCalendarEvents', JSON.stringify(mapped));
        } catch (e) {}
        return mapped;
    };

    window.app2GuardarEventoCalendarioSupabase = async function (ev) {
        const supabase = db();
        if (!supabase || !ev || !ev.date || !ev.title) return null;
        const { data, error } = await supabase
            .from(TABLES.calendario)
            .insert([{
                fecha: ev.date,
                hora: ev.time || '09:00',
                titulo: ev.title,
                completado: Boolean(ev.done)
            }])
            .select()
            .single();
        if (error) {
            console.warn('Error guardando evento en calendario_eventos:', error.message);
            return null;
        }
        return data;
    };

    window.app2ActualizarEmailClienteSupabase = async function (clientId, email) {
        const supabase = db();
        if (!supabase || !clientId) return false;
        const { error } = await supabase
            .from(TABLES.clientes)
            .update({ email: String(email || '').trim() || null })
            .eq('id', Number(clientId));
        if (error) {
            console.warn('Error actualizando email en clientes:', error.message);
            return false;
        }
        return true;
    };

    // Inicializar cuando el DOM esté listo
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            ensureMenuButtonsAndScreens();
            window.app2SyncCalendarioDesdeSupabase();
        });
    } else {
        ensureMenuButtonsAndScreens();
        window.app2SyncCalendarioDesdeSupabase();
    }
})();
