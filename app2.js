/* ============================================================================
   ULTIMATE AUTO SERVICE — app2.js (Actualizado)
   - Fix navegación Back to Menu (sin sobreponerse con main-menu)
   - Historial Interno Taller ordenado por botones de mes
   - Diagnóstico y Piezas: cliente escribible/seleccionable, botones de placas
     con auto-llenado de VIN/vehículo y botón directo de cámara para teléfono
   - Contabilidad Mensual en 2 columnas (Izquierda: registrar | Derecha: resumen
     y movimientos con Editar / Eliminar / Marcar pagado + limpieza total)
   - Clasificador corregido ("trabajador" -> Sueldos y salarios)
   ============================================================================ */

(function () {
    'use strict';

    const STORAGE_BUCKET = 'comprobantes-piezas';
    const PROFIT_MARKS_KEY = 'ultimateAutoApp2ProfitMarks';

    const TABLES = {
        clientes: 'clientes',
        calendario: 'calendario_eventos',
        ordenes: 'ordenes_diagnostico_piezas',
        comprobantes: 'comprobantes_piezas',
        cuentas: 'contabilidad_cuentas',
        movimientos: 'contabilidad_movimientos',
        abonos: 'facturas_abonos'
    };

    const MONTH_NAMES_ES = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];

    const EXPENSE_CATEGORIES = [
        {
            id: 'renta_taller',
            label: 'Renta del taller',
            naturaleza: 'GASTO',
            frecuencia: 'FIJO',
            guide: 'Renta mensual del local, estacionamiento del taller o depósito.'
        },
        {
            id: 'servicios_basicos',
            label: 'Luz, agua, gas e internet',
            naturaleza: 'GASTO',
            frecuencia: 'FIJO',
            guide: 'Recibos mensuales de electricidad, agua, gas, teléfono e internet.'
        },
        {
            id: 'otros_servicios',
            label: 'Otros servicios',
            naturaleza: 'GASTO',
            frecuencia: 'VARIABLE',
            guide: 'Recolección de basura, alarmas, software/suscripciones, fumigación, limpieza o cuotas bancarias.'
        },
        {
            id: 'seguros_licencias',
            label: 'Seguros y licencias',
            naturaleza: 'GASTO',
            frecuencia: 'FIJO',
            guide: 'Seguro de garage/taller, permisos municipales, licencias o renovación de placas del taller.'
        },
        {
            id: 'nomina_ayudantes',
            label: 'Sueldos y salarios',
            naturaleza: 'COSTO',
            frecuencia: 'FIJO',
            guide: 'Pagos a trabajadores, mecánicos, técnicos, ayudantes o personal operativo del taller.'
        },
        {
            id: 'piezas_materiales',
            label: 'Piezas, filtros y consumibles',
            naturaleza: 'COSTO',
            frecuencia: 'VARIABLE',
            guide: 'Filtros, aceites, trapos, solventes, tornillería, soldadura o refacciones compradas para trabajos.'
        },
        {
            id: 'herramienta_equipo',
            label: 'Herramienta y equipo',
            naturaleza: 'COSTO',
            frecuencia: 'VARIABLE',
            guide: 'Scanner, dados, gatos, compresor o equipo (revisar umbral de activo fijo a fin de mes).'
        },
        {
            id: 'credito_proveedor',
            label: 'Crédito / cuenta por pagar proveedor',
            naturaleza: 'COSTO',
            frecuencia: 'VARIABLE',
            guide: 'Piezas o pedidos sacados a crédito en AutoZone, O’Reilly, Napa, etc.'
        }
    ];

    let app2HistMonthFilter = 'ALL';
    let app2EditingMovId = null;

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

    function extractMonthKey(dateStr) {
        const ref = String(dateStr || '');
        if (!ref) return 'SIN-FECHA';
        const dt = new Date(ref);
        if (!isNaN(dt.getTime())) {
            return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        }
        const m = ref.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (m) return `${m[3]}-${m[1].padStart(2, '0')}`;
        return 'SIN-FECHA';
    }

    function formatMonthLabel(key) {
        if (!key || key === 'ALL') return 'Todos';
        if (key === 'SIN-FECHA') return 'Sin fecha';
        const parts = key.split('-');
        if (parts.length !== 2) return key;
        const year = parts[0];
        const idx = parseInt(parts[1], 10) - 1;
        return `${MONTH_NAMES_ES[idx] || parts[1]} ${year}`;
    }

    /* Fix de navegación: oculta TODAS las pantallas incluyendo las de app2 */
    function hideAllApp2Screens() {
        ['app2-piezas-screen', 'app2-contabilidad-screen', 'app2-historial-screen'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.remove('active');
                el.style.display = 'none';
            }
        });
    }

    function showApp2Screen(screenId) {
        document.querySelectorAll('.screen').forEach(s => {
            s.classList.remove('active');
            s.style.display = 'none';
        });
        const target = document.getElementById(screenId);
        if (target) {
            target.classList.add('active');
            target.style.display = 'block';
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    window.app2BackToMenu = function () {
        hideAllApp2Screens();
        if (typeof window.showScreen === 'function') {
            window.showScreen('main-menu');
        }
        document.querySelectorAll('.screen').forEach(s => {
            if (s.id === 'main-menu') {
                s.classList.add('active');
                s.style.display = 'block';
            } else {
                s.classList.remove('active');
                s.style.display = 'none';
            }
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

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

    function getProfitMarks() {
        try {
            const raw = localStorage.getItem(PROFIT_MARKS_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function saveProfitMarks(marks) {
        try {
            localStorage.setItem(PROFIT_MARKS_KEY, JSON.stringify(marks || {}));
        } catch (e) {}
    }

    function inferCategoryFromHelper(text) {
        const t = String(text || '').toLowerCase();
        if (t.includes('renta') || t.includes('alquiler') || t.includes('local')) return 'renta_taller';
        if (t.includes('luz') || t.includes('agua') || t.includes('gas') || t.includes('internet') || t.includes('telefono')) return 'servicios_basicos';
        if (t.includes('seguro') || t.includes('licencia') || t.includes('permiso')) return 'seguros_licencias';
        if (
            t.includes('sueldo') || t.includes('salario') || t.includes('trabajador') ||
            t.includes('ayudante') || t.includes('empleado') || t.includes('nomina') ||
            t.includes('nómina') || t.includes('quincena') || t.includes('mecanico') || t.includes('mecánico')
        ) return 'nomina_ayudantes';
        if (t.includes('scanner') || t.includes('herramienta') || t.includes('gato') || t.includes('compresor') || t.includes('taladro')) return 'herramienta_equipo';
        if (t.includes('fiado') || t.includes('credito') || t.includes('crédito') || t.includes('pendiente') || t.includes('debe')) return 'credito_proveedor';
        if (t.includes('filtro') || t.includes('aceite') || t.includes('pieza') || t.includes('trapo') || t.includes('balata') || t.includes('freno')) return 'piezas_materiales';
        return 'otros_servicios';
    }

    function getCategoryMeta(catId) {
        return EXPENSE_CATEGORIES.find(c => c.id === catId) || EXPENSE_CATEGORIES[2];
    }

    function injectApp2Styles() {
        if (document.getElementById('app2-inspection-styles')) return;
        const style = document.createElement('style');
        style.id = 'app2-inspection-styles';
        style.textContent = `
            .a2-panel {
                background: #081224;
                border: 1px solid #0284c7;
                border-radius: 10px;
                padding: 14px;
                margin-bottom: 14px;
                box-shadow: 0 0 14px rgba(0, 195, 255, 0.16);
            }
            .a2-section-guide {
                background: rgba(2, 132, 199, 0.14);
                border-left: 4px solid #00e5ff;
                padding: 8px 12px;
                border-radius: 6px;
                font-size: 12px;
                color: #bae6fd;
                margin-bottom: 10px;
            }
            .a2-grid-2 {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
                gap: 10px;
            }
            .a2-split-layout {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
                gap: 16px;
                align-items: start;
            }
            .a2-kpi-grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
                gap: 10px;
                margin-bottom: 14px;
            }
            .a2-kpi-card {
                background: #040811;
                border: 1px solid #163252;
                border-radius: 8px;
                padding: 10px 12px;
            }
            .a2-kpi-label {
                font-size: 11px;
                color: #94a3b8;
                text-transform: uppercase;
            }
            .a2-kpi-val {
                font-size: 15px;
                font-weight: bold;
                color: #38bdf8;
                margin-top: 3px;
            }
            .a2-pill {
                display: inline-block;
                padding: 2px 8px;
                border-radius: 999px;
                font-size: 10px;
                font-weight: bold;
                border: 1px solid #0284c7;
                background: rgba(0, 212, 255, 0.14);
                color: #7dd3fc;
            }
            .a2-pill-fixed {
                border-color: #f59e0b;
                background: rgba(245, 158, 11, 0.16);
                color: #fde68a;
            }
            .a2-pill-var {
                border-color: #38bdf8;
                background: rgba(56, 189, 248, 0.14);
                color: #bae6fd;
            }
            .a2-month-tabs {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin-bottom: 12px;
            }
            .a2-month-btn {
                background: #040811;
                color: #bae6fd;
                border: 1px solid #1e3a5f;
                border-radius: 8px;
                padding: 7px 12px;
                font-size: 12px;
                font-weight: bold;
                cursor: pointer;
                transition: all 0.2s;
            }
            .a2-month-btn:hover {
                border-color: #38bdf8;
                background: #0c1f3d;
            }
            .a2-month-btn.active {
                background: #0284c7;
                color: #fff;
                border-color: #38bdf8;
                box-shadow: 0 0 10px rgba(56, 189, 248, 0.4);
            }
            .a2-plate-btn {
                background: #0f172a;
                color: #f87171;
                border: 1px solid #f87171;
                border-radius: 6px;
                padding: 5px 10px;
                font-size: 11px;
                font-weight: bold;
                cursor: pointer;
                margin: 3px 4px 0 0;
            }
            .a2-plate-btn:hover {
                background: rgba(248, 113, 113, 0.2);
            }
            .a2-table {
                width: 100%;
                border-collapse: collapse;
                font-size: 12px;
                margin-top: 8px;
            }
            .a2-table th, .a2-table td {
                border: 1px solid #163252;
                padding: 7px 9px;
                text-align: left;
            }
            .a2-table th {
                background: #040811;
                color: #38bdf8;
                font-size: 11px;
            }
            .a2-btn-sm {
                padding: 5px 9px;
                font-size: 11px;
                border-radius: 6px;
                border: 1px solid transparent;
                cursor: pointer;
                font-weight: bold;
            }
        `;
        document.head.appendChild(style);
    }

    /* ------------------------------------------------------------------------
       1. BOTONES EN MENÚ PRINCIPAL Y PANTALLAS
       ------------------------------------------------------------------------ */
    function ensureMenuButtonsAndScreens() {
        injectApp2Styles();

        const menuGrid = document.querySelector('#main-menu .menu-grid');
        if (menuGrid && !document.getElementById('btn-app2-piezas')) {
            const btnPiezas = document.createElement('button');
            btnPiezas.type = 'button';
            btnPiezas.id = 'btn-app2-piezas';
            btnPiezas.className = 'menu-button';
            btnPiezas.style.backgroundColor = '#0f766e';
            btnPiezas.innerHTML = '🛠️ Diagnóstico & Piezas (PDF/Foto)';
            btnPiezas.onclick = () => window.openApp2PiezasScreen();
            menuGrid.appendChild(btnPiezas);

            const btnConta = document.createElement('button');
            btnConta.type = 'button';
            btnConta.id = 'btn-app2-contabilidad';
            btnConta.className = 'menu-button';
            btnConta.style.backgroundColor = '#1d4ed8';
            btnConta.innerHTML = '📊 Contabilidad Mensual';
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

        // Pantalla 1: Diagnóstico y Piezas Externas
        if (!document.getElementById('app2-piezas-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-piezas-screen';
            sec.className = 'screen';
            sec.style.display = 'none';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="window.app2BackToMenu()">← Back to Menu</button>
                <h2 style="margin-bottom:6px;">🛠️ Diagnóstico y Piezas Externas (Factura PDF / Foto)</h2>
                <div class="a2-section-guide">
                    Puedes <strong>seleccionar un cliente existente</strong> o <strong>escribir un nombre nuevo</strong>. Si eliges un cliente existente, abajo aparecerán sus placas trabajadas para llenar Placa, VIN y Vehículo automáticamente.
                </div>

                <div class="a2-panel">
                    <h3 style="margin-bottom:10px; font-size:14px; color:#38bdf8;">+ Nueva orden de inspección / pedido de pieza</h3>
                    <div class="a2-grid-2" style="margin-bottom:8px;">
                        <div>
                            <input type="text" id="a2-orden-cliente-input" list="a2-clientes-datalist" class="cal-input" style="width:100%;" placeholder="Cliente (escribe o selecciona)..." oninput="window.app2OnClienteInputChange()">
                            <datalist id="a2-clientes-datalist"></datalist>
                            <input type="hidden" id="a2-orden-cliente-id" value="">
                        </div>
                        <input type="text" id="a2-orden-placa" class="cal-input" placeholder="Placa (ej. XYZ123)">
                        <input type="text" id="a2-orden-vin" class="cal-input" placeholder="VIN (auto al elegir placa)">
                        <input type="text" id="a2-orden-vehiculo" class="cal-input" placeholder="Vehículo (ej. 2012 Camry)">
                        <input type="text" id="a2-orden-proveedor" class="cal-input" placeholder="Proveedor al que se pidió (ej. AutoZone)">
                        <input type="number" id="a2-orden-cantidad-pieza" class="cal-input" step="0.01" placeholder="Cantidad / gasto estimado pieza ($)">
                    </div>

                    <div id="a2-cliente-placas-box" style="display:none; margin-bottom:10px; padding:8px; background:#040811; border:1px solid #1e3a5f; border-radius:8px;">
                        <div style="font-size:11px; color:#94a3b8; margin-bottom:4px;">Placas del cliente (clic para llenar Placa, VIN y Vehículo):</div>
                        <div id="a2-cliente-placas-list"></div>
                    </div>

                    <textarea id="a2-orden-notas" rows="2" class="cal-input" style="width:100%; margin-bottom:8px;" placeholder="Diagnóstico, filtros o piezas solicitadas..."></textarea>

                    <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
                        <label style="font-size:12px; color:#bae6fd; background:#040811; border:1px solid #1e3a5f; padding:6px 10px; border-radius:6px;">
                            📎 Subir PDF/Imagen:
                            <input type="file" id="a2-orden-file" accept=".pdf,image/*" style="margin-left:6px; max-width:190px;">
                        </label>
                        <label style="font-size:12px; color:#fde68a; background:#040811; border:1px solid #f59e0b; padding:6px 10px; border-radius:6px; cursor:pointer;">
                            📷 Tomar Foto (Teléfono)
                            <input type="file" id="a2-orden-camera" accept="image/*" capture="environment" style="display:none;" onchange="window.app2ShowCameraSelected('a2-orden-camera', 'a2-orden-cam-status')">
                        </label>
                        <span id="a2-orden-cam-status" style="font-size:11px; color:#4ade80;"></span>
                        <button type="button" onclick="window.app2CrearOrdenDiagnostico()" style="background:#059669; color:#fff; border:1px solid #34d399; padding:9px 16px; border-radius:6px; font-weight:bold;">
                            💾 Guardar Inspección Pendiente
                        </button>
                    </div>
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
                    <h3 style="font-size:14px; color:#e0f2fe;">Órdenes de inspección / gasto acumulado</h3>
                    <select id="a2-filtro-estado" class="cal-input" onchange="window.app2CargarOrdenes()">
                        <option value="todas">Todas</option>
                        <option value="diagnostico">Diagnóstico</option>
                        <option value="esperando_pieza">Esperando pieza / factura</option>
                        <option value="listo_para_facturar">Listo para facturar</option>
                        <option value="convertida">Convertidas a factura</option>
                    </select>
                </div>

                <div id="a2-ordenes-list"></div>
            `;
            appContainer.appendChild(sec);
        }

        // Pantalla 2: Contabilidad Mensual en 2 columnas (Izquierda marcar | Derecha marcados)
        if (!document.getElementById('app2-contabilidad-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-contabilidad-screen';
            sec.className = 'screen';
            sec.style.display = 'none';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="window.app2BackToMenu()">← Back to Menu</button>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:10px;">
                    <h2 style="margin:0;">📊 Contabilidad Mensual y Hoja de Meta</h2>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <label for="a2-conta-mes" style="font-size:12px; color:#94a3b8;">Mes:</label>
                        <input type="month" id="a2-conta-mes" class="cal-input" value="${getCurrentMonthKey()}" onchange="window.app2CargarContabilidad()">
                        <label for="a2-meta-ganancia" style="font-size:12px; color:#94a3b8;">Meta ganancia ($):</label>
                        <input type="number" id="a2-meta-ganancia" class="cal-input" style="width:120px;" step="50" value="3000" onchange="window.app2CargarContabilidad()">
                    </div>
                </div>

                <div id="a2-conta-kpis" class="a2-kpi-grid"></div>

                <div class="a2-split-layout">
                    <!-- IZQUIERDA: Para marcar gastos -->
                    <div>
                        <div class="a2-panel">
                            <h3 style="margin-bottom:8px; font-size:14px; color:#38bdf8;">🧭 No sé en qué apartado meterlo</h3>
                            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                                <input type="text" id="a2-helper-input" class="cal-input" style="flex:1; min-width:190px;" placeholder="Ej. pago trabajador, renta, filtros, basura...">
                                <button type="button" onclick="window.app2AplicarClasificador()" style="background:#0284c7; color:#fff; border:1px solid #38bdf8; padding:8px 14px; border-radius:6px; font-weight:bold;">
                                    Detectar
                                </button>
                            </div>
                            <div id="a2-helper-result" class="a2-section-guide" style="margin-top:8px; margin-bottom:0;">
                                Escribe qué pagaste para detectar si es <strong>GASTO o COSTO</strong> y <strong>FIJO o VARIABLE</strong>.
                            </div>
                        </div>

                        <div class="a2-panel">
                            <h3 id="a2-form-mov-title" style="margin-bottom:8px; font-size:14px; color:#38bdf8;">+ Registro diario de gastos del taller</h3>
                            <div id="a2-categoria-guide" class="a2-section-guide"></div>
                            <div class="a2-grid-2" style="margin-bottom:8px;">
                                <input type="date" id="a2-mov-fecha" class="cal-input" value="${getTodayDate()}">
                                <select id="a2-mov-categoria" class="cal-input" onchange="window.app2ActualizarGuiaCategoria()"></select>
                                <input type="text" id="a2-mov-proveedor" class="cal-input" placeholder="Proveedor / tienda (opcional)">
                                <input type="number" id="a2-mov-monto" class="cal-input" step="0.01" placeholder="Dinero que se da / monto ($)">
                                <select id="a2-mov-estado" class="cal-input">
                                    <option value="pagado">Pagado</option>
                                    <option value="credito_pendiente">Crédito / Pendiente</option>
                                    <option value="parcial">Pago parcial</option>
                                </select>
                                <input type="text" id="a2-mov-concepto" class="cal-input" placeholder="Descripción: ¿para qué es el gasto?">
                            </div>
                            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                                <button type="button" id="a2-btn-guardar-mov" onclick="window.app2GuardarMovimiento()" style="background:#059669; color:#fff; border:1px solid #34d399; padding:9px 16px; border-radius:6px; font-weight:bold;">
                                    + Sumar al día / mes
                                </button>
                                <button type="button" id="a2-btn-cancelar-edit" onclick="window.app2LimpiarFormContabilidad()" style="display:none; background:#475569; color:#fff; border:1px solid #94a3b8; padding:9px 14px; border-radius:6px; font-weight:bold;">
                                    Cancelar edición
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- DERECHA: Gastos ya marcados -->
                    <div>
                        <div class="a2-panel">
                            <h3 style="margin-bottom:8px; font-size:14px; color:#38bdf8;">📋 Hoja de inventario y control mensual</h3>
                            <div id="a2-inventario-resumen"></div>
                        </div>

                        <div class="a2-panel">
                            <h3 style="font-size:14px; margin-bottom:8px; color:#38bdf8;">Movimientos registrados del mes</h3>
                            <div id="a2-movimientos-list"></div>
                        </div>
                    </div>
                </div>
            `;
            appContainer.appendChild(sec);
        }

        // Pantalla 3: Historial Interno Taller (con botones de mes)
        if (!document.getElementById('app2-historial-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-historial-screen';
            sec.className = 'screen';
            sec.style.display = 'none';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="window.app2BackToMenu()">← Back to Menu</button>
                <h2 style="margin-bottom:6px;">🔐 Historial Interno Taller (Control de Ganancias)</h2>
                <div class="a2-section-guide">
                    Selecciona un mes con los botones de abajo para revisar recibos ordenados y marcar <strong>cuánto es ganancia</strong> en cada uno.
                </div>
                <div id="a2-hist-profit-summary" class="a2-kpi-grid"></div>
                <div id="a2-hist-month-tabs" class="a2-month-tabs"></div>
                <div style="margin-bottom:12px;">
                    <input type="text" id="a2-hist-buscar" class="cal-input" style="width:100%;" placeholder="Buscar por placa, folio o cliente..." oninput="window.app2CargarHistorial()">
                </div>
                <div id="a2-historial-list"></div>
            `;
            appContainer.appendChild(sec);
        }
    }

    /* ------------------------------------------------------------------------
       2. DIAGNÓSTICO & PIEZAS EXTERNAS
       ------------------------------------------------------------------------ */
    window.openApp2PiezasScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-piezas-screen');
        app2PoblarDatalistClientes();
        await window.app2CargarOrdenes();
    };

    window.app2ShowCameraSelected = function (inputId, statusId) {
        const input = document.getElementById(inputId);
        const status = document.getElementById(statusId);
        if (!status) return;
        const f = input && input.files ? input.files[0] : null;
        status.textContent = f ? `✓ Foto lista: ${f.name}` : '';
    };

    function app2PoblarDatalistClientes() {
        const dl = document.getElementById('a2-clientes-datalist');
        if (!dl) return;
        const clients = getClientsSafe().slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        dl.innerHTML = clients.map(c => `<option value="${esc(c.name)}"></option>`).join('');
    }

    window.app2OnClienteInputChange = function () {
        const input = document.getElementById('a2-orden-cliente-input');
        const hiddenId = document.getElementById('a2-orden-cliente-id');
        const box = document.getElementById('a2-cliente-placas-box');
        const list = document.getElementById('a2-cliente-placas-list');
        if (!input || !hiddenId || !box || !list) return;

        const nameVal = input.value.trim().toLowerCase();
        const clients = getClientsSafe();
        const match = clients.find(c => String(c.name || '').trim().toLowerCase() === nameVal);

        if (!match) {
            hiddenId.value = '';
            box.style.display = 'none';
            list.innerHTML = '';
            return;
        }

        hiddenId.value = match.id;
        const platesMap = {};
        (match.invoices || []).forEach(inv => {
            const car = inv.carDetails || {};
            const plate = String(car.plate || '').trim().toUpperCase();
            if (!plate) return;
            if (!platesMap[plate]) {
                platesMap[plate] = {
                    plate,
                    vin: String(car.vin || '').trim().toUpperCase(),
                    vehiculo: [car.year, car.make, car.model].filter(Boolean).join(' ').trim()
                };
            }
        });

        const platesArr = Object.values(platesMap);
        if (platesArr.length === 0) {
            box.style.display = 'none';
            list.innerHTML = '';
            return;
        }

        box.style.display = 'block';
        list.innerHTML = platesArr.map(p => `
            <button type="button" class="a2-plate-btn"
                onclick="window.app2SelectClientePlate('${esc(p.plate)}', '${esc(p.vin)}', '${esc(p.vehiculo)}')">
                🚗 ${esc(p.plate)} ${p.vehiculo ? `(${esc(p.vehiculo)})` : ''}
            </button>
        `).join('');
    };

    window.app2SelectClientePlate = function (plate, vin, vehiculo) {
        const elPlate = document.getElementById('a2-orden-placa');
        const elVin = document.getElementById('a2-orden-vin');
        const elVeh = document.getElementById('a2-orden-vehiculo');
        if (elPlate) elPlate.value = plate || '';
        if (elVin) elVin.value = vin || '';
        if (elVeh) elVeh.value = vehiculo || '';
    };

    async function uploadComprobanteFile(ordenId, file) {
        const supabase = db();
        if (!supabase || !file) return { path: null, url: null, type: null };

        const safeName = (file.name || 'foto.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
        const archivoPath = `orden_${ordenId}/${Date.now()}_${safeName}`;
        const tipoArchivo = file.type || 'image/jpeg';

        const { error: upErr } = await supabase.storage
            .from(STORAGE_BUCKET)
            .upload(archivoPath, file, { upsert: true });

        if (upErr) {
            console.warn('Error subiendo archivo al bucket:', upErr.message);
            return { path: null, url: null, type: tipoArchivo, error: upErr.message };
        }

        const { data: pubData } = await supabase.storage
            .from(STORAGE_BUCKET)
            .createSignedUrl(archivoPath, 60 * 60 * 24 * 365);

        return { path: archivoPath, url: pubData?.signedUrl || null, type: tipoArchivo };
    }

    window.app2CrearOrdenDiagnostico = async function () {
        const supabase = db();
        if (!supabase) return alert('Supabase no está disponible.');

        const clienteNombre = (document.getElementById('a2-orden-cliente-input')?.value || '').trim();
        const clienteIdVal = document.getElementById('a2-orden-cliente-id')?.value || '';
        const placa = (document.getElementById('a2-orden-placa')?.value || '').trim().toUpperCase();
        const vin = (document.getElementById('a2-orden-vin')?.value || '').trim().toUpperCase();
        const vehiculo = (document.getElementById('a2-orden-vehiculo')?.value || '').trim();
        const proveedor = (document.getElementById('a2-orden-proveedor')?.value || '').trim();
        const cantidadPieza = parseFloat(document.getElementById('a2-orden-cantidad-pieza')?.value) || 0;
        const notasRaw = (document.getElementById('a2-orden-notas')?.value || '').trim();
        const fileInput = document.getElementById('a2-orden-file');
        const camInput = document.getElementById('a2-orden-camera');
        const file = (camInput && camInput.files && camInput.files[0]) || (fileInput && fileInput.files && fileInput.files[0]) || null;

        if (!notasRaw && !placa && !vehiculo && !clienteNombre) {
            return alert('Ingresa al menos el cliente, placa, vehículo o descripción de la inspección.');
        }

        const notasFinal = (!clienteIdVal && clienteNombre)
            ? `[Cliente no registrado: ${clienteNombre}] ${notasRaw}`.trim()
            : notasRaw;

        const folio = 'DIAG-' + String(Date.now()).slice(-5);
        const { data: inserted, error } = await supabase
            .from(TABLES.ordenes)
            .insert([{
                folio_inspeccion: folio,
                cliente_id: clienteIdVal ? Number(clienteIdVal) : null,
                placa: placa || null,
                vin: vin || null,
                vehiculo: vehiculo || null,
                estado: 'esperando_pieza',
                diagnostico_notas: notasFinal || null,
                mano_obra_estimada: 0
            }])
            .select()
            .single();

        if (error) return alert('Error guardando la orden: ' + error.message);

        if (inserted && (proveedor || cantidadPieza > 0 || file)) {
            const up = file ? await uploadComprobanteFile(inserted.id, file) : { path: null, url: null, type: null };
            await supabase.from(TABLES.comprobantes).insert([{
                orden_id: inserted.id,
                proveedor: proveedor || 'Proveedor sin especificar',
                numero_factura_proveedor: null,
                monto_pieza: cantidadPieza,
                es_credito: false,
                saldo_pendiente_proveedor: 0,
                fecha_vencimiento: null,
                archivo_path: up.path,
                archivo_url: up.url,
                tipo_archivo: up.type
            }]);
        }

        document.getElementById('a2-orden-cliente-input').value = '';
        document.getElementById('a2-orden-cliente-id').value = '';
        document.getElementById('a2-orden-placa').value = '';
        document.getElementById('a2-orden-vin').value = '';
        document.getElementById('a2-orden-vehiculo').value = '';
        document.getElementById('a2-orden-proveedor').value = '';
        document.getElementById('a2-orden-cantidad-pieza').value = '';
        document.getElementById('a2-orden-notas').value = '';
        document.getElementById('a2-cliente-placas-box').style.display = 'none';
        document.getElementById('a2-orden-cam-status').textContent = '';
        if (fileInput) fileInput.value = '';
        if (camInput) camInput.value = '';

        alert(`✅ Inspección ${folio} guardada como pendiente.`);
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
            listEl.innerHTML = `<p style="color:#94a3b8; text-align:center; padding:18px;">No hay órdenes de inspección en este filtro.</p>`;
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
                ? `<div style="font-size:11px; color:#fbbf24; margin-top:6px;">⏳ Pendiente: aún no se sube factura (PDF o foto).</div>`
                : comps.map(c => `
                    <div style="font-size:11px; background:#040811; border:1px solid #1e3a5f; border-radius:6px; padding:6px 8px; margin-top:6px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
                        <span>
                            📎 Proveedor: <strong>${esc(c.proveedor)}</strong>
                            ${c.numero_factura_proveedor ? ` • Factura #${esc(c.numero_factura_proveedor)}` : ''}
                            — Cantidad: <strong>${money(c.monto_pieza)}</strong>
                            ${c.es_credito ? `<span style="color:#f87171; font-weight:bold;"> [CRÉDITO / PENDIENTE: ${money(c.saldo_pendiente_proveedor)}]</span>` : ''}
                        </span>
                        ${c.archivo_url ? `<a href="${esc(c.archivo_url)}" target="_blank" rel="noopener" style="color:#38bdf8; text-decoration:underline;">Abrir PDF / Foto</a>` : '<span style="color:#94a3b8;">Sin archivo</span>'}
                    </div>
                `).join('');

            const estadoColor = o.estado === 'convertida' ? '#22c55e' : (o.estado === 'listo_para_facturar' ? '#38bdf8' : '#f59e0b');

            return `
                <div class="a2-panel">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
                        <div>
                            <strong style="color:#fff;">${esc(o.folio_inspeccion)}</strong>
                            <span style="margin-left:8px; color:#f87171; font-weight:bold;">${esc(o.placa || 'SIN PLACA')}</span>
                            <span style="margin-left:8px; color:#cbd5e1;">${esc(o.vehiculo || '')}</span>
                            ${o.vin ? `<div style="font-size:11px; color:#94a3b8;">VIN: ${esc(o.vin)}</div>` : ''}
                            <div style="font-size:11px; color:${estadoColor}; font-weight:bold; margin-top:3px;">Estado: ${esc(o.estado)}</div>
                        </div>
                        <div style="text-align:right; font-size:12px;">
                            <div>Gasto acumulado en piezas: <strong style="color:#38bdf8;">${money(totalPiezas)}</strong></div>
                        </div>
                    </div>
                    <div style="font-size:12px; color:#e2e8f0; margin-top:8px;">${esc(o.diagnostico_notas || 'Sin notas')}</div>
                    ${compsHtml}
                    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px;">
                        ${o.estado !== 'convertida' ? `
                            <button type="button" onclick="window.app2SubirComprobanteModal(${o.id})" class="btn-abonar-action">
                                📤 Subir Factura / Tomar Foto
                            </button>
                            <button type="button" onclick="window.app2ConvertirAFactura(${o.id})" class="btn-pay-action">
                                ✅ Convertir a Factura Normal
                            </button>
                        ` : `<span style="font-size:11px; color:#4ade80; font-weight:bold;">✓ Convertida a factura</span>`}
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
                <h3 style="margin:0 0 12px 0; color:#38bdf8;">📤 Subir Factura de Pieza (PDF o Foto)</h3>
                <div style="display:grid; gap:8px; margin-bottom:12px;">
                    <input type="text" id="a2-comp-proveedor" class="cal-input" placeholder="Proveedor al que se pidió (ej. AutoZone)" required>
                    <input type="text" id="a2-comp-factura" class="cal-input" placeholder="No. Factura proveedor (opcional)">
                    <input type="number" id="a2-comp-monto" class="cal-input" step="0.01" placeholder="Cantidad / monto de la factura ($)" required>
                    <label style="font-size:12px; display:flex; align-items:center; gap:6px; cursor:pointer;">
                        <input type="checkbox" id="a2-comp-credito"> ¿Crédito / Pendiente en la tienda?
                    </label>
                    <input type="date" id="a2-comp-venc" class="cal-input" title="Fecha de vencimiento (si es crédito)">
                    <label style="font-size:12px; color:#94a3b8;">Archivo (PDF o foto):</label>
                    <input type="file" id="a2-comp-file" accept=".pdf,image/*" class="cal-input">
                    <label style="font-size:12px; color:#fde68a; background:#040811; border:1px solid #f59e0b; padding:7px 10px; border-radius:6px; cursor:pointer; text-align:center;">
                        📷 Tomar Foto con Cámara (Teléfono)
                        <input type="file" id="a2-comp-camera" accept="image/*" capture="environment" style="display:none;" onchange="window.app2ShowCameraSelected('a2-comp-camera', 'a2-comp-cam-status')">
                    </label>
                    <span id="a2-comp-cam-status" style="font-size:11px; color:#4ade80;"></span>
                </div>
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                    <button type="button" class="timer-btn timer-btn-reset" onclick="document.getElementById('a2-upload-modal').style.display='none'">Cancelar</button>
                    <button type="button" class="btn-pay-action" onclick="window.app2GuardarComprobante(${ordenId})">Guardar Factura</button>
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
        const camInput = document.getElementById('a2-comp-camera');
        const file = (camInput && camInput.files && camInput.files[0]) || (fileInput && fileInput.files && fileInput.files[0]) || null;

        if (!proveedor || monto <= 0) return alert('Especifica el proveedor y la cantidad mayor a 0.');

        const up = file ? await uploadComprobanteFile(ordenId, file) : { path: null, url: null, type: null };
        const { error: insErr } = await supabase.from(TABLES.comprobantes).insert([{
            orden_id: ordenId,
            proveedor,
            numero_factura_proveedor: numFac || null,
            monto_pieza: monto,
            es_credito: esCredito,
            saldo_pendiente_proveedor: esCredito ? monto : 0,
            fecha_vencimiento: vencimiento,
            archivo_path: up.path,
            archivo_url: up.url,
            tipo_archivo: up.type
        }]);

        if (insErr) return alert('Error guardando factura: ' + insErr.message);

        if (esCredito) {
            await supabase.from(TABLES.movimientos).insert([{
                cuenta_id: null,
                fecha_movimiento: getTodayDate(),
                mes_cierre: getCurrentMonthKey(),
                concepto: `Pieza a crédito (Orden #${ordenId}) ${numFac ? '- Fac ' + numFac : ''}`.trim(),
                proveedor,
                monto,
                monto_pagado: 0,
                estado_pago: 'credito_pendiente',
                referencia_orden_id: ordenId,
                notas: JSON.stringify({ categoria: 'credito_proveedor', naturaleza: 'COSTO', frecuencia: 'VARIABLE', vencimiento })
            }]);
        }

        await supabase.from(TABLES.ordenes).update({ estado: 'listo_para_facturar' }).eq('id', ordenId);
        document.getElementById('a2-upload-modal').style.display = 'none';
        alert('✅ Factura guardada.');
        await window.app2CargarOrdenes();
    };

    window.app2ConvertirAFactura = async function (ordenId) {
        const supabase = db();
        if (!supabase) return;

        const { data: orden } = await supabase.from(TABLES.ordenes).select('*').eq('id', ordenId).single();
        if (!orden) return alert('Orden no encontrada.');
        if (!confirm(`¿Convertir ${orden.folio_inspeccion} a factura normal?`)) return;

        hideAllApp2Screens();
        if (orden.cliente_id && typeof window.startInvoiceForClient === 'function') {
            window.startInvoiceForClient(orden.cliente_id, 'paid');
        } else if (typeof window.showScreen === 'function') {
            window.showScreen('invoice-content');
        }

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

        await supabase.from(TABLES.ordenes).update({ estado: 'convertida' }).eq('id', ordenId);
    };

    /* ------------------------------------------------------------------------
       3. CONTABILIDAD MENSUAL (2 COLUMNAS + EDITAR / ELIMINAR + LIMPIAR)
       ------------------------------------------------------------------------ */
    window.openApp2ContabilidadScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-contabilidad-screen');
        poblarCategoriasContabilidad();
        window.app2ActualizarGuiaCategoria();
        await window.app2CargarContabilidad();
    };

    function poblarCategoriasContabilidad() {
        const sel = document.getElementById('a2-mov-categoria');
        if (!sel) return;
        sel.innerHTML = EXPENSE_CATEGORIES.map(cat =>
            `<option value="${cat.id}">${esc(cat.label)} — [${cat.naturaleza} / ${cat.frecuencia}]</option>`
        ).join('');
    }

    window.app2ActualizarGuiaCategoria = function () {
        const sel = document.getElementById('a2-mov-categoria');
        const guide = document.getElementById('a2-categoria-guide');
        if (!sel || !guide) return;
        const meta = getCategoryMeta(sel.value);
        guide.innerHTML = `<strong>${esc(meta.label)}:</strong> ${esc(meta.guide)} ` +
            `<span class="a2-pill">${meta.naturaleza}</span> ` +
            `<span class="a2-pill ${meta.frecuencia === 'FIJO' ? 'a2-pill-fixed' : 'a2-pill-var'}">${meta.frecuencia}</span>`;
    };

    window.app2AplicarClasificador = function () {
        const input = document.getElementById('a2-helper-input');
        const res = document.getElementById('a2-helper-result');
        const sel = document.getElementById('a2-mov-categoria');
        if (!input || !res || !sel) return;

        const txt = input.value.trim();
        if (!txt) return alert('Escribe qué vas a registrar para detectarlo.');

        const catId = inferCategoryFromHelper(txt);
        const meta = getCategoryMeta(catId);
        sel.value = catId;
        window.app2ActualizarGuiaCategoria();

        res.innerHTML = `Detectado: <strong>${esc(meta.label)}</strong> → <strong>${meta.naturaleza}</strong> / <strong>${meta.frecuencia}</strong>. ` +
            `<em>Tip:</em> ${esc(meta.guide)}`;
    };

    window.app2LimpiarFormContabilidad = function () {
        app2EditingMovId = null;
        const helper = document.getElementById('a2-helper-input');
        const prov = document.getElementById('a2-mov-proveedor');
        const monto = document.getElementById('a2-mov-monto');
        const concepto = document.getElementById('a2-mov-concepto');
        const estado = document.getElementById('a2-mov-estado');
        const fecha = document.getElementById('a2-mov-fecha');
        const title = document.getElementById('a2-form-mov-title');
        const btnSave = document.getElementById('a2-btn-guardar-mov');
        const btnCancel = document.getElementById('a2-btn-cancelar-edit');

        if (helper) helper.value = '';
        if (prov) prov.value = '';
        if (monto) monto.value = '';
        if (concepto) concepto.value = '';
        if (estado) estado.value = 'pagado';
        if (fecha) fecha.value = getTodayDate();
        if (title) title.textContent = '+ Registro diario de gastos del taller';
        if (btnSave) btnSave.textContent = '+ Sumar al día / mes';
        if (btnCancel) btnCancel.style.display = 'none';
    };

    function parseMovMeta(mov) {
        let parsed = {};
        if (mov && mov.notas) {
            try {
                const obj = JSON.parse(mov.notas);
                if (obj && typeof obj === 'object') parsed = obj;
            } catch (e) {}
        }
        const cat = getCategoryMeta(parsed.categoria || inferCategoryFromHelper(mov.concepto || ''));
        return {
            categoriaId: cat.id,
            categoriaLabel: cat.label,
            naturaleza: parsed.naturaleza || cat.naturaleza,
            frecuencia: parsed.frecuencia || cat.frecuencia
        };
    }

    window.app2GuardarMovimiento = async function () {
        const supabase = db();
        if (!supabase) return;

        const fecha = document.getElementById('a2-mov-fecha')?.value || getTodayDate();
        const mesCierre = fecha.slice(0, 7);
        const catId = document.getElementById('a2-mov-categoria')?.value || 'otros_servicios';
        const meta = getCategoryMeta(catId);
        const proveedor = (document.getElementById('a2-mov-proveedor')?.value || '').trim();
        const monto = parseFloat(document.getElementById('a2-mov-monto')?.value) || 0;
        const estadoPago = document.getElementById('a2-mov-estado')?.value || 'pagado';
        const concepto = (document.getElementById('a2-mov-concepto')?.value || '').trim() || meta.label;

        if (monto <= 0) return alert('Ingresa un monto mayor a 0.');

        const payload = {
            fecha_movimiento: fecha,
            mes_cierre: mesCierre,
            concepto,
            proveedor: proveedor || null,
            monto,
            monto_pagado: estadoPago === 'pagado' ? monto : 0,
            estado_pago: estadoPago,
            fecha_pago: estadoPago === 'pagado' ? new Date().toISOString() : null,
            notas: JSON.stringify({
                categoria: meta.id,
                naturaleza: meta.naturaleza,
                frecuencia: meta.frecuencia,
                texto: concepto
            })
        };

        if (app2EditingMovId) {
            const { error } = await supabase.from(TABLES.movimientos).update(payload).eq('id', app2EditingMovId);
            if (error) return alert('Error actualizando: ' + error.message);
        } else {
            const { error } = await supabase.from(TABLES.movimientos).insert([{ cuenta_id: null, ...payload }]);
            if (error) return alert('Error guardando: ' + error.message);
        }

        document.getElementById('a2-conta-mes').value = mesCierre;
        window.app2LimpiarFormContabilidad();
        await window.app2CargarContabilidad();
    };

    window.app2EditarMovimiento = function (movJson) {
        try {
            const m = JSON.parse(decodeURIComponent(movJson));
            const meta = parseMovMeta(m);
            app2EditingMovId = m.id;
            document.getElementById('a2-mov-fecha').value = m.fecha_movimiento || getTodayDate();
            document.getElementById('a2-mov-categoria').value = meta.categoriaId;
            window.app2ActualizarGuiaCategoria();
            document.getElementById('a2-mov-proveedor').value = m.proveedor || '';
            document.getElementById('a2-mov-monto').value = m.monto || '';
            document.getElementById('a2-mov-estado').value = m.estado_pago || 'pagado';
            document.getElementById('a2-mov-concepto').value = m.concepto || '';
            document.getElementById('a2-form-mov-title').textContent = `✏️ Editando movimiento #${m.id}`;
            document.getElementById('a2-btn-guardar-mov').textContent = '💾 Guardar cambios';
            document.getElementById('a2-btn-cancelar-edit').style.display = 'inline-block';
        } catch (e) {}
    };

    window.app2EliminarMovimiento = async function (movId) {
        const supabase = db();
        if (!supabase) return;
        if (!confirm('¿Seguro que deseas eliminar este movimiento de contabilidad?')) return;
        const { error } = await supabase.from(TABLES.movimientos).delete().eq('id', movId);
        if (error) return alert('Error eliminando: ' + error.message);
        if (app2EditingMovId === movId) window.app2LimpiarFormContabilidad();
        await window.app2CargarContabilidad();
    };

    window.app2MarcarMovimientoPagado = async function (movId, montoTotal) {
        const supabase = db();
        if (!supabase) return;
        if (!confirm('¿Marcar este movimiento como PAGADO?')) return;
        const { error } = await supabase
            .from(TABLES.movimientos)
            .update({ estado_pago: 'pagado', monto_pagado: montoTotal, fecha_pago: new Date().toISOString() })
            .eq('id', movId);
        if (error) return alert('Error: ' + error.message);
        await window.app2CargarContabilidad();
    };

    function calcularIngresosYGananciaMes(mes) {
        const clients = getClientsSafe();
        const marks = getProfitMarks();
        let facturado = 0;
        let gananciaMarcada = 0;

        clients.forEach(c => {
            (c.invoices || []).forEach(inv => {
                if (!inv || inv.archived || inv.docMode === 'inspection') return;
                if (extractMonthKey(inv.paidAt || inv.date) === mes) {
                    const total = parseFloat(String(inv.totalDue || '0').replace(/[^0-9.-]+/g, '')) || 0;
                    facturado += total;
                    const markKey = `${c.id}_${inv.id}`;
                    if (marks[markKey] !== undefined) gananciaMarcada += Number(marks[markKey]) || 0;
                }
            });
        });

        return { facturado, gananciaMarcada };
    }

    window.app2CargarContabilidad = async function () {
        const supabase = db();
        const mes = document.getElementById('a2-conta-mes')?.value || getCurrentMonthKey();
        const metaGanancia = parseFloat(document.getElementById('a2-meta-ganancia')?.value) || 0;
        const kpisEl = document.getElementById('a2-conta-kpis');
        const invEl = document.getElementById('a2-inventario-resumen');
        const listEl = document.getElementById('a2-movimientos-list');
        if (!supabase || !kpisEl || !invEl || !listEl) return;

        const { data: movs, error } = await supabase
            .from(TABLES.movimientos)
            .select('*')
            .eq('mes_cierre', mes)
            .order('fecha_movimiento', { ascending: false });

        if (error) {
            listEl.innerHTML = `<p style="color:#ff6b6b;">Error: ${esc(error.message)}</p>`;
            return;
        }

        const rows = movs || [];
        let fijos = 0, variables = 0, costos = 0, gastos = 0, creditosPendientes = 0;
        const byCat = {};

        rows.forEach(m => {
            const meta = parseMovMeta(m);
            const amt = Number(m.monto) || 0;
            if (meta.frecuencia === 'FIJO') fijos += amt; else variables += amt;
            if (meta.naturaleza === 'COSTO') costos += amt; else gastos += amt;
            if (m.estado_pago !== 'pagado') creditosPendientes += Math.max(0, amt - (Number(m.monto_pagado) || 0));

            if (!byCat[meta.categoriaId]) {
                byCat[meta.categoriaId] = { label: meta.categoriaLabel, naturaleza: meta.naturaleza, frecuencia: meta.frecuencia, total: 0, count: 0 };
            }
            byCat[meta.categoriaId].total += amt;
            byCat[meta.categoriaId].count += 1;
        });

        const { facturado, gananciaMarcada } = calcularIngresosYGananciaMes(mes);
        kpisEl.innerHTML = `
            <div class="a2-kpi-card"><div class="a2-kpi-label">Gastos fijos mes</div><div class="a2-kpi-val" style="color:#fde68a;">${money(fijos)}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Variables / costos</div><div class="a2-kpi-val">${money(variables)}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Meta a generar</div><div class="a2-kpi-val" style="color:#4ade80;">${money(fijos + metaGanancia)}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Facturado / Ganancia</div><div class="a2-kpi-val">${money(facturado)} / <span style="color:#4ade80;">${money(gananciaMarcada)}</span></div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Créditos / Pendientes</div><div class="a2-kpi-val" style="color:#f87171;">${money(creditosPendientes)}</div></div>
        `;

        const catRows = Object.values(byCat).map(c => `
            <tr>
                <td>${esc(c.label)}</td>
                <td><span class="a2-pill">${esc(c.naturaleza)}</span></td>
                <td><span class="a2-pill ${c.frecuencia === 'FIJO' ? 'a2-pill-fixed' : 'a2-pill-var'}">${esc(c.frecuencia)}</span></td>
                <td>${c.count}</td>
                <td style="text-align:right; font-weight:bold;">${money(c.total)}</td>
            </tr>
        `).join('');

        invEl.innerHTML = `
            <div style="font-size:12px; color:#bae6fd; margin-bottom:8px;">
                Gastos: <strong>${money(gastos)}</strong> • Costos: <strong>${money(costos)}</strong> • Total: <strong>${money(fijos + variables)}</strong>
            </div>
            <table class="a2-table">
                <thead>
                    <tr><th>Apartado</th><th>Tipo</th><th>Frecuencia</th><th>Mov.</th><th style="text-align:right;">Total</th></tr>
                </thead>
                <tbody>${catRows || '<tr><td colspan="5" style="text-align:center; color:#94a3b8;">Sin datos en este mes</td></tr>'}</tbody>
            </table>
        `;

        listEl.innerHTML = rows.length === 0
            ? `<p style="color:#94a3b8; text-align:center; padding:12px;">Sin movimientos en ${esc(mes)}.</p>`
            : rows.map(m => {
                const meta = parseMovMeta(m);
                const pend = m.estado_pago !== 'pagado';
                const encoded = encodeURIComponent(JSON.stringify(m));
                return `
                    <div style="background:#040811; border:1px solid #163252; border-radius:8px; padding:10px; margin-bottom:8px;">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
                            <div>
                                <strong style="color:#fff;">${esc(m.concepto)}</strong>
                                <span class="a2-pill" style="margin-left:5px;">${meta.naturaleza}</span>
                                <span class="a2-pill ${meta.frecuencia === 'FIJO' ? 'a2-pill-fixed' : 'a2-pill-var'}">${meta.frecuencia}</span>
                                <div style="font-size:11px; color:#94a3b8; margin-top:3px;">
                                    ${esc(m.fecha_movimiento)} • ${esc(meta.categoriaLabel)} ${m.proveedor ? `• Prov: ${esc(m.proveedor)}` : ''}
                                </div>
                            </div>
                            <strong style="color:${pend ? '#f87171' : '#4ade80'};">${money(m.monto)}</strong>
                        </div>
                        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">
                            ${pend ? `<button type="button" class="a2-btn-sm" style="background:#059669; color:#fff;" onclick="window.app2MarcarMovimientoPagado(${m.id}, ${Number(m.monto)})">✓ Pagado</button>` : ''}
                            <button type="button" class="a2-btn-sm" style="background:#0284c7; color:#fff;" onclick="window.app2EditarMovimiento('${encoded}')">✏️ Editar</button>
                            <button type="button" class="a2-btn-sm" style="background:#dc2626; color:#fff;" onclick="window.app2EliminarMovimiento(${m.id})">🗑️ Eliminar</button>
                        </div>
                    </div>
                `;
            }).join('');
    };

    /* ------------------------------------------------------------------------
       4. HISTORIAL INTERNO TALLER (ORDENADO EN BOTONES POR MES)
       ------------------------------------------------------------------------ */
    window.openApp2HistorialScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-historial-screen');
        await window.app2CargarHistorial();
    };

    window.app2SetHistMonth = function (monthKey) {
        app2HistMonthFilter = monthKey || 'ALL';
        window.app2CargarHistorial();
    };

    window.app2MarcarGananciaRecibo = function (markKey, totalRef) {
        const marks = getProfitMarks();
        const current = marks[markKey] !== undefined ? Number(marks[markKey]) : 0;
        const input = prompt(`Total de referencia: ${money(totalRef)}\n¿Cuánto de este recibo deseas marcar como GANANCIA ($)?`, String(current));
        if (input === null) return;
        const val = parseFloat(input);
        if (isNaN(val) || val < 0) return alert('Ingresa un monto válido.');
        marks[markKey] = Number(val.toFixed(2));
        saveProfitMarks(marks);
        window.app2CargarHistorial();
    };

    window.app2CargarHistorial = async function () {
        const listEl = document.getElementById('a2-historial-list');
        const sumEl = document.getElementById('a2-hist-profit-summary');
        const tabsEl = document.getElementById('a2-hist-month-tabs');
        if (!listEl || !sumEl || !tabsEl) return;

        const q = (document.getElementById('a2-hist-buscar')?.value || '').toLowerCase().trim();
        const clients = getClientsSafe();
        const marks = getProfitMarks();

        const registros = [];
        const monthsSet = new Set();

        clients.forEach(c => {
            (c.invoices || []).forEach(inv => {
                if (!inv || inv.archived || inv.docMode === 'inspection') return;
                const monthKey = extractMonthKey(inv.paidAt || inv.date);
                monthsSet.add(monthKey);
                const total = parseFloat(String(inv.totalDue || '0').replace(/[^0-9.-]+/g, '')) || 0;
                const key = `${c.id}_${inv.id}`;
                const profit = marks[key] !== undefined ? Number(marks[key]) : null;
                registros.push({ client: c, inv, total, key, profit, monthKey });
            });
        });

        const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));
        tabsEl.innerHTML = [`<button type="button" class="a2-month-btn ${app2HistMonthFilter === 'ALL' ? 'active' : ''}" onclick="window.app2SetHistMonth('ALL')">Todos</button>`]
            .concat(sortedMonths.map(mk => `
                <button type="button" class="a2-month-btn ${app2HistMonthFilter === mk ? 'active' : ''}" onclick="window.app2SetHistMonth('${esc(mk)}')">
                    📅 ${esc(formatMonthLabel(mk))}
                </button>
            `)).join('');

        const filtrados = registros.filter(r => {
            if (app2HistMonthFilter !== 'ALL' && r.monthKey !== app2HistMonthFilter) return false;
            if (!q) return true;
            const plate = String(r.inv.carDetails?.plate || '').toLowerCase();
            const folio = `inv-${String(r.inv.id).padStart(4, '0')}`;
            return String(r.client.name || '').toLowerCase().includes(q) || plate.includes(q) || folio.includes(q);
        });

        const totalFacturado = filtrados.reduce((s, r) => s + r.total, 0);
        const totalGanancia = filtrados.reduce((s, r) => s + (r.profit || 0), 0);
        const marcadosCount = filtrados.filter(r => r.profit !== null).length;

        sumEl.innerHTML = `
            <div class="a2-kpi-card"><div class="a2-kpi-label">Recibos (${esc(formatMonthLabel(app2HistMonthFilter))})</div><div class="a2-kpi-val">${filtrados.length}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Marcados con ganancia</div><div class="a2-kpi-val">${marcadosCount}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Total cobrado</div><div class="a2-kpi-val">${money(totalFacturado)}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Ganancia marcada</div><div class="a2-kpi-val" style="color:#4ade80;">${money(totalGanancia)}</div></div>
        `;

        if (filtrados.length === 0) {
            listEl.innerHTML = `<p style="color:#94a3b8; text-align:center; padding:16px;">No hay recibos en este mes.</p>`;
            return;
        }

        listEl.innerHTML = filtrados.map(r => {
            const plate = r.inv.carDetails?.plate || 'SIN PLACA';
            const folio = `INV-${String(r.inv.id).padStart(4, '0')}`;
            const profitText = r.profit !== null
                ? `<span style="color:#4ade80; font-weight:bold;">Ganancia: ${money(r.profit)}</span>`
                : `<span style="color:#fbbf24;">Sin marcar ganancia</span>`;
            return `
                <div class="a2-panel" style="padding:10px 12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div>
                        <strong style="color:#fff;">${folio}</strong> — ${esc(r.client.name)} <span style="color:#f87171;">[${esc(plate)}]</span>
                        <div style="font-size:11px; color:#94a3b8; margin-top:2px;">
                            Fecha: ${esc(r.inv.paidAt || r.inv.date || '')} • Total: <strong>${money(r.total)}</strong> • ${profitText}
                        </div>
                    </div>
                    <button type="button" class="btn-pay-action" onclick="window.app2MarcarGananciaRecibo('${esc(r.key)}', ${r.total})">
                        💰 Marcar ganancia
                    </button>
                </div>
            `;
        }).join('');
    };

    /* ------------------------------------------------------------------------
       5. UTILIDADES CALENDARIO Y EMAIL EN SUPABASE
       ------------------------------------------------------------------------ */
    window.app2SyncCalendarioDesdeSupabase = async function () {
        const supabase = db();
        if (!supabase) return [];
        const { data, error } = await supabase.from(TABLES.calendario).select('*').order('fecha', { ascending: true });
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
            .insert([{ fecha: ev.date, hora: ev.time || '09:00', titulo: ev.title, completado: Boolean(ev.done) }])
            .select()
            .single();
        if (error) return null;
        return data;
    };

    window.app2ActualizarEmailClienteSupabase = async function (clientId, email) {
        const supabase = db();
        if (!supabase || !clientId) return false;
        const { error } = await supabase
            .from(TABLES.clientes)
            .update({ email: String(email || '').trim() || null })
            .eq('id', Number(clientId));
        return !error;
    };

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
