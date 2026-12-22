// Modules/DebtsReportsModule.js
const MONTHS_ES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatMoney(amount) {
    const num = Number(amount || 0);
    return '$' + num.toFixed(2);
}

function parseInvoiceDate(inv) {
    const raw = inv?.date || inv?.created_at || inv?.updated_at || '';
    const dt = raw ? new Date(raw) : new Date();
    if (Number.isNaN(dt.getTime())) {
        return { year: 'Sin fecha', monthIndex: -1, key: 'unknown', label: 'Sin fecha', ts: 0 };
    }
    const year = dt.getFullYear();
    const monthIndex = dt.getMonth();
    const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const label = `${MONTHS_ES[monthIndex]} ${year}`;
    return { year, monthIndex, key, label, ts: dt.getTime() };
}

function getInvoiceTotal(inv) {
    if (typeof inv?.total === 'number') return inv.total;
    const parsed = Number(String(inv?.total ?? inv?.amount ?? 0).replace(/[^0-9.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
}

function getInvoicePaidAmount(inv) {
    const parsed = Number(String(inv?.paidAmount ?? inv?.paid_amount ?? 0).replace(/[^0-9.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
}

function getInvoiceBalance(inv) {
    if (inv?.status === 'paid' || inv?.paid === true) return 0;
    return Math.max(0, getInvoiceTotal(inv) - getInvoicePaidAmount(inv));
}

export class DebtsReportsModule {
    constructor(deps = {}) {
        this.getInvoices = deps.getInvoices || (() => []);
        this.getClients = deps.getClients || (() => []);
        this.getPersonalDebts = deps.getPersonalDebts || (() => []);
        this.saveInvoiceRecord = deps.saveInvoiceRecord || (async () => {});
        this.savePersonalDebts = deps.savePersonalDebts || (async () => {});
        this.openInvoiceViewer = deps.openInvoiceViewer || (() => {});
        this.onDataChanged = deps.onDataChanged || (async () => {});
    }

    getActiveInvoices() {
        return (this.getInvoices() || []).filter(inv => !inv?.archived && !inv?.isArchived);
    }

    getArchivedInvoices() {
        return (this.getInvoices() || []).filter(inv => Boolean(inv?.archived || inv?.isArchived));
    }

    renderDebtsScreen() {
        const summaryEl = document.getElementById('debts-global-summary');
        const containerEl = document.getElementById('debts-list-container');
        if (!containerEl) return;

        const pendingInvoices = this.getActiveInvoices().filter(inv => getInvoiceBalance(inv) > 0.009);
        const byClient = new Map();

        let totalDebt = 0;
        for (const inv of pendingInvoices) {
            const clientName = (inv.customerName || inv.clientName || 'Cliente sin nombre').trim();
            const plate = (inv.plate || inv.carPlate || 'SIN-PLACA').trim().toUpperCase();
            const balance = getInvoiceBalance(inv);
            totalDebt += balance;

            if (!byClient.has(clientName)) {
                byClient.set(clientName, { name: clientName, total: 0, plates: new Map() });
            }
            const clientGroup = byClient.get(clientName);
            clientGroup.total += balance;

            if (!clientGroup.plates.has(plate)) {
                clientGroup.plates.set(plate, { plate, total: 0, invoices: [] });
            }
            const plateGroup = clientGroup.plates.get(plate);
            plateGroup.total += balance;
            plateGroup.invoices.push(inv);
        }

        if (summaryEl) {
            summaryEl.innerHTML = `
                <div><strong>Clientes con deuda:</strong> ${byClient.size}</div>
                <div><strong>Facturas pendientes:</strong> ${pendingInvoices.length}</div>
                <div><strong>Total por cobrar:</strong> ${formatMoney(totalDebt)}</div>
            `;
        }

        if (byClient.size === 0) {
            containerEl.innerHTML = '<p style="opacity:0.75;">No hay deudas pendientes por cobrar.</p>';
            return;
        }

        const groups = Array.from(byClient.values()).sort((a, b) => b.total - a.total);
        containerEl.innerHTML = groups.map((group, idx) => {
            const platesHtml = Array.from(group.plates.values()).map(plateGroup => {
                const rowsHtml = plateGroup.invoices.map(inv => {
                    const id = String(inv.id ?? inv.folio ?? '');
                    const folio = escapeHtml(inv.folio || inv.invoiceNumber || id || 'S/F');
                    const dateStr = escapeHtml(inv.date || '');
                    const total = getInvoiceTotal(inv);
                    const paid = getInvoicePaidAmount(inv);
                    const balance = getInvoiceBalance(inv);

                    return `
                        <div class="debt-invoice-row">
                            <div class="debt-invoice-left">
                                <button type="button" class="btn-invoice-link" data-action="view" data-id="${escapeHtml(id)}">Folio ${folio}</button>
                                <span class="debt-invoice-date">${dateStr}</span>
                            </div>
                            <div class="debt-invoice-right">
                                <span class="debt-invoice-price">${formatMoney(balance)}</span>
                                <button type="button" class="btn-abonar-action" data-action="abonar" data-id="${escapeHtml(id)}">Abonar</button>
                                <button type="button" class="btn-pay-action" data-action="pay" data-id="${escapeHtml(id)}">Marcar Pagada</button>
                            </div>
                            ${paid > 0 ? `<div class="debt-abono-info" style="width:100%;">Abonado: <strong>${formatMoney(paid)}</strong> de ${formatMoney(total)}</div>` : ''}
                        </div>
                    `;
                }).join('');

                return `
                    <div class="debt-plate-box">
                        <div class="debt-plate-header">
                            <div>
                                <div class="debt-plate-title">Placa: ${escapeHtml(plateGroup.plate)}</div>
                                <div class="debt-plate-subtitle">${plateGroup.invoices.length} factura(s)</div>
                            </div>
                            <div class="debt-plate-total">${formatMoney(plateGroup.total)}</div>
                        </div>
                        <div class="debt-plate-body">${rowsHtml}</div>
                    </div>
                `;
            }).join('');

            return `
                <div class="panel">
                    <button type="button" class="debtor-name-btn" data-toggle="debtor-${idx}">
                        <span><strong>${escapeHtml(group.name)}</strong></span>
                        <span><strong>${formatMoney(group.total)}</strong></span>
                    </button>
                    <div id="debtor-${idx}" style="display:block;">${platesHtml}</div>
                </div>
            `;
        }).join('');

        containerEl.querySelectorAll('[data-toggle]').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = document.getElementById(btn.dataset.toggle);
                if (target) {
                    target.style.display = target.style.display === 'none' ? 'block' : 'none';
                }
            });
        });

        containerEl.querySelectorAll('[data-action]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const action = btn.dataset.action;
                if (action === 'view') this.openInvoiceViewer(id);
                if (action === 'abonar') await this.abonarDebtInvoice(id);
                if (action === 'pay') await this.payDebtInvoice(id);
            });
        });
    }

    async abonarDebtInvoice(invoiceId) {
        const invoices = this.getInvoices() || [];
        const inv = invoices.find(x => String(x.id ?? x.folio) === String(invoiceId));
        if (!inv) return;

        const balance = getInvoiceBalance(inv);
        const input = prompt(`Saldo pendiente: ${formatMoney(balance)}. ¿Cuánto deseas abonar?`);
        if (input === null) return;

        const abono = Number(String(input).replace(/[^0-9.-]/g, ''));
        if (!Number.isFinite(abono) || abono <= 0) {
            alert('Ingresa un monto válido mayor a 0.');
            return;
        }

        const nextPaid = getInvoicePaidAmount(inv) + abono;
        const total = getInvoiceTotal(inv);
        const updated = {
            ...inv,
            paidAmount: nextPaid,
            status: nextPaid >= total - 0.009 ? 'paid' : 'pending',
            paid: nextPaid >= total - 0.009,
            updatedAt: new Date().toISOString()
        };

        await this.saveInvoiceRecord(updated);
        await this.onDataChanged();
        this.renderDebtsScreen();
    }

    async payDebtInvoice(invoiceId) {
        const invoices = this.getInvoices() || [];
        const inv = invoices.find(x => String(x.id ?? x.folio) === String(invoiceId));
        if (!inv) return;

        const total = getInvoiceTotal(inv);
        const updated = {
            ...inv,
            paidAmount: total,
            status: 'paid',
            paid: true,
            paidAt: new Date().toISOString()
        };

        await this.saveInvoiceRecord(updated);
        await this.onDataChanged();
        this.renderDebtsScreen();
    }

    renderMonthlyGroups(containerId, invoicesList, emptyText) {
        const containerEl = document.getElementById(containerId);
        if (!containerEl) return;

        if (!invoicesList.length) {
            containerEl.innerHTML = `<p style="opacity:0.75;">${escapeHtml(emptyText)}</p>`;
            return;
        }

        const groups = new Map();
        for (const inv of invoicesList) {
            const info = parseInvoiceDate(inv);
            if (!groups.has(info.key)) {
                groups.set(info.key, { key: info.key, label: info.label, ts: info.ts, total: 0, items: [] });
            }
            const g = groups.get(info.key);
            g.total += getInvoiceTotal(inv);
            g.items.push(inv);
        }

        const sorted = Array.from(groups.values()).sort((a, b) => b.key.localeCompare(a.key));
        containerEl.innerHTML = sorted.map(g => {
            const rows = g.items.map(inv => {
                const id = String(inv.id ?? inv.folio ?? '');
                const client = escapeHtml(inv.customerName || inv.clientName || 'Cliente');
                const plate = escapeHtml(inv.plate || inv.carPlate || '');
                const folio = escapeHtml(inv.folio || inv.invoiceNumber || id || 'S/F');
                return `
                    <div class="month-work-row" data-view-id="${escapeHtml(id)}">
                        <div>
                            <strong>Folio ${folio}</strong> — ${client}
                            ${plate ? `<span class="month-badge">${plate}</span>` : ''}
                        </div>
                        <div><strong>${formatMoney(getInvoiceTotal(inv))}</strong></div>
                    </div>
                `;
            }).join('');

            return `
                <div class="month-group-card">
                    <div class="month-group-header">
                        <div>
                            <strong>${escapeHtml(g.label)}</strong>
                            <span class="month-badge">${g.items.length} recibo(s)</span>
                        </div>
                        <strong>${formatMoney(g.total)}</strong>
                    </div>
                    <div>${rows}</div>
                </div>
            `;
        }).join('');

        containerEl.querySelectorAll('[data-view-id]').forEach(el => {
            el.addEventListener('click', () => this.openInvoiceViewer(el.dataset.viewId));
        });
    }

    renderGlobalMonthlySummary() {
        this.renderMonthlyGroups(
            'global-monthly-list',
            this.getActiveInvoices(),
            'No hay trabajos registrados por mes.'
        );
    }

    renderArchiveScreen() {
        this.renderMonthlyGroups(
            'archive-monthly-list',
            this.getArchivedInvoices(),
            'No hay recibos en el archivo.'
        );
    }

    renderClientMonthlySummary(clientName) {
        const target = String(clientName || '').trim().toLowerCase();
        const items = this.getActiveInvoices().filter(
            inv => String(inv.customerName || inv.clientName || '').trim().toLowerCase() === target
        );
        this.renderMonthlyGroups(
            'client-monthly-list',
            items,
            'Este cliente no tiene trabajos agrupados por mes.'
        );
    }

    renderClientDebtsTab(clientName) {
        const containerEl = document.getElementById('client-debts-list');
        if (!containerEl) return;

        const target = String(clientName || '').trim().toLowerCase();
        const debts = this.getActiveInvoices().filter(inv => {
            const name = String(inv.customerName || inv.clientName || '').trim().toLowerCase();
            return name === target && getInvoiceBalance(inv) > 0.009;
        });

        if (!debts.length) {
            containerEl.innerHTML = '<p style="opacity:0.75;">Este cliente no tiene deudas pendientes.</p>';
            return;
        }

        containerEl.innerHTML = debts.map(inv => {
            const id = String(inv.id ?? inv.folio ?? '');
            const folio = escapeHtml(inv.folio || inv.invoiceNumber || id || 'S/F');
            const balance = getInvoiceBalance(inv);
            return `
                <div class="debt-invoice-row">
                    <div>
                        <button type="button" class="btn-invoice-link" data-view-id="${escapeHtml(id)}">Folio ${folio}</button>
                        <span class="debt-invoice-date">${escapeHtml(inv.date || '')}</span>
                    </div>
                    <div class="debt-invoice-right">
                        <span class="debt-invoice-price">${formatMoney(balance)}</span>
                        <button type="button" class="btn-pay-action" data-pay-id="${escapeHtml(id)}">Marcar Pagada</button>
                    </div>
                </div>
            `;
        }).join('');

        containerEl.querySelectorAll('[data-view-id]').forEach(btn => {
            btn.addEventListener('click', () => this.openInvoiceViewer(btn.dataset.viewId));
        });
        containerEl.querySelectorAll('[data-pay-id]').forEach(btn => {
            btn.addEventListener('click', () => this.payDebtInvoice(btn.dataset.payId));
        });
    }

    async addPersonalDebt() {
        const titleEl = document.getElementById('pdebt-title');
        const amountEl = document.getElementById('pdebt-amount');
        const textEl = document.getElementById('pdebt-text');
        const title = (titleEl?.value || '').trim();
        const amount = Number(amountEl?.value || 0);
        const text = (textEl?.value || '').trim();

        if (!title || !Number.isFinite(amount) || amount <= 0) {
            alert('Completa el concepto y un monto válido.');
            return;
        }

        const list = [...(this.getPersonalDebts() || [])];
        list.unshift({
            id: String(Date.now()),
            title,
            amount,
            text,
            paid: false,
            createdAt: new Date().toISOString()
        });

        await this.savePersonalDebts(list);
        if (titleEl) titleEl.value = '';
        if (amountEl) amountEl.value = '';
        if (textEl) textEl.value = '';
        this.renderPersonalDebtsScreen();
    }

    renderPersonalDebtsScreen() {
        const listEl = document.getElementById('personal-debts-list');
        const totalEl = document.getElementById('personal-debts-total');
        if (!listEl) return;

        const list = this.getPersonalDebts() || [];
        const pendingTotal = list
            .filter(item => !item.paid)
            .reduce((acc, item) => acc + Number(item.amount || 0), 0);

        if (totalEl) {
            totalEl.textContent = `Total pendiente: ${formatMoney(pendingTotal)}`;
        }

        if (!list.length) {
            listEl.innerHTML = '<p style="opacity:0.75;">No hay registros privados.</p>';
            return;
        }

        listEl.innerHTML = list.map(item => `
            <div class="panel" style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                <div>
                    <strong style="${item.paid ? 'text-decoration:line-through; opacity:0.65;' : ''}">${escapeHtml(item.title)}</strong>
                    <div>${formatMoney(item.amount)}</div>
                    ${item.text ? `<div style="font-size:12px; opacity:0.8;">${escapeHtml(item.text)}</div>` : ''}
                </div>
                <div style="display:flex; gap:8px;">
                    <button type="button" class="btn-pay-action" data-toggle-pdebt="${escapeHtml(item.id)}">
                        ${item.paid ? 'Reabrir' : 'Pagado'}
                    </button>
                    <button type="button" class="btn-abonar-action" data-del-pdebt="${escapeHtml(item.id)}">Eliminar</button>
                </div>
            </div>
        `).join('');

        listEl.querySelectorAll('[data-toggle-pdebt]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const updated = (this.getPersonalDebts() || []).map(x =>
                    String(x.id) === btn.dataset.togglePdebt ? { ...x, paid: !x.paid } : x
                );
                await this.savePersonalDebts(updated);
                this.renderPersonalDebtsScreen();
            });
        });

        listEl.querySelectorAll('[data-del-pdebt]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const updated = (this.getPersonalDebts() || []).filter(x => String(x.id) !== btn.dataset.delPdebt);
                await this.savePersonalDebts(updated);
                this.renderPersonalDebtsScreen();
            });
        });
    }
}

let sharedDeps = {};

function resolveClientsArray() {
    const fromDeps = typeof sharedDeps.getClients === 'function' ? sharedDeps.getClients() : null;
    if (Array.isArray(fromDeps) && fromDeps.length) return fromDeps;

    const candidates = [
        window.clientsCache,
        window.cachedClients,
        window.clients,
        window.allClients
    ];
    for (const arr of candidates) {
        if (Array.isArray(arr) && arr.length) return arr;
    }
    return [];
}

export function setDebtsReportsDeps(deps = {}) {
    sharedDeps = { ...sharedDeps, ...deps };
}

export function openNewInvoiceFlow(mode = 'paid') {
    if (typeof window.openNewInvoiceFlow === 'function') {
        return window.openNewInvoiceFlow(mode);
    }
    const screen = document.getElementById('select-client-invoice');
    const title = document.getElementById('select-client-title');
    if (title) {
        title.textContent = mode === 'pending'
            ? '⏳ Nueva Factura Pendiente - Seleccionar Cliente'
            : '📄 Nueva Factura (Pagada) - Seleccionar Cliente';
    }
    document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
    if (screen) screen.classList.add('active');
}

export function renderArchiveScreen(deps = {}) {
    const instance = new DebtsReportsModule({ ...sharedDeps, ...deps });
    return instance.renderArchiveScreen();
}

export function renderClientList(containerEl, mode = false) {
    if (typeof window.renderClientList === 'function') {
        return window.renderClientList(containerEl, mode);
    }
    if (!containerEl) return;

    const clients = resolveClientsArray();
    const sorted = [...clients].sort((a, b) =>
        String(a?.name || a?.customerName || a?.nombre || '').localeCompare(
            String(b?.name || b?.customerName || b?.nombre || '')
        )
    );

    if (!sorted.length) {
        containerEl.innerHTML = '<p style="opacity:0.75;">No hay clientes registrados.</p>';
        return;
    }

    containerEl.innerHTML = sorted.map(client => {
        const name = escapeHtml(client?.name || client?.customerName || client?.nombre || 'Cliente');
        const phone = escapeHtml(client?.phone || client?.telefono || '');
        return `
            <div class="panel" style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
                <strong>${name}</strong>
                ${phone ? `<span style="opacity:0.8;">${phone}</span>` : ''}
            </div>
        `;
    }).join('');
}

export function renderGlobalMonthlySummary(deps = {}) {
    const instance = new DebtsReportsModule({ ...sharedDeps, ...deps });
    return instance.renderGlobalMonthlySummary();
}

export function resetDebtsNavigationState() {
    if (typeof window.resetDebtsNavigationState === 'function') {
        return window.resetDebtsNavigationState();
    }
    const containerEl = document.getElementById('debts-list-container');
    if (containerEl) containerEl.scrollTop = 0;
}

export function resetGlobalMonthlyNavigationState() {
    if (typeof window.resetGlobalMonthlyNavigationState === 'function') {
        return window.resetGlobalMonthlyNavigationState();
    }
    const containerEl = document.getElementById('global-monthly-list');
    if (containerEl) containerEl.scrollTop = 0;
}

export function updateSearchUI() {
    if (typeof window.updateSearchUI === 'function') {
        return window.updateSearchUI();
    }
}
