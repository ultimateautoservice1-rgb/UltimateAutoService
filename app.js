// --- 1. CONFIGURATION ---
const CORRECT_USER = 'Olmanguerra0628';
const CORRECT_PASS = 'Olman132';
const INVOICE_COUNTER_KEY = 'lastInvoiceNumber';
const NOTES_STORAGE_KEY = 'ultimateAutoHauzNotes';
const NOTES_TABLE = 'Recordatorio';
const PERSONAL_ROW_ID = 999999;
const INITIAL_INVOICE_NUMBER = 1;
const TAX_RATE = 0.1025; // 10.25%

let itemCounter = 0;
let currentClient = null;
let editingInvoiceId = null;
let currentlyViewedInvoice = null;
let previousViewerScreen = 'client-history-screen';
let currentDocMode = 'invoice';
let currentPaymentStatus = 'paid';

let currentClientVehiclesMap = {};
let vehicleHistorySourceScreen = 'main-menu';

let activeGlobalMonthKey = null;
let activeGlobalMonthClientName = null;
let activeGlobalMonthPlate = null;
let activeClientMonthKey = null;
let activeClientMonthPlate = null;

const defaultDescriptions = [
    "Select Labor Work Done...",
    "Brake system overhaul",
    "Engine diagnostic and repair",
    "Oil change labor",
    "Tire rotation and balance",
    "Wiper blades replacement labor",
    "Other (Specify below)"
];

// --- 2. DOM ELEMENTS CACHING ---
const appContainer = document.getElementById('app-container');
const loginOverlay = document.getElementById('login-overlay');
const invoiceViewer = document.getElementById('invoice-viewer');
const invoiceTemplateHtml = document.getElementById('invoice-template').outerHTML;
const screens = document.querySelectorAll('.screen');
const tableBody = document.querySelector('#itemsTable tbody');

const descriptionSelector = document.getElementById('descriptionSelector');
const customDescriptionInput = document.getElementById('customDescription');
const invoiceNumberDisplay = document.getElementById('invoiceNumberDisplay');
const totalCheckboxes = document.querySelectorAll('#invoice-content input[name="warranty"]');
const subtotalDisplay = document.getElementById('subtotal');
const taxDisplay = document.getElementById('tax');
const totalDisplay = document.getElementById('total');
const customerNameInput = document.getElementById('customer-name');
const customerPhoneInput = document.getElementById('customer-phone');
const customerLicenseInput = document.getElementById('customer-license');
const carPlateInput = document.getElementById('car-plate');
const carVinInput = document.getElementById('car-vin');

const carDetailsInputs = [
    'car-plate',
    'car-year',
    'car-make',
    'car-model',
    'car-mileage',
    'car-vin',
    'customer-phone',
    'customer-license'
].map(id => document.getElementById(id));

const warrantyWarranted = document.getElementById('warranty-warranted');
const warrantyNotWarranted = document.getElementById('warranty-not-warranted');

const clientListDiv = document.getElementById('client-list');
const invoiceClientListDiv = document.getElementById('invoice-client-list');
const historyListDiv = document.getElementById('history-list');
const historyClientNameHeader = document.getElementById('history-client-name');
const viewerContentArea = document.getElementById('viewer-content-area');

// --- 3. SUPABASE CLIENT & DATA OPERATIONS ---
let cachedClients = [];
let cachedNotes = [];
window.cachedPersonalDebts = [];

async function refreshClientsCache() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) {
        return cachedClients;
    }
    const { data, error } = await supabaseClient
        .from('clientes')
        .select('*')
        .order('id', { ascending: false });

    if (error) {
        console.error('Error al cargar clientes:', error);
        return cachedClients;
    }

    cachedClients = (data || []).map(client => ({
        ...client,
        invoices: client.invoices || []
    }));
    return cachedClients;
}

function loadClients() {
    return cachedClients;
}

async function refreshNotesCache() {
    let localNotes = [];
    try {
        const raw = localStorage.getItem(NOTES_STORAGE_KEY);
        localNotes = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(localNotes)) localNotes = [];
    } catch (e) {
        localNotes = [];
    }

    if (typeof supabaseClient === 'undefined' || !supabaseClient) {
        cachedNotes = localNotes;
        return cachedNotes;
    }

    const { data, error } = await supabaseClient
        .from(NOTES_TABLE)
        .select('*')
        .order('id', { ascending: false });

    if (error) {
        cachedNotes = localNotes;
        return cachedNotes;
    }

    const rows = data || [];
    const regularRows = rows.filter(r => Number(r.id) !== PERSONAL_ROW_ID && String(r.title).toLowerCase() !== 'personal');

    cachedNotes = regularRows.map(row => ({
        id: Number(row.id),
        title: row.title || 'Recordatorio',
        text: row.text || '',
        createdAt: row.created_at || '',
        done: Boolean(row.done)
    }));

    const personalRow = rows.find(r => Number(r.id) === PERSONAL_ROW_ID || String(r.title).toLowerCase() === 'personal');
    if (personalRow && personalRow.text) {
        try {
            const parsed = JSON.parse(personalRow.text);
            if (Array.isArray(parsed)) {
                window.cachedPersonalDebts = parsed;
            }
        } catch (e) {}
    }

    localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(cachedNotes));
    return cachedNotes;
}

window.exportBackupJSON = async function () {
    await refreshClientsCache();
    await refreshNotesCache();
    const backupObj = {
        exportedAt: new Date().toISOString(),
        lastInvoiceNumber: getInvoiceNumber(),
        clientsData: loadClients(),
        notesData: loadNotes()
    };
    const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "respaldo-ultimate-auto-hauz.json";
    a.click();
    URL.revokeObjectURL(url);
};

async function syncClientsArrayToSupabase(clientsArray, explicitLastInvoiceNumber = null) {
    if (!Array.isArray(clientsArray) || clientsArray.length === 0) {
        return { migratedClients: 0, nextInvoiceNumber: getInvoiceNumber() };
    }

    let maxInvoiceNum = getInvoiceNumber() - 1;
    if (explicitLastInvoiceNumber !== null && !isNaN(parseInt(explicitLastInvoiceNumber, 10))) {
        maxInvoiceNum = Math.max(maxInvoiceNum, parseInt(explicitLastInvoiceNumber, 10) - 1);
    }

    let migratedClients = 0;

    for (const client of clientsArray) {
        const invoices = Array.isArray(client.invoices) ? client.invoices : [];
        for (const inv of invoices) {
            const num = parseInt(inv.id, 10);
            if (!isNaN(num) && num > maxInvoiceNum) {
                maxInvoiceNum = num;
            }
        }

        const payloadCliente = {
            name: (client.name || '').trim(),
            phone: client.phone || 'N/A',
            invoices: invoices
        };

        if (!payloadCliente.name) continue;

        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
            const { data: existing } = await supabaseClient
                .from('clientes')
                .select('id, name, invoices')
                .ilike('name', payloadCliente.name)
                .limit(1);

            if (existing && existing.length > 0) {
                const currentInvs = Array.isArray(existing[0].invoices) ? existing[0].invoices : [];
                const idsExistentes = new Set(currentInvs.map(i => String(i.id)));
                const mergedInvoices = [
                    ...invoices.filter(i => !idsExistentes.has(String(i.id))),
                    ...currentInvs
                ];

                await supabaseClient
                    .from('clientes')
                    .update({ invoices: mergedInvoices, phone: payloadCliente.phone })
                    .eq('id', existing[0].id);
            } else {
                await supabaseClient
                    .from('clientes')
                    .insert([payloadCliente]);
            }

            for (const inv of invoices) {
                if (typeof window.guardarReciboEnSupabase === 'function') {
                    await window.guardarReciboEnSupabase(inv);
                }
            }
        }

        migratedClients++;
    }

    const nextInvoiceNumber = Math.max(getInvoiceNumber(), maxInvoiceNum + 1);
    localStorage.setItem(INVOICE_COUNTER_KEY, String(nextInvoiceNumber));
    updateInvoiceDisplay();
    await refreshClientsCache();

    return { migratedClients, nextInvoiceNumber };
}

window.triggerImportBackupJSON = function () {
    const fileInput = document.getElementById('import-json-file');
    if (fileInput) {
        fileInput.value = '';
        fileInput.click();
    }
};

window.handleImportBackupFile = async function (event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const clientsArr = Array.isArray(parsed)
            ? parsed
            : (Array.isArray(parsed.clientsData) ? parsed.clientsData : []);

        if (clientsArr.length === 0) {
            alert('El archivo JSON no contiene clientes o facturas válidas.');
            return;
        }

        const res = await syncClientsArrayToSupabase(clientsArr, parsed.lastInvoiceNumber);
        alert(`Importación lista: ${res.migratedClients} cliente(s) procesados. Siguiente Invoice: ${formatInvoiceNumber(res.nextInvoiceNumber)}.`);
    } catch (err) {
        alert('No se pudo leer el archivo JSON.');
    }
};

window.migrateOldIndexedDBToSupabase = async function () {
    const dbName = 'UltimateAutoHauzDB';
    const storeName = 'storeData';
    const keyName = 'clientsData';

    if (!window.indexedDB) {
        alert('IndexedDB no disponible.');
        return;
    }

    const oldData = await new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName, 2);
        req.onupgradeneeded = (e) => {
            const dbInst = e.target.result;
            if (!dbInst.objectStoreNames.contains(storeName)) {
                dbInst.createObjectStore(storeName);
            }
        };
        req.onsuccess = (e) => {
            const dbInst = e.target.result;
            if (!dbInst.objectStoreNames.contains(storeName)) {
                resolve([]);
                return;
            }
            const tx = dbInst.transaction([storeName], 'readonly');
            const st = tx.objectStore(storeName);
            const getReq = st.get(keyName);
            getReq.onsuccess = () => resolve(getReq.result || []);
            getReq.onerror = () => reject(getReq.error);
        };
        req.onerror = () => reject(req.error);
    });

    if (!Array.isArray(oldData) || oldData.length === 0) {
        alert('No se encontraron clientes en IndexedDB.');
        return;
    }

    const res = await syncClientsArrayToSupabase(oldData);
    alert(`Migración lista: ${res.migratedClients} cliente(s) subidos a Supabase. Siguiente Invoice: ${formatInvoiceNumber(res.nextInvoiceNumber)}.`);
};

// --- 4. SCREEN NAVIGATION & COUNTER ---
async function showScreen(screenId) {
    await refreshClientsCache();
    if (screenId === 'main-menu' || screenId === 'notes-screen' || screenId === 'personal-debts-screen') {
        await refreshNotesCache();
    }

    screens.forEach(screen => screen.classList.remove('active'));
    const target = document.getElementById(screenId);
    if (target) target.classList.add('active');

    if (screenId === 'main-menu') {
        renderStartupNotesBanner();
    } else if (screenId === 'clients-screen') {
        renderClientList(clientListDiv, false);
    } else if (screenId === 'select-client-invoice') {
        renderClientList(invoiceClientListDiv, currentPaymentStatus === 'pending' ? 'pending' : true);
    } else if (screenId === 'search-invoices-screen') {
        updateSearchUI();
    } else if (screenId === 'debts-screen') {
        renderDebtsScreen();
    } else if (screenId === 'notes-screen') {
        renderNotesList();
    } else if (screenId === 'monthly-summary-screen') {
        activeGlobalMonthKey = null;
        activeGlobalMonthClientName = null;
        activeGlobalMonthPlate = null;
        renderGlobalMonthlySummary();
    } else if (screenId === 'personal-debts-screen' && typeof window.renderPersonalDebtsList === 'function') {
        window.renderPersonalDebtsList();
    }
}

function getInvoiceNumber() {
    return parseInt(localStorage.getItem(INVOICE_COUNTER_KEY)) || INITIAL_INVOICE_NUMBER;
}

function incrementInvoiceNumber() {
    const currentNumber = getInvoiceNumber();
    localStorage.setItem(INVOICE_COUNTER_KEY, currentNumber + 1);
    return currentNumber;
}

function formatInvoiceNumber(num) {
    return 'INV-' + String(num).padStart(4, '0');
}

function updateInvoiceDisplay() {
    invoiceNumberDisplay.textContent = formatInvoiceNumber(getInvoiceNumber());
}

// --- 5. CLIENTES Y BÚSQUEDA ---
window.addNewClient = async function () {
    const name = prompt("Nombre completo del cliente:");
    if (!name || name.trim() === "") return;

    const phone = prompt(`Teléfono de ${name} (opcional):`);
    const clients = loadClients();
    if (clients.some(c => c.name.toLowerCase() === name.toLowerCase())) {
        alert("Ya existe un cliente con ese nombre.");
        return;
    }

    const newClientData = {
        name: name.trim(),
        phone: phone ? phone.trim() : 'N/A',
        invoices: []
    };

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { error } = await supabaseClient.from('clientes').insert([newClientData]);
        if (error) {
            alert('Error al guardar cliente en Supabase.');
            return;
        }
    }

    await refreshClientsCache();
    renderClientList(clientListDiv, false);
};

function isInvoicePending(inv) {
    return inv && (inv.paymentStatus === 'pending' || inv.isPending === true || String(inv.totalDue || '').toUpperCase().includes('PENDING'));
}

function renderClientList(targetDiv, forInvoiceSelection = false) {
    const clients = loadClients();
    targetDiv.innerHTML = '';

    if (clients.length === 0) {
        targetDiv.innerHTML = '<p style="text-align: center; color: #777;">No hay clientes registrados.</p>';
        return;
    }

    const searchInput = forInvoiceSelection ?
        document.getElementById('invoice-client-search') :
        document.getElementById('client-search');
    const searchTerm = searchInput ? searchInput.value.toLowerCase() : '';

    const filteredClients = clients.filter(client =>
        client.name.toLowerCase().includes(searchTerm) ||
        (client.phone || '').toLowerCase().includes(searchTerm)
    );

    filteredClients.forEach(client => {
        const pendingInvs = (client.invoices || []).filter(isInvoicePending);
        const debtBadge = pendingInvs.length > 0
            ? `<span style="background:#fff3cd; color:#856404; border:1px solid #ffeeba; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:bold; margin-left:8px;">Debe ${pendingInvs.length}</span>`
            : '';

        const item = document.createElement('div');
        item.className = 'client-item';
        item.innerHTML = `<strong>${escapeHtml(client.name)}</strong> <span>(Tel: ${escapeHtml(client.phone || 'N/A')})</span>${debtBadge}`;

        if (forInvoiceSelection === 'pending') {
            item.onclick = () => startPendingInvoiceForClient(client.id);
        } else if (forInvoiceSelection) {
            item.onclick = () => startInvoiceForClient(client.id, 'paid');
        } else {
            item.onclick = () => showClientHistory(client.id);
        }
        targetDiv.appendChild(item);
    });
}

window.searchClients = () => renderClientList(clientListDiv, false);
window.searchClientsForInvoice = () => renderClientList(invoiceClientListDiv, currentPaymentStatus === 'pending' ? 'pending' : true);

window.openNewInvoiceFlow = function (status = 'paid') {
    currentPaymentStatus = status;
    const titleEl = document.getElementById('select-client-title');
    if (titleEl) {
        titleEl.textContent = status === 'pending'
            ? 'Nueva Factura Pendiente - Seleccionar Cliente'
            : 'Nueva Factura - Seleccionar Cliente';
    }
    showScreen('select-client-invoice');
};

window.updateSearchUI = function () {
    const searchType = document.querySelector('input[name="searchType"]:checked').value;
    const input = document.getElementById('global-invoice-search');
    input.placeholder = searchType === 'plate'
        ? "Ingrese placa..."
        : "Ingrese No. de factura (Ej. INV-0001 o 1)...";
    input.value = '';
    document.getElementById('global-search-results').innerHTML = '';
};

window.performGlobalSearch = function () {
    const searchTermRaw = document.getElementById('global-invoice-search').value.toLowerCase().trim();
    const searchType = document.querySelector('input[name="searchType"]:checked').value;
    const resultsDiv = document.getElementById('global-search-results');
    resultsDiv.innerHTML = '';

    if (!searchTermRaw) return;
    const clients = loadClients();

    if (searchType === 'invoice') {
        let foundInvoices = [];
        clients.forEach(client => {
            (client.invoices || []).forEach(inv => {
                const invNumberStr = formatInvoiceNumber(inv.id).toLowerCase();
                if (invNumberStr.includes(searchTermRaw) || String(inv.id).includes(searchTermRaw)) {
                    foundInvoices.push({ client, invoice: inv });
                }
            });
        });

        if (foundInvoices.length === 0) {
            resultsDiv.innerHTML = '<p style="color:#777;">No se encontraron facturas.</p>';
            return;
        }

        foundInvoices.forEach(data => {
            const pending = isInvoicePending(data.invoice);
            const item = document.createElement('div');
            item.className = 'history-item';
            const carInfo = data.invoice.carDetails
                ? `${data.invoice.carDetails.year || ''} ${data.invoice.carDetails.make || ''} ${data.invoice.carDetails.model || ''}`.trim()
                : '';
            item.innerHTML = `
                <div style="display:flex; justify-content:space-between;">
                    <div>
                        <p style="margin:0;"><strong>Factura:</strong> ${formatInvoiceNumber(data.invoice.id)} ${pending ? '[PENDIENTE]' : '[PAGADA]'}</p>
                        <p style="margin:2px 0;"><strong>Cliente:</strong> ${escapeHtml(data.client.name)}</p>
                        <p style="margin:2px 0; font-size:12px; color:#555;"><strong>Vehículo:</strong> ${escapeHtml(carInfo)}</p>
                        <p style="margin:2px 0; font-size:12px; color:#777;">${escapeHtml(data.invoice.date)}</p>
                    </div>
                    <div style="font-weight:bold; color:${pending ? '#dc3545' : '#28a745'};">${escapeHtml(data.invoice.totalDue || '')}</div>
                </div>
            `;
            item.onclick = () => {
                currentClient = data.client;
                viewSavedInvoice(data.invoice, 'search-invoices-screen');
            };
            resultsDiv.appendChild(item);
        });
    } else {
        let foundVehicles = {};
        const cleanSearchTerm = searchTermRaw.replace(/[\s-]/g, '');

        clients.forEach(client => {
            (client.invoices || []).forEach(inv => {
                const details = inv.carDetails || {};
                const rawPlate = (details.plate || 'N/A').toUpperCase().trim();
                const cleanPlate = rawPlate.replace(/[\s-]/g, '');

                if (cleanPlate.toLowerCase().includes(cleanSearchTerm) && cleanPlate !== 'N/A' && cleanPlate !== '') {
                    if (!foundVehicles[cleanPlate]) {
                        foundVehicles[cleanPlate] = {
                            plate: rawPlate,
                            client,
                            carDetails: details,
                            invoices: []
                        };
                    }
                    foundVehicles[cleanPlate].invoices.push(inv);
                }
            });
        });

        const keys = Object.keys(foundVehicles);
        if (keys.length === 0) {
            resultsDiv.innerHTML = '<p style="color:#777;">No se encontraron vehículos con esa placa.</p>';
            return;
        }

        keys.forEach(k => {
            const v = foundVehicles[k];
            const item = document.createElement('div');
            item.className = 'history-item';
            item.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <p style="margin:0; font-weight:bold; color:#007bff;">Placa: <span style="color:#dc3545;">${escapeHtml(v.plate)}</span></p>
                        <p style="margin:2px 0;">${escapeHtml(`${v.carDetails.year || ''} ${v.carDetails.make || ''} ${v.carDetails.model || ''}`.trim())}</p>
                        <p style="margin:0; font-size:12px; color:#666;">Cliente: ${escapeHtml(v.client.name)}</p>
                    </div>
                    <div><strong>${v.invoices.length} trabajo(s)</strong></div>
                </div>
            `;
            item.onclick = () => showVehicleHistoryScreen(v, 'search-invoices-screen');
            resultsDiv.appendChild(item);
        });
    }
};

window.showVehicleHistoryScreen = function (vehicleData, sourceScreen) {
    vehicleHistorySourceScreen = sourceScreen;

    document.getElementById('vh-plate').textContent = vehicleData.plate;
    document.getElementById('vh-car').textContent = `${vehicleData.carDetails.year || ''} ${vehicleData.carDetails.make || ''} ${vehicleData.carDetails.model || ''}`.trim();
    document.getElementById('vh-vin').textContent = vehicleData.carDetails.vin || 'N/A';
    document.getElementById('vh-client').textContent = vehicleData.client.name;
    document.getElementById('vh-phone').textContent = vehicleData.client.phone !== 'N/A' ? vehicleData.client.phone : 'N/A';

    const tbody = document.querySelector('#vh-table tbody');
    tbody.innerHTML = '';

    vehicleData.invoices.forEach(inv => {
        const tr = document.createElement('tr');
        const jobsStr = (inv.items || []).map(item => `- ${escapeHtml(item.description).replace(/\n/g, '<br>')}`).join('<br>');
        const pending = isInvoicePending(inv);
        const statusLabel = inv.docMode === 'inspection'
            ? 'INSPECCIÓN'
            : (pending ? 'PENDIENTE' : 'PAGADA');

        tr.innerHTML = `
            <td>${escapeHtml(inv.date)}</td>
            <td><strong>${formatInvoiceNumber(inv.id)}</strong><br><small>${statusLabel}</small></td>
            <td>${jobsStr}</td>
            <td class="text-right" style="color:${pending ? '#dc3545' : '#28a745'}; font-weight:bold;">${escapeHtml(inv.totalDue || '')}</td>
            <td class="text-center">
                <button onclick="viewSavedInvoiceFromVehicle(${inv.id}, ${vehicleData.client.id})" class="btn btn-primary" style="padding:4px 8px; font-size:11px;">Ver</button>
            </td>
        `;
        tbody.appendChild(tr);
    });

    showScreen('vehicle-history-screen');
};

window.goBackFromVehicleHistory = function () {
    showScreen(vehicleHistorySourceScreen);
};

window.viewSavedInvoiceFromVehicle = function (invoiceId, clientId) {
    const client = loadClients().find(c => c.id === clientId);
    if (client) {
        currentClient = client;
        const inv = (client.invoices || []).find(i => i.id === invoiceId);
        if (inv) viewSavedInvoice(inv, 'vehicle-history-screen');
    }
};

// --- 6. FORMULARIO INVOICE / INSPECCIÓN ---
function updatePaymentStatusBanner() {
    const banner = document.getElementById('payment-status-banner');
    if (!banner) return;
    if (currentDocMode === 'inspection') {
        banner.style.display = 'none';
        return;
    }
    banner.style.display = 'block';
    if (currentPaymentStatus === 'pending') {
        banner.style.backgroundColor = '#fff3cd';
        banner.style.color = '#856404';
        banner.style.border = '1px solid #ffeeba';
        banner.innerHTML = '<strong>FACTURA PENDIENTE (SIN PAGAR)</strong>';
    } else {
        banner.style.backgroundColor = '#d1e7dd';
        banner.style.color = '#0f5132';
        banner.style.border = '1px solid #badbcc';
        banner.innerHTML = '<strong>FACTURA PAGADA</strong>';
    }
}

function applyDocMode(mode, paymentStatus = 'paid') {
    currentDocMode = mode;
    currentPaymentStatus = paymentStatus;

    if (mode === 'inspection') {
        document.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = 'none');
        document.querySelectorAll('.mode-inspection-only').forEach(el => el.style.display = 'block');
        document.getElementById('addItemContainer').style.display = 'none';
        document.getElementById('descHeaderCol').style.width = '90%';
    } else {
        document.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = '');
        document.querySelectorAll('.mode-inspection-only').forEach(el => el.style.display = 'none');
        document.getElementById('addItemContainer').style.display = 'block';
        document.getElementById('descHeaderCol').style.width = '70%';
    }
    updatePaymentStatusBanner();
}

function resetInvoiceForm() {
    editingInvoiceId = null;
    currentPaymentStatus = 'paid';
    document.getElementById('addItemForm').reset();
    customDescriptionInput.style.display = 'none';
    customDescriptionInput.value = '';
    customDescriptionInput.style.height = '42px';
    document.getElementById('inspectionDescInput').value = '';

    subtotalDisplay.textContent = '$0.00';
    taxDisplay.textContent = '$0.00';
    totalDisplay.textContent = '$0.00';

    tableBody.innerHTML = '';
    itemCounter = 0;

    carDetailsInputs.forEach(input => {
        input.value = '';
        input.readOnly = false;
    });

    warrantyWarranted.checked = false;
    warrantyNotWarranted.checked = false;
    warrantyWarranted.disabled = false;
    warrantyNotWarranted.disabled = false;
}

window.startNewInspection = function () {
    currentClient = null;
    resetInvoiceForm();
    applyDocMode('inspection', 'paid');
    customerNameInput.readOnly = false;
    invoiceNumberDisplay.textContent = 'INS-' + String(getInvoiceNumber()).padStart(4, '0');
    document.getElementById('currentDate').textContent = new Date().toLocaleString('en-US');
    showScreen('invoice-content');
    document.getElementById('inspectionDescInput').focus();
};

window.startPendingInvoiceForClient = function (clientId) {
    startInvoiceForClient(clientId, 'pending');
};

window.startInvoiceForClient = function (clientId, paymentStatus = 'paid') {
    currentClient = loadClients().find(c => c.id === clientId);
    if (!currentClient) {
        alert("Cliente no encontrado.");
        showScreen('main-menu');
        return;
    }

    resetInvoiceForm();
    applyDocMode('invoice', paymentStatus);

    customerNameInput.value = currentClient.name;
    customerNameInput.readOnly = true;
    customerPhoneInput.value = currentClient.phone === 'N/A' ? '' : currentClient.phone;
    customerPhoneInput.readOnly = false;

    invoiceNumberDisplay.textContent = formatInvoiceNumber(getInvoiceNumber());
    document.getElementById('currentDate').textContent = new Date().toLocaleString('en-US');

    const datalist = document.getElementById('plate-suggestions');
    datalist.innerHTML = '';
    currentClientVehiclesMap = {};

    (currentClient.invoices || []).forEach(inv => {
        if (inv.carDetails && inv.carDetails.plate) {
            const plateVal = inv.carDetails.plate.trim().toUpperCase();
            const cleanPlate = plateVal.replace(/[\s-]/g, '');
            if (cleanPlate !== '' && !currentClientVehiclesMap[cleanPlate]) {
                currentClientVehiclesMap[cleanPlate] = inv.carDetails;
                const option = document.createElement('option');
                option.value = plateVal;
                datalist.appendChild(option);
            }
        }
    });

    showScreen('invoice-content');
};

document.getElementById('car-plate').addEventListener('input', function () {
    const val = this.value.trim().toUpperCase().replace(/[\s-]/g, '');
    if (currentClientVehiclesMap[val]) {
        const vDetails = currentClientVehiclesMap[val];
        document.getElementById('car-year').value = vDetails.year || '';
        document.getElementById('car-make').value = vDetails.make || '';
        document.getElementById('car-model').value = vDetails.model || '';
        document.getElementById('car-vin').value = vDetails.vin || '';
    }
});

window.addInspectionRow = function () {
    const input = document.getElementById('inspectionDescInput');
    const desc = input.value.trim();
    if (!desc) return;
    addItem(desc, 0, false);
    input.value = '';
    input.focus();
};

window.editSavedInvoice = function () {
    if (!currentlyViewedInvoice || !currentClient) return;

    const existingPaymentStatus = isInvoicePending(currentlyViewedInvoice) ? 'pending' : 'paid';
    resetInvoiceForm();
    applyDocMode(currentlyViewedInvoice.docMode || 'invoice', existingPaymentStatus);
    editingInvoiceId = currentlyViewedInvoice.id;

    invoiceNumberDisplay.textContent = formatInvoiceNumber(editingInvoiceId);
    document.getElementById('currentDate').textContent = currentlyViewedInvoice.date;

    document.getElementById('car-year').value = currentlyViewedInvoice.carDetails.year || '';
    document.getElementById('car-make').value = currentlyViewedInvoice.carDetails.make || '';
    document.getElementById('car-model').value = currentlyViewedInvoice.carDetails.model || '';
    document.getElementById('car-mileage').value = currentlyViewedInvoice.carDetails.mileage || '';
    carPlateInput.value = currentlyViewedInvoice.carDetails.plate || '';
    carVinInput.value = currentlyViewedInvoice.carDetails.vin || '';

    customerNameInput.value = currentlyViewedInvoice.customerName || '';
    customerNameInput.readOnly = true;
    customerPhoneInput.value = currentlyViewedInvoice.customerPhone || '';
    customerPhoneInput.readOnly = false;
    customerLicenseInput.value = currentlyViewedInvoice.customerLicense || '';

    warrantyWarranted.checked = (currentlyViewedInvoice.warranty === 'Warranted');
    warrantyNotWarranted.checked = (currentlyViewedInvoice.warranty === 'Not Warranted');

    (currentlyViewedInvoice.items || []).forEach(item => {
        const costVal = parseFloat(String(item.cost || '0').replace(/[^0-9.-]+/g, "")) || 0;
        addItem(item.description, costVal, item.taxable);
    });

    showScreen('invoice-content');
};

let isSaving = false;
window.saveInvoice = async function (shouldPrint = true) {
    if (isSaving) return;

    if (tableBody.children.length === 0) {
        alert("Agrega al menos un renglón antes de guardar.");
        return;
    }

    if (currentDocMode === 'invoice' && !currentClient) {
        alert("Selecciona un cliente antes de guardar.");
        return;
    }

    isSaving = true;
    const btnOnly = document.getElementById('save-only-invoice-btn');
    const btnPrint = document.getElementById('save-invoice-btn');
    btnOnly.disabled = true;
    btnPrint.disabled = true;

    try {
        const invoiceIdToSave = editingInvoiceId !== null ? editingInvoiceId : getInvoiceNumber();
        const saveDate = editingInvoiceId !== null ? document.getElementById('currentDate').textContent : new Date().toLocaleString('en-US');
        const clientNameToSave = currentClient ? currentClient.name : (customerNameInput.value.trim() || 'Inspection Client');

        const statusLabelText = currentPaymentStatus === 'pending' ? ' [PENDIENTE]' : '';
        if (!confirm(`Confirmar guardar ${formatInvoiceNumber(invoiceIdToSave)}${statusLabelText} para ${clientNameToSave}?`)) {
            return;
        }

        const invoiceData = {
            id: invoiceIdToSave,
            docMode: currentDocMode,
            paymentStatus: currentDocMode === 'invoice' ? currentPaymentStatus : 'paid',
            date: saveDate,
            customerName: clientNameToSave,
            customerPhone: customerPhoneInput.value,
            customerLicense: customerLicenseInput.value,
            carDetails: {
                year: document.getElementById('car-year').value,
                make: document.getElementById('car-make').value,
                model: document.getElementById('car-model').value,
                mileage: document.getElementById('car-mileage').value,
                plate: carPlateInput.value,
                vin: carVinInput.value
            },
            items: [],
            subtotal: currentDocMode === 'invoice' ? subtotalDisplay.textContent : '$0.00',
            tax: currentDocMode === 'invoice' ? taxDisplay.textContent : '$0.00',
            totalDue: currentDocMode === 'invoice' ? totalDisplay.textContent : 'INSPECTION',
            warranty: warrantyWarranted.checked ? 'Warranted' :
                warrantyNotWarranted.checked ? 'Not Warranted' : 'Unspecified'
        };

        tableBody.querySelectorAll('tr').forEach(row => {
            const costFloat = parseFloat(row.getAttribute('data-total')) || 0;
            const isTaxable = row.getAttribute('data-taxable') === 'true';
            const descCell = row.children[1];
            const rawDesc = descCell.getAttribute('data-raw-desc') || descCell.textContent.replace('[TAX]', '').trim();

            invoiceData.items.push({
                description: rawDesc,
                cost: formatPrice(costFloat),
                taxable: isTaxable
            });
        });

        let clients = loadClients();
        if (currentClient) {
            const clientIndex = clients.findIndex(c => c.id === currentClient.id);
            if (clientIndex !== -1) {
                let updatedInvoices = clients[clientIndex].invoices || [];
                if (editingInvoiceId !== null) {
                    const invoiceIndex = updatedInvoices.findIndex(inv => inv.id === editingInvoiceId);
                    if (invoiceIndex !== -1) {
                        updatedInvoices[invoiceIndex] = invoiceData;
                    } else {
                        updatedInvoices.unshift(invoiceData);
                    }
                } else {
                    const invExists = updatedInvoices.some(inv => inv.id === invoiceIdToSave);
                    if (!invExists) {
                        updatedInvoices.unshift(invoiceData);
                    } else {
                        alert("Ya existe ese número de invoice.");
                        return;
                    }
                }

                if (typeof supabaseClient !== 'undefined' && supabaseClient) {
                    const { error } = await supabaseClient
                        .from('clientes')
                        .update({
                            invoices: updatedInvoices,
                            phone: customerPhoneInput.value || clients[clientIndex].phone
                        })
                        .eq('id', currentClient.id);

                    if (error) {
                        alert('Error guardando en Supabase.');
                        return;
                    }
                }
            }
        }

        if (typeof window.guardarReciboEnSupabase === 'function') {
            await window.guardarReciboEnSupabase(invoiceData);
        }

        await refreshClientsCache();

        if (shouldPrint) {
            window.print();
        }

        if (editingInvoiceId === null) {
            incrementInvoiceNumber();
        }

        currentClient = null;
        editingInvoiceId = null;
        currentlyViewedInvoice = null;
        applyDocMode('invoice', 'paid');
        showScreen('main-menu');
    } finally {
        isSaving = false;
        btnOnly.disabled = false;
        btnPrint.disabled = false;
    }
};

window.cancelInvoice = function () {
    if (confirm("¿Cancelar? Se perderán los cambios no guardados.")) {
        const wasInspection = currentDocMode === 'inspection';
        currentClient = null;
        editingInvoiceId = null;
        resetInvoiceForm();
        applyDocMode('invoice', 'paid');
        showScreen(wasInspection ? 'main-menu' : 'select-client-invoice');
    }
};

// --- 7. TRABAJOS POR MES (1 TRABAJO POR INVOICE + BOTONES POR PLACA) ---
function parseInvoiceDateObj(dateStr) {
    if (!dateStr) return null;
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) return parsed;
    const parts = String(dateStr).split(',')[0].split('/');
    if (parts.length === 3) {
        const m = parseInt(parts[0], 10) - 1;
        const d = parseInt(parts[1], 10);
        const y = parseInt(parts[2], 10);
        const fallback = new Date(y, m, d);
        if (!isNaN(fallback.getTime())) return fallback;
    }
    return null;
}

function getMonthKeyAndLabel(dateStr) {
    const dt = parseInvoiceDateObj(dateStr);
    if (!dt) return { key: '0000-00', sortVal: 0, label: 'Sin fecha' };
    const year = dt.getFullYear();
    const monthIndex = dt.getMonth();
    const monthNames = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    return {
        key: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
        sortVal: year * 100 + (monthIndex + 1),
        label: `${monthNames[monthIndex]} ${year}`
    };
}

function parseMoneyNumber(val) {
    if (!val) return 0;
    const num = parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
    return isNaN(num) ? 0 : num;
}

window.switchClientHistoryTab = function (tabName) {
    const vehiclesTabBtn = document.getElementById('tab-client-vehicles');
    const monthlyTabBtn = document.getElementById('tab-client-monthly');
    const debtsTabBtn = document.getElementById('tab-client-debts');

    const vehiclesPanel = document.getElementById('client-vehicles-panel');
    const monthlyPanel = document.getElementById('client-monthly-panel');
    const debtsPanel = document.getElementById('client-debts-panel');

    [vehiclesTabBtn, monthlyTabBtn, debtsTabBtn].forEach(btn => btn && btn.classList.remove('active-tab'));
    [vehiclesPanel, monthlyPanel, debtsPanel].forEach(panel => panel && (panel.style.display = 'none'));

    if (tabName === 'monthly') {
        monthlyTabBtn && monthlyTabBtn.classList.add('active-tab');
        monthlyPanel && (monthlyPanel.style.display = 'block');
    } else if (tabName === 'debts') {
        debtsTabBtn && debtsTabBtn.classList.add('active-tab');
        debtsPanel && (debtsPanel.style.display = 'block');
    } else {
        vehiclesTabBtn && vehiclesTabBtn.classList.add('active-tab');
        vehiclesPanel && (vehiclesPanel.style.display = 'block');
    }
};

function buildMonthGroupsWithPlates(invoicesList, defaultClientName = null) {
    const groups = {};

    (invoicesList || []).forEach(entry => {
        const inv = entry.inv ? entry.inv : entry;
        const clientName = entry.clientName || inv.customerName || defaultClientName || 'Cliente';
        const info = getMonthKeyAndLabel(inv.date);
        const details = inv.carDetails || {};
        const plateRaw = (details.plate || 'SIN PLACA').toUpperCase().trim();
        const plateKey = plateRaw === '' ? 'SIN PLACA' : plateRaw;
        const carInfoStr = `${details.year || ''} ${details.make || ''} ${details.model || ''}`.trim() || 'Vehículo';

        if (!groups[info.key]) {
            groups[info.key] = {
                key: info.key,
                label: info.label,
                sortVal: info.sortVal,
                totalMoney: 0,
                totalWorks: 0,
                clientsMap: {}
            };
        }

        const invMoney = parseMoneyNumber(inv.totalDue);
        const invWorksCount = 1;

        groups[info.key].totalMoney += invMoney;
        groups[info.key].totalWorks += invWorksCount;

        if (!groups[info.key].clientsMap[clientName]) {
            groups[info.key].clientsMap[clientName] = {
                clientName,
                totalMoney: 0,
                totalWorks: 0,
                platesMap: {}
            };
        }

        groups[info.key].clientsMap[clientName].totalMoney += invMoney;
        groups[info.key].clientsMap[clientName].totalWorks += invWorksCount;

        if (!groups[info.key].clientsMap[clientName].platesMap[plateKey]) {
            groups[info.key].clientsMap[clientName].platesMap[plateKey] = {
                plate: plateKey,
                carInfo: carInfoStr,
                totalMoney: 0,
                totalWorks: 0,
                invoices: []
            };
        }

        groups[info.key].clientsMap[clientName].platesMap[plateKey].totalMoney += invMoney;
        groups[info.key].clientsMap[clientName].platesMap[plateKey].totalWorks += invWorksCount;
        groups[info.key].clientsMap[clientName].platesMap[plateKey].invoices.push(inv);
    });

    return Object.values(groups).sort((a, b) => b.sortVal - a.sortVal);
}

window.selectGlobalMonth = function (monthKey) {
    activeGlobalMonthKey = monthKey;
    activeGlobalMonthClientName = null;
    activeGlobalMonthPlate = null;
    renderGlobalMonthlySummary();
};

window.backToGlobalMonths = function () {
    activeGlobalMonthKey = null;
    activeGlobalMonthClientName = null;
    activeGlobalMonthPlate = null;
    renderGlobalMonthlySummary();
};

window.selectGlobalMonthClient = function (clientName) {
    activeGlobalMonthClientName = clientName;
    activeGlobalMonthPlate = null;
    renderGlobalMonthlySummary();
};

window.backToGlobalMonthClients = function () {
    activeGlobalMonthClientName = null;
    activeGlobalMonthPlate = null;
    renderGlobalMonthlySummary();
};

window.selectGlobalMonthPlate = function (plateKey) {
    activeGlobalMonthPlate = plateKey;
    renderGlobalMonthlySummary();
};

window.backToGlobalMonthPlates = function () {
    activeGlobalMonthPlate = null;
    renderGlobalMonthlySummary();
};

window.openInvoiceFromGlobalMonth = function (clientName, invoiceId) {
    const matchedClient = loadClients().find(c => c.name.toLowerCase() === String(clientName).toLowerCase());
    if (!matchedClient) return;
    const inv = (matchedClient.invoices || []).find(i => String(i.id) === String(invoiceId));
    if (!inv) return;
    currentClient = matchedClient;
    viewSavedInvoice(inv, 'monthly-summary-screen');
};

window.renderGlobalMonthlySummary = function () {
    const container = document.getElementById('global-monthly-list');
    if (!container) return;
    container.innerHTML = '';

    const flatEntries = [];
    loadClients().forEach(client => {
        (client.invoices || []).forEach(inv => flatEntries.push({ clientName: client.name, inv }));
    });

    const sortedMonths = buildMonthGroupsWithPlates(flatEntries);
    if (sortedMonths.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777;">No hay trabajos registrados.</p>';
        return;
    }

    if (!activeGlobalMonthKey) {
        const grid = document.createElement('div');
        grid.className = 'month-buttons-grid';
        sortedMonths.forEach(m => {
            const clientCount = Object.keys(m.clientsMap).length;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'month-select-btn';
            btn.onclick = () => selectGlobalMonth(m.key);
            btn.innerHTML = `
                <div class="month-btn-title">${escapeHtml(m.label)}</div>
                <div class="month-btn-meta">${clientCount} cliente(s) • ${m.totalWorks} trabajo(s)</div>
                <div class="month-btn-total">${formatPrice(m.totalMoney)}</div>
            `;
            grid.appendChild(btn);
        });
        container.appendChild(grid);
        return;
    }

    const selectedMonth = sortedMonths.find(m => m.key === activeGlobalMonthKey) || sortedMonths[0];
    const monthClients = Object.values(selectedMonth.clientsMap).sort((a, b) =>
        a.clientName.localeCompare(b.clientName, 'es', { sensitivity: 'base' })
    );

    if (!activeGlobalMonthClientName) {
        const topBar = document.createElement('div');
        topBar.className = 'drilldown-header';
        topBar.innerHTML = `
            <button type="button" class="drill-back-btn" onclick="backToGlobalMonths()">← Meses</button>
            <div><strong>${escapeHtml(selectedMonth.label)}</strong> • ${selectedMonth.totalWorks} trabajo(s)</div>
            <div style="font-weight:bold; color:#007bff;">${formatPrice(selectedMonth.totalMoney)}</div>
        `;
        container.appendChild(topBar);

        monthClients.forEach(cGroup => {
            const card = document.createElement('div');
            card.className = 'drill-client-card';
            card.onclick = () => selectGlobalMonthClient(cGroup.clientName);
            card.innerHTML = `
                <div>
                    <strong>${escapeHtml(cGroup.clientName)}</strong>
                    <div style="font-size:12px; color:#666;">${cGroup.totalWorks} trabajo(s) • ${Object.keys(cGroup.platesMap).length} placa(s)</div>
                </div>
                <div style="font-weight:bold; color:#28a745;">${formatPrice(cGroup.totalMoney)} →</div>
            `;
            container.appendChild(card);
        });
        return;
    }

    const selectedClientGroup = monthClients.find(c => c.clientName === activeGlobalMonthClientName) || monthClients[0];
    const platesList = Object.values(selectedClientGroup.platesMap);

    if (!activeGlobalMonthPlate) {
        const topBar = document.createElement('div');
        topBar.className = 'drilldown-header';
        topBar.innerHTML = `
            <button type="button" class="drill-back-btn" onclick="backToGlobalMonthClients()">← Clientes</button>
            <div><strong>${escapeHtml(selectedClientGroup.clientName)}</strong> (${escapeHtml(selectedMonth.label)})</div>
            <div style="font-weight:bold; color:#28a745;">${formatPrice(selectedClientGroup.totalMoney)}</div>
        `;
        container.appendChild(topBar);

        const grid = document.createElement('div');
        grid.className = 'plate-buttons-grid';
        platesList.forEach(pGroup => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'plate-select-btn';
            btn.onclick = () => selectGlobalMonthPlate(pGroup.plate);
            btn.innerHTML = `
                <div class="plate-btn-title">Placa: ${escapeHtml(pGroup.plate)}</div>
                <div class="plate-btn-meta">${escapeHtml(pGroup.carInfo)}</div>
                <div class="plate-btn-meta">${pGroup.totalWorks} trabajo(s)</div>
                <div class="plate-btn-total">${formatPrice(pGroup.totalMoney)}</div>
            `;
            grid.appendChild(btn);
        });
        container.appendChild(grid);
        return;
    }

    const selectedPlateGroup = platesList.find(p => p.plate === activeGlobalMonthPlate) || platesList[0];

    const topBar = document.createElement('div');
    topBar.className = 'drilldown-header';
    topBar.innerHTML = `
        <button type="button" class="drill-back-btn" onclick="backToGlobalMonthPlates()">← Placas</button>
        <div><strong>Placa ${escapeHtml(selectedPlateGroup.plate)}</strong> • ${escapeHtml(selectedPlateGroup.carInfo)}</div>
        <div style="font-weight:bold; color:#28a745;">${formatPrice(selectedPlateGroup.totalMoney)}</div>
    `;
    container.appendChild(topBar);

    const card = document.createElement('div');
    card.className = 'month-group-card';
    selectedPlateGroup.invoices.forEach(inv => {
        const worksText = (inv.items || []).map(it => `• ${escapeHtml(it.description).replace(/\n/g, '<br>')} — <strong>${escapeHtml(it.cost || '')}</strong>`).join('<br>') || 'Sin detalle';
        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => openInvoiceFromGlobalMonth(selectedClientGroup.clientName, inv.id);
        row.innerHTML = `
            <div style="flex:1;">
                <strong>${formatInvoiceNumber(inv.id)}</strong> — <small>${escapeHtml(inv.date)}</small>
                <div style="font-size:12px; margin-top:4px;">${worksText}</div>
            </div>
            <div style="font-weight:bold; color:#28a745;">${escapeHtml(inv.totalDue || '$0.00')}</div>
        `;
        card.appendChild(row);
    });
    container.appendChild(card);
};

window.selectClientMonth = function (monthKey) {
    activeClientMonthKey = monthKey;
    activeClientMonthPlate = null;
    if (currentClient && currentClient.id) {
        const fresh = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(fresh, fresh.invoices || []);
    }
};

window.backToClientMonths = function () {
    activeClientMonthKey = null;
    activeClientMonthPlate = null;
    if (currentClient && currentClient.id) {
        const fresh = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(fresh, fresh.invoices || []);
    }
};

window.selectClientMonthPlate = function (plateKey) {
    activeClientMonthPlate = plateKey;
    if (currentClient && currentClient.id) {
        const fresh = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(fresh, fresh.invoices || []);
    }
};

window.backToClientMonthPlates = function () {
    activeClientMonthPlate = null;
    if (currentClient && currentClient.id) {
        const fresh = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(fresh, fresh.invoices || []);
    }
};

function renderClientMonthlyBreakdown(client, invoices) {
    const container = document.getElementById('client-monthly-list');
    if (!container) return;
    container.innerHTML = '';

    if (!invoices || invoices.length === 0) {
        container.innerHTML = '<p style="color:#777;">No hay trabajos en este mes.</p>';
        return;
    }

    const sortedMonths = buildMonthGroupsWithPlates(invoices, client.name);

    if (!activeClientMonthKey) {
        const grid = document.createElement('div');
        grid.className = 'month-buttons-grid';
        sortedMonths.forEach(m => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'month-select-btn';
            btn.onclick = () => selectClientMonth(m.key);
            btn.innerHTML = `
                <div class="month-btn-title">${escapeHtml(m.label)}</div>
                <div class="month-btn-meta">${m.totalWorks} trabajo(s)</div>
                <div class="month-btn-total">${formatPrice(m.totalMoney)}</div>
            `;
            grid.appendChild(btn);
        });
        container.appendChild(grid);
        return;
    }

    const selectedMonth = sortedMonths.find(m => m.key === activeClientMonthKey) || sortedMonths[0];
    const clientGroup = Object.values(selectedMonth.clientsMap)[0];
    const platesList = Object.values(clientGroup.platesMap);

    if (!activeClientMonthPlate) {
        const topBar = document.createElement('div');
        topBar.className = 'drilldown-header';
        topBar.innerHTML = `
            <button type="button" class="drill-back-btn" onclick="backToClientMonths()">← Meses</button>
            <div><strong>${escapeHtml(selectedMonth.label)}</strong> • ${selectedMonth.totalWorks} trabajo(s)</div>
            <div style="font-weight:bold; color:#007bff;">${formatPrice(selectedMonth.totalMoney)}</div>
        `;
        container.appendChild(topBar);

        const grid = document.createElement('div');
        grid.className = 'plate-buttons-grid';
        platesList.forEach(pGroup => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'plate-select-btn';
            btn.onclick = () => selectClientMonthPlate(pGroup.plate);
            btn.innerHTML = `
                <div class="plate-btn-title">Placa: ${escapeHtml(pGroup.plate)}</div>
                <div class="plate-btn-meta">${escapeHtml(pGroup.carInfo)}</div>
                <div class="plate-btn-meta">${pGroup.totalWorks} trabajo(s)</div>
                <div class="plate-btn-total">${formatPrice(pGroup.totalMoney)}</div>
            `;
            grid.appendChild(btn);
        });
        container.appendChild(grid);
        return;
    }

    const selectedPlateGroup = platesList.find(p => p.plate === activeClientMonthPlate) || platesList[0];

    const topBar = document.createElement('div');
    topBar.className = 'drilldown-header';
    topBar.innerHTML = `
        <button type="button" class="drill-back-btn" onclick="backToClientMonthPlates()">← Placas</button>
        <div><strong>Placa ${escapeHtml(selectedPlateGroup.plate)}</strong> • ${escapeHtml(selectedPlateGroup.carInfo)}</div>
        <div style="font-weight:bold; color:#28a745;">${formatPrice(selectedPlateGroup.totalMoney)}</div>
    `;
    container.appendChild(topBar);

    const card = document.createElement('div');
    card.className = 'month-group-card';
    selectedPlateGroup.invoices.forEach(inv => {
        const itemsDesc = (inv.items || []).map(it => `• ${escapeHtml(it.description).replace(/\n/g, '<br>')} — <strong>${escapeHtml(it.cost || '')}</strong>`).join('<br>') || 'Sin detalle';
        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => viewSavedInvoiceFromClientMonth(inv.id, client.id);
        row.innerHTML = `
            <div style="flex:1;">
                <strong>${formatInvoiceNumber(inv.id)}</strong> — <small>${escapeHtml(inv.date)}</small>
                <div style="font-size:12px; margin-top:4px;">${itemsDesc}</div>
            </div>
            <div style="font-weight:bold; color:#28a745;">${escapeHtml(inv.totalDue || '$0.00')}</div>
        `;
        card.appendChild(row);
    });
    container.appendChild(card);
}

window.viewSavedInvoiceFromClientMonth = function (invoiceId, clientId) {
    const client = loadClients().find(c => c.id === clientId);
    if (client) {
        currentClient = client;
        const inv = (client.invoices || []).find(i => i.id === invoiceId);
        if (inv) viewSavedInvoice(inv, 'client-history-screen');
    }
};

function renderClientDebtsSection(client, invoices) {
    const container = document.getElementById('client-debts-list');
    if (!container) return;
    container.innerHTML = '';

    const pendingInvoices = (invoices || []).filter(isInvoicePending);
    if (pendingInvoices.length === 0) {
        container.innerHTML = '<p style="color:#28a745; font-weight:bold;">Sin deudas pendientes.</p>';
        return;
    }

    let totalMoneyOwed = 0;
    pendingInvoices.forEach(inv => {
        totalMoneyOwed += parseMoneyNumber(inv.totalDue);
    });

    const summaryBox = document.createElement('div');
    summaryBox.className = 'debt-summary-banner';
    summaryBox.innerHTML = `
        <div><strong>Pendientes:</strong> ${pendingInvoices.length} factura(s)</div>
        <div><strong>Total:</strong> ${formatPrice(totalMoneyOwed)}</div>
    `;
    container.appendChild(summaryBox);

    pendingInvoices.forEach(inv => {
        const worksList = (inv.items || []).map(it => `<li>${escapeHtml(it.description)} — <strong>${escapeHtml(it.cost || '')}</strong></li>`).join('');
        const card = document.createElement('div');
        card.className = 'debt-invoice-card';
        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                <div>
                    <strong>${formatInvoiceNumber(inv.id)}</strong> — <small>${escapeHtml(inv.date)}</small>
                    <div style="font-size:12px; color:#555;">Placa: ${escapeHtml(inv.carDetails?.plate || 'N/A')}</div>
                    <ul style="margin:6px 0 0 18px; font-size:12px;">${worksList}</ul>
                </div>
                <div style="text-align:right;">
                    <div style="font-weight:bold; color:#dc3545; margin-bottom:6px;">${escapeHtml(inv.totalDue || '$0.00')}</div>
                    <button type="button" class="btn btn-success" style="padding:5px 9px; font-size:11px;" onclick="markInvoiceAsPaid(${client.id}, ${inv.id})">Marcar Pagada</button>
                </div>
            </div>
        `;
        container.appendChild(card);
    });
}

window.markInvoiceAsPaid = async function (clientId, invoiceId) {
    if (!confirm(`¿Marcar ${formatInvoiceNumber(invoiceId)} como pagada?`)) return;
    const clients = loadClients();
    const clientObj = clients.find(c => c.id === clientId);
    if (!clientObj) return;

    const updatedInvoices = (clientObj.invoices || []).map(inv =>
        inv.id === invoiceId ? { ...inv, paymentStatus: 'paid', isPending: false } : inv
    );

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        await supabaseClient.from('clientes').update({ invoices: updatedInvoices }).eq('id', clientObj.id);
    }

    await refreshClientsCache();
    if (document.getElementById('debts-screen')?.classList.contains('active')) {
        renderDebtsScreen();
    } else {
        showClientHistory(clientId);
    }
};

window.renderDebtsScreen = function () {
    const container = document.getElementById('debts-list-container');
    const totalsBanner = document.getElementById('debts-global-summary');
    if (!container) return;
    container.innerHTML = '';

    let debtors = [];
    let grandTotalJobs = 0;
    let grandTotalMoney = 0;

    loadClients().forEach(client => {
        const pendingInvs = (client.invoices || []).filter(isInvoicePending);
        if (pendingInvs.length > 0) {
            let moneyOwed = 0;
            pendingInvs.forEach(inv => {
                moneyOwed += parseMoneyNumber(inv.totalDue);
            });
            grandTotalJobs += pendingInvs.length;
            grandTotalMoney += moneyOwed;
            debtors.push({ client, pendingInvs, moneyOwed });
        }
    });

    if (totalsBanner) {
        totalsBanner.innerHTML = `
            <div><strong>Deudores:</strong> ${debtors.length}</div>
            <div><strong>Facturas pendientes:</strong> ${grandTotalJobs}</div>
            <div><strong>Total por cobrar:</strong> ${formatPrice(grandTotalMoney)}</div>
        `;
    }

    if (debtors.length === 0) {
        container.innerHTML = '<p style="color:#28a745; font-weight:bold;">Sin deudas pendientes.</p>';
        return;
    }

    debtors.forEach(d => {
        const card = document.createElement('div');
        card.className = 'debtor-card';
        const btns = d.pendingInvs.map(inv => `
            <button type="button" class="btn btn-success" style="padding:4px 8px; font-size:11px; margin-left:4px;" onclick="markInvoiceAsPaid(${d.client.id}, ${inv.id})">
                Cobrar ${formatInvoiceNumber(inv.id)} (${escapeHtml(inv.totalDue || '')})
            </button>
        `).join('');

        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px;">
                <div>
                    <strong>${escapeHtml(d.client.name)}</strong> <span class="debt-count-pill">${d.pendingInvs.length} pendiente(s)</span>
                    <div style="font-size:12px; color:#666;">Tel: ${escapeHtml(d.client.phone || 'N/A')}</div>
                </div>
                <div style="text-align:right;">
                    <div style="font-weight:bold; color:#dc3545; margin-bottom:4px;">${formatPrice(d.moneyOwed)}</div>
                    <div>${btns}</div>
                </div>
            </div>
        `;
        container.appendChild(card);
    });
};

// --- 8. NOTAS ---
function loadNotes() {
    return cachedNotes;
}

window.addNoteReminder = async function () {
    const titleInput = document.getElementById('note-title-input');
    const textInput = document.getElementById('note-text-input');
    const title = titleInput ? titleInput.value.trim() : '';
    const text = textInput ? textInput.value.trim() : '';
    if (!text && !title) return;

    const newNote = {
        id: Date.now(),
        title: title || 'Recordatorio',
        text,
        createdAt: new Date().toLocaleString('en-US'),
        done: false
    };

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { error } = await supabaseClient.from(NOTES_TABLE).insert([{
            id: newNote.id,
            title: newNote.title,
            text: newNote.text,
            done: newNote.done
        }]);
        if (error) {
            alert('Error guardando nota: ' + error.message);
            return;
        }
    }

    await refreshNotesCache();
    if (titleInput) titleInput.value = '';
    if (textInput) textInput.value = '';
    renderNotesList();
    renderStartupNotesBanner();
};

window.toggleNoteDone = async function (noteId) {
    const target = loadNotes().find(n => Number(n.id) === Number(noteId));
    if (!target) return;
    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        await supabaseClient.from(NOTES_TABLE).update({ done: !target.done }).eq('id', Number(noteId));
    }
    await refreshNotesCache();
    renderNotesList();
    renderStartupNotesBanner();
};

window.deleteNoteReminder = async function (noteId) {
    if (!confirm('¿Borrar esta nota?')) return;
    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        await supabaseClient.from(NOTES_TABLE).delete().eq('id', Number(noteId));
    }
    await refreshNotesCache();
    renderNotesList();
    renderStartupNotesBanner();
};

function renderNotesList() {
    const listEl = document.getElementById('notes-list');
    if (!listEl) return;
    const notes = loadNotes();
    listEl.innerHTML = '';

    if (notes.length === 0) {
        listEl.innerHTML = '<p style="color:#777;">No hay notas guardadas.</p>';
        return;
    }

    notes.forEach(note => {
        const div = document.createElement('div');
        div.className = 'note-card' + (note.done ? ' note-done' : '');
        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                <div>
                    <strong style="${note.done ? 'text-decoration:line-through;' : ''}">${escapeHtml(note.title)}</strong>
                    <div style="font-size:13px; margin-top:4px; ${note.done ? 'text-decoration:line-through;' : ''}">${escapeHtml(note.text).replace(/\n/g, '<br>')}</div>
                </div>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="btn btn-success" style="padding:4px 8px; font-size:11px;" onclick="toggleNoteDone(${note.id})">${note.done ? 'Reabrir' : 'Listo'}</button>
                    <button type="button" class="btn btn-danger" style="padding:4px 8px; font-size:11px;" onclick="deleteNoteReminder(${note.id})">Borrar</button>
                </div>
            </div>
        `;
        listEl.appendChild(div);
    });
}

window.renderStartupNotesBanner = function () {
    const banner = document.getElementById('startup-notes-banner');
    if (!banner) return;
    const pendingNotes = loadNotes().filter(n => !n.done);
    if (pendingNotes.length === 0) {
        banner.style.display = 'none';
        banner.innerHTML = '';
        return;
    }

    const itemsHtml = pendingNotes.slice(0, 5).map(n => `
        <div class="startup-notes-item">
            <div>
                <strong>${escapeHtml(n.title)}</strong>
                ${n.text ? `<div style="font-size:12px; color:#555;">${escapeHtml(n.text)}</div>` : ''}
            </div>
            <button type="button" class="btn btn-success" style="padding:4px 8px; font-size:11px;" onclick="toggleNoteDone(${n.id})">Listo</button>
        </div>
    `).join('');

    banner.style.display = 'block';
    banner.innerHTML = `
        <div class="startup-notes-header">
            <strong>Recordatorios pendientes (${pendingNotes.length})</strong>
            <div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-warning" style="padding:4px 8px; font-size:11px;" onclick="showScreen('notes-screen')">Ver Notas</button>
                <button type="button" class="btn btn-secondary" style="padding:4px 8px; font-size:11px;" onclick="document.getElementById('startup-notes-banner').style.display='none'">Ocultar</button>
            </div>
        </div>
        ${itemsHtml}
    `;
};

// --- 9. HISTORIAL CLIENTE Y VISUALIZADOR ---
window.showClientHistory = function (clientId) {
    const client = loadClients().find(c => c.id === clientId);
    if (!client) return;
    currentClient = client;

    historyClientNameHeader.textContent = `Registros de: ${client.name}`;
    historyListDiv.innerHTML = '';

    const invoices = client.invoices || [];
    if (invoices.length === 0) {
        historyListDiv.innerHTML = '<p style="color:#777;">No hay trabajos registrados.</p>';
    } else {
        let foundVehicles = {};
        invoices.forEach(inv => {
            const details = inv.carDetails || {};
            const rawPlate = (details.plate || 'N/A').toUpperCase().trim();
            const cleanPlate = rawPlate.replace(/[\s-]/g, '');
            const key = (cleanPlate !== '' && cleanPlate !== 'N/A') ? cleanPlate : 'SIN_PLACA';
            const displayPlate = (cleanPlate !== '' && cleanPlate !== 'N/A') ? rawPlate : 'N/A';

            if (!foundVehicles[key]) {
                foundVehicles[key] = {
                    plate: displayPlate,
                    client,
                    carDetails: details,
                    invoices: []
                };
            }
            foundVehicles[key].invoices.push(inv);
        });

        Object.keys(foundVehicles).forEach(key => {
            const v = foundVehicles[key];
            const item = document.createElement('div');
            item.className = 'history-item';
            item.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <p style="margin:0; font-weight:bold; color:#007bff;">Placa: <span style="color:#dc3545;">${escapeHtml(v.plate)}</span></p>
                        <p style="margin:2px 0;">${escapeHtml(`${v.carDetails.year || ''} ${v.carDetails.make || ''} ${v.carDetails.model || ''}`.trim())}</p>
                    </div>
                    <div><strong>${v.invoices.length} trabajo(s)</strong></div>
                </div>
            `;
            item.onclick = () => showVehicleHistoryScreen(v, 'client-history-screen');
            historyListDiv.appendChild(item);
        });
    }

    activeClientMonthKey = null;
    activeClientMonthPlate = null;
    renderClientMonthlyBreakdown(client, invoices);
    renderClientDebtsSection(client, invoices);
    switchClientHistoryTab('vehicles');
    showScreen('client-history-screen');
};

function escapeHtml(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

window.viewSavedInvoice = function (invoice, backScreen = 'client-history-screen') {
    previousViewerScreen = backScreen;
    currentlyViewedInvoice = invoice;
    const isInspection = invoice.docMode === 'inspection';
    const pending = isInvoicePending(invoice);

    viewerContentArea.innerHTML = invoiceTemplateHtml;
    const target = viewerContentArea;

    target.querySelector('#invoiceNumberDisplay').textContent = formatInvoiceNumber(invoice.id);
    target.querySelector('#currentDate').textContent = invoice.date;

    const banner = target.querySelector('#payment-status-banner');
    if (banner && !isInspection) {
        banner.style.display = 'block';
        if (pending) {
            banner.style.backgroundColor = '#fff3cd';
            banner.style.color = '#856404';
            banner.style.border = '1px solid #ffeeba';
            banner.innerHTML = '<strong>FACTURA PENDIENTE</strong>';
        } else {
            banner.style.backgroundColor = '#d1e7dd';
            banner.style.color = '#0f5132';
            banner.style.border = '1px solid #badbcc';
            banner.innerHTML = '<strong>FACTURA PAGADA</strong>';
        }
    }

    const details = invoice.carDetails || {};
    target.querySelector('#car-year').value = details.year || '';
    target.querySelector('#car-make').value = details.make || '';
    target.querySelector('#car-model').value = details.model || '';
    target.querySelector('#car-mileage').value = details.mileage || '';
    target.querySelector('#car-plate').value = details.plate || '';
    target.querySelector('#car-vin').value = details.vin || '';
    target.querySelector('#customer-name').value = invoice.customerName || '';
    target.querySelector('#customer-phone').value = invoice.customerPhone || '';
    target.querySelector('#customer-license').value = invoice.customerLicense || '';

    target.querySelector('#subtotal').textContent = invoice.subtotal || '$0.00';
    target.querySelector('#tax').textContent = invoice.tax || '$0.00';
    target.querySelector('#total').textContent = invoice.totalDue || '$0.00';

    const itemsTableBody = target.querySelector('#itemsTable tbody');
    itemsTableBody.innerHTML = '';
    (invoice.items || []).forEach((item, index) => {
        const row = document.createElement('tr');
        const taxBadge = (!isInspection && item.taxable) ? ' <small>[TAX]</small>' : '';
        const descHtml = escapeHtml(item.description).replace(/\n/g, '<br>');
        row.innerHTML = isInspection
            ? `<td class="text-center">${index + 1}</td><td>${descHtml}</td><td></td>`
            : `<td class="text-center">${index + 1}</td><td>${descHtml}${taxBadge}</td><td class="text-right">${item.cost}</td><td></td>`;
        itemsTableBody.appendChild(row);
    });

    target.querySelector('#warranty-warranted').checked = (invoice.warranty === 'Warranted');
    target.querySelector('#warranty-not-warranted').checked = (invoice.warranty === 'Not Warranted');

    if (isInspection) {
        target.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = 'none');
        target.querySelector('#descHeaderCol').style.width = '90%';
    } else {
        target.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = '');
        target.querySelector('#descHeaderCol').style.width = '70%';
    }

    target.querySelectorAll('input, select, button, textarea').forEach(el => {
        el.disabled = true;
        if (el.type === 'text' || el.type === 'number' || el.type === 'checkbox' || el.tagName === 'TEXTAREA') {
            el.readOnly = true;
        }
    });

    showScreen('invoice-viewer');
};

window.goBackFromViewer = function () {
    if (previousViewerScreen === 'search-invoices-screen') {
        showScreen('search-invoices-screen');
    } else if (previousViewerScreen === 'vehicle-history-screen') {
        showScreen('vehicle-history-screen');
    } else if (previousViewerScreen === 'monthly-summary-screen') {
        showScreen('monthly-summary-screen');
    } else if (currentClient && currentClient.id) {
        showClientHistory(currentClient.id);
    } else {
        showScreen('main-menu');
    }
};

// --- 10. UTILIDADES Y EVENTOS ---
function formatPrice(price) {
    return price.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function calculateTotals() {
    let subtotal = 0;
    let taxableSubtotal = 0;

    tableBody.querySelectorAll('tr').forEach(row => {
        const itemTotal = parseFloat(row.getAttribute('data-total'));
        const isTaxable = row.getAttribute('data-taxable') === 'true';
        if (!isNaN(itemTotal)) {
            subtotal += itemTotal;
            if (isTaxable) taxableSubtotal += itemTotal;
        }
    });

    const taxAmount = taxableSubtotal * TAX_RATE;
    subtotalDisplay.textContent = formatPrice(subtotal);
    taxDisplay.textContent = formatPrice(taxAmount);
    totalDisplay.textContent = formatPrice(subtotal + taxAmount);
}

function addItem(description, itemTotal, isTaxable = false) {
    itemCounter++;
    const newRow = document.createElement('tr');
    newRow.setAttribute('data-total', itemTotal.toFixed(2));
    newRow.setAttribute('data-taxable', isTaxable);

    const taxBadge = (currentDocMode === 'invoice' && isTaxable) ? ' <small>[TAX]</small>' : '';
    const descHtml = escapeHtml(description).replace(/\n/g, '<br>');

    newRow.innerHTML = currentDocMode === 'inspection'
        ? `<td class="text-center">${itemCounter}</td><td>${descHtml}</td><td class="text-center"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>`
        : `<td class="text-center">${itemCounter}</td><td>${descHtml}${taxBadge}</td><td class="text-right">${formatPrice(itemTotal)}</td><td class="text-center"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>`;

    newRow.children[1].setAttribute('data-raw-desc', description);
    tableBody.appendChild(newRow);
    if (currentDocMode === 'invoice') calculateTotals();
}

window.deleteItem = function (button) {
    button.closest('tr').remove();
    let idx = 1;
    tableBody.querySelectorAll('tr').forEach(r => { r.children[0].textContent = idx++; });
    if (currentDocMode === 'invoice') calculateTotals();
};

function initializeApp() {
    defaultDescriptions.forEach(desc => {
        const option = document.createElement('option');
        option.value = desc.includes("Other") ? 'OTHER' : desc;
        option.textContent = desc;
        descriptionSelector.appendChild(option);
    });

    const customDescEl = document.getElementById('customDescription');
    const itemTotalEl = document.getElementById('itemTotal');

    descriptionSelector.addEventListener('change', function () {
        if (this.value === 'OTHER') {
            customDescEl.style.display = 'block';
            customDescEl.value = '';
            customDescEl.style.height = '42px';
            customDescEl.focus();
        } else {
            customDescEl.style.display = 'none';
        }
    });

    customDescEl.addEventListener('input', function () {
        this.style.height = 'auto';
        this.style.height = this.scrollHeight + 'px';
    });

    totalCheckboxes.forEach(checkbox => {
        checkbox.addEventListener('change', function () {
            if (this.checked) {
                totalCheckboxes.forEach(other => { if (other !== this) other.checked = false; });
            }
        });
    });

    document.getElementById('addItemForm').addEventListener('submit', function (event) {
        event.preventDefault();
        const selectedDescription = descriptionSelector.value;
        const customText = customDescEl.value.trim();
        const rawCost = itemTotalEl.value.trim();
        const finalCost = rawCost === '' ? 0 : parseFloat(rawCost);
        const isTaxable = document.getElementById('isTaxableCheck').checked;

        let finalDescription = '';
        if (selectedDescription === 'OTHER') {
            if (!customText) {
                alert("Escribe la descripción.");
                customDescEl.focus();
                return;
            }
            finalDescription = customText;
        } else if (selectedDescription.includes("Select")) {
            alert("Selecciona un trabajo.");
            return;
        } else {
            finalDescription = selectedDescription;
        }

        if (!isNaN(finalCost) && finalCost >= 0) {
            addItem(finalDescription, finalCost, isTaxable);
            this.reset();
            customDescEl.style.display = 'none';
        }
    });

    document.getElementById('currentDate').textContent = new Date().toLocaleString('en-US');
    updateInvoiceDisplay();
}

document.getElementById('login-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    const user = document.getElementById('username').value;
    const pass = document.getElementById('password').value;
    const message = document.getElementById('login-message');

    if (user === CORRECT_USER && pass === CORRECT_PASS) {
        await refreshClientsCache();
        await refreshNotesCache();
        loginOverlay.style.display = 'none';
        appContainer.style.display = 'block';
        initializeApp();
        showScreen('main-menu');
    } else {
        message.textContent = 'Usuario o contraseña incorrectos.';
    }
});

// =========================================================================
// BLOQUE FINAL: VALIDACIONES Y ACCESO A AUDITORÍA / DEUDAS PERSONALES
// =========================================================================
(function () {
    const AUDIT_SECRET_PASS = 'D545ass1';
    const PERSONAL_ROW_ID_FINAL = 999999;

    function readPersonalDebts() {
        try {
            if (Array.isArray(window.cachedPersonalDebts)) return window.cachedPersonalDebts;
            const raw = localStorage.getItem('ultimateAutoPersonalDebts');
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    async function persistPersonalDebts(list) {
        window.cachedPersonalDebts = list;
        try {
            localStorage.setItem('ultimateAutoPersonalDebts', JSON.stringify(list));
        } catch (e) {}

        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
            const { error } = await supabaseClient
                .from('Recordatorio')
                .upsert([{
                    id: PERSONAL_ROW_ID_FINAL,
                    title: 'personal',
                    text: JSON.stringify(list),
                    done: false
                }]);
            if (error) {
                console.error('Error guardando deudas personales:', error);
            }
        }
    }

    window.accessAuditSystem = function () {
        const proceed = confirm(
            "AVISO DE BASE DE DATOS:\n" +
            "Esta sección puede alterar o borrar información de la base de datos.\n\n" +
            "¿Deseas continuar?"
        );
        if (!proceed) return;

        const pass = prompt("Ingresa la clave:");
        if (pass !== AUDIT_SECRET_PASS) {
            alert("Clave incorrecta.");
            return;
        }

        renderPersonalDebtsList();
        showScreen('personal-debts-screen');
    };

    window.addPersonalDebt = async function () {
        const titleEl = document.getElementById('pdebt-title');
        const amountEl = document.getElementById('pdebt-amount');
        const textEl = document.getElementById('pdebt-text');

        const title = titleEl ? titleEl.value.trim() : '';
        const amount = amountEl ? (parseFloat(amountEl.value) || 0) : 0;
        const text = textEl ? textEl.value.trim() : '';

        if (!title) {
            alert("Ingresa un concepto o nombre.");
            return;
        }

        const updated = [{
            id: Date.now(),
            title,
            amount,
            text,
            date: new Date().toLocaleString('en-US'),
            paid: false
        }, ...readPersonalDebts()];

        await persistPersonalDebts(updated);
        if (titleEl) titleEl.value = '';
        if (amountEl) amountEl.value = '';
        if (textEl) textEl.value = '';
        renderPersonalDebtsList();
    };

    window.togglePersonalDebtPaid = async function (id) {
        const updated = readPersonalDebts().map(item =>
            Number(item.id) === Number(id) ? { ...item, paid: !item.paid } : item
        );
        await persistPersonalDebts(updated);
        renderPersonalDebtsList();
    };

    window.deletePersonalDebt = async function (id) {
        if (!confirm("¿Borrar este registro?")) return;
        const updated = readPersonalDebts().filter(item => Number(item.id) !== Number(id));
        await persistPersonalDebts(updated);
        renderPersonalDebtsList();
    };

    window.renderPersonalDebtsList = function () {
        const listEl = document.getElementById('personal-debts-list');
        const totalEl = document.getElementById('personal-debts-total');
        if (!listEl) return;

        const list = readPersonalDebts();
        let totalOwed = 0;
        let pendingCount = 0;

        list.forEach(item => {
            if (!item.paid) {
                totalOwed += (parseFloat(item.amount) || 0);
                pendingCount++;
            }
        });

        if (totalEl) {
            totalEl.innerHTML = `
                <div><strong>Pendientes:</strong> ${pendingCount}</div>
                <div><strong>Total:</strong> ${formatPrice(totalOwed)}</div>
            `;
        }

        if (list.length === 0) {
            listEl.innerHTML = '<p style="color:#777;">No hay registros.</p>';
            return;
        }

        listEl.innerHTML = list.map(item => `
            <div class="note-card ${item.paid ? 'note-done' : ''}">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                    <div>
                        <strong style="${item.paid ? 'text-decoration:line-through;' : ''}">${escapeHtml(item.title)}</strong>
                        ${item.text ? `<div style="font-size:12px; color:#555; margin-top:4px;">${escapeHtml(item.text)}</div>` : ''}
                        <small style="color:#888;">${escapeHtml(item.date || '')}</small>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:bold; color:${item.paid ? '#6c757d' : '#dc3545'}; margin-bottom:6px;">${formatPrice(item.amount || 0)}</div>
                        <button type="button" class="btn btn-success" style="padding:4px 8px; font-size:11px;" onclick="togglePersonalDebtPaid(${item.id})">${item.paid ? 'Reabrir' : 'Saldado'}</button>
                        <button type="button" class="btn btn-danger" style="padding:4px 8px; font-size:11px;" onclick="deletePersonalDebt(${item.id})">Borrar</button>
                    </div>
                </div>
            </div>
        `).join('');
    };

    const prevSaveInvoice = window.saveInvoice;
    if (typeof prevSaveInvoice === 'function') {
        window.saveInvoice = async function (shouldPrint = true) {
            const tbody = document.querySelector('#itemsTable tbody');
            if (!tbody || tbody.children.length === 0) {
                alert("Agrega al menos un trabajo antes de guardar.");
                return;
            }
            if (typeof currentDocMode !== 'undefined' && currentDocMode === 'invoice' && !currentClient) {
                alert("Selecciona un cliente antes de guardar.");
                return;
            }
            return await prevSaveInvoice.call(this, shouldPrint);
        };
    }
})();
