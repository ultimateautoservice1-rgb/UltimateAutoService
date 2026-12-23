/* ============================================================================
   ULTIMATE AUTO SERVICE — app2.js (Módulo Complementario)
   - Flujo 1: Diagnóstico / Inspección y Piezas Externas (PDF / Foto)
   - Flujo 2: Contabilidad Mensual con calendario, clasificación GASTO/COSTO
             y FIJO/VARIABLE, edición/eliminación y control de pagos
   - Flujo 3: Historial Interno Taller (Perfil cliente -> Carros -> Facturas)
   - Ganancias dentro del visor al abrir el recibo + vista clara de archivos
   - Edición de recibos funcional + botón "Move to Archive" visible al editar
   - Retroceso funcional en Visor (← Back) y Editor (← Cancel & Back)
   ============================================================================ */

(function () {
    'use strict';

    const STORAGE_BUCKET = 'comprobantes-piezas';
    const PROFIT_MARKS_KEY = 'ultimateAutoApp2ProfitMarks';
    const PAID_LOG_KEY = 'ultimateAutoApp2PaidLog';
    const PENDING_DRAFT_KEY = 'ultimateAutoApp2PendingInvoiceDraft';
    const PENDING_ORDER_MAP_KEY = 'ultimateAutoApp2PendingOrderByFolio';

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

    const MONTH_SHORT_ES = [
        'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
        'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'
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
            guide: 'Recolección de basura, alarmas, software/suscripciones, limpieza o cuotas bancarias.'
        },
        {
            id: 'seguros_licencias',
            label: 'Seguros y licencias',
            naturaleza: 'GASTO',
            frecuencia: 'FIJO',
            guide: 'Seguro de garage/taller, permisos municipales, licencias o renovación de placas.'
        },
        {
            id: 'nomina_ayudantes',
            label: 'Sueldos y salarios',
            naturaleza: 'COSTO',
            frecuencia: 'FIJO',
            guide: 'Pagos a trabajadores, mecánicos, técnicos, ayudantes o personal operativo.'
        },
        {
            id: 'piezas_materiales',
            label: 'Piezas, filtros y consumibles',
            naturaleza: 'COSTO',
            frecuencia: 'VARIABLE',
            guide: 'Filtros, aceites, trapos, solventes, tornillería o refacciones compradas.'
        },
        {
            id: 'herramienta_equipo',
            label: 'Herramienta y equipo',
            naturaleza: 'COSTO',
            frecuencia: 'VARIABLE',
            guide: 'Scanner, dados, gatos, compresor o equipo.'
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
    const app2ExpandedClients = new Set();
    const app2ExpandedPlates = new Set();
    let app2OrdenesCache = [];
    let app2ComprobantesCache = [];
    let app2ReturnScreen = 'main-menu';
    let app2ActiveInvoiceCtx = null;
    let app2ViewerBackScreen = 'client-history-screen';
    let app2SuppressCancelConfirm = false;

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

    function compareAZ(a, b) {
        return String(a || '').trim().localeCompare(String(b || '').trim(), 'en', { sensitivity: 'base' });
    }

    function normalizeClientKey(name) {
        return String(name || 'Sin cliente')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');
    }

    function normalizePlate(plate) {
        return String(plate || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    }

    function getCurrentMonthKey() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    function getTodayDate() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function shiftMonthKey(monthKey, deltaMonths) {
        const parts = String(monthKey || getCurrentMonthKey()).split('-');
        const y = parseInt(parts[0], 10) || new Date().getFullYear();
        const m = (parseInt(parts[1], 10) || 1) - 1 + deltaMonths;
        const d = new Date(y, m, 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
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
        const idx = parseInt(parts[1], 10) - 1;
        return `${MONTH_NAMES_ES[idx] || parts[1]} ${parts[0]}`;
    }

    function formatMonthShort(key) {
        const [y, m] = String(key || '').split('-');
        const idx = (parseInt(m, 10) || 1) - 1;
        return `${MONTH_SHORT_ES[idx] || m} ${String(y || '').slice(-2)}`;
    }

    function getClientsSafe() {
        try {
            if (typeof window.loadClients === 'function') {
                return window.loadClients();
            }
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

    function getPaidLog() {
        try {
            const raw = localStorage.getItem(PAID_LOG_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    function recordPaidLog(entry) {
        const log = getPaidLog();
        log.unshift(entry);
        try {
            localStorage.setItem(PAID_LOG_KEY, JSON.stringify(log.slice(0, 300)));
        } catch (e) {}
    }

    function getPendingOrderMap() {
        try {
            const raw = localStorage.getItem(PENDING_ORDER_MAP_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function setPendingOrderForFolio(folio, orderId) {
        const map = getPendingOrderMap();
        map[String(folio)] = Number(orderId);
        try {
            localStorage.setItem(PENDING_ORDER_MAP_KEY, JSON.stringify(map));
        } catch (e) {}
    }

    function getNextInvoiceFolioSafe() {
        try {
            if (typeof window.getInvoiceNumber === 'function') {
                const n = parseInt(window.getInvoiceNumber(), 10);
                if (!isNaN(n) && n > 0 && n < 100000) {
                    return `INV-${String(n).padStart(4, '0')}`;
                }
            }
        } catch (e) {}

        let maxId = 0;
        getClientsSafe().forEach(c => {
            (c.invoices || []).forEach(inv => {
                const num = parseInt(inv?.id, 10);
                if (!isNaN(num) && num > maxId && num < 100000) maxId = num;
            });
        });
        const stored = parseInt(localStorage.getItem('lastInvoiceNumber') || '1', 10);
        const nextNum = Math.max(1, isNaN(stored) ? 1 : stored, maxId + 1);
        return `INV-${String(nextNum).padStart(4, '0')}`;
    }

    function inferCategoryFromHelper(text) {
        const t = String(text || '').toLowerCase();
        if (t.includes('renta') || t.includes('alquiler') || t.includes('local')) return 'renta_taller';
        if (t.includes('luz') || t.includes('agua') || t.includes('gas') || t.includes('internet')) return 'servicios_basicos';
        if (t.includes('seguro') || t.includes('licencia') || t.includes('permiso')) return 'seguros_licencias';
        if (
            t.includes('sueldo') || t.includes('salario') || t.includes('trabajador') ||
            t.includes('ayudante') || t.includes('nomina') || t.includes('nómina') ||
            t.includes('mecanico') || t.includes('mecánico')
        ) return 'nomina_ayudantes';
        if (t.includes('scanner') || t.includes('herramienta') || t.includes('gato') || t.includes('compresor')) return 'herramienta_equipo';
        if (t.includes('fiado') || t.includes('credito') || t.includes('crédito') || t.includes('pendiente')) return 'credito_proveedor';
        if (t.includes('filtro') || t.includes('aceite') || t.includes('pieza') || t.includes('freno')) return 'piezas_materiales';
        return 'otros_servicios';
    }

    function getCategoryMeta(catId) {
        return EXPENSE_CATEGORIES.find(c => c.id === catId) || EXPENSE_CATEGORIES[2];
    }

    function getFileDisplayName(path, fallback) {
        if (!path) return fallback || 'Archivo adjunto';
        const parts = String(path).split('/');
        const raw = parts[parts.length - 1] || fallback || 'Archivo adjunto';
        return raw.replace(/^\d{10,}_/, '');
    }

    function isPdfFile(tipo, pathOrUrl) {
        const t = String(tipo || '').toLowerCase();
        const u = String(pathOrUrl || '').toLowerCase();
        return t.includes('pdf') || u.includes('.pdf');
    }

    function isImageFile(tipo, pathOrUrl) {
        const t = String(tipo || '').toLowerCase();
        const u = String(pathOrUrl || '').toLowerCase();
        return t.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif)(\?|$)/i.test(u);
    }

    function hideAllApp2Screens() {
        ['app2-piezas-screen', 'app2-contabilidad-screen', 'app2-historial-screen'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.remove('active');
                el.style.display = 'none';
            }
        });
    }

    function hideViewerAndEditor() {
        const viewerArea = document.getElementById('viewer-content-area');
        if (viewerArea) viewerArea.style.display = 'none';
        const viewerScreen = viewerArea ? viewerArea.closest('.screen') : null;
        if (viewerScreen) {
            viewerScreen.classList.remove('active');
            viewerScreen.style.display = 'none';
        }
        const editorScreen = document.getElementById('invoice-content');
        if (editorScreen) {
            editorScreen.classList.remove('active');
            editorScreen.style.display = 'none';
        }
    }

    function showApp2Screen(screenId) {
        app2ReturnScreen = screenId;
        hideViewerAndEditor();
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

    function revealViewerContainer() {
        const viewerArea = document.getElementById('viewer-content-area');
        if (!viewerArea) return null;
        const screenEl = viewerArea.closest('.screen');
        document.querySelectorAll('.screen').forEach(s => {
            if (s !== screenEl) {
                s.classList.remove('active');
                s.style.display = 'none';
            }
        });
        if (screenEl) {
            screenEl.classList.add('active');
            screenEl.style.display = 'block';
        }
        viewerArea.style.display = 'block';
        return screenEl;
    }

    function syncArchiveButtonForEditing() {
        const archiveBtn = document.getElementById('archive-invoice-btn');
        if (!archiveBtn) return;
        const hasEditId = window.editingInvoiceId !== null && window.editingInvoiceId !== undefined;
        const hasClient = Boolean(window.currentClient && window.currentClient.id);
        archiveBtn.style.display = (hasEditId && hasClient) ? 'inline-block' : 'none';
    }

    function populateInvoiceEditorFromData(inv, client) {
        if (!inv) return;
        const setVal = (id, v) => {
            const el = document.getElementById(id);
            if (el) {
                el.value = v || '';
                el.disabled = false;
                el.readOnly = false;
            }
        };

        const folioEl = document.getElementById('invoiceNumberDisplay');
        if (folioEl) {
            const prefix = inv.docMode === 'inspection' ? 'INS-' : 'INV-';
            folioEl.textContent = prefix + String(inv.id || 0).padStart(4, '0');
        }
        if (inv.date) setVal('currentDateInput', inv.date);

        const det = inv.carDetails || {};
        setVal('car-year', det.year || '');
        setVal('car-make', det.make || '');
        setVal('car-model', det.model || '');
        setVal('car-mileage', det.mileage || '');
        setVal('car-plate', det.plate || '');
        setVal('car-vin', det.vin || '');
        setVal('customer-name', inv.customerName || client?.name || '');
        setVal('customer-phone', inv.customerPhone || client?.phone || '');
        setVal('customer-license', inv.customerLicense || '');

        const wBox = document.getElementById('warranty-warranted');
        const nwBox = document.getElementById('warranty-not-warranted');
        if (wBox) { wBox.disabled = false; wBox.checked = inv.warranty === 'Warranted'; }
        if (nwBox) { nwBox.disabled = false; nwBox.checked = inv.warranty === 'Not Warranted'; }

        const tbody = document.querySelector('#itemsTable tbody');
        if (tbody && Array.isArray(inv.items) && inv.items.length > 0 && tbody.children.length === 0) {
            tbody.innerHTML = '';
            inv.items.forEach((item, idx) => {
                const costNum = parseFloat(String(item.cost || '0').replace(/[^0-9.-]+/g, '')) || 0;
                const tr = document.createElement('tr');
                tr.setAttribute('data-total', costNum.toFixed(2));
                tr.setAttribute('data-taxable', item.taxable ? 'true' : 'false');
                tr.innerHTML = `
                    <td class="text-center">${idx + 1}</td>
                    <td class="item-desc-cell" data-raw-desc="${esc(item.description || '')}">
                        <div class="editable-desc-area" contenteditable="true" spellcheck="false">${esc(item.description || '').replace(/\n/g, '<br>')}</div>
                        ${item.taxable ? ' <span class="inline-tax-badge" style="font-size:10px; color:#007bff; font-weight:bold;">[TAX]</span>' : ''}
                    </td>
                    <td class="text-right">
                        <span class="print-only-price">${money(costNum)}</span>
                        <input type="number" class="inline-price-input no-print" step="0.01" min="0" value="${costNum.toFixed(2)}" oninput="window.updateRowPriceInline && window.updateRowPriceInline(this)">
                    </td>
                    <td class="text-center no-print"><span class="delete-btn" onclick="window.deleteItem && window.deleteItem(this)">X</span></td>
                `;
                tbody.appendChild(tr);
            });
            if (typeof window.calculateTotals === 'function') {
                window.calculateTotals();
            }
        }
    }

    /* --- NAVEGACIÓN / RETROCESO SEGURO --- */
    window.app2BackToMenu = function () {
        window.editingInvoiceId = null;
        app2ActiveInvoiceCtx = null;
        hideAllApp2Screens();
        hideViewerAndEditor();
        document.querySelectorAll('.screen').forEach(s => {
            s.classList.remove('active');
            s.style.display = '';
        });
        if (typeof window.showScreen === 'function') {
            window.showScreen('main-menu');
        } else {
            const menu = document.getElementById('main-menu');
            if (menu) menu.classList.add('active');
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.app2RetrocederDesdeVisor = function () {
        const target = app2ViewerBackScreen || app2ReturnScreen || 'client-history-screen';
        window.currentlyViewedInvoice = null;
        app2ActiveInvoiceCtx = null;
        hideViewerAndEditor();

        if (target && target.startsWith('app2-')) {
            showApp2Screen(target);
            if (target === 'app2-historial-screen') window.app2CargarHistorial();
            if (target === 'app2-piezas-screen') window.app2CargarOrdenes();
            if (target === 'app2-contabilidad-screen') window.app2CargarContabilidad();
            return;
        }

        hideAllApp2Screens();
        document.querySelectorAll('.screen').forEach(s => {
            s.classList.remove('active');
            s.style.display = 'none';
        });

        const dest = document.getElementById(target) || document.getElementById('client-history-screen') || document.getElementById('main-menu');
        if (dest) {
            dest.classList.add('active');
            dest.style.display = 'block';
            if (dest.id === 'client-history-screen' && typeof window.renderClientHistory === 'function') {
                window.renderClientHistory();
            }
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.app2RetrocederDesdeEditor = function (skipConfirm) {
        if (!skipConfirm && !app2SuppressCancelConfirm) {
            const ok = confirm('Are you sure you want to cancel? All unsaved data will be lost.');
            if (!ok) return;
        }
        window.editingInvoiceId = null;
        hideViewerAndEditor();

        if (app2ActiveInvoiceCtx && app2ReturnScreen === 'app2-historial-screen') {
            app2ActiveInvoiceCtx = null;
            showApp2Screen('app2-historial-screen');
            window.app2CargarHistorial();
            return;
        }

        app2ActiveInvoiceCtx = null;
        if (app2ReturnScreen && app2ReturnScreen.startsWith('app2-')) {
            showApp2Screen(app2ReturnScreen);
            return;
        }

        hideAllApp2Screens();
        document.querySelectorAll('.screen').forEach(s => {
            s.classList.remove('active');
            s.style.display = 'none';
        });
        const hist = document.getElementById('client-history-screen') || document.getElementById('main-menu');
        if (hist) {
            hist.classList.add('active');
            hist.style.display = 'block';
            if (hist.id === 'client-history-screen' && typeof window.renderClientHistory === 'function') {
                window.renderClientHistory();
            }
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    function injectApp2Styles() {
        if (document.getElementById('app2-inspection-styles')) return;
        const style = document.createElement('style');
        style.id = 'app2-inspection-styles';
        style.textContent = `
            .invoice-box, .app-container, #app-container { max-width: 1360px !important; }
            .a2-panel {
                background: #081224;
                border: 1px solid #0284c7;
                border-radius: 10px;
                padding: 14px;
                margin-bottom: 14px;
                box-shadow: 0 0 14px rgba(0, 195, 255, 0.16);
            }
            .a2-book-frame {
                background: #061021;
                border: 2px solid #00d4ff;
                border-radius: 14px;
                padding: 14px;
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
                gap: 0;
            }
            .a2-book-sheet {
                background: #081429;
                padding: 16px;
                border-radius: 10px;
            }
            .a2-book-sheet + .a2-book-sheet {
                border-left: 3px dashed rgba(56, 189, 248, 0.45);
            }
            @media (max-width: 820px) {
                .a2-book-sheet + .a2-book-sheet {
                    border-left: none;
                    border-top: 3px dashed rgba(56, 189, 248, 0.45);
                    margin-top: 12px;
                    padding-top: 16px;
                }
            }
            .a2-cal-bar {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
                background: #040811;
                border: 1px solid #1e3a5f;
                border-radius: 10px;
                padding: 10px 12px;
                margin-bottom: 12px;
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
                grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
                gap: 10px;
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
            .a2-kpi-label { font-size: 11px; color: #94a3b8; text-transform: uppercase; }
            .a2-kpi-val { font-size: 15px; font-weight: bold; color: #38bdf8; margin-top: 3px; }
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
            .a2-pill-fixed { border-color: #f59e0b; background: rgba(245, 158, 11, 0.16); color: #fde68a; }
            .a2-pill-var { border-color: #38bdf8; background: rgba(56, 189, 248, 0.14); color: #bae6fd; }
            .a2-month-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
            .a2-month-btn {
                background: #040811;
                color: #bae6fd;
                border: 1px solid #1e3a5f;
                border-radius: 8px;
                padding: 6px 10px;
                font-size: 11px;
                font-weight: bold;
                cursor: pointer;
            }
            .a2-month-btn.active { background: #0284c7; color: #fff; border-color: #38bdf8; }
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
            .a2-table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
            .a2-table th, .a2-table td { border: 1px solid #163252; padding: 6px 8px; text-align: left; }
            .a2-table th { background: #040811; color: #38bdf8; font-size: 11px; }
            .a2-btn-sm { padding: 5px 9px; font-size: 11px; border-radius: 6px; border: 1px solid transparent; cursor: pointer; font-weight: bold; }
            .a2-client-btn {
                width: 100%;
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 10px;
                background: #071933;
                color: #fff;
                border: 1px solid #0ea5e9;
                border-radius: 9px;
                padding: 11px 14px;
                font-size: 13px;
                font-weight: bold;
                cursor: pointer;
                text-align: left;
            }
            .a2-client-btn:hover, .a2-client-btn.open { background: #0c2a52; border-color: #38bdf8; }
            .a2-plate-toggle-btn {
                width: 100%;
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                background: #040811;
                color: #f87171;
                border: 1px solid #334155;
                border-radius: 8px;
                padding: 9px 12px;
                font-size: 12px;
                font-weight: bold;
                cursor: pointer;
                margin-top: 7px;
                text-align: left;
            }
            .a2-plate-toggle-btn:hover, .a2-plate-toggle-btn.open { border-color: #f87171; background: #0d1526; }
            .a2-inv-card {
                background: #071326;
                border: 1px solid #1e3a5f;
                border-radius: 8px;
                padding: 10px 12px;
                margin-top: 7px;
                font-size: 12px;
            }
            .a2-attach-box {
                background: #081224;
                border: 1px solid #1e3a5f;
                border-radius: 8px;
                padding: 12px;
                color: #e0f2fe;
                margin-top: 12px;
            }
            .a2-attach-thumb {
                max-width: 100%;
                max-height: 240px;
                border-radius: 6px;
                border: 1px solid #38bdf8;
                display: block;
                margin-top: 8px;
            }
            .a2-pdf-preview {
                width: 100%;
                height: 320px;
                border: 1px solid #38bdf8;
                border-radius: 6px;
                margin-top: 8px;
                background: #0f172a;
            }
            .a2-file-chip {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                background: rgba(56, 189, 248, 0.14);
                border: 1px solid #0284c7;
                color: #7dd3fc;
                border-radius: 6px;
                padding: 3px 8px;
                font-size: 11px;
                font-weight: bold;
                text-decoration: none;
            }
            .a2-file-chip:hover { background: rgba(56, 189, 248, 0.28); }
            .a2-profit-modal-backdrop {
                position: fixed;
                inset: 0;
                background: rgba(2, 6, 23, 0.85);
                z-index: 12800;
                display: flex;
                justify-content: center;
                align-items: center;
                padding: 16px;
            }
            .a2-profit-modal-card {
                background: #ffffff;
                color: #0f172a;
                border-radius: 10px;
                width: 100%;
                max-width: 460px;
                padding: 20px;
                box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
                border-top: 5px solid #16a34a;
            }
        `;
        document.head.appendChild(style);
    }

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

        if (!document.getElementById('app2-piezas-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-piezas-screen';
            sec.className = 'screen';
            sec.style.display = 'none';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="window.app2BackToMenu()">← Back to Menu</button>
                <h2 style="margin-bottom:6px;">🛠️ Diagnóstico y Piezas Externas (Factura PDF / Foto)</h2>
                <div class="a2-section-guide">
                    Flujo: 1) Crea inspección pendiente (con o sin cliente registrado). 2) Sube PDF o toma foto de la factura de piezas. 3) Al convertir a factura, el ticket al cliente queda limpio y los archivos aparecen al abrir la factura.
                </div>

                <div class="a2-panel">
                    <h3 style="margin-bottom:10px; font-size:14px; color:#38bdf8;">+ Nueva orden de inspección / pedido de pieza</h3>
                    <div class="a2-grid-2" style="margin-bottom:8px;">
                        <div>
                            <input type="text" id="a2-orden-cliente-input" list="a2-clientes-datalist" class="cal-input" style="width:100%;" placeholder="Cliente (escribe o selecciona de la lista)..." oninput="window.app2OnClienteInputChange()">
                            <datalist id="a2-clientes-datalist"></datalist>
                            <input type="hidden" id="a2-orden-cliente-id" value="">
                        </div>
                        <input type="text" id="a2-orden-placa" class="cal-input" placeholder="Placa (ej. XYZ123)">
                        <input type="text" id="a2-orden-vin" class="cal-input" placeholder="VIN (se llena solo al elegir placa)">
                        <input type="text" id="a2-orden-vehiculo" class="cal-input" placeholder="Vehículo (ej. 2012 Camry)">
                        <input type="text" id="a2-orden-proveedor" class="cal-input" placeholder="Proveedor (ej. AutoZone)">
                        <input type="number" id="a2-orden-cantidad-pieza" class="cal-input" step="0.01" placeholder="Cantidad / gasto pieza ($)">
                    </div>

                    <div id="a2-cliente-placas-box" style="display:none; margin-bottom:10px; padding:8px; background:#040811; border:1px solid #1e3a5f; border-radius:8px;">
                        <div style="font-size:11px; color:#94a3b8; margin-bottom:4px;">Placas registradas de este cliente:</div>
                        <div id="a2-cliente-placas-list"></div>
                    </div>

                    <textarea id="a2-orden-notas" rows="2" class="cal-input" style="width:100%; margin-bottom:8px;" placeholder="Diagnóstico, filtros o piezas solicitadas..."></textarea>

                    <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
                        <label style="font-size:12px; color:#bae6fd; background:#040811; border:1px solid #1e3a5f; padding:6px 10px; border-radius:6px;">
                            📎 Subir PDF/Imagen:
                            <input type="file" id="a2-orden-file" accept=".pdf,image/*" style="margin-left:6px; max-width:190px;">
                        </label>
                        <label style="font-size:12px; color:#fde68a; background:#040811; border:1px solid #f59e0b; padding:6px 10px; border-radius:6px; cursor:pointer;">
                            📷 Tomar Foto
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

        if (!document.getElementById('app2-contabilidad-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-contabilidad-screen';
            sec.className = 'screen';
            sec.style.display = 'none';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="window.app2BackToMenu()">← Back to Menu</button>
                <h2 style="margin:0 0 10px 0;">📊 Contabilidad Mensual</h2>

                <div class="a2-cal-bar">
                    <button type="button" class="a2-month-btn" onclick="window.app2StepMonth(-1)">◀ Mes anterior</button>
                    <input type="month" id="a2-conta-mes" class="cal-input" value="${getCurrentMonthKey()}" onchange="window.app2CargarContabilidad()">
                    <button type="button" class="a2-month-btn" onclick="window.app2StepMonth(1)">Mes siguiente ▶</button>
                    <div id="a2-conta-quick-months" class="a2-month-tabs" style="margin:0;"></div>
                </div>

                <div id="a2-conta-kpis" class="a2-kpi-grid"></div>

                <div class="a2-book-frame">
                    <div class="a2-book-sheet">
                        <h3 id="a2-form-mov-title" style="margin:0 0 8px 0; font-size:14px; color:#38bdf8;">📖 Hoja 1 — Registro y Clasificador</h3>
                        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
                            <input type="text" id="a2-helper-input" class="cal-input" style="flex:1; min-width:170px;" placeholder="Ej. pago trabajador, renta, filtros, scanner...">
                            <button type="button" onclick="window.app2AplicarClasificador()" style="background:#0284c7; color:#fff; border:1px solid #38bdf8; padding:8px 12px; border-radius:6px; font-weight:bold;">Detectar</button>
                        </div>
                        <div id="a2-helper-result" class="a2-section-guide">Escribe qué pagaste para detectar <strong>GASTO o COSTO</strong> y <strong>FIJO o VARIABLE</strong>.</div>
                        <div id="a2-categoria-guide" class="a2-section-guide"></div>

                        <div class="a2-grid-2" style="margin-bottom:8px;">
                            <input type="date" id="a2-mov-fecha" class="cal-input" value="${getTodayDate()}">
                            <select id="a2-mov-categoria" class="cal-input" onchange="window.app2ActualizarGuiaCategoria()"></select>
                            <input type="text" id="a2-mov-proveedor" class="cal-input" placeholder="Proveedor / tienda (opcional)">
                            <input type="number" id="a2-mov-monto" class="cal-input" step="0.01" placeholder="Monto ($)">
                            <select id="a2-mov-estado" class="cal-input">
                                <option value="pagado">Pagado</option>
                                <option value="credito_pendiente">Crédito / Pendiente</option>
                                <option value="parcial">Pago parcial</option>
                            </select>
                            <input type="text" id="a2-mov-concepto" class="cal-input" placeholder="Descripción del gasto">
                        </div>
                        <div style="display:flex; gap:8px; flex-wrap:wrap;">
                            <button type="button" id="a2-btn-guardar-mov" onclick="window.app2GuardarMovimiento()" style="background:#059669; color:#fff; border:1px solid #34d399; padding:9px 16px; border-radius:6px; font-weight:bold;">+ Sumar al día / mes</button>
                            <button type="button" id="a2-btn-cancelar-edit" onclick="window.app2LimpiarFormContabilidad()" style="display:none; background:#475569; color:#fff; border:1px solid #94a3b8; padding:9px 14px; border-radius:6px; font-weight:bold;">Cancelar edición</button>
                        </div>
                    </div>

                    <div class="a2-book-sheet">
                        <h3 style="margin:0 0 8px 0; font-size:14px; color:#38bdf8;">📘 Hoja 2 — Control y Movimientos</h3>
                        <div id="a2-inventario-resumen" style="margin-bottom:12px;"></div>
                        <div id="a2-movimientos-list" style="margin-bottom:12px;"></div>
                        <h4 style="margin:0 0 6px 0; font-size:13px; color:#4ade80;">✅ Historial de pagos realizados (mes)</h4>
                        <div id="a2-pagos-historial-tabla"></div>
                    </div>
                </div>
            `;
            appContainer.appendChild(sec);
        }

        if (!document.getElementById('app2-historial-screen')) {
            const sec = document.createElement('div');
            sec.id = 'app2-historial-screen';
            sec.className = 'screen';
            sec.style.display = 'none';
            sec.innerHTML = `
                <button type="button" class="back-button" onclick="window.app2BackToMenu()">← Back to Menu</button>
                <h2 style="margin-bottom:6px;">🔐 Historial Interno Taller (Control de Ganancias)</h2>
                <div class="a2-section-guide">
                    Busca un cliente, toca su botón para ver sus placas y abre el recibo para ver los archivos y registrar la ganancia ahí mismo.
                </div>
                <div id="a2-hist-profit-summary" class="a2-kpi-grid"></div>
                <div id="a2-hist-month-tabs" class="a2-month-tabs"></div>
                <div class="a2-grid-2" style="margin-bottom:12px;">
                    <input type="text" id="a2-hist-buscar-cliente" class="cal-input" placeholder="🔎 Buscar cliente..." oninput="window.app2CargarHistorial()">
                    <input type="text" id="a2-hist-buscar" class="cal-input" placeholder="Buscar por placa o folio (INV-XXXX)..." oninput="window.app2CargarHistorial()">
                </div>
                <div id="a2-historial-list"></div>
            `;
            appContainer.appendChild(sec);
        }
    }

    async function uploadComprobanteFile(ordenId, file) {
        const supabase = db();
        if (!supabase || !file) return { path: null, url: null, type: null };

        const safeName = (file.name || 'foto.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
        const archivoPath = `orden_${ordenId}/${Date.now()}_${safeName}`;
        const tipoArchivo = file.type || (safeName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

        const { error: upErr } = await supabase.storage
            .from(STORAGE_BUCKET)
            .upload(archivoPath, file, { upsert: true, contentType: tipoArchivo });

        if (upErr) {
            return {
                path: null,
                url: null,
                type: tipoArchivo,
                error: `${upErr.message} (Verifica las políticas RLS del bucket "${STORAGE_BUCKET}" en Supabase Storage)`
            };
        }

        const { data: signed } = await supabase.storage
            .from(STORAGE_BUCKET)
            .createSignedUrl(archivoPath, 60 * 60 * 24 * 365);

        const { data: pub } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(archivoPath);
        return { path: archivoPath, url: signed?.signedUrl || pub?.publicUrl || null, type: tipoArchivo };
    }

    async function resolveComprobanteUrl(comp) {
        const supabase = db();
        if (comp?.archivo_path && supabase) {
            const { data: signed, error } = await supabase.storage
                .from(STORAGE_BUCKET)
                .createSignedUrl(comp.archivo_path, 60 * 60 * 24 * 7);
            if (!error && signed?.signedUrl) return signed.signedUrl;
        }
        return comp?.archivo_url || '';
    }

    function renderAttachmentPreview(c) {
        const url = c.resolvedUrl || c.archivo_url || '';
        const name = getFileDisplayName(c.archivo_path, c.numero_factura_proveedor ? `Factura_${c.numero_factura_proveedor}` : 'Archivo');
        const pdf = isPdfFile(c.tipo_archivo, c.archivo_path || url);
        const img = isImageFile(c.tipo_archivo, c.archivo_path || url);

        if (!url) return '';
        if (img) {
            return `
                <div style="margin-top:6px;">
                    <a href="${esc(url)}" target="_blank" rel="noopener" class="a2-file-chip">🖼️ ${esc(name)} ↗</a>
                    <img src="${esc(url)}" alt="${esc(name)}" class="a2-attach-thumb">
                </div>
            `;
        }
        if (pdf) {
            return `
                <div style="margin-top:6px;">
                    <a href="${esc(url)}" target="_blank" rel="noopener" class="a2-file-chip">📄 ${esc(name)} (Abrir PDF) ↗</a>
                    <iframe src="${esc(url)}" title="${esc(name)}" class="a2-pdf-preview"></iframe>
                </div>
            `;
        }
        return `<div style="margin-top:6px;"><a href="${esc(url)}" target="_blank" rel="noopener" class="a2-file-chip">📎 ${esc(name)} ↗</a></div>`;
    }

    /* --- MODAL DE GANANCIAS (DENTRO DEL RECIBO) --- */
    window.app2AbrirModalGanancia = function (clientId, invoiceId, totalLabel) {
        injectApp2Styles();
        const markKey = `${clientId}_${invoiceId}`;
        const marks = getProfitMarks();
        const existing = marks[markKey] !== undefined ? Number(marks[markKey]) : '';
        app2ActiveInvoiceCtx = { clientId: Number(clientId), invoiceId: Number(invoiceId), markKey };

        let modal = document.getElementById('a2-profit-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'a2-profit-modal';
            modal.className = 'a2-profit-modal-backdrop';
            document.body.appendChild(modal);
        }

        const folio = `INV-${String(invoiceId).padStart(4, '0')}`;
        modal.innerHTML = `
            <div class="a2-profit-modal-card">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                    <h3 style="margin:0; font-size:16px; color:#0f172a;">💰 Registrar Ganancia — ${esc(folio)}</h3>
                    <button type="button" onclick="window.app2CerrarModalGanancia()" style="background:none; border:none; font-size:18px; cursor:pointer; color:#475569;">✕</button>
                </div>
                <div style="font-size:13px; color:#334155; margin-bottom:12px;">
                    Total cobrado en recibo: <strong>${esc(totalLabel || '$0.00')}</strong>
                </div>
                <label style="display:block; font-size:12px; font-weight:bold; color:#0f172a; margin-bottom:4px;">Ganancia neta ($)</label>
                <input id="a2-modal-profit-input" type="number" step="0.01" min="0" value="${existing !== '' ? existing.toFixed(2) : ''}" placeholder="0.00" style="width:100%; padding:10px; border:1px solid #94a3b8; border-radius:6px; font-size:15px; margin-bottom:14px; color:#0f172a; background:#f8fafc;">
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                    <button type="button" onclick="window.app2CerrarModalGanancia()" style="padding:9px 14px; border-radius:6px; border:1px solid #cbd5e1; background:#f1f5f9; color:#0f172a; font-weight:bold; cursor:pointer;">Cancelar</button>
                    <button type="button" onclick="window.app2GuardarGananciaModal()" style="padding:9px 16px; border-radius:6px; border:none; background:#16a34a; color:#fff; font-weight:bold; cursor:pointer;">Guardar Ganancia</button>
                </div>
            </div>
        `;
        modal.style.display = 'flex';
        setTimeout(() => document.getElementById('a2-modal-profit-input')?.focus(), 40);
    };

    window.app2CerrarModalGanancia = function () {
        const modal = document.getElementById('a2-profit-modal');
        if (modal) modal.style.display = 'none';
    };

    window.app2GuardarGananciaModal = function () {
        if (!app2ActiveInvoiceCtx) return;
        const inp = document.getElementById('a2-modal-profit-input');
        const val = parseFloat(inp?.value);
        if (isNaN(val) || val < 0) {
            alert('Ingresa una ganancia válida (0 o mayor).');
            return;
        }
        const marks = getProfitMarks();
        marks[app2ActiveInvoiceCtx.markKey] = Number(val.toFixed(2));
        saveProfitMarks(marks);
        window.app2CerrarModalGanancia();

        const viewerArea = document.getElementById('viewer-content-area');
        if (viewerArea && viewerArea.offsetParent !== null && window.currentlyViewedInvoice) {
            renderViewerProfitBar(viewerArea, window.currentlyViewedInvoice);
        }
        if (document.getElementById('app2-historial-screen')?.style.display !== 'none') {
            window.app2CargarHistorial();
        }
    };

    function renderViewerProfitBar(viewerArea, invoice) {
        const clientId = window.currentClient?.id || app2ActiveInvoiceCtx?.clientId || 'sin_cliente';
        const markKey = `${clientId}_${invoice.id}`;
        const marks = getProfitMarks();
        const savedProfit = marks[markKey] !== undefined ? Number(marks[markKey]) : null;

        const barId = 'a2-viewer-profit-bar';
        let bar = viewerArea.querySelector('#' + barId);
        if (!bar) {
            bar = document.createElement('div');
            bar.id = barId;
            bar.className = 'no-print';
            bar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; background:#081224; border:1px solid #22c55e; border-radius:8px; padding:10px 14px; margin-bottom:12px; color:#e0f2fe;';
            viewerArea.insertBefore(bar, viewerArea.firstChild);
        }
        bar.innerHTML = `
            <div style="font-size:13px;">
                💰 <strong>Ganancia del recibo:</strong>
                ${savedProfit !== null ? `<span style="color:#4ade80; font-weight:bold; margin-left:6px;">${money(savedProfit)}</span>` : '<span style="color:#94a3b8; margin-left:6px;">Sin marcar</span>'}
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="btn-pay-action" onclick="window.app2AbrirModalGanancia('${esc(clientId)}', '${esc(invoice.id)}', '${esc(invoice.totalDue || '$0.00')}')">
                    ${savedProfit !== null ? 'Editar Ganancia' : 'Marcar Ganancia'}
                </button>
                <button type="button" class="a2-btn-sm" style="background:#6c757d; color:#fff;" onclick="window.app2MandarArchivoDesdeVisor()">
                    📦 Mandar a Archivo
                </button>
            </div>
        `;
    }

    window.app2MandarArchivoDesdeVisor = function () {
        const inv = window.currentlyViewedInvoice;
        const client = window.currentClient;
        if (!inv || !client) return;
        window.app2EditarFacturaDesdeHistorial(client.id, inv.id, inv);
        setTimeout(() => {
            const btn = document.getElementById('archive-invoice-btn');
            if (btn) {
                btn.style.display = 'inline-block';
                btn.click();
            }
        }, 120);
    };

    function bindViewerAttachmentsHook() {
        if (window.__app2ViewerHookBound) return;
        window.__app2ViewerHookBound = true;

        const origView = window.viewSavedInvoice;
        if (typeof origView !== 'function') return;

        window.viewSavedInvoice = function (invoice, backScreen = 'client-history-screen') {
            app2ViewerBackScreen = backScreen || 'client-history-screen';
            origView.apply(this, arguments);
            injectApp2Styles();
            revealViewerContainer();

            const editBtn = document.getElementById('viewer-edit-btn');
            if (editBtn) {
                editBtn.disabled = false;
                editBtn.style.display = 'inline-block';
                editBtn.onclick = function (e) {
                    if (e) { e.preventDefault(); e.stopPropagation(); }
                    const activeInv = invoice || window.currentlyViewedInvoice;
                    const activeClient = window.currentClient;
                    if (activeInv) {
                        window.app2EditarFacturaDesdeHistorial(activeClient?.id ?? null, activeInv.id, activeInv);
                    } else if (typeof window.editSavedInvoice === 'function') {
                        window.editSavedInvoice();
                    }
                };
            }

            const backBtn = document.getElementById('viewer-back-btn');
            if (backBtn) {
                backBtn.disabled = false;
                backBtn.style.display = 'inline-block';
                backBtn.removeAttribute('onclick');
                backBtn.onclick = function (e) {
                    if (e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
                    window.app2RetrocederDesdeVisor();
                };
            }

            const viewerArea = document.getElementById('viewer-content-area');
            if (!viewerArea || !invoice) return;

            renderViewerProfitBar(viewerArea, invoice);

            const boxId = 'app2-invoice-attachments-box';
            let box = viewerArea.querySelector('#' + boxId);
            if (!box) {
                box = document.createElement('div');
                box.id = boxId;
                box.className = 'a2-attach-box no-print';
                viewerArea.appendChild(box);
            }
            box.innerHTML = `<strong style="color:#38bdf8;">📎 Comprobantes / Archivos de piezas</strong><div style="font-size:12px; color:#94a3b8; margin-top:4px;">Buscando archivos vinculados...</div>`;

            (async () => {
                const supabase = db();
                if (!supabase) {
                    box.innerHTML = `<strong style="color:#38bdf8;">📎 Comprobantes / Archivos</strong><div style="font-size:12px; color:#94a3b8; margin-top:4px;">Sin conexión a Supabase.</div>`;
                    return;
                }

                const plateNorm = normalizePlate(invoice.carDetails?.plate || '');
                const vinRaw = String(invoice.carDetails?.vin || '').trim().toUpperCase();
                const folioKey = `INV-${String(invoice.id || '').padStart(4, '0')}`;
                const orderMap = getPendingOrderMap();

                const ordenIds = new Set();
                if (orderMap[folioKey]) ordenIds.add(Number(orderMap[folioKey]));

                const { data: allOrdenes } = await supabase
                    .from(TABLES.ordenes)
                    .select('id, folio_inspeccion, placa, vin')
                    .limit(300);

                (allOrdenes || []).forEach(o => {
                    const oPlate = normalizePlate(o.placa);
                    const oVin = String(o.vin || '').trim().toUpperCase();
                    if ((plateNorm && oPlate === plateNorm) || (vinRaw && oVin && oVin === vinRaw)) {
                        ordenIds.add(Number(o.id));
                    }
                });

                let comps = [];
                if (ordenIds.size > 0) {
                    const { data } = await supabase
                        .from(TABLES.comprobantes)
                        .select('*')
                        .in('orden_id', Array.from(ordenIds))
                        .order('subido_en', { ascending: false });
                    comps = data || [];
                }

                if (!comps.length) {
                    box.innerHTML = `<strong style="color:#38bdf8;">📎 Comprobantes / Archivos</strong><div style="font-size:12px; color:#94a3b8; margin-top:4px;">No hay comprobantes vinculados a esta orden/placa.</div>`;
                    return;
                }

                const cards = await Promise.all(comps.map(async c => {
                    const resolvedUrl = await resolveComprobanteUrl(c);
                    return `
                        <div style="background:#040811; border:1px solid #1e3a5f; border-radius:8px; padding:10px; margin-top:8px;">
                            <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; font-size:12px;">
                                <div>
                                    <strong>${esc(c.proveedor || 'Proveedor')}</strong>
                                    ${c.numero_factura_proveedor ? ` • #${esc(c.numero_factura_proveedor)}` : ''}
                                    <div style="color:#4ade80; font-size:11px;">Monto: ${money(c.monto_pieza)}</div>
                                </div>
                                ${!resolvedUrl ? '<span style="color:#94a3b8;">Sin archivo</span>' : ''}
                            </div>
                            ${renderAttachmentPreview({ ...c, resolvedUrl })}
                        </div>
                    `;
                }));

                box.innerHTML = `<strong style="color:#38bdf8;">📎 Comprobantes / Archivos (${comps.length})</strong>${cards.join('')}`;
            })();
        };
    }

    function bindCancelBackHook() {
        if (window.__app2CancelHookBound) return;
        window.__app2CancelHookBound = true;

        document.addEventListener('click', function (ev) {
            const btn = ev.target.closest('button');
            if (!btn) return;
            const txt = (btn.textContent || '').toLowerCase();
            if (btn.id === 'viewer-back-btn' && document.getElementById('viewer-content-area')?.offsetParent !== null) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();
                window.app2RetrocederDesdeVisor();
                return;
            }
            if (txt.includes('cancel & back') && document.getElementById('invoice-content')?.classList.contains('active')) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();
                window.app2RetrocederDesdeEditor(false);
            }
        }, true);
    }

    /* --- FLUJO 1: DIAGNÓSTICO & PIEZAS --- */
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
        const clients = getClientsSafe().slice().sort((a, b) => compareAZ(a.name, b.name));
        dl.innerHTML = clients.map(c => `<option value="${esc(c.name)}"></option>`).join('');
    }

    window.app2OnClienteInputChange = function () {
        const input = document.getElementById('a2-orden-cliente-input');
        const hiddenId = document.getElementById('a2-orden-cliente-id');
        const box = document.getElementById('a2-cliente-placas-box');
        const list = document.getElementById('a2-cliente-placas-list');
        if (!input || !hiddenId || !box || !list) return;

        const nameVal = input.value.trim().toLowerCase();
        const matches = getClientsSafe().filter(c => String(c.name || '').trim().toLowerCase() === nameVal);

        if (!matches.length) {
            hiddenId.value = '';
            box.style.display = 'none';
            list.innerHTML = '';
            return;
        }

        hiddenId.value = matches[0].id;
        const platesMap = {};
        matches.forEach(match => {
            (match.invoices || []).forEach(inv => {
                const car = inv.carDetails || {};
                const plate = String(car.plate || '').trim().toUpperCase();
                if (plate && !platesMap[plate]) {
                    platesMap[plate] = {
                        plate,
                        vin: String(car.vin || '').trim().toUpperCase(),
                        vehiculo: [car.year, car.make, car.model].filter(Boolean).join(' ').trim()
                    };
                }
            });
        });

        const platesArr = Object.values(platesMap).sort((a, b) => compareAZ(a.plate, b.plate));
        if (!platesArr.length) {
            box.style.display = 'none';
            return;
        }

        box.style.display = 'block';
        list.innerHTML = platesArr.map(p => `
            <button type="button" class="a2-plate-btn" onclick="window.app2SelectClientePlate('${esc(p.plate)}', '${esc(p.vin)}', '${esc(p.vehiculo)}')">
                🚗 ${esc(p.plate)} ${p.vehiculo ? `(${esc(p.vehiculo)})` : ''}
            </button>
        `).join('');
    };

    window.app2SelectClientePlate = function (plate, vin, vehiculo) {
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
        setVal('a2-orden-placa', plate);
        setVal('a2-orden-vin', vin);
        setVal('a2-orden-vehiculo', vehiculo);
    };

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
        const file = (camInput?.files?.[0]) || (fileInput?.files?.[0]) || null;

        if (!notasRaw && !placa && !vehiculo && !clienteNombre) {
            return alert('Ingresa al menos el cliente, placa, vehículo o descripción.');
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
            if (file && up.error) return alert('Error subiendo archivo: ' + up.error);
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

        ['a2-orden-cliente-input', 'a2-orden-cliente-id', 'a2-orden-placa', 'a2-orden-vin', 'a2-orden-vehiculo', 'a2-orden-proveedor', 'a2-orden-cantidad-pieza', 'a2-orden-notas'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        document.getElementById('a2-cliente-placas-box').style.display = 'none';
        document.getElementById('a2-orden-cam-status').textContent = '';
        if (fileInput) fileInput.value = '';
        if (camInput) camInput.value = '';

        alert(`✅ Inspección ${folio} guardada.`);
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
        app2OrdenesCache = ordenes || [];
        if (!app2OrdenesCache.length) {
            listEl.innerHTML = `<p style="color:#94a3b8; text-align:center; padding:18px;">No hay órdenes en este filtro.</p>`;
            return;
        }

        const { data: comprobantes } = await supabase.from(TABLES.comprobantes).select('*').order('subido_en', { ascending: false });
        app2ComprobantesCache = comprobantes || [];
        const compByOrden = {};
        for (const c of app2ComprobantesCache) {
            if (!compByOrden[c.orden_id]) compByOrden[c.orden_id] = [];
            const resolvedUrl = await resolveComprobanteUrl(c);
            compByOrden[c.orden_id].push({ ...c, resolvedUrl });
        }

        listEl.innerHTML = app2OrdenesCache.map(o => {
            const comps = compByOrden[o.id] || [];
            const totalPiezas = comps.reduce((s, c) => s + (Number(c.monto_pieza) || 0), 0);
            const compsHtml = !comps.length
                ? `<div style="font-size:11px; color:#fbbf24; margin-top:6px;">⏳ Pendiente: aún no se sube factura (PDF o foto).</div>`
                : comps.map(c => `
                    <div style="font-size:11px; background:#040811; border:1px solid #1e3a5f; border-radius:6px; padding:8px 10px; margin-top:6px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                            <span>
                                📎 Proveedor: <strong>${esc(c.proveedor)}</strong>
                                ${c.numero_factura_proveedor ? ` • Factura #${esc(c.numero_factura_proveedor)}` : ''}
                                — Cantidad: <strong>${money(c.monto_pieza)}</strong>
                            </span>
                            <span style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                                ${!c.resolvedUrl ? '<span style="color:#94a3b8;">Sin archivo</span>' : ''}
                                <button type="button" class="a2-btn-sm" style="background:#0284c7; color:#fff;" onclick="window.app2EditarComprobanteModal(${c.id})">✏️ Editar</button>
                                <button type="button" class="a2-btn-sm" style="background:#dc2626; color:#fff;" onclick="window.app2EliminarComprobante(${c.id})">🗑️</button>
                            </span>
                        </div>
                        ${renderAttachmentPreview(c)}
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
                            <div style="font-size:11px; color:${estadoColor}; font-weight:bold; margin-top:3px;">Estado: ${esc(o.estado)}</div>
                        </div>
                        <div style="text-align:right; font-size:12px;">Gasto acumulado en piezas: <strong style="color:#38bdf8;">${money(totalPiezas)}</strong></div>
                    </div>
                    <div style="font-size:12px; color:#e2e8f0; margin-top:8px;">${esc(o.diagnostico_notas || 'Sin notas')}</div>
                    ${compsHtml}
                    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px;">
                        <button type="button" class="a2-btn-sm" style="background:#0284c7; color:#fff;" onclick="window.app2EditarOrdenModal(${o.id})">✏️ Editar Orden</button>
                        <button type="button" class="a2-btn-sm" style="background:#dc2626; color:#fff;" onclick="window.app2EliminarOrden(${o.id})">🗑️ Eliminar Orden</button>
                        ${o.estado !== 'convertida' ? `
                            <button type="button" onclick="window.app2SubirComprobanteModal(${o.id})" class="btn-abonar-action">📤 Subir Factura / Tomar Foto</button>
                            <button type="button" onclick="window.app2ConvertirAFactura(${o.id})" class="btn-pay-action">✅ Convertir a Factura Normal</button>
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
                    <input type="text" id="a2-comp-proveedor" class="cal-input" placeholder="Proveedor (ej. AutoZone)" required>
                    <input type="text" id="a2-comp-factura" class="cal-input" placeholder="No. Factura proveedor (opcional)">
                    <input type="number" id="a2-comp-monto" class="cal-input" step="0.01" placeholder="Cantidad / monto ($)" required>
                    <label style="font-size:12px; display:flex; align-items:center; gap:6px; cursor:pointer;">
                        <input type="checkbox" id="a2-comp-credito"> ¿Crédito / Pendiente en la tienda?
                    </label>
                    <input type="date" id="a2-comp-venc" class="cal-input">
                    <input type="file" id="a2-comp-file" accept=".pdf,image/*" class="cal-input">
                    <label style="font-size:12px; color:#fde68a; background:#040811; border:1px solid #f59e0b; padding:7px 10px; border-radius:6px; cursor:pointer; text-align:center;">
                        📷 Tomar Foto con Cámara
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
        const file = (camInput?.files?.[0]) || (fileInput?.files?.[0]) || null;

        if (!proveedor || monto <= 0) return alert('Especifica el proveedor y la cantidad mayor a 0.');

        const up = file ? await uploadComprobanteFile(ordenId, file) : { path: null, url: null, type: null };
        if (file && up.error) return alert('Error subiendo archivo: ' + up.error);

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

        await supabase.from(TABLES.ordenes).update({ estado: 'listo_para_facturar' }).eq('id', ordenId);
        document.getElementById('a2-upload-modal').style.display = 'none';
        alert('✅ Factura guardada.');
        await window.app2CargarOrdenes();
    };

    window.app2EditarOrdenModal = function (ordenId) {
        const orden = app2OrdenesCache.find(o => Number(o.id) === Number(ordenId));
        if (!orden) return;
        let modal = document.getElementById('a2-edit-orden-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'a2-edit-orden-modal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.88); z-index:12650; display:flex; justify-content:center; align-items:center; padding:16px;';
            document.body.appendChild(modal);
        }
        modal.innerHTML = `
            <div style="background:#081224; border:2px solid #00d4ff; border-radius:12px; padding:20px; width:100%; max-width:480px; color:#e0f2fe;">
                <h3 style="margin:0 0 12px 0; color:#38bdf8;">✏️ Editar Orden ${esc(orden.folio_inspeccion)}</h3>
                <div style="display:grid; gap:8px; margin-bottom:12px;">
                    <input type="text" id="a2-edit-orden-placa" class="cal-input" value="${esc(orden.placa || '')}" placeholder="Placa">
                    <input type="text" id="a2-edit-orden-vin" class="cal-input" value="${esc(orden.vin || '')}" placeholder="VIN">
                    <input type="text" id="a2-edit-orden-vehiculo" class="cal-input" value="${esc(orden.vehiculo || '')}" placeholder="Vehículo">
                    <select id="a2-edit-orden-estado" class="cal-input">
                        <option value="diagnostico" ${orden.estado === 'diagnostico' ? 'selected' : ''}>diagnostico</option>
                        <option value="esperando_pieza" ${orden.estado === 'esperando_pieza' ? 'selected' : ''}>esperando_pieza</option>
                        <option value="listo_para_facturar" ${orden.estado === 'listo_para_facturar' ? 'selected' : ''}>listo_para_facturar</option>
                        <option value="convertida" ${orden.estado === 'convertida' ? 'selected' : ''}>convertida</option>
                    </select>
                    <textarea id="a2-edit-orden-notas" rows="3" class="cal-input">${esc(orden.diagnostico_notas || '')}</textarea>
                </div>
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                    <button type="button" class="timer-btn timer-btn-reset" onclick="document.getElementById('a2-edit-orden-modal').style.display='none'">Cancelar</button>
                    <button type="button" class="btn-pay-action" onclick="window.app2GuardarEdicionOrden(${orden.id})">Guardar Cambios</button>
                </div>
            </div>
        `;
        modal.style.display = 'flex';
    };

    window.app2GuardarEdicionOrden = async function (ordenId) {
        const supabase = db();
        if (!supabase) return;
        const payload = {
            placa: (document.getElementById('a2-edit-orden-placa')?.value || '').trim().toUpperCase() || null,
            vin: (document.getElementById('a2-edit-orden-vin')?.value || '').trim().toUpperCase() || null,
            vehiculo: (document.getElementById('a2-edit-orden-vehiculo')?.value || '').trim() || null,
            estado: document.getElementById('a2-edit-orden-estado')?.value || 'esperando_pieza',
            diagnostico_notas: (document.getElementById('a2-edit-orden-notas')?.value || '').trim() || null
        };
        const { error } = await supabase.from(TABLES.ordenes).update(payload).eq('id', Number(ordenId));
        if (error) return alert('Error actualizando orden: ' + error.message);
        document.getElementById('a2-edit-orden-modal').style.display = 'none';
        await window.app2CargarOrdenes();
    };

    window.app2EliminarOrden = async function (ordenId) {
        const supabase = db();
        if (!supabase || !confirm('¿Eliminar esta orden y sus comprobantes?')) return;
        await supabase.from(TABLES.comprobantes).delete().eq('orden_id', Number(ordenId));
        const { error } = await supabase.from(TABLES.ordenes).delete().eq('id', Number(ordenId));
        if (error) return alert('Error eliminando orden: ' + error.message);
        await window.app2CargarOrdenes();
    };

    window.app2EditarComprobanteModal = function (compId) {
        const comp = app2ComprobantesCache.find(c => Number(c.id) === Number(compId));
        if (!comp) return;
        let modal = document.getElementById('a2-edit-comp-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'a2-edit-comp-modal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.88); z-index:12650; display:flex; justify-content:center; align-items:center; padding:16px;';
            document.body.appendChild(modal);
        }
        modal.innerHTML = `
            <div style="background:#081224; border:2px solid #00d4ff; border-radius:12px; padding:20px; width:100%; max-width:460px; color:#e0f2fe;">
                <h3 style="margin:0 0 12px 0; color:#38bdf8;">✏️ Editar Pieza / Comprobante</h3>
                <div style="display:grid; gap:8px; margin-bottom:12px;">
                    <input type="text" id="a2-edit-comp-prov" class="cal-input" value="${esc(comp.proveedor || '')}" placeholder="Proveedor">
                    <input type="text" id="a2-edit-comp-fac" class="cal-input" value="${esc(comp.numero_factura_proveedor || '')}" placeholder="No. Factura proveedor">
                    <input type="number" id="a2-edit-comp-monto" class="cal-input" step="0.01" value="${esc(comp.monto_pieza ?? 0)}" placeholder="Monto ($)">
                    <input type="file" id="a2-edit-comp-file" accept=".pdf,image/*" class="cal-input">
                </div>
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                    <button type="button" class="timer-btn timer-btn-reset" onclick="document.getElementById('a2-edit-comp-modal').style.display='none'">Cancelar</button>
                    <button type="button" class="btn-pay-action" onclick="window.app2GuardarEdicionComprobante(${comp.id}, ${comp.orden_id})">Guardar</button>
                </div>
            </div>
        `;
        modal.style.display = 'flex';
    };

    window.app2GuardarEdicionComprobante = async function (compId, ordenId) {
        const supabase = db();
        if (!supabase) return;
        const payload = {
            proveedor: (document.getElementById('a2-edit-comp-prov')?.value || '').trim() || 'Proveedor sin especificar',
            numero_factura_proveedor: (document.getElementById('a2-edit-comp-fac')?.value || '').trim() || null,
            monto_pieza: parseFloat(document.getElementById('a2-edit-comp-monto')?.value) || 0
        };
        const file = document.getElementById('a2-edit-comp-file')?.files?.[0];
        if (file) {
            const up = await uploadComprobanteFile(ordenId, file);
            if (up.error) {
                alert('Error subiendo archivo: ' + up.error);
                return;
            }
            if (up.path) {
                payload.archivo_path = up.path;
                payload.archivo_url = up.url;
                payload.tipo_archivo = up.type;
            }
        }
        const { error } = await supabase.from(TABLES.comprobantes).update(payload).eq('id', Number(compId));
        if (error) return alert('Error actualizando comprobante: ' + error.message);
        document.getElementById('a2-edit-comp-modal').style.display = 'none';
        await window.app2CargarOrdenes();
    };

    window.app2EliminarComprobante = async function (compId) {
        const supabase = db();
        if (!supabase || !confirm('¿Eliminar este comprobante?')) return;
        const { error } = await supabase.from(TABLES.comprobantes).delete().eq('id', Number(compId));
        if (error) return alert('Error eliminando comprobante: ' + error.message);
        await window.app2CargarOrdenes();
    };

    window.app2ConvertirAFactura = async function (ordenId) {
        const supabase = db();
        if (!supabase) return;
        const { data: orden } = await supabase.from(TABLES.ordenes).select('*').eq('id', ordenId).single();
        if (!orden) return;

        let modal = document.getElementById('a2-convert-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'a2-convert-modal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.88); z-index:12600; display:flex; justify-content:center; align-items:center; padding:16px;';
            document.body.appendChild(modal);
        }
        const nextFolio = getNextInvoiceFolioSafe();
        modal.innerHTML = `
            <div style="background:#081224; border:2px solid #00d4ff; border-radius:12px; padding:20px; width:100%; max-width:430px; color:#e0f2fe;">
                <h3 style="margin:0 0 8px 0; color:#38bdf8;">🧾 Convertir ${esc(orden.folio_inspeccion)} a Factura</h3>
                <p style="font-size:12px; color:#cbd5e1; margin:0 0 12px 0;">Folio: <strong>${esc(nextFolio)}</strong> • Placa: <strong>${esc(orden.placa || 'N/A')}</strong></p>
                <select id="a2-convert-status" class="cal-input" style="width:100%; margin-bottom:14px;">
                    <option value="paid">Pagada</option>
                    <option value="pending">Pendiente</option>
                </select>
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                    <button type="button" class="timer-btn timer-btn-reset" onclick="document.getElementById('a2-convert-modal').style.display='none'">Cancelar</button>
                    <button type="button" class="btn-pay-action" onclick="window.app2ConfirmarConvertirFactura(${orden.id})">Abrir Plantilla</button>
                </div>
            </div>
        `;
        modal.style.display = 'flex';
    };

    window.app2ConfirmarConvertirFactura = async function (ordenId) {
        const supabase = db();
        if (!supabase) return;
        const { data: orden } = await supabase.from(TABLES.ordenes).select('*').eq('id', ordenId).single();
        if (!orden) return;

        const status = document.getElementById('a2-convert-status')?.value || 'pending';
        const nextFolio = getNextInvoiceFolioSafe();
        const draft = { orderId: orden.id, placa: orden.placa || '', vin: orden.vin || '', vehiculo: orden.vehiculo || '', status };
        try {
            sessionStorage.setItem(PENDING_DRAFT_KEY, JSON.stringify(draft));
            localStorage.setItem(PENDING_DRAFT_KEY, JSON.stringify(draft));
        } catch (e) {}
        setPendingOrderForFolio(nextFolio, orden.id);

        document.getElementById('a2-convert-modal').style.display = 'none';
        app2ReturnScreen = 'app2-piezas-screen';
        hideAllApp2Screens();
        document.querySelectorAll('.screen').forEach(s => { s.classList.remove('active'); s.style.display = ''; });

        const client = orden.cliente_id ? getClientsSafe().find(c => Number(c.id) === Number(orden.cliente_id)) : null;
        if (client && typeof window.startInvoiceForClient === 'function') await window.startInvoiceForClient(client.id, status);
        else if (typeof window.showScreen === 'function') await window.showScreen('invoice-content');

        setTimeout(() => {
            const invNumEl = document.getElementById('invoiceNumberDisplay');
            if (invNumEl) invNumEl.textContent = nextFolio;
            const setVal = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
            setVal('car-plate', draft.placa);
            setVal('car-vin', draft.vin);
        }, 200);
    };

    function bindReceiptConversionHook() {
        if (window.__app2ConversionHookBound) return;
        window.__app2ConversionHookBound = true;
        const origGuardar = window.guardarReciboEnSupabase;
        if (typeof origGuardar !== 'function') return;
        window.guardarReciboEnSupabase = async function (invoiceData) {
            const res = await origGuardar.apply(this, arguments);
            try {
                const supabase = db();
                const draftRaw = sessionStorage.getItem(PENDING_DRAFT_KEY) || localStorage.getItem(PENDING_DRAFT_KEY);
                const draft = draftRaw ? JSON.parse(draftRaw) : null;
                const folioKey = `INV-${String(invoiceData?.id || '').padStart(4, '0')}`;
                const orderId = draft?.orderId || getPendingOrderMap()[folioKey] || null;
                if (supabase && orderId) {
                    await supabase.from(TABLES.ordenes).update({ estado: 'convertida' }).eq('id', Number(orderId));
                    sessionStorage.removeItem(PENDING_DRAFT_KEY);
                    localStorage.removeItem(PENDING_DRAFT_KEY);
                }
            } catch (e) {}
            return res;
        };
    }

    /* --- FLUJO 2: CONTABILIDAD MENSUAL --- */
    window.openApp2ContabilidadScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-contabilidad-screen');
        poblarCategoriasContabilidad();
        renderQuickMonths();
        window.app2ActualizarGuiaCategoria();
        await window.app2CargarContabilidad();
    };

    function renderQuickMonths() {
        const box = document.getElementById('a2-conta-quick-months');
        const current = document.getElementById('a2-conta-mes')?.value || getCurrentMonthKey();
        if (!box) return;
        box.innerHTML = [-2, -1, 0, 1, 2].map(d => {
            const mk = shiftMonthKey(getCurrentMonthKey(), d);
            return `<button type="button" class="a2-month-btn ${mk === current ? 'active' : ''}" onclick="window.app2SelectMonth('${mk}')">${esc(formatMonthShort(mk))}</button>`;
        }).join('');
    }

    window.app2SelectMonth = async function (mk) {
        const inp = document.getElementById('a2-conta-mes');
        if (inp) inp.value = mk;
        renderQuickMonths();
        await window.app2CargarContabilidad();
    };

    window.app2StepMonth = async function (delta) {
        const inp = document.getElementById('a2-conta-mes');
        const next = shiftMonthKey(inp?.value || getCurrentMonthKey(), delta);
        if (inp) inp.value = next;
        renderQuickMonths();
        await window.app2CargarContabilidad();
    };

    function poblarCategoriasContabilidad() {
        const sel = document.getElementById('a2-mov-categoria');
        if (!sel) return;
        sel.innerHTML = EXPENSE_CATEGORIES.map(c => `<option value="${c.id}">${esc(c.label)} — [${c.naturaleza} / ${c.frecuencia}]</option>`).join('');
    }

    window.app2ActualizarGuiaCategoria = function () {
        const sel = document.getElementById('a2-mov-categoria');
        const guide = document.getElementById('a2-categoria-guide');
        if (!sel || !guide) return;
        const meta = getCategoryMeta(sel.value);
        guide.innerHTML = `<strong>${esc(meta.label)}:</strong> ${esc(meta.guide)} <span class="a2-pill">${meta.naturaleza}</span> <span class="a2-pill ${meta.frecuencia === 'FIJO' ? 'a2-pill-fixed' : 'a2-pill-var'}">${meta.frecuencia}</span>`;
    };

    window.app2AplicarClasificador = function () {
        const input = document.getElementById('a2-helper-input');
        const res = document.getElementById('a2-helper-result');
        const sel = document.getElementById('a2-mov-categoria');
        if (!input || !res || !sel) return;
        const txt = input.value.trim();
        if (!txt) return alert('Escribe qué vas a registrar.');
        const meta = getCategoryMeta(inferCategoryFromHelper(txt));
        sel.value = meta.id;
        window.app2ActualizarGuiaCategoria();
        res.innerHTML = `Detectado: <strong>${esc(meta.label)}</strong> → <strong>${meta.naturaleza}</strong> / <strong>${meta.frecuencia}</strong>.`;
    };

    window.app2LimpiarFormContabilidad = function () {
        app2EditingMovId = null;
        ['a2-helper-input', 'a2-mov-proveedor', 'a2-mov-monto', 'a2-mov-concepto'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
        document.getElementById('a2-mov-estado').value = 'pagado';
        document.getElementById('a2-mov-fecha').value = getTodayDate();
        document.getElementById('a2-form-mov-title').textContent = '📖 Hoja 1 — Registro y Clasificador';
        document.getElementById('a2-btn-guardar-mov').textContent = '+ Sumar al día / mes';
        document.getElementById('a2-btn-cancelar-edit').style.display = 'none';
    };

    function parseMovMeta(mov) {
        let parsed = {};
        if (mov?.notas) {
            try { const obj = JSON.parse(mov.notas); if (obj && typeof obj === 'object') parsed = obj; } catch (e) {}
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
        const meta = getCategoryMeta(document.getElementById('a2-mov-categoria')?.value || 'otros_servicios');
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
            notas: JSON.stringify({ categoria: meta.id, naturaleza: meta.naturaleza, frecuencia: meta.frecuencia })
        };

        if (app2EditingMovId) {
            const { error } = await supabase.from(TABLES.movimientos).update(payload).eq('id', app2EditingMovId);
            if (error) return alert('Error actualizando: ' + error.message);
        } else {
            const { data: ins, error } = await supabase.from(TABLES.movimientos).insert([{ cuenta_id: null, ...payload }]).select().single();
            if (error) return alert('Error guardando: ' + error.message);
            if (estadoPago === 'pagado') recordPaidLog({ id: ins?.id || Date.now(), month: mesCierre, concepto, monto, paidAt: getTodayDate() });
        }

        document.getElementById('a2-conta-mes').value = mesCierre;
        renderQuickMonths();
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
        if (!supabase || !confirm('¿Eliminar este movimiento?')) return;
        const { error } = await supabase.from(TABLES.movimientos).delete().eq('id', movId);
        if (error) return alert('Error eliminando: ' + error.message);
        if (app2EditingMovId === movId) window.app2LimpiarFormContabilidad();
        await window.app2CargarContabilidad();
    };

    window.app2MarcarMovimientoPagado = async function (movId, montoTotal, concepto) {
        const supabase = db();
        if (!supabase || !confirm('¿Marcar este movimiento como PAGADO?')) return;
        const hoy = getTodayDate();
        const { error } = await supabase.from(TABLES.movimientos).update({ estado_pago: 'pagado', monto_pagado: montoTotal, fecha_pago: new Date().toISOString() }).eq('id', movId);
        if (error) return alert('Error: ' + error.message);
        recordPaidLog({ id: movId, month: document.getElementById('a2-conta-mes')?.value || getCurrentMonthKey(), concepto, monto: montoTotal, paidAt: hoy });
        await window.app2CargarContabilidad();
    };

    function calcularIngresosYGananciaMes(mes) {
        const marks = getProfitMarks();
        let facturado = 0;
        let gananciaMarcada = 0;
        getClientsSafe().forEach(c => {
            (c.invoices || []).forEach(inv => {
                if (!inv || inv.archived || inv.docMode === 'inspection') return;
                if (extractMonthKey(inv.paidAt || inv.date) === mes) {
                    facturado += parseFloat(String(inv.totalDue || '0').replace(/[^0-9.-]+/g, '')) || 0;
                    const key = `${c.id}_${inv.id}`;
                    if (marks[key] !== undefined) gananciaMarcada += Number(marks[key]) || 0;
                }
            });
        });
        return { facturado, gananciaMarcada };
    }

    window.app2CargarContabilidad = async function () {
        const supabase = db();
        const mes = document.getElementById('a2-conta-mes')?.value || getCurrentMonthKey();
        const kpisEl = document.getElementById('a2-conta-kpis');
        const invEl = document.getElementById('a2-inventario-resumen');
        const listEl = document.getElementById('a2-movimientos-list');
        const paidTblEl = document.getElementById('a2-pagos-historial-tabla');
        if (!supabase || !kpisEl || !invEl || !listEl || !paidTblEl) return;

        renderQuickMonths();
        const { data: movs, error } = await supabase.from(TABLES.movimientos).select('*').eq('mes_cierre', mes).order('fecha_movimiento', { ascending: false });
        if (error) { listEl.innerHTML = `<p style="color:#ff6b6b;">Error: ${esc(error.message)}</p>`; return; }

        const rows = movs || [];
        let fijos = 0, variables = 0, costos = 0, gastos = 0, creditosPendientes = 0;
        const byCat = {};
        const paidRows = [];

        rows.forEach(m => {
            const meta = parseMovMeta(m);
            const amt = Number(m.monto) || 0;
            if (meta.frecuencia === 'FIJO') fijos += amt; else variables += amt;
            if (meta.naturaleza === 'COSTO') costos += amt; else gastos += amt;
            if (m.estado_pago !== 'pagado') creditosPendientes += Math.max(0, amt - (Number(m.monto_pagado) || 0));
            else paidRows.push({ concepto: m.concepto, monto: amt, fechaPago: m.fecha_pago ? String(m.fecha_pago).slice(0, 10) : m.fecha_movimiento });
            if (!byCat[meta.categoriaId]) byCat[meta.categoriaId] = { label: meta.categoriaLabel, naturaleza: meta.naturaleza, total: 0, count: 0 };
            byCat[meta.categoriaId].total += amt;
            byCat[meta.categoriaId].count += 1;
        });

        getPaidLog().filter(p => p.month === mes).forEach(p => {
            if (!paidRows.some(r => r.concepto === p.concepto && r.monto === p.monto && r.fechaPago === p.paidAt)) {
                paidRows.push({ concepto: p.concepto, monto: p.monto, fechaPago: p.paidAt });
            }
        });

        const { facturado, gananciaMarcada } = calcularIngresosYGananciaMes(mes);
        kpisEl.innerHTML = `
            <div class="a2-kpi-card"><div class="a2-kpi-label">Gastos fijos mes</div><div class="a2-kpi-val" style="color:#fde68a;">${money(fijos)}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Variables / costos</div><div class="a2-kpi-val">${money(variables)}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Facturado / Ganancia</div><div class="a2-kpi-val">${money(facturado)} / <span style="color:#4ade80;">${money(gananciaMarcada)}</span></div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Créditos / Pendientes</div><div class="a2-kpi-val" style="color:#f87171;">${money(creditosPendientes)}</div></div>
        `;

        const catRows = Object.values(byCat).map(c => `<tr><td>${esc(c.label)}</td><td><span class="a2-pill">${esc(c.naturaleza)}</span></td><td>${c.count}</td><td style="text-align:right; font-weight:bold;">${money(c.total)}</td></tr>`).join('');
        invEl.innerHTML = `<div style="font-size:11px; color:#bae6fd; margin-bottom:6px;">Gastos: <strong>${money(gastos)}</strong> • Costos: <strong>${money(costos)}</strong> • Total: <strong>${money(fijos + variables)}</strong></div><table class="a2-table"><thead><tr><th>Apartado</th><th>Tipo</th><th>Mov.</th><th style="text-align:right;">Total</th></tr></thead><tbody>${catRows || '<tr><td colspan="4" style="text-align:center; color:#94a3b8;">Sin datos</td></tr>'}</tbody></table>`;

        listEl.innerHTML = !rows.length
            ? `<p style="color:#94a3b8; text-align:center; padding:10px;">Sin movimientos en ${esc(formatMonthLabel(mes))}.</p>`
            : rows.map(m => {
                const meta = parseMovMeta(m);
                const pend = m.estado_pago !== 'pagado';
                const encoded = encodeURIComponent(JSON.stringify(m));
                const safeConcept = encodeURIComponent(m.concepto || '');
                return `
                    <div style="background:#040811; border:1px solid #163252; border-radius:8px; padding:9px; margin-bottom:7px;">
                        <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                            <div><strong style="color:#fff;">${esc(m.concepto)}</strong> <span class="a2-pill">${meta.naturaleza}</span><div style="font-size:11px; color:#94a3b8;">${esc(m.fecha_movimiento)} • ${esc(meta.categoriaLabel)}</div></div>
                            <strong style="color:${pend ? '#f87171' : '#4ade80'};">${money(m.monto)}</strong>
                        </div>
                        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:7px;">
                            ${pend ? `<button type="button" class="a2-btn-sm" style="background:#059669; color:#fff;" onclick="window.app2MarcarMovimientoPagado(${m.id}, ${Number(m.monto)}, decodeURIComponent('${safeConcept}'))">✓ Pagado</button>` : ''}
                            <button type="button" class="a2-btn-sm" style="background:#0284c7; color:#fff;" onclick="window.app2EditarMovimiento('${encoded}')">✏️ Editar</button>
                            <button type="button" class="a2-btn-sm" style="background:#dc2626; color:#fff;" onclick="window.app2EliminarMovimiento(${m.id})">🗑️ Eliminar</button>
                        </div>
                    </div>
                `;
            }).join('');

        paidTblEl.innerHTML = !paidRows.length
            ? `<div style="font-size:11px; color:#94a3b8;">Sin pagos marcados en este mes.</div>`
            : `<table class="a2-table"><thead><tr><th>Concepto</th><th>Estado</th><th>Monto</th><th>Fecha</th></tr></thead><tbody>${paidRows.map(p => `<tr><td>${esc(p.concepto)}</td><td style="color:#4ade80; font-weight:bold;">Pagado</td><td>${money(p.monto)}</td><td>${esc(p.fechaPago)}</td></tr>`).join('')}</tbody></table>`;
    };

    /* --- FLUJO 3: HISTORIAL INTERNO TALLER --- */
    window.openApp2HistorialScreen = async function () {
        ensureMenuButtonsAndScreens();
        showApp2Screen('app2-historial-screen');
        await window.app2CargarHistorial();
    };

    window.app2SetHistMonth = function (monthKey) { app2HistMonthFilter = monthKey || 'ALL'; window.app2CargarHistorial(); };
    window.app2ToggleClienteGroup = function (clientKey) { if (app2ExpandedClients.has(clientKey)) app2ExpandedClients.delete(clientKey); else app2ExpandedClients.add(clientKey); window.app2CargarHistorial(); };
    window.app2TogglePlateGroup = function (plateKey) { if (app2ExpandedPlates.has(plateKey)) app2ExpandedPlates.delete(plateKey); else app2ExpandedPlates.add(plateKey); window.app2CargarHistorial(); };

    window.app2VerFacturaDesdeHistorial = function (clientId, invoiceId) {
        const clients = getClientsSafe();
        const client = clients.find(c => String(c.id) === String(clientId)) || window.currentClient || null;
        const inv = client
            ? (client.invoices || []).find(i => String(i.id) === String(invoiceId))
            : window.currentlyViewedInvoice;
        if (!inv) return;

        window.currentClient = client;
        window.currentlyViewedInvoice = inv;
        app2ReturnScreen = 'app2-historial-screen';
        app2ViewerBackScreen = 'app2-historial-screen';
        app2ActiveInvoiceCtx = { clientId: client?.id ?? 'sin_cliente', invoiceId: inv.id, markKey: `${client?.id ?? 'sin_cliente'}_${inv.id}` };
        hideAllApp2Screens();
        if (typeof window.viewSavedInvoice === 'function') {
            window.viewSavedInvoice(inv, 'app2-historial-screen');
            revealViewerContainer();
        }
    };

    window.app2EditarFacturaDesdeHistorial = function (clientId, invoiceId, fallbackInvoice = null) {
        const clients = getClientsSafe();
        let client = (clientId !== null && clientId !== undefined)
            ? clients.find(c => String(c.id) === String(clientId))
            : null;

        let inv = client
            ? (client.invoices || []).find(i => String(i.id) === String(invoiceId))
            : null;

        if (!inv) {
            for (const c of clients) {
                const found = (c.invoices || []).find(i => String(i.id) === String(invoiceId));
                if (found) {
                    client = c;
                    inv = found;
                    break;
                }
            }
        }

        if (!inv) {
            inv = fallbackInvoice || window.currentlyViewedInvoice || null;
            client = client || window.currentClient || null;
        }
        if (!inv) return;

        window.currentClient = client;
        window.currentlyViewedInvoice = inv;
        app2ReturnScreen = 'app2-historial-screen';
        app2ActiveInvoiceCtx = {
            clientId: client?.id ?? 'sin_cliente',
            invoiceId: inv.id,
            markKey: `${client?.id ?? 'sin_cliente'}_${inv.id}`
        };

        hideAllApp2Screens();
        document.querySelectorAll('.screen').forEach(s => {
            s.classList.remove('active');
            s.style.display = 'none';
        });

        const tbodyBefore = document.querySelector('#itemsTable tbody');
        if (tbodyBefore) tbodyBefore.innerHTML = '';

        if (typeof window.editSavedInvoice === 'function') {
            window.editSavedInvoice();
        }

        window.editingInvoiceId = inv.id;
        window.currentClient = client;
        window.currentlyViewedInvoice = inv;

        populateInvoiceEditorFromData(inv, client);
        syncArchiveButtonForEditing();

        const editScreen = document.getElementById('invoice-content');
        if (editScreen) {
            editScreen.classList.add('active');
            editScreen.style.display = 'flex';
            editScreen.style.flexDirection = 'column';
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.app2CargarHistorial = async function () {
        const listEl = document.getElementById('a2-historial-list');
        const sumEl = document.getElementById('a2-hist-profit-summary');
        const tabsEl = document.getElementById('a2-hist-month-tabs');
        if (!listEl || !sumEl || !tabsEl) return;

        const qCliente = (document.getElementById('a2-hist-buscar-cliente')?.value || '').toLowerCase().trim();
        const qGeneral = (document.getElementById('a2-hist-buscar')?.value || '').toLowerCase().trim();
        const marks = getProfitMarks();
        const registros = [];
        const monthsSet = new Set();

        getClientsSafe().forEach(c => {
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
            .concat(sortedMonths.map(mk => `<button type="button" class="a2-month-btn ${app2HistMonthFilter === mk ? 'active' : ''}" onclick="window.app2SetHistMonth('${esc(mk)}')">📅 ${esc(formatMonthLabel(mk))}</button>`)).join('');

        const filtrados = registros.filter(r => {
            if (app2HistMonthFilter !== 'ALL' && r.monthKey !== app2HistMonthFilter) return false;
            const cName = String(r.client.name || '').toLowerCase();
            if (qCliente && !cName.includes(qCliente)) return false;
            if (!qGeneral) return true;
            const plate = String(r.inv.carDetails?.plate || '').toLowerCase();
            const folio = `inv-${String(r.inv.id).padStart(4, '0')}`;
            return cName.includes(qGeneral) || plate.includes(qGeneral) || folio.includes(qGeneral);
        });

        const totalFacturado = filtrados.reduce((s, r) => s + r.total, 0);
        const totalGanancia = filtrados.reduce((s, r) => s + (r.profit || 0), 0);
        const marcadosCount = filtrados.filter(r => r.profit !== null).length;

        const groupedClientsMap = {};
        filtrados.forEach(r => {
            const cKey = normalizeClientKey(r.client.name);
            if (!groupedClientsMap[cKey]) {
                groupedClientsMap[cKey] = { key: cKey, name: String(r.client.name || 'Sin cliente').trim(), totalFacturado: 0, platesMap: {} };
            }
            groupedClientsMap[cKey].totalFacturado += r.total;
            const plate = String(r.inv.carDetails?.plate || 'SIN PLACA').trim().toUpperCase();
            if (!groupedClientsMap[cKey].platesMap[plate]) groupedClientsMap[cKey].platesMap[plate] = { plate, total: 0, invoices: [] };
            groupedClientsMap[cKey].platesMap[plate].total += r.total;
            groupedClientsMap[cKey].platesMap[plate].invoices.push(r);
        });

        const groupedClients = Object.values(groupedClientsMap).sort((a, b) => compareAZ(a.name, b.name));
        sumEl.innerHTML = `
            <div class="a2-kpi-card"><div class="a2-kpi-label">Clientes</div><div class="a2-kpi-val">${groupedClients.length}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Recibos / Marcados</div><div class="a2-kpi-val">${filtrados.length} / ${marcadosCount}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Total cobrado</div><div class="a2-kpi-val">${money(totalFacturado)}</div></div>
            <div class="a2-kpi-card"><div class="a2-kpi-label">Ganancia marcada</div><div class="a2-kpi-val" style="color:#4ade80;">${money(totalGanancia)}</div></div>
        `;

        if (!groupedClients.length) {
            listEl.innerHTML = `<p style="color:#94a3b8; text-align:center; padding:16px;">No hay recibos con ese filtro.</p>`;
            return;
        }

        const autoOpenClient = (qCliente.length > 0 || qGeneral.length > 0);
        listEl.innerHTML = groupedClients.map(group => {
            const isClientOpen = autoOpenClient || app2ExpandedClients.has(group.key);
            const plates = Object.values(group.platesMap).sort((a, b) => compareAZ(a.plate, b.plate));
            return `
                <div class="a2-panel" style="padding:10px 12px; margin-bottom:9px;">
                    <button type="button" class="a2-client-btn ${isClientOpen ? 'open' : ''}" onclick="window.app2ToggleClienteGroup('${esc(group.key)}')">
                        <span>👤 ${esc(group.name)} <span class="a2-pill" style="margin-left:8px;">${plates.length} placa(s)</span></span>
                        <span><strong style="color:#38bdf8;">${money(group.totalFacturado)}</strong> <span style="margin-left:8px; font-size:11px;">${isClientOpen ? '▲' : '▼'}</span></span>
                    </button>
                    ${isClientOpen ? `
                        <div style="padding-left:6px;">
                            ${plates.map(pObj => {
                                const plateKey = `${group.key}__${pObj.plate}`;
                                const isPlateOpen = qGeneral.length > 0 || app2ExpandedPlates.has(plateKey);
                                return `
                                    <button type="button" class="a2-plate-toggle-btn ${isPlateOpen ? 'open' : ''}" onclick="window.app2TogglePlateGroup('${esc(plateKey)}')">
                                        <span>🚗 [${esc(pObj.plate)}] <span class="a2-pill" style="margin-left:6px;">${pObj.invoices.length} factura(s)</span></span>
                                        <span>${money(pObj.total)} ${isPlateOpen ? '▲' : '▼'}</span>
                                    </button>
                                    ${isPlateOpen ? pObj.invoices.map(r => {
                                        const folio = `INV-${String(r.inv.id).padStart(4, '0')}`;
                                        const veh = [r.inv.carDetails?.year, r.inv.carDetails?.make, r.inv.carDetails?.model].filter(Boolean).join(' ') || 'Vehículo';
                                        const profitBadge = r.profit !== null
                                            ? `<span class="a2-pill" style="border-color:#22c55e; color:#4ade80;">Ganancia: ${money(r.profit)}</span>`
                                            : `<span class="a2-pill" style="border-color:#64748b; color:#94a3b8;">Sin ganancia</span>`;
                                        return `
                                            <div class="a2-inv-card">
                                                <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; align-items:center;">
                                                    <div>
                                                        <strong style="color:#38bdf8;">${folio}</strong> • ${esc(veh)} • Fecha: ${esc(r.inv.paidAt || r.inv.date || '')}
                                                        <span style="margin-left:6px;">${profitBadge}</span>
                                                    </div>
                                                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                                                        <strong>Total: ${money(r.total)}</strong>
                                                        <button type="button" class="a2-btn-sm" style="background:#0284c7; color:#fff;" onclick="window.app2VerFacturaDesdeHistorial(${r.client.id}, ${r.inv.id})">Ver recibo</button>
                                                        <button type="button" class="a2-btn-sm" style="background:#f59e0b; color:#000;" onclick="window.app2EditarFacturaDesdeHistorial(${r.client.id}, ${r.inv.id})">Editar Factura</button>
                                                    </div>
                                                </div>
                                            </div>
                                        `;
                                    }).join('') : ''}
                                `;
                            }).join('')}
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('');
    };

    function bootApp2() {
        ensureMenuButtonsAndScreens();
        bindViewerAttachmentsHook();
        bindReceiptConversionHook();
        bindCancelBackHook();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootApp2);
    } else {
        bootApp2();
    }
})();
