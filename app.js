// --- 1. CONFIGURATION ---
const CORRECT_USER = 'Olmanguerra0628';
const CORRECT_PASS = 'Olman132';
const INVOICE_COUNTER_KEY = 'lastInvoiceNumber';
const NOTES_STORAGE_KEY = 'ultimateAutoHauzNotes';
const NOTES_TABLE = 'Recordatorio';
const INITIAL_INVOICE_NUMBER = 1;
const TAX_RATE = 0.1025; // 10.25%

let itemCounter = 0;
let currentClient = null;
let editingInvoiceId = null;
let currentlyViewedInvoice = null;
let previousViewerScreen = 'client-history-screen';
let currentDocMode = 'invoice'; // 'invoice', 'inspection', o 'pending'
let currentPaymentStatus = 'paid'; // 'paid' o 'pending'

let currentClientVehiclesMap = {};
let vehicleHistorySourceScreen = 'main-menu';

// Variables de estado para navegación por niveles
let activeGlobalMonthKey = null;
let activeGlobalMonthClientName = null;
let activeGlobalPlate = null;
let activeClientMonthKey = null;
let activeClientPlate = null;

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

async function refreshClientsCache() {
    if (!supabaseClient) {
        console.warn('Supabase SDK no cargado.');
        return [];
    }
    const { data, error } = await supabaseClient
        .from('clientes')
        .select('*')
        .order('id', { ascending: false });

    if (error) {
        console.error('Error al cargar clientes de Supabase:', error);
        return cachedClients;
    }

    cachedClients = (data || []).map(client => ({
        ...client,
        invoices: client.invoices || []
    }));

    syncMaxInvoiceCounter();
    return cachedClients;
}

function loadClients() {
    return cachedClients;
}

function syncMaxInvoiceCounter() {
    let maxNum = 0;
    cachedClients.forEach(c => {
        (c.invoices || []).forEach(inv => {
            const num = parseInt(inv.id, 10);
            if (!isNaN(num) && num > maxNum) {
                maxNum = num;
            }
        });
    });
    const localVal = parseInt(localStorage.getItem(INVOICE_COUNTER_KEY), 10) || INITIAL_INVOICE_NUMBER;
    const finalNext = Math.max(localVal, maxNum + 1);
    localStorage.setItem(INVOICE_COUNTER_KEY, String(finalNext));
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

    if (!supabaseClient) {
        cachedNotes = localNotes.filter(n => Number(n.id) !== 999999);
        return cachedNotes;
    }

    const { data, error } = await supabaseClient
        .from(NOTES_TABLE)
        .select('*')
        .order('id', { ascending: false });

    if (error) {
        console.warn('No se pudo leer notas desde Supabase (usando caché local):', error.message);
        cachedNotes = localNotes.filter(n => Number(n.id) !== 999999);
        return cachedNotes;
    }

    const dbNotes = (data || [])
        .filter(row => Number(row.id) !== 999999 && (row.title || '').toLowerCase() !== 'personal')
        .map(row => ({
            id: Number(row.id),
            title: row.title || 'Recordatorio',
            text: row.text || '',
            createdAt: row.created_at || '',
            done: Boolean(row.done)
        }));

    cachedNotes = dbNotes;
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

        if (supabaseClient) {
            const { data: existing, error: selErr } = await supabaseClient
                .from('clientes')
                .select('id, name, invoices')
                .ilike('name', payloadCliente.name)
                .limit(1);

            if (selErr) {
                console.error('Error consultando cliente en Supabase:', selErr);
                continue;
            }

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

        if (Array.isArray(parsed.notesData) && supabaseClient) {
            for (const n of parsed.notesData) {
                if (Number(n.id) === 999999) continue;
                await supabaseClient.from(NOTES_TABLE).upsert([{
                    id: Number(n.id || Date.now()),
                    title: n.title || 'Recordatorio',
                    text: n.text || '',
                    done: Boolean(n.done)
                }]);
            }
            await refreshNotesCache();
        }

        if (clientsArr.length === 0) {
            alert('El archivo JSON no contiene clientes o facturas válidas.');
            return;
        }

        const res = await syncClientsArrayToSupabase(clientsArr, parsed.lastInvoiceNumber);
        alert(`Importación lista: ${res.migratedClients} cliente(s) procesados. Siguiente Invoice: ${formatInvoiceNumber(res.nextInvoiceNumber)}.`);
    } catch (err) {
        console.error('Error leyendo archivo JSON:', err);
        alert('No se pudo leer el archivo JSON. Verifica que sea un respaldo válido.');
    }
};

window.migrateOldIndexedDBToSupabase = async function () {
    const dbName = 'UltimateAutoHauzDB';
    const storeName = 'storeData';
    const keyName = 'clientsData';

    if (!window.indexedDB) {
        alert('IndexedDB no disponible en este navegador.');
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
        alert('No se encontraron clientes o facturas en UltimateAutoHauzDB en este navegador.');
        return;
    }

    const res = await syncClientsArrayToSupabase(oldData);
    alert(`Migración lista: ${res.migratedClients} cliente(s) subidos a Supabase. Siguiente Invoice: ${formatInvoiceNumber(res.nextInvoiceNumber)}.`);
};

// --- 4. SCREEN NAVIGATION ---
async function showScreen(screenId) {
    await refreshClientsCache();
    if (screenId === 'main-menu' || screenId === 'notes-screen') {
        await refreshNotesCache();
    }

    screens.forEach(screen => {
        screen.classList.remove('active');
    });
    document.getElementById(screenId).classList.add('active');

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
        activeGlobalPlate = null;
        renderGlobalMonthlySummary();
    }
}

// --- 5. INVOICE COUNTER LOGIC ---
function getInvoiceNumber() {
    let maxNum = 0;
    cachedClients.forEach(c => {
        (c.invoices || []).forEach(inv => {
            const num = parseInt(inv.id, 10);
            if (!isNaN(num) && num > maxNum) {
                maxNum = num;
            }
        });
    });
    const stored = parseInt(localStorage.getItem(INVOICE_COUNTER_KEY), 10);
    if (!isNaN(stored) && stored > maxNum) {
        return stored;
    }
    return Math.max(INITIAL_INVOICE_NUMBER, maxNum + 1);
}

function incrementInvoiceNumber() {
    const currentNumber = getInvoiceNumber();
    const nextNumber = currentNumber + 1;
    localStorage.setItem(INVOICE_COUNTER_KEY, String(nextNumber));
    return currentNumber;
}

function formatInvoiceNumber(num) {
    return 'INV-' + String(num).padStart(4, '0');
}

function updateInvoiceDisplay() {
    const currentInvNum = getInvoiceNumber();
    invoiceNumberDisplay.textContent = formatInvoiceNumber(currentInvNum);
}

// --- 6. CLIENT MANAGEMENT & BUSCADOR GLOBAL LOGIC ---
window.addNewClient = async function () {
    const name = prompt("Enter the new client's full name:");
    if (!name || name.trim() === "") return;

    const phone = prompt(`Enter ${name}'s phone number (optional):`);

    let clients = loadClients();
    if (clients.some(c => c.name.toLowerCase() === name.toLowerCase())) {
        alert("A client with this name already exists.");
        return;
    }

    const newClientData = {
        name: name.trim(),
        phone: phone ? phone.replace(/[^0-9]/g, '') : 'N/A',
        invoices: []
    };

    if (supabaseClient) {
        const { error } = await supabaseClient
            .from('clientes')
            .insert([newClientData]);

        if (error) {
            console.error('Error insertando cliente en Supabase:', error);
            alert('Error al guardar cliente en la base de datos.');
            return;
        }
    }

    await refreshClientsCache();
    renderClientList(clientListDiv, false);
    alert(`Client '${name}' added successfully!`);
};

function isInvoicePending(inv) {
    return inv && (inv.paymentStatus === 'pending' || inv.isPending === true || String(inv.totalDue || '').toUpperCase().includes('PENDING'));
}

function renderClientList(targetDiv, forInvoiceSelection = false) {
    const clients = loadClients();
    targetDiv.innerHTML = '';

    if (clients.length === 0) {
        targetDiv.innerHTML = '<p style="text-align: center; color: #777;">No clients found. Add a new one!</p>';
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
            ? `<span style="background:#fff3cd; color:#856404; border:1px solid #ffeeba; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:bold; margin-left:8px;">⚠️ Debe ${pendingInvs.length}</span>`
            : '';

        const item = document.createElement('div');
        item.className = 'client-item';
        item.innerHTML = `<strong>${client.name}</strong> <span>(Phone: ${client.phone || 'N/A'})</span>${debtBadge}`;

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
            ? '⏳ Nueva Factura Pendiente (Sin Pagar) - Seleccionar Cliente'
            : '📄 Start New Invoice - Select Client';
    }
    showScreen('select-client-invoice');
};

window.updateSearchUI = function () {
    const searchType = document.querySelector('input[name="searchType"]:checked').value;
    const input = document.getElementById('global-invoice-search');

    if (searchType === 'plate') {
        input.placeholder = "Ingrese No. de Placa (Ej. XYZ 123)...";
    } else {
        input.placeholder = "Ingrese No. de Factura (Ej. INV-0001 o 1)...";
    }

    input.value = '';
    document.getElementById('global-search-results').innerHTML = '<p style="text-align: center; color: #777; margin-top: 15px;">Ingrese un dato para buscar.</p>';
};

window.performGlobalSearch = function () {
    const searchTermRaw = document.getElementById('global-invoice-search').value.toLowerCase().trim();
    const searchType = document.querySelector('input[name="searchType"]:checked').value;
    const resultsDiv = document.getElementById('global-search-results');
    resultsDiv.innerHTML = '';

    if (searchTermRaw === '') {
        resultsDiv.innerHTML = '<p style="text-align: center; color: #777; margin-top: 15px;">Ingrese un dato para buscar.</p>';
        return;
    }

    const clients = loadClients();

    if (searchType === 'invoice') {
        let foundInvoices = [];
        clients.forEach(client => {
            (client.invoices || []).forEach(inv => {
                const invNumberStr = formatInvoiceNumber(inv.id).toLowerCase();
                const invIdStr = String(inv.id);
                if (invNumberStr.includes(searchTermRaw) || invIdStr.includes(searchTermRaw)) {
                    foundInvoices.push({ client: client, invoice: inv });
                }
            });
        });

        if (foundInvoices.length === 0) {
            resultsDiv.innerHTML = '<p style="text-align: center; color: #777; margin-top: 15px;">No se encontró ninguna factura con ese número.</p>';
            return;
        }

        foundInvoices.forEach(data => {
            const pending = isInvoicePending(data.invoice);
            const item = document.createElement('div');
            item.className = 'history-item';
            item.style.cursor = 'pointer';
            const carInfo = data.invoice.carDetails
                ? `${data.invoice.carDetails.year || ''} ${data.invoice.carDetails.make || ''} ${data.invoice.carDetails.model || ''}`.trim()
                : '';
            item.innerHTML = `
                <div style="display: flex; justify-content: space-between;">
                    <div>
                        <p><strong>Factura:</strong> ${formatInvoiceNumber(data.invoice.id)} ${pending ? '<span style="color:#dc3545; font-weight:bold;">[PENDIENTE / DEBE]</span>' : '<span style="color:#28a745; font-weight:bold;">[PAGADA]</span>'}</p>
                        <p><strong>Cliente:</strong> ${data.client.name}</p>
                        <p style="margin-top: 4px; font-size: 12px; color: #555;"><strong>Vehículo:</strong> ${carInfo}</p>
                        <p style="margin-top: 4px; font-size: 12px; color: #888;"><strong>Fecha y Hora:</strong> ${data.invoice.date}</p>
                    </div>
                    <div style="text-align: right; font-weight: bold; color: ${pending ? '#dc3545' : '#28a745'};">
                        ${data.invoice.totalDue || ''}
                    </div>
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
                            client: client,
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
            resultsDiv.innerHTML = '<p style="text-align: center; color: #777; margin-top: 15px;">No se encontró ningún vehículo con esa placa.</p>';
            return;
        }

        keys.forEach(k => {
            const v = foundVehicles[k];
            const item = document.createElement('div');
            item.className = 'history-item';
            item.style.cursor = 'pointer';
            item.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <p style="font-size: 15px; font-weight: bold; color: #007bff; margin: 0 0 4px 0;">🚗 Placa: <span style="color:#d9534f;">${v.plate}</span></p>
                        <p style="margin: 0 0 3px 0; color:#333;"><strong>Vehículo:</strong> ${v.carDetails.year || ''} ${v.carDetails.make || ''} ${v.carDetails.model || ''}</p>
                        <p style="margin: 0; color: #666; font-size: 12px;"><strong>Cliente:</strong> ${v.client.name}</p>
                    </div>
                    <div style="text-align: right;">
                        <span style="background: #e8f4ff; padding: 5px 12px; border: 1px solid #007bff; border-radius: 15px; font-size: 12px; font-weight: bold; color:#007bff;">${v.invoices.length} Trabajo(s)</span>
                    </div>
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
            ? '<span style="color:#007bff; font-weight:bold;">INSPECCIÓN</span>'
            : (pending
                ? '<span style="background:#f8d7da; color:#842029; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold;">PENDIENTE</span>'
                : '<span style="background:#d1e7dd; color:#0f5132; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold;">PAGADA</span>');

        tr.innerHTML = `
            <td style="padding: 8px; border: 1px solid #eee;">${inv.date}</td>
            <td style="padding: 8px; border: 1px solid #eee;"><strong>${formatInvoiceNumber(inv.id)}</strong><br>${statusLabel}</td>
            <td style="padding: 8px; border: 1px solid #eee;">${jobsStr}</td>
            <td style="padding: 8px; border: 1px solid #eee; text-align: right; color:${pending ? '#dc3545' : '#28a745'}; font-weight:bold;">${inv.totalDue || ''}</td>
            <td class="no-print" style="padding: 8px; border: 1px solid #eee; text-align: center;">
                <button onclick="viewSavedInvoiceFromVehicle(${inv.id}, ${vehicleData.client.id})" style="background:#007bff; color:white; border:none; padding: 5px 10px; border-radius:4px; cursor:pointer;">Ver</button>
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
    const clients = loadClients();
    const client = clients.find(c => c.id === clientId);
    if (client) {
        currentClient = client;
        const inv = (client.invoices || []).find(i => i.id === invoiceId);
        if (inv) {
            viewSavedInvoice(inv, 'vehicle-history-screen');
        }
    }
};

// --- 7. MODE & FORM LOGIC CON INTERACTIVIDAD EN BANNER ---
window.toggleCurrentPaymentStatusInteractive = function () {
    if (currentDocMode === 'inspection') return;

    if (currentPaymentStatus === 'paid') {
        const confirmChange = confirm("¿Estás seguro de cambiar el estado de esta factura a PENDIENTE (SIN PAGAR)?");
        if (confirmChange) {
            currentPaymentStatus = 'pending';
            updatePaymentStatusBanner();
        }
    } else {
        const confirmChange = confirm("¿Estás seguro de cambiar el estado de esta factura a PAGADA?");
        if (confirmChange) {
            currentPaymentStatus = 'paid';
            updatePaymentStatusBanner();
        }
    }
};

function updatePaymentStatusBanner() {
    const banner = document.getElementById('payment-status-banner');
    if (!banner) return;

    if (currentDocMode === 'inspection') {
        banner.style.display = 'none';
        return;
    }

    banner.classList.add('no-print');
    banner.style.display = 'block';
    banner.style.cursor = 'pointer';
    banner.title = 'Toca aquí para cambiar entre PAGADA y PENDIENTE';
    banner.onclick = window.toggleCurrentPaymentStatusInteractive;

    if (currentPaymentStatus === 'pending') {
        banner.style.backgroundColor = '#f8d7da';
        banner.style.color = '#842029';
        banner.style.border = '1px solid #f5c2c7';
        banner.innerHTML = '🔴 <strong>FACTURA PENDIENTE / SIN PAGAR:</strong> Quedará registrada como deuda en el historial. <span class="no-print" style="font-size:11px; text-decoration:underline; margin-left:10px;">(Toca aquí para cambiar a PAGADA)</span>';
    } else {
        banner.style.backgroundColor = '#d1e7dd';
        banner.style.color = '#0f5132';
        banner.style.border = '1px solid #badbcc';
        banner.innerHTML = '✅ <strong>FACTURA PAGADA:</strong> Registrada como cobrada. <span class="no-print" style="font-size:11px; text-decoration:underline; margin-left:10px;">(Toca aquí para cambiar a PENDIENTE)</span>';
    }
}

function applyDocMode(mode, paymentStatus = 'paid') {
    currentDocMode = mode;
    currentPaymentStatus = paymentStatus;

    if (mode === 'inspection') {
        document.body.classList.add('mode-inspection');
        document.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = 'none');
        document.querySelectorAll('.mode-inspection-only').forEach(el => el.style.display = 'block');
        document.getElementById('addItemContainer').style.display = 'none';
        document.getElementById('descHeaderCol').style.width = '90%';
    } else {
        document.body.classList.remove('mode-inspection');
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

    customerNameInput.readOnly = false;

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
    const clients = loadClients();
    currentClient = clients.find(c => c.id === clientId);

    if (!currentClient) {
        alert("Error: Client not found.");
        showScreen('main-menu');
        return;
    }

    resetInvoiceForm();
    applyDocMode('invoice', paymentStatus);

    const invoiceNumberToDisplay = getInvoiceNumber();

    customerNameInput.value = currentClient.name;
    customerNameInput.readOnly = false; // Permite editar el nombre del cliente

    customerPhoneInput.value = currentClient.phone === 'N/A' ? '' : currentClient.phone;
    customerPhoneInput.readOnly = false;

    invoiceNumberDisplay.textContent = formatInvoiceNumber(invoiceNumberToDisplay);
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
    if (!desc) {
        alert("Please enter an inspection description.");
        return;
    }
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
    customerNameInput.readOnly = false; // Permite editar el nombre al modificar factura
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
        alert("Please add at least one item before saving.");
        return;
    }

    if (currentDocMode === 'invoice' && !currentClient) {
        alert("Please select a client from Facturación before saving an invoice.");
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
        const clientNameToSave = customerNameInput.value.trim() || (currentClient ? currentClient.name : 'Inspection Client');

        const statusLabelText = currentPaymentStatus === 'pending' ? ' [PENDIENTE / DEBE]' : '';
        const actionText = shouldPrint ? "saving, printing, and completing" : "saving";
        if (!confirm(`Confirm ${actionText} ${formatInvoiceNumber(invoiceIdToSave)}${statusLabelText} for ${clientNameToSave}?`)) {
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
                        alert("Bloqueo de sistema: Se ha detectado un intento de duplicar el registro.");
                        return;
                    }
                }

                if (supabaseClient) {
                    const { error: clientUpdateErr } = await supabaseClient
                        .from('clientes')
                        .update({
                            name: clientNameToSave,
                            invoices: updatedInvoices,
                            phone: customerPhoneInput.value || clients[clientIndex].phone
                        })
                        .eq('id', currentClient.id);

                    if (clientUpdateErr) {
                        console.error('Error actualizando cliente en Supabase:', clientUpdateErr);
                        alert('Error guardando los datos en la nube.');
                        return;
                    }
                }
            }
        }

        if (typeof window.guardarReciboEnSupabase === 'function') {
            const cloudResult = await window.guardarReciboEnSupabase(invoiceData);
            if (!cloudResult.ok) {
                console.warn('No se pudo guardar en Supabase:', cloudResult.error);
            }
        }

        await refreshClientsCache();

        if (shouldPrint) {
            window.printInvoicePrompt();
        }

        if (editingInvoiceId === null) {
            incrementInvoiceNumber();
        }

        alert(`Saved ${formatInvoiceNumber(invoiceIdToSave)} successfully!`);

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
    if (confirm("Are you sure you want to cancel? All unsaved data will be lost.")) {
        const wasInspection = currentDocMode === 'inspection';
        currentClient = null;
        editingInvoiceId = null;
        resetInvoiceForm();
        applyDocMode('invoice', 'paid');
        showScreen(wasInspection ? 'main-menu' : 'select-client-invoice');
    }
};

// --- 8. MONTHLY BREAKDOWN, DEBTS & INVOICE HISTORY ---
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
    if (!dt) {
        return { key: '0000-00', sortVal: 0, label: 'Fecha sin especificar' };
    }
    const year = dt.getFullYear();
    const monthIndex = dt.getMonth();
    const monthNames = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const sortVal = year * 100 + (monthIndex + 1);
    return {
        key,
        sortVal,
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

    [vehiclesTabBtn, monthlyTabBtn, debtsTabBtn].forEach(btn => {
        if (btn) btn.classList.remove('active-tab');
    });
    [vehiclesPanel, monthlyPanel, debtsPanel].forEach(panel => {
        if (panel) panel.style.display = 'none';
    });

    if (tabName === 'monthly') {
        if (monthlyTabBtn) monthlyTabBtn.classList.add('active-tab');
        if (monthlyPanel) monthlyPanel.style.display = 'block';
    } else if (tabName === 'debts') {
        if (debtsTabBtn) debtsTabBtn.classList.add('active-tab');
        if (debtsPanel) debtsPanel.style.display = 'block';
    } else {
        if (vehiclesTabBtn) vehiclesTabBtn.classList.add('active-tab');
        if (vehiclesPanel) vehiclesPanel.style.display = 'block';
    }
};

function buildMonthGroupsFromInvoices(invoicesList, defaultClientName = null) {
    const groups = {};

    (invoicesList || []).forEach(entry => {
        const inv = entry.inv ? entry.inv : entry;
        const clientName = entry.clientName || inv.customerName || defaultClientName || 'Cliente';
        const info = getMonthKeyAndLabel(inv.date);

        if (!groups[info.key]) {
            groups[info.key] = {
                key: info.key,
                label: info.label,
                sortVal: info.sortVal,
                totalMoney: 0,
                unpaidMoney: 0,
                totalWorks: 0,
                clientsMap: {}
            };
        }

        const invMoney = parseMoneyNumber(inv.totalDue);
        const isPending = isInvoicePending(inv);
        groups[info.key].totalMoney += invMoney;
        if (isPending) {
            groups[info.key].unpaidMoney += invMoney;
        }
        groups[info.key].totalWorks += 1;

        if (!groups[info.key].clientsMap[clientName]) {
            groups[info.key].clientsMap[clientName] = {
                clientName,
                totalMoney: 0,
                unpaidMoney: 0,
                totalWorks: 0,
                platesMap: {}
            };
        }

        groups[info.key].clientsMap[clientName].totalMoney += invMoney;
        if (isPending) {
            groups[info.key].clientsMap[clientName].unpaidMoney += invMoney;
        }
        groups[info.key].clientsMap[clientName].totalWorks += 1;

        const plate = (inv.carDetails && inv.carDetails.plate) ? inv.carDetails.plate.trim().toUpperCase() : 'SIN PLACA';
        const carName = inv.carDetails ? `${inv.carDetails.year || ''} ${inv.carDetails.make || ''} ${inv.carDetails.model || ''}`.trim() : '';

        if (!groups[info.key].clientsMap[clientName].platesMap[plate]) {
            groups[info.key].clientsMap[clientName].platesMap[plate] = {
                plate,
                carName,
                totalMoney: 0,
                unpaidMoney: 0,
                invoices: []
            };
        }

        groups[info.key].clientsMap[clientName].platesMap[plate].totalMoney += invMoney;
        if (isPending) {
            groups[info.key].clientsMap[clientName].platesMap[plate].unpaidMoney += invMoney;
        }
        groups[info.key].clientsMap[clientName].platesMap[plate].invoices.push(inv);
    });

    return Object.values(groups).sort((a, b) => b.sortVal - a.sortVal);
}

// FUNCIONES NAVEGACIÓN MENÚ GENERAL (TRABAJOS POR MES)
window.selectGlobalMonth = function (monthKey) {
    activeGlobalMonthKey = monthKey;
    activeGlobalMonthClientName = null;
    activeGlobalPlate = null;
    renderGlobalMonthlySummary();
};

window.backToGlobalMonths = function () {
    activeGlobalMonthKey = null;
    activeGlobalMonthClientName = null;
    activeGlobalPlate = null;
    renderGlobalMonthlySummary();
};

window.selectGlobalMonthClient = function (clientName) {
    activeGlobalMonthClientName = clientName;
    activeGlobalPlate = null;
    renderGlobalMonthlySummary();
};

window.backToGlobalMonthClients = function () {
    activeGlobalMonthClientName = null;
    activeGlobalPlate = null;
    renderGlobalMonthlySummary();
};

window.selectGlobalPlate = function (plate) {
    activeGlobalPlate = plate;
    renderGlobalMonthlySummary();
};

window.backToGlobalPlates = function () {
    activeGlobalPlate = null;
    renderGlobalMonthlySummary();
};

window.openInvoiceFromGlobalMonth = function (clientName, invoiceId) {
    const clients = loadClients();
    const matchedClient = clients.find(c => c.name.toLowerCase() === String(clientName).toLowerCase());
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

    const clients = loadClients();
    const flatEntries = [];
    clients.forEach(client => {
        (client.invoices || []).forEach(inv => {
            flatEntries.push({ clientName: client.name, inv });
        });
    });

    const sortedMonths = buildMonthGroupsFromInvoices(flatEntries);
    if (sortedMonths.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:20px;">No hay trabajos registrados todavía.</p>';
        return;
    }

    if (!activeGlobalMonthKey) {
        const grid = document.createElement('div');
        grid.className = 'month-buttons-grid';

        sortedMonths.forEach(m => {
            const clientCount = Object.keys(m.clientsMap).length;
            const debtBadge = m.unpaidMoney > 0
                ? `<div style="font-size:12px; color:#dc3545; font-weight:bold; margin-top:3px;">Deuda del mes: ${formatPrice(m.unpaidMoney)}</div>`
                : `<div style="font-size:12px; color:#28a745; margin-top:3px;">Sin deuda en el mes</div>`;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'month-select-btn';
            btn.onclick = () => selectGlobalMonth(m.key);
            btn.innerHTML = `
                <div class="month-btn-title">📅 ${escapeHtml(m.label)}</div>
                <div class="month-btn-meta">${clientCount} cliente(s) • ${m.totalWorks} trabajo(s)</div>
                ${debtBadge}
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
            <button type="button" class="drill-back-btn" onclick="backToGlobalMonths()">← Todos los Meses</button>
            <div>
                <strong>📅 ${escapeHtml(selectedMonth.label)}</strong>
                <span class="month-badge">${monthClients.length} cliente(s) • ${selectedMonth.totalWorks} trabajo(s)</span>
                <span style="color:#dc3545; font-weight:bold; margin-left:8px; font-size:12px;">Deuda del mes: ${formatPrice(selectedMonth.unpaidMoney)}</span>
            </div>
            <div style="font-weight:bold; color:#007bff;">Total: ${formatPrice(selectedMonth.totalMoney)}</div>
        `;
        container.appendChild(topBar);

        const clientsWrap = document.createElement('div');
        monthClients.forEach(cGroup => {
            const card = document.createElement('div');
            card.className = 'drill-client-card';
            card.onclick = () => selectGlobalMonthClient(cGroup.clientName);
            card.innerHTML = `
                <div>
                    <div style="font-size:15px; font-weight:bold; color:#222;">👤 ${escapeHtml(cGroup.clientName)}</div>
                    <div style="font-size:12px; color:#666; margin-top:2px;">${cGroup.totalWorks} trabajo(s) ${cGroup.unpaidMoney > 0 ? `• <span style="color:#dc3545; font-weight:bold;">Debe: ${formatPrice(cGroup.unpaidMoney)}</span>` : ''}</div>
                </div>
                <div style="font-weight:bold; color:#28a745; font-size:14px;">${formatPrice(cGroup.totalMoney)} →</div>
            `;
            clientsWrap.appendChild(card);
        });
        container.appendChild(clientsWrap);
        return;
    }

    const selectedClientGroup = monthClients.find(c => c.clientName === activeGlobalMonthClientName) || monthClients[0];
    const platesList = Object.values(selectedClientGroup.platesMap);

    if (!activeGlobalPlate) {
        const topBar = document.createElement('div');
        topBar.className = 'drilldown-header';
        topBar.innerHTML = `
            <button type="button" class="drill-back-btn" onclick="backToGlobalMonthClients()">← Clientes de ${escapeHtml(selectedMonth.label)}</button>
            <div>
                <strong>👤 ${escapeHtml(selectedClientGroup.clientName)}</strong>
                <span class="month-badge">${escapeHtml(selectedMonth.label)} • ${selectedClientGroup.totalWorks} trabajo(s)</span>
                <span style="color:#dc3545; font-weight:bold; margin-left:8px; font-size:12px;">Deuda: ${formatPrice(selectedClientGroup.unpaidMoney)}</span>
            </div>
            <div style="font-weight:bold; color:#28a745;">Total: ${formatPrice(selectedClientGroup.totalMoney)}</div>
        `;
        container.appendChild(topBar);

        const platesWrap = document.createElement('div');
        platesWrap.className = 'month-buttons-grid';

        platesList.forEach(pGroup => {
            const card = document.createElement('div');
            card.className = 'month-select-btn';
            card.style.cursor = 'pointer';
            card.onclick = () => selectGlobalPlate(pGroup.plate);
            card.innerHTML = `
                <div class="month-btn-title" style="color:#d9534f;">🚗 Placa: ${escapeHtml(pGroup.plate)}</div>
                <div style="font-size:12px; color:#444; margin-top:3px;">${escapeHtml(pGroup.carName || 'Vehículo')}</div>
                <div class="month-btn-meta">${pGroup.invoices.length} trabajo(s) ${pGroup.unpaidMoney > 0 ? `• <span style="color:#dc3545; font-weight:bold;">Debe: ${formatPrice(pGroup.unpaidMoney)}</span>` : ''}</div>
                <div class="month-btn-total">${formatPrice(pGroup.totalMoney)}</div>
            `;
            platesWrap.appendChild(card);
        });
        container.appendChild(platesWrap);
        return;
    }

    const selectedPlateGroup = platesList.find(p => p.plate === activeGlobalPlate) || platesList[0];

    const topBar = document.createElement('div');
    topBar.className = 'drilldown-header';
    topBar.innerHTML = `
        <button type="button" class="drill-back-btn" onclick="backToGlobalPlates()">← Placas de ${escapeHtml(selectedClientGroup.clientName)}</button>
        <div>
            <strong>🚗 Placa: ${escapeHtml(selectedPlateGroup.plate)}</strong>
            <span class="month-badge">${selectedPlateGroup.invoices.length} trabajo(s)</span>
            <span style="color:#dc3545; font-weight:bold; margin-left:8px; font-size:12px;">Deuda: ${formatPrice(selectedPlateGroup.unpaidMoney)}</span>
        </div>
        <div style="font-weight:bold; color:#28a745;">Total: ${formatPrice(selectedPlateGroup.totalMoney)}</div>
    `;
    container.appendChild(topBar);

    const worksCard = document.createElement('div');
    worksCard.className = 'month-group-card';
    const worksBody = document.createElement('div');
    worksBody.className = 'month-group-body';

    selectedPlateGroup.invoices.forEach(inv => {
        const items = inv.items || [];
        const worksText = items.map(it => `• ${escapeHtml(it.description).replace(/\n/g, '<br>')} — <strong>${escapeHtml(it.cost || '')}</strong>`).join('<br>') || 'Sin detalle';
        const pending = isInvoicePending(inv);

        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => openInvoiceFromGlobalMonth(selectedClientGroup.clientName, inv.id);
        row.innerHTML = `
            <div style="flex:1;">
                <div style="font-weight:bold; color:#222;">
                    ${formatInvoiceNumber(inv.id)} — ${escapeHtml(inv.date)}
                    ${pending ? '<span style="color:#dc3545; font-weight:bold; font-size:11px;">[PENDIENTE]</span>' : '<span style="color:#28a745; font-weight:bold; font-size:11px;">[PAGADA]</span>'}
                </div>
                <div style="font-size:12px; color:#333; margin-top:5px;">${worksText}</div>
            </div>
            <div style="text-align:right; font-weight:bold; color:${pending ? '#dc3545' : '#28a745'}; min-width:85px;">
                ${escapeHtml(inv.totalDue || '$0.00')}
            </div>
        `;
        worksBody.appendChild(row);
    });

    worksCard.appendChild(worksBody);
    container.appendChild(worksCard);
};

window.selectClientMonth = function (monthKey) {
    activeClientMonthKey = monthKey;
    activeClientPlate = null;
    if (currentClient && currentClient.id) {
        const freshClient = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

window.backToClientMonths = function () {
    activeClientMonthKey = null;
    activeClientPlate = null;
    if (currentClient && currentClient.id) {
        const freshClient = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

window.selectClientPlate = function (plate) {
    activeClientPlate = plate;
    if (currentClient && currentClient.id) {
        const freshClient = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

window.backToClientPlates = function () {
    activeClientPlate = null;
    if (currentClient && currentClient.id) {
        const freshClient = loadClients().find(c => c.id === currentClient.id) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

function renderClientMonthlyBreakdown(client, invoices) {
    const container = document.getElementById('client-monthly-list');
    if (!container) return;
    container.innerHTML = '';

    if (!invoices || invoices.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:15px;">No hay trabajos registrados para agrupar por mes.</p>';
        return;
    }

    const sortedMonths = buildMonthGroupsFromInvoices(invoices, client.name);

    if (!activeClientMonthKey) {
        const grid = document.createElement('div');
        grid.className = 'month-buttons-grid';

        sortedMonths.forEach(m => {
            const debtText = m.unpaidMoney > 0
                ? `<div style="font-size:12px; color:#dc3545; font-weight:bold; margin-top:3px;">Deuda del mes: ${formatPrice(m.unpaidMoney)}</div>`
                : `<div style="font-size:12px; color:#28a745; margin-top:3px;">Sin deuda en el mes</div>`;
            const btn = document.createElement('button');
            btn.type = "button";
            btn.className = 'month-select-btn';
            btn.onclick = () => selectClientMonth(m.key);
            btn.innerHTML = `
                <div class="month-btn-title">📅 ${escapeHtml(m.label)}</div>
                <div class="month-btn-meta">${m.totalWorks} trabajo(s)</div>
                ${debtText}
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

    if (!activeClientPlate) {
        const topBar = document.createElement('div');
        topBar.className = 'drilldown-header';
        topBar.innerHTML = `
            <button type="button" class="drill-back-btn" onclick="backToClientMonths()">← Todos los Meses</button>
            <div>
                <strong>📅 ${escapeHtml(selectedMonth.label)}</strong>
                <span class="month-badge">${selectedMonth.totalWorks} trabajo(s)</span>
                <span style="color:#dc3545; font-weight:bold; margin-left:8px; font-size:12px;">Deuda del mes: ${formatPrice(selectedMonth.unpaidMoney)}</span>
            </div>
            <div style="font-weight:bold; color:#007bff;">Total: ${formatPrice(selectedMonth.totalMoney)}</div>
        `;
        container.appendChild(topBar);

        const platesGrid = document.createElement('div');
        platesGrid.className = 'month-buttons-grid';

        platesList.forEach(pGroup => {
            const card = document.createElement('div');
            card.className = 'month-select-btn';
            card.style.cursor = 'pointer';
            card.onclick = () => selectClientPlate(pGroup.plate);
            card.innerHTML = `
                <div class="month-btn-title" style="color:#d9534f;">🚗 Placa: ${escapeHtml(pGroup.plate)}</div>
                <div style="font-size:12px; color:#444; margin-top:3px;">${escapeHtml(pGroup.carName || 'Vehículo')}</div>
                <div class="month-btn-meta">${pGroup.invoices.length} trabajo(s) ${pGroup.unpaidMoney > 0 ? `• <span style="color:#dc3545; font-weight:bold;">Debe: ${formatPrice(pGroup.unpaidMoney)}</span>` : ''}</div>
                <div class="month-btn-total">${formatPrice(pGroup.totalMoney)}</div>
            `;
            platesGrid.appendChild(card);
        });

        container.appendChild(platesGrid);
        return;
    }

    const selectedPlateGroup = platesList.find(p => p.plate === activeClientPlate) || platesList[0];

    const topBar = document.createElement('div');
    topBar.className = 'drilldown-header';
    topBar.innerHTML = `
        <button type="button" class="drill-back-btn" onclick="backToClientPlates()">← Placas de ${escapeHtml(selectedMonth.label)}</button>
        <div>
            <strong>🚗 Placa: ${escapeHtml(selectedPlateGroup.plate)}</strong>
            <span class="month-badge">${selectedPlateGroup.invoices.length} trabajo(s)</span>
            <span style="color:#dc3545; font-weight:bold; margin-left:8px; font-size:12px;">Deuda: ${formatPrice(selectedPlateGroup.unpaidMoney)}</span>
        </div>
        <div style="font-weight:bold; color:#28a745;">Total: ${formatPrice(selectedPlateGroup.totalMoney)}</div>
    `;
    container.appendChild(topBar);

    const card = document.createElement('div');
    card.className = 'month-group-card';
    const body = document.createElement('div');
    body.className = 'month-group-body';

    selectedPlateGroup.invoices.forEach(inv => {
        const pending = isInvoicePending(inv);
        const itemsDesc = (inv.items || []).map(it => `• ${escapeHtml(it.description).replace(/\n/g, '<br>')} — <strong>${escapeHtml(it.cost || '')}</strong>`).join('<br>') || 'Sin detalle';

        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => viewSavedInvoiceFromClientMonth(inv.id, client.id);
        row.innerHTML = `
            <div style="flex: 1;">
                <div style="font-weight:bold; color:#222;">
                    ${formatInvoiceNumber(inv.id)} — ${escapeHtml(inv.date)}
                    ${pending ? '<span style="color:#dc3545; font-weight:bold; font-size:11px;">[PENDIENTE]</span>' : '<span style="color:#28a745; font-weight:bold; font-size:11px;">[PAGADA]</span>'}
                </div>
                <div style="font-size:12px; color:#333; margin-top:4px;">${itemsDesc}</div>
            </div>
            <div style="text-align:right; font-weight:bold; color:${pending ? '#dc3545' : '#28a745'}; min-width:85px;">
                ${escapeHtml(inv.totalDue || '$0.00')}
            </div>
        `;
        body.appendChild(row);
    });

    card.appendChild(body);
    container.appendChild(card);
}

window.viewSavedInvoiceFromClientMonth = function (invoiceId, clientId) {
    const clients = loadClients();
    const client = clients.find(c => c.id === clientId);
    if (client) {
        currentClient = client;
        const inv = (client.invoices || []).find(i => i.id === invoiceId);
        if (inv) {
            viewSavedInvoice(inv, 'client-history-screen');
        }
    }
};

function renderClientDebtsSection(client, invoices) {
    const container = document.getElementById('client-debts-list');
    if (!container) return;
    container.innerHTML = '';

    const pendingInvoices = (invoices || []).filter(isInvoicePending);
    if (pendingInvoices.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#28a745; font-weight:bold; padding:15px;">✅ Este cliente no tiene trabajos o facturas pendientes por pagar.</p>';
        return;
    }

    let totalJobsOwed = 0;
    let totalMoneyOwed = 0;

    pendingInvoices.forEach(inv => {
        totalJobsOwed += 1;
        totalMoneyOwed += parseMoneyNumber(inv.totalDue);
    });

    const summaryBox = document.createElement('div');
    summaryBox.className = 'debt-summary-banner';
    summaryBox.innerHTML = `
        <div><strong>Facturas pendientes que debe:</strong> ${totalJobsOwed} factura(s)</div>
        <div><strong>Monto total pendiente:</strong> <span style="color:#dc3545; font-size:15px;">${formatPrice(totalMoneyOwed)}</span></div>
    `;
    container.appendChild(summaryBox);

    pendingInvoices.forEach(inv => {
        const plateStr = inv.carDetails && inv.carDetails.plate ? ` (${inv.carDetails.plate})` : '';
        const carStr = `${inv.carDetails?.year || ''} ${inv.carDetails?.make || ''} ${inv.carDetails?.model || ''}${plateStr}`.trim() || 'N/A';
        const card = document.createElement('div');
        card.className = 'debt-invoice-card';
        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                <div>
                    <div style="font-weight:bold; color:#842029; cursor:pointer; text-decoration:underline;" onclick="openInvoiceFromDebts(${client.id}, ${inv.id})">⏳ ${formatInvoiceNumber(inv.id)} — ${escapeHtml(inv.date)}</div>
                    <div style="font-size:12px; color:#555; margin-top:2px;">
                        <strong>Placas / Carro:</strong> ${escapeHtml(carStr)}
                    </div>
                </div>
                <div style="text-align:right;">
                    <div style="font-weight:bold; color:#dc3545; font-size:14px; margin-bottom:6px;">${escapeHtml(inv.totalDue || '$0.00')}</div>
                    <button type="button" onclick="markInvoiceAsPaid(${client.id}, ${inv.id})" style="background:#28a745; color:#fff; border:none; padding:6px 12px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">
                        ✅ Marcar Pagada
                    </button>
                </div>
            </div>
        `;
        container.appendChild(card);
    });
}

window.openInvoiceFromDebts = function (clientId, invoiceId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));
    if (!client) return;
    const inv = (client.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!inv) return;
    currentClient = client;
    viewSavedInvoice(inv, 'debts-screen');
};

window.openClientFromDebts = function (clientId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));
    if (!client) return;
    showClientHistory(client.id);
};

window.toggleInvoicePaymentStatus = async function (clientId, invoiceId) {
    const clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(clientId));
    if (clientIndex === -1) return;

    const clientObj = clients[clientIndex];
    const targetInv = (clientObj.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!targetInv) return;

    const currentlyPending = isInvoicePending(targetInv);
    const newStatus = currentlyPending ? 'paid' : 'pending';
    const confirmMsg = currentlyPending
        ? `¿Seguro que deseas cambiar la factura ${formatInvoiceNumber(invoiceId)} a PAGADA?`
        : `¿Seguro que deseas cambiar la factura ${formatInvoiceNumber(invoiceId)} a PENDIENTE / SIN PAGAR?`;

    if (!confirm(confirmMsg)) return;

    const updatedInvoices = (clientObj.invoices || []).map(inv => {
        if (Number(inv.id) === Number(invoiceId)) {
            return { ...inv, paymentStatus: newStatus, isPending: (newStatus === 'pending') };
        }
        return inv;
    });

    if (supabaseClient) {
        const { error } = await supabaseClient
            .from('clientes')
            .update({ invoices: updatedInvoices })
            .eq('id', clientObj.id);

        if (error) {
            console.error('Error actualizando estado de pago en Supabase:', error);
            alert('No se pudo actualizar la factura en Supabase.');
            return;
        }
    }

    await refreshClientsCache();

    if (currentlyViewedInvoice && Number(currentlyViewedInvoice.id) === Number(invoiceId)) {
        currentlyViewedInvoice = {
            ...currentlyViewedInvoice,
            paymentStatus: newStatus,
            isPending: (newStatus === 'pending')
        };
        viewSavedInvoice(currentlyViewedInvoice, previousViewerScreen);
    }

    // Refrescar si estamos en la vista por mes del cliente
    const activeClientHist = document.getElementById('client-history-screen')?.classList.contains('active');
    const activeMonthlyTab = document.getElementById('client-monthly-panel')?.style.display !== 'none';
    if (activeClientHist && activeMonthlyTab && currentClient) {
        const freshClient = loadClients().find(c => Number(c.id) === Number(currentClient.id)) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

window.markInvoiceAsPaid = async function (clientId, invoiceId) {
    await window.toggleInvoicePaymentStatus(clientId, invoiceId);
    const activeDebtsScreen = document.getElementById('debts-screen')?.classList.contains('active');
    if (activeDebtsScreen) {
        renderDebtsScreen();
    } else if (currentClient) {
        showClientHistory(currentClient.id);
    }
};

// VISTA GENERAL DE DEUDAS (AGRUPADA POR 1 SOLO INVOICE CON PLACAS)
window.renderDebtsScreen = function () {
    const container = document.getElementById('debts-list-container');
    const totalsBanner = document.getElementById('debts-global-summary');
    if (!container) return;

    const clients = loadClients();
    container.innerHTML = '';

    let debtors = [];
    let grandTotalJobs = 0;
    let grandTotalMoney = 0;

    clients.forEach(client => {
        const pendingInvs = (client.invoices || []).filter(isInvoicePending);
        if (pendingInvs.length > 0) {
            let jobsOwed = pendingInvs.length;
            let moneyOwed = 0;

            pendingInvs.forEach(inv => {
                moneyOwed += parseMoneyNumber(inv.totalDue);
            });

            grandTotalJobs += jobsOwed;
            grandTotalMoney += moneyOwed;

            debtors.push({
                client,
                pendingInvs,
                jobsOwed,
                moneyOwed
            });
        }
    });

    if (totalsBanner) {
        totalsBanner.innerHTML = `
            <div><strong>Clientes con deuda:</strong> ${debtors.length}</div>
            <div><strong>Facturas pendientes:</strong> ${grandTotalJobs}</div>
            <div><strong>Total por cobrar:</strong> <span style="color:#dc3545; font-size:15px;">${formatPrice(grandTotalMoney)}</span></div>
        `;
    }

    if (debtors.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#28a745; font-weight:bold; padding:20px;">🎉 Nadie tiene deudas pendientes en este momento.</p>';
        return;
    }

    debtors.forEach(d => {
        const card = document.createElement('div');
        card.className = 'debtor-card';

        const invoicesListHtml = d.pendingInvs.map(inv => {
            const plateVal = inv.carDetails && inv.carDetails.plate ? inv.carDetails.plate.trim().toUpperCase() : 'SIN PLACA';
            const carVal = inv.carDetails ? `${inv.carDetails.year || ''} ${inv.carDetails.make || ''} ${inv.carDetails.model || ''}`.trim() : '';
            return `
                <div style="display:flex; justify-content:space-between; align-items:center; background:#fff; padding:8px 12px; border:1px solid #f5c2c7; border-radius:6px; margin-top:6px;">
                    <div>
                        <span style="cursor:pointer; color:#0056b3; font-weight:bold; text-decoration:underline;" onclick="openInvoiceFromDebts(${d.client.id}, ${inv.id})">
                            📄 ${formatInvoiceNumber(inv.id)}
                        </span>
                        <span style="color:#d9534f; font-weight:bold; margin-left:10px;">🚗 Placa: ${escapeHtml(plateVal)}</span>
                        <div style="font-size:11px; color:#555;">${escapeHtml(carVal)}</div>
                    </div>
                    <div style="text-align:right;">
                        <span style="font-weight:bold; color:#dc3545; font-size:13px; margin-right:8px;">${escapeHtml(inv.totalDue || '$0.00')}</span>
                        <button type="button" onclick="markInvoiceAsPaid(${d.client.id}, ${inv.id})" style="background:#28a745; color:#fff; border:none; padding:4px 10px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">
                            ✅ Cobrar
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px;">
                <div style="width:100%;">
                    <div style="font-size:15px; font-weight:bold; color:#222; display:flex; justify-content:space-between; align-items:center;">
                        <span style="cursor:pointer; color:#0056b3; text-decoration:underline;" onclick="openClientFromDebts(${d.client.id})" title="Toca para ver registros del cliente">
                            👤 ${escapeHtml(d.client.name)}
                        </span>
                        <span style="font-size:16px; font-weight:bold; color:#dc3545;">Debe: ${formatPrice(d.moneyOwed)}</span>
                    </div>
                    <div style="font-size:12px; color:#666; margin-top:2px;">Tel: ${escapeHtml(d.client.phone || 'N/A')}</div>
                    <div style="font-size:12px; font-weight:bold; color:#842029; margin-top:8px;">Facturas pendientes (${d.jobsOwed}):</div>
                    <div style="margin-top:4px;">${invoicesListHtml}</div>
                </div>
            </div>
        `;
        container.appendChild(card);
    });
};

// --- 8B. NOTES / REMINDERS LOGIC ---
function loadNotes() {
    return cachedNotes;
}

window.addNoteReminder = async function () {
    const titleInput = document.getElementById('note-title-input');
    const textInput = document.getElementById('note-text-input');
    const title = titleInput ? titleInput.value.trim() : '';
    const text = textInput ? textInput.value.trim() : '';

    if (!text && !title) {
        alert('Escribe una nota o recordatorio antes de guardar.');
        return;
    }

    const newNote = {
        id: Date.now(),
        title: title || 'Recordatorio',
        text: text,
        createdAt: new Date().toLocaleString('en-US'),
        done: false
    };

    if (supabaseClient) {
        const { error } = await supabaseClient
            .from(NOTES_TABLE)
            .insert([{
                id: newNote.id,
                title: newNote.title,
                text: newNote.text,
                done: newNote.done
            }]);

        if (error) {
            console.error('Error guardando nota en Recordatorio:', error);
            alert('No se pudo guardar la nota en Supabase: ' + error.message);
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
    const targetNote = loadNotes().find(n => Number(n.id) === Number(noteId));
    if (!targetNote) return;

    const nextDone = !targetNote.done;

    if (supabaseClient) {
        const { error } = await supabaseClient
            .from(NOTES_TABLE)
            .update({ done: nextDone })
            .eq('id', Number(noteId));

        if (error) {
            console.error('Error actualizando nota en Recordatorio:', error);
            alert('No se pudo actualizar la nota en Supabase: ' + error.message);
            return;
        }
    }

    await refreshNotesCache();
    renderNotesList();
    renderStartupNotesBanner();
};

window.deleteNoteReminder = async function (noteId) {
    if (!confirm('¿Borrar esta nota por completo?')) return;

    if (supabaseClient) {
        const { error } = await supabaseClient
            .from(NOTES_TABLE)
            .delete()
            .eq('id', Number(noteId));

        if (error) {
            console.error('Error borrando nota en Recordatorio:', error);
            alert('No se pudo borrar la nota en Supabase: ' + error.message);
            return;
        }
    }

    cachedNotes = cachedNotes.filter(n => Number(n.id) !== Number(noteId));
    localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(cachedNotes));
    renderNotesList();
    renderStartupNotesBanner();
};

function renderNotesList() {
    const listEl = document.getElementById('notes-list');
    if (!listEl) return;

    const notes = loadNotes();
    listEl.innerHTML = '';

    if (notes.length === 0) {
        listEl.innerHTML = '<p style="text-align:center; color:#777; padding:15px;">No hay notas guardadas todavía. Agrega un recordatorio arriba.</p>';
        return;
    }

    notes.forEach(note => {
        const div = document.createElement('div');
        div.className = 'note-card' + (note.done ? ' note-done' : '');
        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                <div>
                    <div style="font-weight:bold; font-size:14px; ${note.done ? 'text-decoration:line-through; color:#777;' : 'color:#222;'}">${escapeHtml(note.title)}</div>
                    <div style="font-size:13px; margin-top:4px; ${note.done ? 'text-decoration:line-through; color:#888;' : 'color:#333;'}">${escapeHtml(note.text).replace(/\n/g, '<br>')}</div>
                    ${note.createdAt ? `<div style="font-size:11px; color:#888; margin-top:6px;">🕒 ${escapeHtml(note.createdAt)}</div>` : ''}
                </div>
                <div style="display:flex; gap:6px; flex-shrink:0;">
                    <button type="button" onclick="toggleNoteDone(${note.id})" style="background:${note.done ? '#6c757d' : '#28a745'}; color:#fff; border:none; padding:5px 9px; border-radius:4px; font-size:11px; font-weight:bold;">
                        ${note.done ? 'Reabrir' : 'Listo'}
                    </button>
                    <button type="button" onclick="deleteNoteReminder(${note.id})" style="background:#dc3545; color:#fff; border:none; padding:5px 9px; border-radius:4px; font-size:11px; font-weight:bold;">
                        Borrar
                    </button>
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
                <strong style="color:#1e293b;">${escapeHtml(n.title)}</strong>
                ${n.text ? `<div style="font-size:12px; color:#475569; margin-top:2px;">${escapeHtml(n.text)}</div>` : ''}
            </div>
            <button type="button" onclick="toggleNoteDone(${n.id})" style="background:#28a745; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:11px; font-weight:bold; flex-shrink:0;">
                Listo
            </button>
        </div>
    `).join('');

    const extraText = pendingNotes.length > 5
        ? `<div style="font-size:11px; color:#64748b; margin-top:6px;">Y ${pendingNotes.length - 5} nota(s) más en Notas.</div>`
        : '';

    banner.style.display = 'block';
    banner.innerHTML = `
        <div class="startup-notes-header">
            <div style="font-weight:bold; color:#92400e; font-size:14px;">
                📌 Recordatorios al entrar (${pendingNotes.length} pendiente(s))
            </div>
            <div style="display:flex; gap:8px;">
                <button type="button" onclick="showScreen('notes-screen')" style="background:#f59e0b; color:#fff; border:none; padding:5px 10px; border-radius:4px; font-size:11px; font-weight:bold;">
                    Ver / Agregar Notas
                </button>
                <button type="button" onclick="document.getElementById('startup-notes-banner').style.display='none'" style="background:#e2e8f0; color:#334155; border:none; padding:5px 9px; border-radius:4px; font-size:11px; font-weight:bold;">
                    Ocultar
                </button>
            </div>
        </div>
        ${itemsHtml}
        ${extraText}
    `;
};

// --- 8C. CLIENT HISTORY VIEW ---
window.showClientHistory = function (clientId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));

    if (!client) return;
    currentClient = client;

    historyClientNameHeader.textContent = `Registros de: ${client.name}`;
    historyListDiv.innerHTML = '';

    const invoices = client.invoices || [];
    if (invoices.length === 0) {
        historyListDiv.innerHTML = '<p style="text-align: center; color: #777;">No hay trabajos registrados para este cliente.</p>';
    } else {
        let foundVehicles = {};

        invoices.forEach(inv => {
            const details = inv.carDetails || {};
            const rawPlate = (details.plate || 'N/A').toUpperCase().trim();
            const cleanPlate = rawPlate.replace(/[\s-]/g, '');

            if (cleanPlate !== '' && cleanPlate !== 'N/A') {
                if (!foundVehicles[cleanPlate]) {
                    foundVehicles[cleanPlate] = {
                        plate: rawPlate,
                        client: client,
                        carDetails: details,
                        invoices: []
                    };
                }
                foundVehicles[cleanPlate].invoices.push(inv);
            } else {
                if (!foundVehicles['SIN_PLACA']) {
                    foundVehicles['SIN_PLACA'] = {
                        plate: 'N/A',
                        client: client,
                        carDetails: details,
                        invoices: []
                    };
                }
                foundVehicles['SIN_PLACA'].invoices.push(inv);
            }
        });

        Object.keys(foundVehicles).forEach(key => {
            const v = foundVehicles[key];
            const item = document.createElement('div');
            item.className = 'history-item';
            item.style.cursor = 'pointer';
            item.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <p style="font-size: 15px; font-weight: bold; color: #007bff; margin: 0 0 4px 0;">🚗 Placa: <span style="color:#d9534f;">${v.plate}</span></p>
                        <p style="margin: 0; color:#333;"><strong>Vehículo:</strong> ${v.carDetails.year || ''} ${v.carDetails.make || ''} ${v.carDetails.model || ''}</p>
                    </div>
                    <div style="text-align: right;">
                        <span style="background: #e8f4ff; padding: 5px 12px; border: 1px solid #007bff; border-radius: 15px; font-size: 12px; font-weight: bold; color:#007bff;">${v.invoices.length} Trabajo(s)</span>
                    </div>
                </div>
            `;
            item.onclick = () => showVehicleHistoryScreen(v, 'client-history-screen');
            historyListDiv.appendChild(item);
        });
    }

    activeClientMonthKey = null;
    activeClientPlate = null;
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
        const taxBadge = (!isInspection && item.taxable) ? ' <span style="font-size:10px; color:#007bff; font-weight:bold;">[TAX]</span>' : '';
        const descHtml = escapeHtml(item.description).replace(/\n/g, '<br>');

        if (isInspection) {
            row.innerHTML = `
                <td class="text-center">${index + 1}</td>
                <td>${descHtml}${taxBadge}</td>
                <td></td>
            `;
        } else {
            row.innerHTML = `
                <td class="text-center">${index + 1}</td>
                <td>${descHtml}${taxBadge}</td>
                <td class="text-right">${item.cost}</td>
                <td></td>
            `;
        }
        itemsTableBody.appendChild(row);
    });

    const warrantedBox = target.querySelector('#warranty-warranted');
    const notWarrantedBox = target.querySelector('#warranty-not-warranted');
    warrantedBox.checked = (invoice.warranty === 'Warranted');
    notWarrantedBox.checked = (invoice.warranty === 'Not Warranted');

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

    if (target.querySelector('#addItemContainer')) {
        target.querySelector('#addItemContainer').style.display = 'none';
    }
    if (target.querySelector('#addInspectionContainer')) {
        target.querySelector('#addInspectionContainer').style.display = 'none';
    }

    let viewerBanner = target.querySelector('#payment-status-banner');
    if (!viewerBanner && !isInspection) {
        viewerBanner = document.createElement('div');
        viewerBanner.id = 'payment-status-banner';
        viewerBanner.className = 'no-print';
        viewerBanner.style.padding = '12px 16px';
        viewerBanner.style.borderRadius = '6px';
        viewerBanner.style.marginBottom = '15px';
        viewerBanner.style.fontSize = '13px';
        viewerBanner.style.textAlign = 'center';
        const invoiceBox = target.querySelector('#invoice-template') || target.firstElementChild;
        if (invoiceBox) {
            invoiceBox.insertBefore(viewerBanner, invoiceBox.firstChild);
        }
    }

    if (viewerBanner && !isInspection) {
        viewerBanner.className = 'no-print';
        viewerBanner.style.display = 'block';
        viewerBanner.style.cursor = 'pointer';
        viewerBanner.style.pointerEvents = 'auto';
        viewerBanner.title = 'Toca aquí para cambiar entre PAGADA y PENDIENTE';

        if (pending) {
            viewerBanner.style.backgroundColor = '#dc3545';
            viewerBanner.style.color = '#ffffff';
            viewerBanner.style.border = '1px solid #b02a37';
            viewerBanner.innerHTML = '🔴 <strong>FACTURA PENDIENTE / SIN PAGAR</strong> <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para marcar como PAGADA)</span>';
        } else {
            viewerBanner.style.backgroundColor = '#28a745';
            viewerBanner.style.color = '#ffffff';
            viewerBanner.style.border = '1px solid #1e7e34';
            viewerBanner.innerHTML = '✅ <strong>FACTURA PAGADA</strong> <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para pasar a PENDIENTE)</span>';
        }

        viewerBanner.onclick = function (e) {
            e.preventDefault();
            e.stopPropagation();
            if (currentClient && currentClient.id) {
                toggleInvoicePaymentStatus(currentClient.id, invoice.id);
            }
        };
    }

    showScreen('invoice-viewer');
};

window.goBackFromViewer = function () {
    if (previousViewerScreen === 'search-invoices-screen') {
        showScreen('search-invoices-screen');
    } else if (previousViewerScreen === 'vehicle-history-screen') {
        showScreen('vehicle-history-screen');
    } else if (previousViewerScreen === 'monthly-summary-screen') {
        showScreen('monthly-summary-screen');
    } else if (previousViewerScreen === 'debts-screen') {
        showScreen('debts-screen');
    } else if (currentClient && currentClient.id) {
        showClientHistory(currentClient.id);
    } else {
        showScreen('main-menu');
    }
};

// --- 9. UTILITIES ---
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
            if (isTaxable) {
                taxableSubtotal += itemTotal;
            }
        }
    });

    const taxAmount = taxableSubtotal * TAX_RATE;
    const totalDue = subtotal + taxAmount;

    subtotalDisplay.textContent = formatPrice(subtotal);
    taxDisplay.textContent = formatPrice(taxAmount);
    totalDisplay.textContent = formatPrice(totalDue);
}

function addItem(description, itemTotal, isTaxable = false) {
    itemCounter++;

    const newRow = document.createElement('tr');
    newRow.setAttribute('data-total', itemTotal.toFixed(2));
    newRow.setAttribute('data-taxable', isTaxable);

    const taxBadge = (currentDocMode === 'invoice' && isTaxable) ? ' <span style="font-size:10px; color:#007bff; font-weight:bold;">[TAX]</span>' : '';
    const descHtml = escapeHtml(description).replace(/\n/g, '<br>');

    if (currentDocMode === 'inspection') {
        newRow.innerHTML = `
            <td class="text-center">${itemCounter}</td>
            <td class="item-desc-cell">${descHtml}</td>
            <td class="text-center"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>
        `;
    } else {
        newRow.innerHTML = `
            <td class="text-center">${itemCounter}</td>
            <td class="item-desc-cell">${descHtml}${taxBadge}</td>
            <td class="text-right">${formatPrice(itemTotal)}</td>
            <td class="text-center"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>
        `;
    }

    newRow.children[1].setAttribute('data-raw-desc', description);

    tableBody.appendChild(newRow);
    if (currentDocMode === 'invoice') {
        calculateTotals();
    }
}

window.deleteItem = function (button) {
    const row = button.closest('tr');
    row.remove();
    let index = 1;
    tableBody.querySelectorAll('tr').forEach(r => {
        r.children[0].textContent = index++;
    });
    if (currentDocMode === 'invoice') {
        calculateTotals();
    }
};

window.printInvoicePrompt = function () {
    window.print();
};

// --- 10. EVENT LISTENERS & INITIAL SETUP ---
function initializeApp() {
    defaultDescriptions.forEach(desc => {
        const option = document.createElement('option');
        option.value = (desc.includes("Other")) ? 'OTHER' : desc;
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
        this.style.height = (this.scrollHeight) + 'px';
    });

    customDescEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.stopPropagation();
        }
    });

    // Filtro estricto para aceptar SOLO NÚMEROS en el teléfono
    if (customerPhoneInput) {
        customerPhoneInput.addEventListener('input', function () {
            this.value = this.value.replace(/[^0-9]/g, '');
        });
    }

    totalCheckboxes.forEach(checkbox => {
        checkbox.addEventListener('change', function () {
            if (this.checked) {
                totalCheckboxes.forEach(otherCheckbox => {
                    if (otherCheckbox !== this) {
                        otherCheckbox.checked = false;
                    }
                });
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
            if (customText === '') {
                alert("Please enter the custom labor/part description.");
                customDescEl.focus();
                return;
            }
            finalDescription = customText;
        } else if (selectedDescription.includes("Select")) {
            alert("Please select a job or choose 'Other'.");
            return;
        } else {
            finalDescription = selectedDescription;
        }

        if (!isNaN(finalCost) && finalCost >= 0) {
            addItem(finalDescription, finalCost, isTaxable);
            this.reset();
            customDescEl.style.display = 'none';
            customDescEl.value = '';
            customDescEl.style.height = '42px';
        } else {
            alert("Please enter a valid non-negative cost.");
            itemTotalEl.focus();
        }
    });

    carDetailsInputs.forEach((input, idx) => {
        if (!input) return;
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                for (let i = idx + 1; i < carDetailsInputs.length; i++) {
                    const nextInput = carDetailsInputs[i];
                    if (nextInput && !nextInput.disabled && !nextInput.readOnly && nextInput.offsetParent !== null) {
                        nextInput.focus();
                        break;
                    }
                }
            }
        });
    });

    document.getElementById('inspectionDescInput').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            addInspectionRow();
        }
    });

    itemTotalEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            document.getElementById('addItemForm').requestSubmit();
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
        try {
            await refreshClientsCache();
            await refreshNotesCache();
        } catch (e) {
            console.error("Supabase Init failed", e);
        }

        loginOverlay.style.display = 'none';
        appContainer.style.display = 'block';

        initializeApp();
        showScreen('main-menu');
    } else {
        message.textContent = 'Invalid username or password.';
    }
});

// --- 11. PROTECCIÓN CONTRA BOTÓN ATRÁS Y CIERRE ACCIDENTAL ---
(function initBackButtonGuard() {
    if (!window.history || !window.history.pushState) return;

    window.history.pushState({ appGuard: true }, '', window.location.href);

    window.addEventListener('popstate', function () {
        window.history.pushState({ appGuard: true }, '', window.location.href);

        const invoiceScreen = document.getElementById('invoice-content');
        const isEditingInvoice = invoiceScreen && invoiceScreen.classList.contains('active');

        if (isEditingInvoice) {
            const leave = confirm('¿Seguro que quieres salir de la factura/inspección actual? Los cambios no guardados se perderán.');
            if (leave && typeof cancelInvoice === 'function') {
                cancelInvoice();
            }
            return;
        }

        const mainMenu = document.getElementById('main-menu');
        const appContainerEl = document.getElementById('app-container');
        if (appContainerEl && appContainerEl.style.display !== 'none' && mainMenu && !mainMenu.classList.contains('active')) {
            if (typeof showScreen === 'function') {
                showScreen('main-menu');
            }
        }
    });

    window.addEventListener('beforeunload', function (e) {
        const invoiceScreen = document.getElementById('invoice-content');
        const isEditingInvoice = invoiceScreen && invoiceScreen.classList.contains('active');
        if (isEditingInvoice) {
            e.preventDefault();
            e.returnValue = '';
        }
    });
})();

// --- 12. AUDITORÍA PRIVADA Y DEUDAS PERSONALES AGRUPADAS POR PERSONA + ABONOS ---
(function () {
    const AUDIT_PASS = 'D545ass1';
    const PERSONAL_ID = 999999;

    async function getPersonalDebtsSafe() {
        let localArr = [];
        try {
            const raw = localStorage.getItem('ultimateAutoPersonalDebts');
            localArr = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(localArr)) localArr = [];
        } catch (e) {
            localArr = [];
        }

        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
            try {
                const { data, error } = await supabaseClient
                    .from('Recordatorio')
                    .select('*')
                    .eq('id', PERSONAL_ID)
                    .single();

                if (!error && data && data.text) {
                    const parsed = JSON.parse(data.text);
                    if (Array.isArray(parsed)) {
                        window.cachedPersonalDebts = parsed;
                        localStorage.setItem('ultimateAutoPersonalDebts', JSON.stringify(parsed));
                        return parsed;
                    }
                }
            } catch (err) {
                console.warn('Error leyendo registro personal en Supabase:', err);
            }
        }

        window.cachedPersonalDebts = localArr;
        return localArr;
    }

    async function savePersonalDebtsSafe(list) {
        window.cachedPersonalDebts = list;
        try {
            localStorage.setItem('ultimateAutoPersonalDebts', JSON.stringify(list));
        } catch (e) {}

        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
            const { error } = await supabaseClient
                .from('Recordatorio')
                .upsert([{
                    id: PERSONAL_ID,
                    title: 'personal',
                    text: JSON.stringify(list),
                    done: false
                }]);
            if (error) {
                console.error('Error guardando deudas personales en Supabase:', error);
            }
        }
    }

    window.accessAuditSystem = async function () {
        const ok = confirm(
            "AVISO DE BASE DE DATOS:\n" +
            "Esta sección puede alterar o borrar información de la base de datos.\n\n" +
            "¿Deseas continuar?"
        );
        if (!ok) return;

        const clave = prompt("Ingresa la clave:");
        if (clave !== AUDIT_PASS) {
            alert("Clave incorrecta.");
            return;
        }

        await renderPersonalDebtsList();
        if (typeof showScreen === 'function') {
            showScreen('personal-debts-screen');
        }
    };

    window.addPersonalDebt = async function () {
        const titleEl = document.getElementById('pdebt-title');
        const amountEl = document.getElementById('pdebt-amount');
        const textEl = document.getElementById('pdebt-text');

        const title = titleEl ? titleEl.value.trim() : '';
        const amount = amountEl ? (parseFloat(amountEl.value) || 0) : 0;
        const text = textEl ? textEl.value.trim() : '';

        if (!title) {
            alert("Escribe un concepto o nombre.");
            return;
        }

        const currentList = await getPersonalDebtsSafe();
        const updated = [{
            id: Date.now(),
            title,
            amount,
            text,
            date: new Date().toLocaleString('en-US'),
            paid: false
        }, ...currentList];

        await savePersonalDebtsSafe(updated);
        if (titleEl) titleEl.value = '';
        if (amountEl) amountEl.value = '';
        if (textEl) textEl.value = '';
        await renderPersonalDebtsList();
    };

    window.abonarPersonalDebt = async function (id) {
        const list = await getPersonalDebtsSafe();
        const target = list.find(item => Number(item.id) === Number(id));
        if (!target) return;

        const currentAmt = parseFloat(target.amount) || 0;
        const inputStr = prompt(`Deuda actual: $${currentAmt.toFixed(2)}\n¿Cuánto deseas abonar?`);
        if (inputStr === null || inputStr.trim() === '') return;

        const abono = parseFloat(inputStr);
        if (isNaN(abono) || abono <= 0) {
            alert("Ingresa un monto válido mayor a 0.");
            return;
        }

        const nuevoMonto = Math.max(0, currentAmt - abono);
        const marcadoPagado = nuevoMonto === 0;
        const notaAbono = `[Abono: $${abono.toFixed(2)} el ${new Date().toLocaleDateString('en-US')}]`;
        const nuevoTexto = target.text ? `${target.text}\n${notaAbono}` : notaAbono;

        const updated = list.map(item =>
            Number(item.id) === Number(id)
                ? { ...item, amount: nuevoMonto, paid: marcadoPagado, text: nuevoTexto }
                : item
        );

        await savePersonalDebtsSafe(updated);
        await renderPersonalDebtsList();
    };

    window.togglePersonalDebtPaid = async function (id) {
        const list = await getPersonalDebtsSafe();
        const updated = list.map(item =>
            Number(item.id) === Number(id) ? { ...item, paid: !item.paid } : item
        );
        await savePersonalDebtsSafe(updated);
        await renderPersonalDebtsList();
    };

    window.deletePersonalDebt = async function (id) {
        if (!confirm("¿Borrar este registro?")) return;
        const list = await getPersonalDebtsSafe();
        const updated = list.filter(item => Number(item.id) !== Number(id));
        await savePersonalDebtsSafe(updated);
        await renderPersonalDebtsList();
    };

    window.renderPersonalDebtsList = async function () {
        const listEl = document.getElementById('personal-debts-list');
        const totalEl = document.getElementById('personal-debts-total');
        if (!listEl) return;

        const list = await getPersonalDebtsSafe();
        let totalGlobal = 0;

        const personMap = {};

        list.forEach(item => {
            const personName = (item.title || 'Varios').trim();
            const amt = parseFloat(item.amount) || 0;

            if (!item.paid) totalGlobal += amt;

            if (!personMap[personName]) {
                personMap[personName] = {
                    name: personName,
                    totalPending: 0,
                    items: []
                };
            }

            if (!item.paid) personMap[personName].totalPending += amt;
            personMap[personName].items.push(item);
        });

        if (totalEl) {
            totalEl.textContent = "Total pendiente: $" + totalGlobal.toFixed(2);
        }

        const persons = Object.values(personMap);
        if (persons.length === 0) {
            listEl.innerHTML = "<p style='color:#777; text-align:center;'>No hay registros guardados.</p>";
            return;
        }

        listEl.innerHTML = persons.map(group => {
            const itemsHtml = group.items.map(item => `
                <div style="border-top:1px dashed #eee; padding-top:6px; margin-top:6px; font-size:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                        <span style="color:${item.paid ? '#28a745' : '#dc3545'}; font-weight:bold;">
                            $${(parseFloat(item.amount) || 0).toFixed(2)} ${item.paid ? '✓ (Liquidado)' : '⏳ (Pendiente)'}
                        </span>
                        <div style="display:flex; gap:4px;">
                            ${!item.paid ? `<button type="button" onclick="abonarPersonalDebt(${item.id})" style="background:#007bff; color:#fff; border:none; padding:3px 7px; border-radius:3px; font-size:10px; font-weight:bold;">Abonar</button>` : ''}
                            <button type="button" onclick="togglePersonalDebtPaid(${item.id})" style="background:${item.paid ? '#6c757d' : '#28a745'}; color:#fff; border:none; padding:3px 7px; border-radius:3px; font-size:10px; font-weight:bold;">${item.paid ? "Reabrir" : "Marcar Pagado"}</button>
                            <button type="button" onclick="deletePersonalDebt(${item.id})" style="background:#dc3545; color:#fff; border:none; padding:3px 7px; border-radius:3px; font-size:10px; font-weight:bold;">Borrar</button>
                        </div>
                    </div>
                    ${item.text ? `<div style="color:#555; margin-top:3px;">${escapeHtml(item.text).replace(/\n/g, '<br>')}</div>` : ''}
                    <div style="color:#888; font-size:10px; margin-top:2px;">🕒 ${escapeHtml(item.date || '')}</div>
                </div>
            `).join('');

            return `
                <div style="border:1px solid #ccc; padding:12px; margin-bottom:12px; border-radius:6px; background:#fff;">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #ddd; padding-bottom:6px; margin-bottom:6px;">
                        <strong style="font-size:15px; color:#222;">👤 ${escapeHtml(group.name)}</strong>
                        <span style="font-weight:bold; font-size:15px; color:${group.totalPending > 0 ? '#dc3545' : '#28a745'};">Total Debe: $${group.totalPending.toFixed(2)}</span>
                    </div>
                    <div>${itemsHtml}</div>
                </div>
            `;
        }).join('');
    };
})();
