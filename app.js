// ============================================================
// Ultimate Auto Service — Entrypoint Principal (app.js)
// Conecta Core/*, Services/* y Modules/* con el DOM y window.*
// ============================================================

class UltimateAutoApp {
    constructor() {
        this.state = {
            currentClient: null,
            editingInvoiceId: null,
            currentlyViewedInvoice: null,
            previousViewerScreen: 'client-history-screen',
            currentDocMode: 'invoice', // 'invoice' | 'inspection'
            currentPaymentStatus: 'paid', // 'paid' | 'pending'
            vehicleHistorySourceScreen: 'main-menu'
        };

        this.screens = document.querySelectorAll('.screen');
        this.loginOverlay = document.getElementById('login-overlay');
        this.appContainer = document.getElementById('app-container');
    }

    // --- UTILIDAD PARA OBTENER SERVICIOS / MÓDULOS ---
    getService(name) {
        return window[name] || null;
    }

    getSupabaseService() {
        return this.getService('SupabaseService') || this.getService('supabaseService');
    }

    getConfig() {
        const cfg = window.APP_CONFIG || window.Config || window.config || {};
        const fallbackUser = typeof CORRECT_USER !== 'undefined' ? CORRECT_USER : 'Olmanguerra0628';
        const fallbackPass = typeof CORRECT_PASS !== 'undefined' ? CORRECT_PASS : 'Olman132';

        return {
            user: cfg.CORRECT_USER ?? window.CORRECT_USER ?? fallbackUser,
            pass: cfg.CORRECT_PASS ?? window.CORRECT_PASS ?? fallbackPass
        };
    }

    // --- NAVEGACIÓN ENTRE PANTALLAS ---
    async showScreen(screenId) {
        const supabaseSvc = this.getSupabaseService();

        if (supabaseSvc && typeof supabaseSvc.refreshClientsCache === 'function') {
            await supabaseSvc.refreshClientsCache();
        }
        if (
            (screenId === 'main-menu' || screenId === 'notes-screen') &&
            supabaseSvc &&
            typeof supabaseSvc.refreshNotesCache === 'function'
        ) {
            await supabaseSvc.refreshNotesCache();
        }

        this.screens.forEach(screen => screen.classList.remove('active'));
        const target = document.getElementById(screenId);
        if (target) target.classList.add('active');

        const routes = {
            'main-menu': () => window.renderStartupNotesBanner?.(),
            'clients-screen': () => window.renderClientList?.(document.getElementById('client-list'), false),
            'select-client-invoice': () => window.renderClientList?.(
                document.getElementById('invoice-client-list'),
                this.state.currentPaymentStatus === 'pending' ? 'pending' : true
            ),
            'search-invoices-screen': () => window.updateSearchUI?.(),
            'debts-screen': () => {
                if (window.DebtsReportsModule?.resetDrilldown) {
                    window.DebtsReportsModule.resetDrilldown();
                }
                window.renderDebtsScreen?.();
            },
            'notes-screen': () => window.renderNotesList?.(),
            'archive-screen': () => window.renderArchiveScreen?.(),
            'calendar-screen': () => window.renderCalendarScreen?.(),
            'users-screen': () => window.renderUsersScreen?.(),
            'monthly-summary-screen': () => {
                if (window.DebtsReportsModule?.resetMonthlyDrilldown) {
                    window.DebtsReportsModule.resetMonthlyDrilldown();
                }
                window.renderGlobalMonthlySummary?.();
            }
        };

        if (routes[screenId]) {
            routes[screenId]();
        }
    }

    // --- INICIO DE SESIÓN ---
    bindLogin() {
        const form = document.getElementById('login-form');
        if (!form) return;

        form.addEventListener('submit', async (event) => {
            event.preventDefault();

            const userInput = (document.getElementById('username')?.value || '').trim();
            const passInput = (document.getElementById('password')?.value || '').trim();
            const msgEl = document.getElementById('login-message');

            const { user: expectedUser, pass: expectedPass } = this.getConfig();

            if (userInput === expectedUser && passInput === expectedPass) {
                const supabaseSvc = this.getSupabaseService();
                try {
                    await supabaseSvc?.refreshClientsCache?.();
                    await supabaseSvc?.refreshNotesCache?.();
                } catch (err) {
                    console.error('Supabase init failed:', err);
                }

                if (this.loginOverlay) this.loginOverlay.style.display = 'none';
                if (this.appContainer) this.appContainer.style.display = 'block';

                window.initializeApp?.();
                await this.showScreen('main-menu');
                window.checkAndShowCalendarAlertsOnEntry?.();
                window.updateTenMinuteTimerUI?.();
            } else if (msgEl) {
                msgEl.textContent = 'Invalid username or password.';
            }
        });
    }

    // --- PROTECCIÓN CONTRA BOTÓN ATRÁS Y CIERRE ACCIDENTAL ---
    initGuards() {
        if (!window.history || !window.history.pushState) return;

        window.history.pushState({ appGuard: true }, '', window.location.href);

        window.addEventListener('popstate', () => {
            window.history.pushState({ appGuard: true }, '', window.location.href);

            const invoiceScreen = document.getElementById('invoice-content');
            const isEditingInvoice = invoiceScreen && invoiceScreen.classList.contains('active');

            if (isEditingInvoice) {
                const leave = confirm(
                    '¿Seguro que quieres salir de la factura/inspección actual? Los cambios no guardados se perderán.'
                );
                if (leave && typeof window.cancelInvoice === 'function') {
                    window.cancelInvoice();
                }
                return;
            }

            const mainMenu = document.getElementById('main-menu');
            if (
                this.appContainer &&
                this.appContainer.style.display !== 'none' &&
                mainMenu &&
                !mainMenu.classList.contains('active')
            ) {
                this.showScreen('main-menu');
            }
        });

        window.addEventListener('beforeunload', (e) => {
            const invoiceScreen = document.getElementById('invoice-content');
            if (invoiceScreen && invoiceScreen.classList.contains('active')) {
                e.preventDefault();
                e.returnValue = '';
            }
        });
    }

    // --- EXPONER REFERENCIAS GLOBALES PARA EL HTML ---
    exposeGlobals() {
        window.app = this;
        window.appState = this.state;
        window.showScreen = (screenId) => this.showScreen(screenId);
        window.printInvoicePrompt = () => window.print();
    }

    // --- ARRANQUE ---
    start() {
        this.exposeGlobals();
        this.bindLogin();
        this.initGuards();
    }
}

// Instanciar y arrancar la app
const ultimateAutoApp = new UltimateAutoApp();
ultimateAutoApp.start();
