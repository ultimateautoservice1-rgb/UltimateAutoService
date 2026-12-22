// --- 1. CONFIGURATION ---
const CORRECT_USER = 'Olmanguerra0628';
const CORRECT_PASS = 'Olman132';
const INVOICE_COUNTER_KEY = 'lastInvoiceNumber';
const NOTES_STORAGE_KEY = 'ultimateAutoHauzNotes';
const CLIENTS_STORAGE_KEY = 'ultimateAutoHauzClientsCache';
const CALENDAR_STORAGE_KEY = 'ultimateAutoCalendarEvents';
const CALENDAR_SHOWN_KEY = 'ultimateAutoCalendarShownAlerts';
const CLIENT_USERS_STORAGE_KEY = 'ultimateAutoClientUsers';
const CLIENTS_TABLE = 'clientes';
const RECEIPTS_TABLE = 'recibos';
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
let activeArchiveMonthKey = null;
let activeDebtorClientId = null;
let activeDebtorMonthKey = null;

// Estado de Calendario y Temporizador automático por inactividad (10 minutos)
let calendarViewDate = new Date();
let selectedCalendarDateStr = getLocalDateInputString(new Date());
let timerSecondsRemaining = 10 * 60;
let timerIntervalId = null;
let timerRunning = false;
let inactivityListenersBound = false;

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
const currentDateInput = document.getElementById('currentDateInput');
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

// --- 2B. ORDEN ALFABÉTICO A -> Z & FORMATO DE FECHA EE. UU. (MM/DD/YYYY) ---
function compareAlphaAZ(a, b) {
    return String(a || '').trim().localeCompare(String(b || '').trim(), 'es', { sensitivity: 'base' });
}

function getLocalDateInputString(dt = new Date()) {
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getFormattedUSDateTime(dateObj = new Date()) {
    const dt = dateObj instanceof Date && !isNaN(dateObj.getTime()) ? dateObj : new Date();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    const yyyy = dt.getFullYear();

    let hours = dt.getHours();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    if (hours === 0) hours = 12;
    const hhStr = String(hours).padStart(2, '0');
    const minStr = String(dt.getMinutes()).padStart(2, '0');
    const secStr = String(dt.getSeconds()).padStart(2, '0');

    return `${mm}/${dd}/${yyyy}, ${hhStr}:${minStr}:${secStr} ${ampm}`;
}

function normalizeDateStringToUS(rawStr) {
    if (!rawStr || !String(rawStr).trim()) {
        return getFormattedUSDateTime();
    }
    const str = String(rawStr).trim();
    const partsSplit = str.split(',');
    const datePart = partsSplit[0].trim();
    const timePart = partsSplit.slice(1).join(',').trim();

    const slashMatch = datePart.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (slashMatch) {
        let p1 = parseInt(slashMatch[1], 10);
        let p2 = parseInt(slashMatch[2], 10);
        let year = parseInt(slashMatch[3], 10);
        if (year < 100) year += 2000;

        let month = p1;
        let day = p2;

        if (p1 > 12 && p2 <= 12) {
            month = p2;
            day = p1;
        }

        const mm = String(Math.min(Math.max(month, 1), 12)).padStart(2, '0');
        const dd = String(Math.min(Math.max(day, 1), 31)).padStart(2, '0');
        const formattedDate = `${mm}/${dd}/${year}`;
        return timePart ? `${formattedDate}, ${timePart}` : formattedDate;
    }

    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
        if (!timePart && !str.includes(':')) {
            const mm = String(parsed.getMonth() + 1).padStart(2, '0');
            const dd = String(parsed.getDate()).padStart(2, '0');
            return `${mm}/${dd}/${parsed.getFullYear()}`;
        }
        return getFormattedUSDateTime(parsed);
    }

    return str;
}

function isInvoiceArchived(inv) {
    return Boolean(inv && inv.archived === true);
}

// --- 2C. TEMPORIZADOR AUTOMÁTICO DE 10 MINUTOS POR INACTIVIDAD ---
function updateTenMinuteTimerUI() {
    const displayEl = document.getElementById('ten-min-timer-display');
    const toggleBtn = document.getElementById('timer-toggle-btn');
    if (!displayEl) return;

    const mins = Math.floor(timerSecondsRemaining / 60);
    const secs = timerSecondsRemaining % 60;
    displayEl.textContent = `⏱️ ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    if (timerSecondsRemaining <= 60) {
        displayEl.classList.add('timer-warning');
    } else {
        displayEl.classList.remove('timer-warning');
    }

    if (toggleBtn) {
        toggleBtn.textContent = timerRunning ? 'Pausar' : 'Iniciar';
    }
}

function startInactivityCountdown() {
    if (timerIntervalId) clearInterval(timerIntervalId);
    timerRunning = true;
    updateTenMinuteTimerUI();

    timerIntervalId = setInterval(() => {
        if (!timerRunning) return;
        if (timerSecondsRemaining > 0) {
            timerSecondsRemaining -= 1;
            updateTenMinuteTimerUI();
        } else {
            clearInterval(timerIntervalId);
            timerIntervalId = null;
            timerRunning = false;
            updateTenMinuteTimerUI();
            alert('⏱️ Se cumplieron los 10 minutos de inactividad.');
        }
    }, 1000);
}

function handleUserActivityResetTimer() {
    if (!appContainer || appContainer.style.display === 'none') return;
    timerSecondsRemaining = 10 * 60;
    if (!timerRunning) {
        startInactivityCountdown();
    } else {
        updateTenMinuteTimerUI();
    }
}

function bindInactivityAutoTimer() {
    if (inactivityListenersBound) return;
    inactivityListenersBound = true;

    ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'].forEach(evt => {
        window.addEventListener(evt, handleUserActivityResetTimer, { passive: true });
    });

    startInactivityCountdown();
}

window.toggleTenMinuteTimer = function () {
    if (timerRunning) {
        clearInterval(timerIntervalId);
        timerIntervalId = null;
        timerRunning = false;
        updateTenMinuteTimerUI();
        return;
    }

    if (timerSecondsRemaining <= 0) {
        timerSecondsRemaining = 10 * 60;
    }
    startInactivityCountdown();
};

window.resetTenMinuteTimer = function () {
    timerSecondsRemaining = 10 * 60;
    startInactivityCountdown();
};

// --- 3. SUPABASE CLIENT & DATA OPERATIONS ---
let cachedClients = [];
let cachedNotes = [];

function getSupabase() {
    if (window.supabaseClient) {
        return window.supabaseClient;
    }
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

function readLocalClientsCache() {
    try {
        const raw = localStorage.getItem(CLIENTS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function writeLocalClientsCache(list) {
    try {
        localStorage.setItem(CLIENTS_STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []));
    } catch (e) {}
}

window.guardarReciboEnSupabase = async function (invoiceData) {
    const db = getSupabase();
    if (!db || !invoiceData) {
        return { ok: false, error: 'Supabase no disponible' };
    }
    try {
        const numericId = Number(invoiceData.id);
        const rowPayload = {
            id: !isNaN(numericId) ? numericId : invoiceData.id,
            datos: invoiceData
        };
        const { error } = await db
            .from(RECEIPTS_TABLE)
            .upsert([rowPayload], { onConflict: 'id' });

        if (error) {
            console.warn('Error guardando recibo en tabla recibos:', error.message);
            return { ok: false, error: error.message };
        }
        return { ok: true };
    } catch (err) {
        console.warn('Excepción guardando recibo en Supabase:', err);
        return { ok: false, error: err.message || String(err) };
    }
};

async function refreshClientsCache() {
    const db = getSupabase();
    const localFallback = readLocalClientsCache();

    if (!db) {
        cachedClients = localFallback
            .map((client, idx) => ({
                id: client.id ?? (idx + 1),
                ...client,
                invoices: Array.isArray(client.invoices) ? client.invoices : []
            }))
            .sort((a, b) => compareAlphaAZ(a.name, b.name));
        syncMaxInvoiceCounter();
        return cachedClients;
    }

    const { data, error } = await db
        .from(CLIENTS_TABLE)
        .select('*');

    if (error) {
        console.warn('No se pudo cargar clientes de Supabase (usando caché local):', error.message);
        const baseList = cachedClients.length > 0 ? cachedClients : localFallback;
        cachedClients = baseList
            .map((client, idx) => ({
                id: client.id ?? (idx + 1),
                ...client,
                invoices: Array.isArray(client.invoices) ? client.invoices : []
            }))
            .sort((a, b) => compareAlphaAZ(a.name, b.name));
        syncMaxInvoiceCounter();
        return cachedClients;
    }

    cachedClients = (data || [])
        .map((client, idx) => ({
            id: client.id ?? (idx + 1),
            ...client,
            invoices: Array.isArray(client.invoices) ? client.invoices : []
        }))
        .sort((a, b) => compareAlphaAZ(a.name, b.name));

    writeLocalClientsCache(cachedClients);
    syncMaxInvoiceCounter();
    return cachedClients;
}

function loadClients() {
    return [...cachedClients].sort((a, b) => compareAlphaAZ(a.name, b.name));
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

    const db = getSupabase();
    if (!db) {
        cachedNotes = localNotes.filter(n => Number(n.id) !== 999999);
        return cachedNotes;
    }

    const { data, error } = await db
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
            createdAt: row.created_at ? getFormattedUSDateTime(new Date(row.created_at)) : '',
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
        notesData: loadNotes(),
        calendarEvents: getCalendarEvents(),
        clientUsers: getClientUsersMap()
    };
    const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "respaldo-ultimate-auto-service.json";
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

    const db = getSupabase();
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

        if (db) {
            const { data: existing, error: selErr } = await db
                .from(CLIENTS_TABLE)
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

                await db
                    .from(CLIENTS_TABLE)
                    .update({ invoices: mergedInvoices, phone: payloadCliente.phone })
                    .eq('id', existing[0].id);
            } else {
                await db
                    .from(CLIENTS_TABLE)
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

        const db = getSupabase();
        if (Array.isArray(parsed.notesData) && db) {
            for (const n of parsed.notesData) {
                if (Number(n.id) === 999999) continue;
                await db.from(NOTES_TABLE).upsert([{
                    id: Number(n.id || Date.now()),
                    title: n.title || 'Recordatorio',
                    text: n.text || '',
                    done: Boolean(n.done)
                }]);
            }
            await refreshNotesCache();
        }

        if (Array.isArray(parsed.calendarEvents)) {
            saveCalendarEvents(parsed.calendarEvents);
        }
        if (parsed.clientUsers && typeof parsed.clientUsers === 'object') {
            saveClientUsersMap(parsed.clientUsers);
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

// --- 3B. USUARIOS DE CLIENTES (USUARIO Y CONTRASEÑA) ---
function getClientUsersMap() {
    try {
        const raw = localStorage.getItem(CLIENT_USERS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        return {};
    }
}

function saveClientUsersMap(mapObj) {
    try {
        localStorage.setItem(CLIENT_USERS_STORAGE_KEY, JSON.stringify(mapObj || {}));
    } catch (e) {}
}

function generateDefaultUsername(clientName, idx) {
    const clean = String(clientName || 'cliente')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    return `${clean || 'cliente'}${idx + 1}`;
}

function generateDefaultPassword() {
    return 'Auto' + Math.floor(1000 + Math.random() * 9000);
}

function getOrCreateClientCreds(client, index = 0) {
    const map = getClientUsersMap();
    const key = String(client.id);
    if (!map[key]) {
        map[key] = {
            username: generateDefaultUsername(client.name, index),
            password: generateDefaultPassword()
        };
        saveClientUsersMap(map);
    }
    return map[key];
}

window.editClientCredentials = function (clientId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));
    if (!client) return;

    const map = getClientUsersMap();
    const currentCreds = getOrCreateClientCreds(client, 0);

    const newUser = prompt(`Usuario para ${client.name}:`, currentCreds.username);
    if (newUser === null) return;
    const trimmedUser = newUser.trim();
    if (!trimmedUser) {
        alert('El usuario no puede estar vacío.');
        return;
    }

    const newPass = prompt(`Contraseña para ${client.name}:`, currentCreds.password);
    if (newPass === null) return;
    const trimmedPass = newPass.trim();
    if (!trimmedPass) {
        alert('La contraseña no puede estar vacía.');
        return;
    }

    map[String(client.id)] = {
        username: trimmedUser,
        password: trimmedPass
    };
    saveClientUsersMap(map);
    renderUsersScreen();
};

window.renderUsersScreen = function () {
    const container = document.getElementById('users-list-container');
    if (!container) return;

    const searchEl = document.getElementById('user-search-input');
    const term = (searchEl ? searchEl.value : '').toLowerCase().trim();
    const clients = loadClients();

    if (clients.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:20px;">No hay clientes registrados todavía.</p>';
        return;
    }

    const rows = clients.map((client, idx) => {
        const creds = getOrCreateClientCreds(client, idx);
        return { client, creds };
    }).filter(({ client, creds }) =>
        !term ||
        String(client.name || '').toLowerCase().includes(term) ||
        String(creds.username || '').toLowerCase().includes(term)
    );

    if (rows.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:20px;">No se encontraron usuarios con ese filtro.</p>';
        return;
    }

    container.innerHTML = rows.map(({ client, creds }) => `
        <div class="user-account-card">
            <div>
                <div style="font-size:15px; font-weight:bold; color:#0f172a;">👤 ${escapeHtml(client.name)}</div>
                <div style="font-size:13px; color:#334155; margin-top:4px;">
                    <strong>Usuario:</strong> <span style="background:#f1f5f9; padding:2px 7px; border-radius:4px; font-family:monospace;">${escapeHtml(creds.username)}</span>
                    <span style="margin-left:12px;"><strong>Contraseña:</strong> <span style="background:#fef3c7; padding:2px 7px; border-radius:4px; font-family:monospace;">${escapeHtml(creds.password)}</span></span>
                </div>
            </div>
            <div>
                <button type="button" onclick="editClientCredentials(${client.id})" style="background:#0d6efd; color:#fff; border:none; padding:7px 14px; border-radius:5px; font-size:12px; font-weight:bold;">
                    ✏️ Editar Usuario / Clave
                </button>
            </div>
        </div>
    `).join('');
};

// --- 3C. CALENDARIO TIPO ALMANAQUE + AVISO UNA VEZ ANTES Y UNA VEZ EL DÍA ---
function getCalendarEvents() {
    try {
        const raw = localStorage.getItem(CALENDAR_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function saveCalendarEvents(events) {
    try {
        localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(Array.isArray(events) ? events : []));
    } catch (e) {}
}

function getShownCalendarAlerts() {
    try {
        const raw = localStorage.getItem(CALENDAR_SHOWN_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        return {};
    }
}

function markCalendarAlertShown(alertKey) {
    const shown = getShownCalendarAlerts();
    shown[alertKey] = true;
    try {
        localStorage.setItem(CALENDAR_SHOWN_KEY, JSON.stringify(shown));
    } catch (e) {}
}

function parseDateOnlyLocal(yyyyMmDd) {
    if (!yyyyMmDd || !/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return null;
    const [y, m, d] = yyyyMmDd.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function checkAndShowCalendarAlertsOnEntry() {
    const overlay = document.getElementById('calendar-alert-overlay');
    if (!overlay) return;

    const events = getCalendarEvents();
    if (events.length === 0) return;

    const todayMidnight = parseDateOnlyLocal(getLocalDateInputString(new Date()));
    const shown = getShownCalendarAlerts();

    for (const ev of events) {
        if (!ev || !ev.date || ev.done) continue;
        const evMidnight = parseDateOnlyLocal(ev.date);
        if (!evMidnight) continue;

        const diffDays = Math.round((evMidnight.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24));

        if (diffDays === 1) {
            const keyBefore = `${ev.id}_before_day`;
            if (!shown[keyBefore]) {
                markCalendarAlertShown(keyBefore);
                document.getElementById('calendar-alert-badge').textContent = '⏳ AVISO PREVIO (UN DÍA ANTES)';
                document.getElementById('calendar-alert-title').textContent = ev.title || 'Actividad Programada';
                document.getElementById('calendar-alert-meta').textContent = `Programado para mañana: ${ev.date} a las ${ev.time || '09:00'}`;
                document.getElementById('calendar-alert-body').textContent = `Recuerda lo que tienes marcado para mañana:\n• ${ev.title} (${ev.time || '09:00'})`;
                overlay.style.display = 'flex';
                return;
            }
        }

        if (diffDays === 0) {
            const keyOnDay = `${ev.id}_on_day`;
            if (!shown[keyOnDay]) {
                markCalendarAlertShown(keyOnDay);
                document.getElementById('calendar-alert-badge').textContent = '📌 RECORDATORIO DE HOY';
                document.getElementById('calendar-alert-title').textContent = ev.title || 'Actividad de Hoy';
                document.getElementById('calendar-alert-meta').textContent = `Hoy: ${ev.date} a las ${ev.time || '09:00'}`;
                document.getElementById('calendar-alert-body').textContent = `Hoy toca:\n• ${ev.title} (${ev.time || '09:00'})`;
                overlay.style.display = 'flex';
                return;
            }
        }
    }
}

window.dismissCalendarAlert = function () {
    const overlay = document.getElementById('calendar-alert-overlay');
    if (overlay) overlay.style.display = 'none';
};

window.openCalendarFromAlert = function () {
    dismissCalendarAlert();
    showScreen('calendar-screen');
};

window.changeCalendarMonth = function (deltaMonths) {
    calendarViewDate = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() + deltaMonths, 1);
    renderCalendarScreen();
};

window.selectCalendarDay = function (dateStr) {
    selectedCalendarDateStr = dateStr;
    const dateInput = document.getElementById('cal-event-date');
    if (dateInput) dateInput.value = dateStr;
    renderCalendarScreen();
};

window.addCalendarEvent = function () {
    const dateInput = document.getElementById('cal-event-date');
    const timeInput = document.getElementById('cal-event-time');
    const titleInput = document.getElementById('cal-event-title');

    const dateVal = dateInput ? dateInput.value : '';
    const timeVal = timeInput ? (timeInput.value || '09:00') : '09:00';
    const titleVal = titleInput ? titleInput.value.trim() : '';

    if (!dateVal) {
        alert('Selecciona una fecha en el calendario.');
        return;
    }
    if (!titleVal) {
        alert('Escribe qué hay que hacer ese día.');
        return;
    }

    const events = getCalendarEvents();
    events.push({
        id: Date.now(),
        date: dateVal,
        time: timeVal,
        title: titleVal,
        done: false
    });
    saveCalendarEvents(events);

    selectedCalendarDateStr = dateVal;
    const dObj = parseDateOnlyLocal(dateVal);
    if (dObj) {
        calendarViewDate = new Date(dObj.getFullYear(), dObj.getMonth(), 1);
    }

    if (titleInput) titleInput.value = '';
    renderCalendarScreen();
};

window.toggleCalendarEventDone = function (eventId) {
    const events = getCalendarEvents().map(ev =>
        Number(ev.id) === Number(eventId) ? { ...ev, done: !ev.done } : ev
    );
    saveCalendarEvents(events);
    renderCalendarScreen();
};

window.deleteCalendarEvent = function (eventId) {
    if (!confirm('¿Borrar este marcado del calendario?')) return;
    const events = getCalendarEvents().filter(ev => Number(ev.id) !== Number(eventId));
    saveCalendarEvents(events);
    renderCalendarScreen();
};

window.renderCalendarScreen = function () {
    const gridEl = document.getElementById('calendar-almanac-grid');
    const labelEl = document.getElementById('calendar-month-label');
    const detailEl = document.getElementById('calendar-selected-day-panel');
    const dateInput = document.getElementById('cal-event-date');
    if (!gridEl || !labelEl || !detailEl) return;

    if (dateInput && !dateInput.value) {
        dateInput.value = selectedCalendarDateStr;
    }

    const year = calendarViewDate.getFullYear();
    const month = calendarViewDate.getMonth();
    const monthNames = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    labelEl.textContent = `${monthNames[month]} ${year}`;

    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = (firstDayOfMonth.getDay() + 6) % 7; // Lunes = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    const todayStr = getLocalDateInputString(new Date());
    const events = getCalendarEvents();

    gridEl.innerHTML = '';

    for (let i = startWeekday - 1; i >= 0; i--) {
        const dayNum = prevMonthDays - i;
        const cell = document.createElement('div');
        cell.className = 'cal-day-cell cal-day-muted';
        cell.innerHTML = `<div class="cal-day-number">${dayNum}</div>`;
        gridEl.appendChild(cell);
    }

    for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dayEvents = events.filter(ev => ev.date === dateStr);

        const cell = document.createElement('div');
        cell.className = 'cal-day-cell';
        if (dateStr === todayStr) cell.classList.add('cal-day-today');
        if (dateStr === selectedCalendarDateStr) cell.classList.add('cal-day-selected');
        cell.onclick = () => selectCalendarDay(dateStr);

        const pillsHtml = dayEvents.slice(0, 3).map(ev =>
            `<div class="cal-event-pill">${ev.done ? '✓ ' : ''}${escapeHtml(ev.time || '')} ${escapeHtml(ev.title)}</div>`
        ).join('');

        const moreHtml = dayEvents.length > 3
            ? `<div style="font-size:10px; color:#0d6efd; font-weight:bold; margin-top:2px;">+${dayEvents.length - 3} más</div>`
            : '';

        cell.innerHTML = `
            <div class="cal-day-number">${d}</div>
            <div>${pillsHtml}${moreHtml}</div>
        `;
        gridEl.appendChild(cell);
    }

    const totalCellsSoFar = gridEl.children.length;
    const remainder = totalCellsSoFar % 7;
    if (remainder !== 0) {
        const trailing = 7 - remainder;
        for (let t = 1; t <= trailing; t++) {
            const cell = document.createElement('div');
            cell.className = 'cal-day-cell cal-day-muted';
            cell.innerHTML = `<div class="cal-day-number">${t}</div>`;
            gridEl.appendChild(cell);
        }
    }

    const daySelectedEvents = events.filter(ev => ev.date === selectedCalendarDateStr);
    detailEl.innerHTML = `
        <h3 style="margin-bottom:10px; font-size:14px; color:#0f172a;">📌 Marcado para el día: ${escapeHtml(selectedCalendarDateStr)}</h3>
        ${daySelectedEvents.length === 0
            ? '<p style="color:#64748b; font-size:12px;">No hay actividades marcadas para este día.</p>'
            : daySelectedEvents.map(ev => `
                <div style="display:flex; justify-content:space-between; align-items:center; background:#fff; border:1px solid #e2e8f0; border-radius:6px; padding:8px 12px; margin-bottom:8px; gap:10px;">
                    <div>
                        <strong style="color:#0d6efd;">🕒 ${escapeHtml(ev.time || '09:00')}</strong> —
                        <span style="${ev.done ? 'text-decoration:line-through; color:#888;' : 'font-weight:bold; color:#1e293b;'}">${escapeHtml(ev.title)}</span>
                    </div>
                    <div style="display:flex; gap:6px;">
                        <button type="button" onclick="toggleCalendarEventDone(${ev.id})" style="background:${ev.done ? '#6c757d' : '#198754'}; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:11px; font-weight:bold;">
                            ${ev.done ? 'Reabrir' : 'Listo'}
                        </button>
                        <button type="button" onclick="deleteCalendarEvent(${ev.id})" style="background:#dc3545; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:11px; font-weight:bold;">
                            Borrar
                        </button>
                    </div>
                </div>
            `).join('')
        }
    `;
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
    const targetScreen = document.getElementById(screenId);
    if (targetScreen) {
        targetScreen.classList.add('active');
    }

    if (screenId === 'main-menu') {
        renderStartupNotesBanner();
    } else if (screenId === 'clients-screen') {
        renderClientList(clientListDiv, false);
    } else if (screenId === 'select-client-invoice') {
        renderClientList(invoiceClientListDiv, currentPaymentStatus === 'pending' ? 'pending' : true);
    } else if (screenId === 'search-invoices-screen') {
        updateSearchUI();
    } else if (screenId === 'debts-screen') {
        activeDebtorClientId = null;
        activeDebtorMonthKey = null;
        renderDebtsScreen();
    } else if (screenId === 'notes-screen') {
        renderNotesList();
    } else if (screenId === 'archive-screen') {
        renderArchiveScreen();
    } else if (screenId === 'calendar-screen') {
        renderCalendarScreen();
    } else if (screenId === 'users-screen') {
        renderUsersScreen();
    } else if (screenId === 'profits-screen') {
        renderProfitsScreen();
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
    return (currentDocMode === 'inspection' ? 'INS-' : 'INV-') + String(num).padStart(4, '0');
}

function formatInvoiceFolio(inv) {
    const prefix = inv && inv.docMode === 'inspection' ? 'INS-' : 'INV-';
    return prefix + String(inv && inv.id ? inv.id : 0).padStart(4, '0');
}

function updateInvoiceDisplay() {
    if (editingInvoiceId === null && invoiceNumberDisplay) {
        const currentInvNum = getInvoiceNumber();
        invoiceNumberDisplay.textContent = formatInvoiceNumber(currentInvNum);
    }
}

// --- 6. CLIENT MANAGEMENT (MODAL CON LOGO) & BUSCADOR GLOBAL LOGIC ---
window.addNewClient = function () {
    const modal = document.getElementById('new-client-modal');
    if (!modal) return;
    document.getElementById('new-client-form').reset();
    modal.style.display = 'flex';
    setTimeout(() => document.getElementById('nc-name')?.focus(), 50);
};

window.closeNewClientModal = function () {
    const modal = document.getElementById('new-client-modal');
    if (modal) modal.style.display = 'none';
};

window.submitNewClientForm = async function (event) {
    event.preventDefault();
    const name = (document.getElementById('nc-name').value || '').trim();
    const phoneRaw = (document.getElementById('nc-phone').value || '').replace(/[^0-9]/g, '');
    const license = (document.getElementById('nc-license').value || '').trim();
    const notes = (document.getElementById('nc-notes').value || '').trim();

    if (!name) {
        alert("El nombre del cliente es obligatorio.");
        return;
    }

    const clients = loadClients();
    if (clients.some(c => c.name.toLowerCase() === name.toLowerCase())) {
        alert("Ya existe un cliente registrado con ese nombre.");
        return;
    }

    const newClientData = {
        id: Date.now(),
        name: name,
        phone: phoneRaw || 'N/A',
        license: license,
        notes: notes,
        invoices: []
    };

    const db = getSupabase();
    if (db) {
        const insertPayload = {
            name: newClientData.name,
            phone: newClientData.phone,
            invoices: newClientData.invoices
        };
        const { error } = await db
            .from(CLIENTS_TABLE)
            .insert([insertPayload]);

        if (error) {
            console.error('Error insertando cliente en Supabase:', error);
            alert('Error al guardar cliente en la base de datos.');
            return;
        }
    } else {
        writeLocalClientsCache([newClientData, ...clients]);
    }

    closeNewClientModal();
    await refreshClientsCache();
    renderClientList(clientListDiv, false);
    alert(`Cliente '${name}' registrado correctamente!`);
};

function isInvoicePending(inv) {
    if (!inv || isInvoiceArchived(inv) || inv.docMode === 'inspection') return false;
    return Boolean(inv.paymentStatus === 'pending' || inv.isPending === true || String(inv.totalDue || '').toUpperCase().includes('PENDING'));
}

function getInvoiceRemainingBalance(inv) {
    if (!inv || !isInvoicePending(inv)) return 0;
    const total = parseMoneyNumber(inv.totalDue);
    const paid = parseFloat(inv.amountPaid) || 0;
    return Math.max(0, total - paid);
}

function renderClientList(targetDiv, forInvoiceSelection = false) {
    const clients = loadClients();
    targetDiv.innerHTML = '';

    if (clients.length === 0) {
        targetDiv.innerHTML = '<p style="text-align: center; color: #777; padding:15px;">No clients found. Add a new one!</p>';
        return;
    }

    const searchInput = forInvoiceSelection ?
        document.getElementById('invoice-client-search') :
        document.getElementById('client-search');
    const searchTerm = searchInput ? searchInput.value.toLowerCase() : '';

    const filteredClients = clients
        .filter(client =>
            client.name.toLowerCase().includes(searchTerm) ||
            (client.phone || '').toLowerCase().includes(searchTerm)
        )
        .sort((a, b) => compareAlphaAZ(a.name, b.name));

    filteredClients.forEach(client => {
        const pendingInvs = (client.invoices || []).filter(isInvoicePending);
        const inspectionsCount = (client.invoices || []).filter(i => !isInvoiceArchived(i) && i.docMode === 'inspection').length;
        const debtBadge = pendingInvs.length > 0
            ? `<span style="background:#fff3cd; color:#856404; border:1px solid #ffeeba; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:bold; margin-left:8px;">⚠️ Debe ${pendingInvs.length}</span>`
            : '';
        const inspBadge = inspectionsCount > 0
            ? `<span style="background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:bold; margin-left:6px;">🔍 ${inspectionsCount}</span>`
            : '';

        const item = document.createElement('div');
        item.className = 'client-item';
        item.innerHTML = `<strong>${escapeHtml(client.name)}</strong> <span>(Phone: ${escapeHtml(client.phone || 'N/A')})</span>${debtBadge}${inspBadge}`;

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
                if (isInvoiceArchived(inv)) return;
                const invNumberStr = formatInvoiceFolio(inv).toLowerCase();
                const invIdStr = String(inv.id);
                if (invNumberStr.includes(searchTermRaw) || invIdStr.includes(searchTermRaw)) {
                    foundInvoices.push({ client: client, invoice: inv });
                }
            });
        });

        foundInvoices.sort((a, b) => compareAlphaAZ(a.client.name, b.client.name));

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
            const paidLine = (!pending && data.invoice.paidAt)
                ? `<p style="margin-top: 4px; font-size: 11px; color: #15803d;"><strong>Pagado el:</strong> ${escapeHtml(data.invoice.paidAt)}</p>`
                : '';
            item.innerHTML = `
                <div style="display: flex; justify-content: space-between;">
                    <div>
                        <p><strong>Factura:</strong> ${formatInvoiceFolio(data.invoice)} ${pending ? '<span style="color:#dc3545; font-weight:bold;">[PENDIENTE / DEBE]</span>' : '<span style="color:#28a745; font-weight:bold;">[PAGADA]</span>'}</p>
                        <p><strong>Cliente:</strong> ${escapeHtml(data.client.name)}</p>
                        <p style="margin-top: 4px; font-size: 12px; color: #555;"><strong>Vehículo:</strong> ${escapeHtml(carInfo)}</p>
                        <p style="margin-top: 4px; font-size: 12px; color: #888;"><strong>Fecha y Hora:</strong> ${escapeHtml(normalizeDateStringToUS(data.invoice.date))}</p>
                        ${paidLine}
                    </div>
                    <div style="text-align: right; font-weight: bold; color: ${pending ? '#dc3545' : '#28a745'};">
                        ${escapeHtml(data.invoice.totalDue || '')}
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
                if (isInvoiceArchived(inv)) return;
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

        const keys = Object.keys(foundVehicles).sort((a, b) =>
            compareAlphaAZ(foundVehicles[a].plate, foundVehicles[b].plate)
        );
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
                        <p style="font-size: 15px; font-weight: bold; color: #007bff; margin: 0 0 4px 0;">🚗 Placa: <span style="color:#d9534f;">${escapeHtml(v.plate)}</span></p>
                        <p style="margin: 0 0 3px 0; color:#333;"><strong>Vehículo:</strong> ${escapeHtml(v.carDetails.year || '')} ${escapeHtml(v.carDetails.make || '')} ${escapeHtml(v.carDetails.model || '')}</p>
                        <p style="margin: 0; color: #666; font-size: 12px;"><strong>Cliente:</strong> ${escapeHtml(v.client.name)}</p>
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

    (vehicleData.invoices || []).filter(inv => !isInvoiceArchived(inv)).forEach(inv => {
        const tr = document.createElement('tr');
        const jobsStr = (inv.items || []).map(item => `- ${escapeHtml(item.description).replace(/\n/g, '<br>')}`).join('<br>');
        const pending = isInvoicePending(inv);
        const paidDateNote = (!pending && inv.paidAt)
            ? `<br><span style="font-size:10px; color:#0f766e;">Pagado: ${escapeHtml(inv.paidAt)}</span>`
            : '';
        const statusLabel = inv.docMode === 'inspection'
            ? '<span style="color:#007bff; font-weight:bold;">INSPECCIÓN</span>'
            : (pending
                ? '<span style="background:#f8d7da; color:#842029; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold;">PENDIENTE</span>'
                : `<span style="background:#d1e7dd; color:#0f5132; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold;">PAGADA</span>${paidDateNote}`);

        tr.innerHTML = `
            <td style="padding: 8px; border: 1px solid #eee;">${escapeHtml(normalizeDateStringToUS(inv.date))}</td>
            <td style="padding: 8px; border: 1px solid #eee;"><strong>${formatInvoiceFolio(inv)}</strong><br>${statusLabel}</td>
            <td style="padding: 8px; border: 1px solid #eee;">${jobsStr}</td>
            <td style="padding: 8px; border: 1px solid #eee; text-align: right; color:${pending ? '#dc3545' : '#28a745'}; font-weight:bold;">${escapeHtml(inv.totalDue || '')}</td>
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
    const client = clients.find(c => Number(c.id) === Number(clientId));
    if (client) {
        currentClient = client;
        const inv = (client.invoices || []).find(i => Number(i.id) === Number(invoiceId));
        if (inv) {
            viewSavedInvoice(inv, 'vehicle-history-screen');
        }
    }
};

// --- 7. MODE & FORM LOGIC CON INTERACTIVIDAD EN BANNER Y ARCHIVO ---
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

function updateArchiveButtonVisibility() {
    const archiveBtn = document.getElementById('archive-invoice-btn');
    if (!archiveBtn) return;
    if (editingInvoiceId !== null && currentClient) {
        archiveBtn.style.display = 'inline-block';
    } else {
        archiveBtn.style.display = 'none';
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
    updateArchiveButtonVisibility();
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
        if (!input) return;
        input.value = '';
        input.readOnly = false;
    });

    customerNameInput.readOnly = false;

    warrantyWarranted.checked = false;
    warrantyNotWarranted.checked = false;
    warrantyWarranted.disabled = false;
    warrantyNotWarranted.disabled = false;
    updateArchiveButtonVisibility();
}

window.startNewInspection = function () {
    currentClient = null;
    resetInvoiceForm();
    applyDocMode('inspection', 'paid');

    customerNameInput.readOnly = false;
    invoiceNumberDisplay.textContent = 'INS-' + String(getInvoiceNumber()).padStart(4, '0');
    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();

    showScreen('invoice-content');
    document.getElementById('inspectionDescInput').focus();
};

window.startPendingInvoiceForClient = function (clientId) {
    startInvoiceForClient(clientId, 'pending');
};

window.startInvoiceForClient = function (clientId, paymentStatus = 'paid') {
    const clients = loadClients();
    currentClient = clients.find(c => Number(c.id) === Number(clientId));

    if (!currentClient) {
        alert("Error: Client not found.");
        showScreen('main-menu');
        return;
    }

    resetInvoiceForm();
    applyDocMode('invoice', paymentStatus);

    const invoiceNumberToDisplay = getInvoiceNumber();

    customerNameInput.value = currentClient.name;
    customerNameInput.readOnly = false;

    customerPhoneInput.value = currentClient.phone === 'N/A' ? '' : currentClient.phone;
    customerPhoneInput.readOnly = false;

    invoiceNumberDisplay.textContent = formatInvoiceNumber(invoiceNumberToDisplay);
    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();

    const datalist = document.getElementById('plate-suggestions');
    datalist.innerHTML = '';
    currentClientVehiclesMap = {};

    const platesList = [];
    (currentClient.invoices || []).forEach(inv => {
        if (isInvoiceArchived(inv)) return;
        if (inv.carDetails && inv.carDetails.plate) {
            const plateVal = inv.carDetails.plate.trim().toUpperCase();
            const cleanPlate = plateVal.replace(/[\s-]/g, '');

            if (cleanPlate !== '' && !currentClientVehiclesMap[cleanPlate]) {
                currentClientVehiclesMap[cleanPlate] = inv.carDetails;
                platesList.push(plateVal);
            }
        }
    });

    platesList.sort(compareAlphaAZ).forEach(plateVal => {
        const option = document.createElement('option');
        option.value = plateVal;
        datalist.appendChild(option);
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
    updateArchiveButtonVisibility();

    invoiceNumberDisplay.textContent = formatInvoiceNumber(editingInvoiceId);
    if (currentDateInput) {
        currentDateInput.value = normalizeDateStringToUS(currentlyViewedInvoice.date);
    }

    document.getElementById('car-year').value = currentlyViewedInvoice.carDetails.year || '';
    document.getElementById('car-make').value = currentlyViewedInvoice.carDetails.make || '';
    document.getElementById('car-model').value = currentlyViewedInvoice.carDetails.model || '';
    document.getElementById('car-mileage').value = currentlyViewedInvoice.carDetails.mileage || '';
    carPlateInput.value = currentlyViewedInvoice.carDetails.plate || '';
    carVinInput.value = currentlyViewedInvoice.carDetails.vin || '';

    customerNameInput.value = currentlyViewedInvoice.customerName || '';
    customerNameInput.readOnly = false;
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

window.archiveCurrentInvoice = async function () {
    if (editingInvoiceId === null || !currentClient) return;

    const confirmArchive = confirm(
        `¿Mandar ${formatInvoiceNumber(editingInvoiceId)} a ARCHIVO?\n\n` +
        `• Ya no sumará dinero ni aparecerá en Deudas o Trabajos por Mes.\n` +
        `• No afectará el número consecutivo de los siguientes recibos.\n` +
        `• Podrás consultarla o restaurarla desde "📦 Archivo" en el menú principal.`
    );
    if (!confirmArchive) return;

    let clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(currentClient.id));
    if (clientIndex === -1) return;

    let archivedInvoiceObj = null;
    const updatedInvoices = (clients[clientIndex].invoices || []).map(inv => {
        if (Number(inv.id) === Number(editingInvoiceId)) {
            archivedInvoiceObj = {
                ...inv,
                archived: true,
                archivedAt: getFormattedUSDateTime()
            };
            return archivedInvoiceObj;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(CLIENTS_TABLE)
            .update({ invoices: updatedInvoices })
            .eq('id', currentClient.id);

        if (error) {
            console.error('Error enviando factura a archivo en Supabase:', error);
            alert('Error al enviar la factura a archivo.');
            return;
        }

        if (archivedInvoiceObj && typeof window.guardarReciboEnSupabase === 'function') {
            await window.guardarReciboEnSupabase(archivedInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();
    alert(`📦 ${formatInvoiceNumber(editingInvoiceId)} enviada a Archivo correctamente.`);

    currentClient = null;
    editingInvoiceId = null;
    currentlyViewedInvoice = null;
    resetInvoiceForm();
    applyDocMode('invoice', 'paid');
    showScreen('main-menu');
};

window.restoreArchivedInvoice = async function () {
    if (!currentlyViewedInvoice || !currentClient) return;

    if (!confirm(`¿Restaurar ${formatInvoiceFolio(currentlyViewedInvoice)} para que vuelva a estar activa?`)) {
        return;
    }

    let clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(currentClient.id));
    if (clientIndex === -1) return;

    let restoredInvoiceObj = null;
    const updatedInvoices = (clients[clientIndex].invoices || []).map(inv => {
        if (Number(inv.id) === Number(currentlyViewedInvoice.id)) {
            const copy = { ...inv };
            delete copy.archived;
            delete copy.archivedAt;
            restoredInvoiceObj = copy;
            return copy;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(CLIENTS_TABLE)
            .update({ invoices: updatedInvoices })
            .eq('id', currentClient.id);

        if (error) {
            console.error('Error restaurando factura en Supabase:', error);
            alert('No se pudo restaurar la factura.');
            return;
        }

        if (restoredInvoiceObj && typeof window.guardarReciboEnSupabase === 'function') {
            await window.guardarReciboEnSupabase(restoredInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();
    alert(`✅ ${formatInvoiceFolio(currentlyViewedInvoice)} restaurada correctamente.`);
    showScreen('archive-screen');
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
        const rawDateVal = currentDateInput ? currentDateInput.value.trim() : '';
        const saveDate = rawDateVal !== '' ? normalizeDateStringToUS(rawDateVal) : getFormattedUSDateTime();
        const clientNameToSave = customerNameInput.value.trim() || (currentClient ? currentClient.name : 'Inspection Client');

        const statusLabelText = currentPaymentStatus === 'pending' ? ' [PENDIENTE / DEBE]' : '';
        const actionText = shouldPrint ? "saving, printing, and completing" : "saving";
        if (!confirm(`Confirm ${actionText} ${formatInvoiceNumber(invoiceIdToSave)}${statusLabelText} for ${clientNameToSave}?`)) {
            return;
        }

        const wasArchived = editingInvoiceId !== null && currentlyViewedInvoice && isInvoiceArchived(currentlyViewedInvoice);

        let partsCost = 0;
        let laborCharge = 0;
        let amountReceived = 0;
        let profit = 0;
        const totalNumeric = parseMoneyNumber(totalDisplay.textContent);

        if (currentDocMode === 'invoice') {
            const prevParts = (editingInvoiceId !== null && currentlyViewedInvoice && currentlyViewedInvoice.partsCost !== undefined)
                ? currentlyViewedInvoice.partsCost : 0;
            const prevLabor = (editingInvoiceId !== null && currentlyViewedInvoice && currentlyViewedInvoice.laborCharge !== undefined)
                ? currentlyViewedInvoice.laborCharge : 0;
            const prevReceived = (editingInvoiceId !== null && currentlyViewedInvoice && currentlyViewedInvoice.amountReceived !== undefined)
                ? currentlyViewedInvoice.amountReceived : totalNumeric;

            const partsInput = prompt('¿Cuánto pagaste por la pieza? ($)', String(prevParts));
            if (partsInput !== null && partsInput.trim() !== '') {
                partsCost = parseFloat(partsInput.replace(/[^0-9.-]+/g, '')) || 0;
            }

            const laborInput = prompt('¿Cuánto estás cobrando por labor? ($)', String(prevLabor));
            if (laborInput !== null && laborInput.trim() !== '') {
                laborCharge = parseFloat(laborInput.replace(/[^0-9.-]+/g, '')) || 0;
            }

            const receivedInput = prompt('¿Cuánto te pagaron por todo? ($)', String(prevReceived));
            if (receivedInput !== null && receivedInput.trim() !== '') {
                amountReceived = parseFloat(receivedInput.replace(/[^0-9.-]+/g, '')) || 0;
            } else {
                amountReceived = currentPaymentStatus === 'paid' ? totalNumeric : 0;
            }

            profit = Number((amountReceived - partsCost).toFixed(2));
        }

        const paidAtValue = currentDocMode === 'invoice' && currentPaymentStatus === 'paid'
            ? ((editingInvoiceId !== null && currentlyViewedInvoice && currentlyViewedInvoice.paidAt) ? currentlyViewedInvoice.paidAt : saveDate)
            : null;

        const invoiceData = {
            id: invoiceIdToSave,
            docMode: currentDocMode,
            paymentStatus: currentDocMode === 'invoice' ? currentPaymentStatus : 'paid',
            archived: wasArchived ? true : false,
            date: saveDate,
            paidAt: paidAtValue,
            partsCost: Number(partsCost.toFixed(2)),
            laborCharge: Number(laborCharge.toFixed(2)),
            amountReceived: Number(amountReceived.toFixed(2)),
            profit: profit,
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
            const editableArea = descCell.querySelector('.editable-desc-area');
            const rawDesc = editableArea
                ? editableArea.innerText.trim()
                : (descCell.getAttribute('data-raw-desc') || descCell.textContent.replace('[TAX]', '').trim());

            invoiceData.items.push({
                description: rawDesc,
                cost: formatPrice(costFloat),
                taxable: isTaxable
            });
        });

        let clients = loadClients();
        const db = getSupabase();

        if (!currentClient && currentDocMode === 'inspection' && clientNameToSave && clientNameToSave !== 'Inspection Client') {
            let matched = clients.find(c => c.name.toLowerCase() === clientNameToSave.toLowerCase());
            if (!matched) {
                matched = {
                    id: Date.now(),
                    name: clientNameToSave,
                    phone: customerPhoneInput.value || 'N/A',
                    invoices: []
                };
                if (db) {
                    const { data: insData } = await db
                        .from(CLIENTS_TABLE)
                        .insert([{ name: matched.name, phone: matched.phone, invoices: [] }])
                        .select();
                    if (insData && insData[0]) {
                        matched = { ...matched, id: insData[0].id };
                    }
                } else {
                    writeLocalClientsCache([matched, ...clients]);
                }
                await refreshClientsCache();
                clients = loadClients();
            }
            currentClient = matched;
        }

        if (currentClient) {
            const clientIndex = clients.findIndex(c => Number(c.id) === Number(currentClient.id));
            if (clientIndex !== -1) {
                let updatedInvoices = [...(clients[clientIndex].invoices || [])];
                if (editingInvoiceId !== null) {
                    const invoiceIndex = updatedInvoices.findIndex(inv => Number(inv.id) === Number(editingInvoiceId));
                    if (invoiceIndex !== -1) {
                        updatedInvoices[invoiceIndex] = invoiceData;
                    } else {
                        updatedInvoices.unshift(invoiceData);
                    }
                } else {
                    const invExists = updatedInvoices.some(inv => Number(inv.id) === Number(invoiceIdToSave));
                    if (!invExists) {
                        updatedInvoices.unshift(invoiceData);
                    } else {
                        alert("Bloqueo de sistema: Se ha detectado un intento de duplicar el registro.");
                        return;
                    }
                }

                if (db) {
                    const { error: clientUpdateErr } = await db
                        .from(CLIENTS_TABLE)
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
                } else {
                    clients[clientIndex] = {
                        ...clients[clientIndex],
                        name: clientNameToSave,
                        invoices: updatedInvoices,
                        phone: customerPhoneInput.value || clients[clientIndex].phone
                    };
                    writeLocalClientsCache(clients);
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

        alert(`Saved ${formatInvoiceNumber(invoiceIdToSave)} successfully! Ganancia: ${formatPrice(profit)}`);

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

// --- 8. MONTHLY BREAKDOWN, DEBTS, PROFITS, INSPECTIONS, ARCHIVE & INVOICE HISTORY ---
function parseInvoiceDateObj(dateStr) {
    if (!dateStr) return null;
    const normalized = normalizeDateStringToUS(dateStr);
    const parts = String(normalized).split(',')[0].trim().split('/');
    if (parts.length === 3) {
        const m = parseInt(parts[0], 10) - 1;
        const d = parseInt(parts[1], 10);
        const y = parseInt(parts[2], 10);
        const fallback = new Date(y, m, d);
        if (!isNaN(fallback.getTime())) return fallback;
    }
    const parsed = new Date(normalized);
    if (!isNaN(parsed.getTime())) return parsed;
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

window.renderProfitsScreen = function () {
    const container = document.getElementById('profits-list-container');
    const summaryEl = document.getElementById('profits-global-summary');
    if (!container) return;

    const clients = loadClients();
    let totalReceivedAll = 0;
    let totalPartsAll = 0;
    let totalLaborAll = 0;
    let totalProfitAll = 0;

    const monthsMap = {};

    clients.forEach(client => {
        (client.invoices || []).forEach(inv => {
            if (isInvoiceArchived(inv) || inv.docMode === 'inspection') return;
            if (isInvoicePending(inv)) return;

            const refDate = inv.paidAt || inv.date;
            const mInfo = getMonthKeyAndLabel(refDate);

            const received = (inv.amountReceived !== undefined && inv.amountReceived !== null)
                ? Number(inv.amountReceived)
                : parseMoneyNumber(inv.totalDue);
            const partsCost = Number(inv.partsCost) || 0;
            const laborCharge = Number(inv.laborCharge) || 0;
            const profit = (inv.profit !== undefined && inv.profit !== null)
                ? Number(inv.profit)
                : Number((received - partsCost).toFixed(2));

            totalReceivedAll += received;
            totalPartsAll += partsCost;
            totalLaborAll += laborCharge;
            totalProfitAll += profit;

            if (!monthsMap[mInfo.key]) {
                monthsMap[mInfo.key] = {
                    key: mInfo.key,
                    label: mInfo.label,
                    sortVal: mInfo.sortVal,
                    totalReceived: 0,
                    totalParts: 0,
                    totalLabor: 0,
                    totalProfit: 0,
                    items: []
                };
            }

            monthsMap[mInfo.key].totalReceived += received;
            monthsMap[mInfo.key].totalParts += partsCost;
            monthsMap[mInfo.key].totalLabor += laborCharge;
            monthsMap[mInfo.key].totalProfit += profit;
            monthsMap[mInfo.key].items.push({ client, inv, received, partsCost, laborCharge, profit });
        });
    });

    if (summaryEl) {
        summaryEl.innerHTML = `
            <div><strong>Total Cobrado:</strong> ${formatPrice(totalReceivedAll)}</div>
            <div><strong>Costo Piezas:</strong> ${formatPrice(totalPartsAll)}</div>
            <div><strong>Total Labor:</strong> ${formatPrice(totalLaborAll)}</div>
            <div><strong>Ganancia Neta:</strong> <span style="color:#34d399; font-size:15px;">${formatPrice(totalProfitAll)}</span></div>
        `;
    }

    const sortedMonths = Object.values(monthsMap).sort((a, b) => b.sortVal - a.sortVal);
    if (sortedMonths.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:20px;">No hay facturas pagadas con registro de ganancias todavía.</p>';
        return;
    }

    container.innerHTML = sortedMonths.map(m => {
        const rowsHtml = m.items.map(({ client, inv, received, partsCost, laborCharge, profit }) => `
            <div class="month-work-row" onclick="openInvoiceFromGlobalMonth('${escapeHtml(client.name).replace(/'/g, "\\'")}', ${inv.id})">
                <div style="flex:1;">
                    <div style="font-weight:bold;">${formatInvoiceFolio(inv)} — ${escapeHtml(client.name)}</div>
                    <div style="font-size:11px; color:#94a3b8; margin-top:3px;">
                        Pagado: ${escapeHtml(inv.paidAt || normalizeDateStringToUS(inv.date))} |
                        Pieza: ${formatPrice(partsCost)} | Labor: ${formatPrice(laborCharge)} | Cobrado: ${formatPrice(received)}
                    </div>
                </div>
                <div style="text-align:right; font-weight:bold; color:#34d399; min-width:95px;">
                    +${formatPrice(profit)}
                </div>
            </div>
        `).join('');

        return `
            <div class="month-group-card">
                <div class="month-group-header">
                    <strong>📅 ${escapeHtml(m.label)}</strong>
                    <span style="color:#34d399; font-weight:bold;">Ganancia: ${formatPrice(m.totalProfit)}</span>
                </div>
                <div class="month-group-body">${rowsHtml}</div>
            </div>
        `;
    }).join('');
};

window.switchClientHistoryTab = function (tabName) {
    const vehiclesTabBtn = document.getElementById('tab-client-vehicles');
    const inspectionsTabBtn = document.getElementById('tab-client-inspections');
    const monthlyTabBtn = document.getElementById('tab-client-monthly');
    const debtsTabBtn = document.getElementById('tab-client-debts');

    const vehiclesPanel = document.getElementById('client-vehicles-panel');
    const inspectionsPanel = document.getElementById('client-inspections-panel');
    const monthlyPanel = document.getElementById('client-monthly-panel');
    const debtsPanel = document.getElementById('client-debts-panel');

    [vehiclesTabBtn, inspectionsTabBtn, monthlyTabBtn, debtsTabBtn].forEach(btn => {
        if (btn) btn.classList.remove('active-tab');
    });
    [vehiclesPanel, inspectionsPanel, monthlyPanel, debtsPanel].forEach(panel => {
        if (panel) panel.style.display = 'none';
    });

    if (tabName === 'inspections') {
        if (inspectionsTabBtn) inspectionsTabBtn.classList.add('active-tab');
        if (inspectionsPanel) inspectionsPanel.style.display = 'block';
    } else if (tabName === 'monthly') {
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

function renderClientInspectionsSection(client, invoices) {
    const container = document.getElementById('client-inspections-list');
    if (!container) return;
    container.innerHTML = '';

    const inspections = (invoices || []).filter(inv => !isInvoiceArchived(inv) && inv.docMode === 'inspection');
    if (inspections.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:15px;">No hay inspecciones registradas para este cliente.</p>';
        return;
    }

    inspections.forEach(inv => {
        const details = inv.carDetails || {};
        const vehicleStr = `${details.year || ''} ${details.make || ''} ${details.model || ''}`.trim() || 'Vehículo';
        const plateStr = details.plate ? details.plate.toUpperCase() : 'SIN PLACA';
        const descSummary = (inv.items || []).map(it => `• ${escapeHtml(it.description)}`).join('<br>') || 'Sin observaciones';

        const card = document.createElement('div');
        card.className = 'history-item';
        card.style.border = '1px solid #bae6fd';
        card.style.borderRadius = '8px';
        card.style.marginBottom = '10px';
        card.style.background = '#f0f9ff';
        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                <div>
                    <div style="font-weight:bold; color:#0369a1; font-size:14px;">
                        🔍 ${formatInvoiceFolio(inv)} — ${escapeHtml(vehicleStr)} <span style="color:#d9534f;">[${escapeHtml(plateStr)}]</span>
                    </div>
                    <div style="font-size:12px; color:#475569; margin-top:2px;">🕒 ${escapeHtml(normalizeDateStringToUS(inv.date))}</div>
                    <div style="font-size:12px; color:#1e293b; margin-top:6px;">${descSummary}</div>
                </div>
                <button type="button" style="background:#0284c7; color:#fff; border:none; padding:6px 12px; border-radius:5px; font-weight:bold; font-size:12px;">Ver</button>
            </div>
        `;
        card.onclick = () => {
            currentClient = client;
            viewSavedInvoice(inv, 'client-history-screen');
        };
        container.appendChild(card);
    });
}

function buildMonthGroupsFromInvoices(invoicesList, defaultClientName = null, includeArchived = false) {
    const groups = {};

    (invoicesList || []).forEach(entry => {
        const inv = entry.inv ? entry.inv : entry;
        if (!includeArchived && isInvoiceArchived(inv)) return;
        if (includeArchived && !isInvoiceArchived(inv)) return;

        const clientName = entry.clientName || inv.customerName || defaultClientName || 'Cliente';
        const clientId = entry.clientId || null;
        const info = getMonthKeyAndLabel(inv.date);

        if (!groups[info.key]) {
            groups[info.key] = {
                key: info.key,
                label: info.label,
                sortVal: info.sortVal,
                totalMoney: 0,
                unpaidMoney: 0,
                totalWorks: 0,
                clientsMap: {},
                entries: []
            };
        }

        const invMoney = parseMoneyNumber(inv.totalDue);
        const remainingMoney = getInvoiceRemainingBalance(inv);
        const isPending = isInvoicePending(inv);
        groups[info.key].totalMoney += invMoney;
        if (isPending) {
            groups[info.key].unpaidMoney += remainingMoney;
        }
        groups[info.key].totalWorks += 1;
        groups[info.key].entries.push({ clientName, clientId, inv });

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
            groups[info.key].clientsMap[clientName].unpaidMoney += remainingMoney;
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
            groups[info.key].clientsMap[clientName].platesMap[plate].unpaidMoney += remainingMoney;
        }
        groups[info.key].clientsMap[clientName].platesMap[plate].invoices.push(inv);
    });

    return Object.values(groups).sort((a, b) => b.sortVal - a.sortVal);
}

window.selectArchiveMonth = function (monthKey) {
    activeArchiveMonthKey = monthKey;
    renderArchiveScreen();
};

window.backToArchiveMonths = function () {
    activeArchiveMonthKey = null;
    renderArchiveScreen();
};

window.openArchivedInvoice = function (clientId, invoiceId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));
    if (!client) return;
    const inv = (client.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!inv) return;
    currentClient = client;
    viewSavedInvoice(inv, 'archive-screen');
};

window.renderArchiveScreen = function () {
    const container = document.getElementById('archive-monthly-list');
    if (!container) return;
    container.innerHTML = '';

    const clients = loadClients();
    const archivedEntries = [];
    clients.forEach(client => {
        (client.invoices || []).forEach(inv => {
            if (isInvoiceArchived(inv)) {
                archivedEntries.push({ clientName: client.name, clientId: client.id, inv });
            }
        });
    });

    if (archivedEntries.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:25px;">📦 No hay recibos en el archivo todavía.</p>';
        return;
    }

    const sortedMonths = buildMonthGroupsFromInvoices(archivedEntries, null, true);

    if (!activeArchiveMonthKey) {
        const grid = document.createElement('div');
        grid.className = 'month-buttons-grid';

        sortedMonths.forEach(m => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'month-select-btn';
            btn.style.borderLeftColor = '#6c757d';
            btn.onclick = () => selectArchiveMonth(m.key);
            btn.innerHTML = `
                <div class="month-btn-title">📦 ${escapeHtml(m.label)}</div>
                <div class="month-btn-meta">${m.totalWorks} recibo(s) archivado(s)</div>
                <div style="font-size:12px; color:#6c757d; margin-top:6px; font-weight:bold;">Toca para revisar →</div>
            `;
            grid.appendChild(btn);
        });

        container.appendChild(grid);
        return;
    }

    const selectedMonth = sortedMonths.find(m => m.key === activeArchiveMonthKey) || sortedMonths[0];

    const topBar = document.createElement('div');
    topBar.className = 'drilldown-header';
    topBar.innerHTML = `
        <button type="button" class="drill-back-btn" onclick="backToArchiveMonths()">← Todos los Meses (Archivo)</button>
        <div>
            <strong>📦 Archivo — ${escapeHtml(selectedMonth.label)}</strong>
            <span class="month-badge">${selectedMonth.totalWorks} recibo(s)</span>
        </div>
    `;
    container.appendChild(topBar);

    const sortedEntries = [...selectedMonth.entries].sort((a, b) => compareAlphaAZ(a.clientName, b.clientName));

    const listCard = document.createElement('div');
    listCard.className = 'month-group-card';
    const listBody = document.createElement('div');
    listBody.className = 'month-group-body';

    sortedEntries.forEach(entry => {
        const inv = entry.inv;
        const plateStr = inv.carDetails && inv.carDetails.plate ? inv.carDetails.plate.trim().toUpperCase() : 'SIN PLACA';
        const carStr = inv.carDetails ? `${inv.carDetails.year || ''} ${inv.carDetails.make || ''} ${inv.carDetails.model || ''}`.trim() : '';

        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => openArchivedInvoice(entry.clientId, inv.id);
        row.innerHTML = `
            <div style="flex:1;">
                <div style="font-weight:bold; color:#333;">
                    <span class="btn-invoice-link" style="background:#e9ecef; color:#495057; border-color:#ced4da;">📦 ${formatInvoiceFolio(inv)}</span>
                    <span style="margin-left:8px;">👤 ${escapeHtml(entry.clientName)}</span>
                    <span style="color:#d9534f; margin-left:8px; font-size:12px;">🚗 ${escapeHtml(plateStr)}</span>
                </div>
                <div style="font-size:12px; color:#666; margin-top:4px;">${escapeHtml(carStr)} • Fecha: ${escapeHtml(normalizeDateStringToUS(inv.date))}</div>
            </div>
            <div style="text-align:right; color:#6c757d; font-weight:bold;">
                <div>${escapeHtml(inv.totalDue || '$0.00')}</div>
                <div style="font-size:11px; text-decoration:underline; margin-top:2px;">Ver / Restaurar</div>
            </div>
        `;
        listBody.appendChild(row);
    });

    listCard.appendChild(listBody);
    container.appendChild(listCard);
};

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
            if (!isInvoiceArchived(inv)) {
                flatEntries.push({ clientName: client.name, inv });
            }
        });
    });

    const sortedMonths = buildMonthGroupsFromInvoices(flatEntries, null, false);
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
        compareAlphaAZ(a.clientName, b.clientName)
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
    const platesList = Object.values(selectedClientGroup.platesMap).sort((a, b) => compareAlphaAZ(a.plate, b.plate));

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
        const paidAtText = (!pending && inv.paidAt) ? ` • Pagado: ${escapeHtml(inv.paidAt)}` : '';

        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => openInvoiceFromGlobalMonth(selectedClientGroup.clientName, inv.id);
        row.innerHTML = `
            <div style="flex:1;">
                <div style="font-weight:bold; color:#222;">
                    ${formatInvoiceFolio(inv)} — ${escapeHtml(normalizeDateStringToUS(inv.date))}${paidAtText}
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
        const freshClient = loadClients().find(c => Number(c.id) === Number(currentClient.id)) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

window.backToClientMonths = function () {
    activeClientMonthKey = null;
    activeClientPlate = null;
    if (currentClient && currentClient.id) {
        const freshClient = loadClients().find(c => Number(c.id) === Number(currentClient.id)) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

window.selectClientPlate = function (plate) {
    activeClientPlate = plate;
    if (currentClient && currentClient.id) {
        const freshClient = loadClients().find(c => Number(c.id) === Number(currentClient.id)) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

window.backToClientPlates = function () {
    activeClientPlate = null;
    if (currentClient && currentClient.id) {
        const freshClient = loadClients().find(c => Number(c.id) === Number(currentClient.id)) || currentClient;
        renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
};

function renderClientMonthlyBreakdown(client, invoices) {
    const container = document.getElementById('client-monthly-list');
    if (!container) return;
    container.innerHTML = '';

    const activeInvoices = (invoices || []).filter(inv => !isInvoiceArchived(inv));

    if (activeInvoices.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:15px;">No hay trabajos registrados para agrupar por mes.</p>';
        return;
    }

    const sortedMonths = buildMonthGroupsFromInvoices(activeInvoices, client.name, false);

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
    const platesList = Object.values(clientGroup.platesMap).sort((a, b) => compareAlphaAZ(a.plate, b.plate));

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
        const paidAtText = (!pending && inv.paidAt) ? ` • Pagado: ${escapeHtml(inv.paidAt)}` : '';

        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => viewSavedInvoiceFromClientMonth(inv.id, client.id);
        row.innerHTML = `
            <div style="flex: 1;">
                <div style="font-weight:bold; color:#222;">
                    ${formatInvoiceFolio(inv)} — ${escapeHtml(normalizeDateStringToUS(inv.date))}${paidAtText}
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

function renderDebtInvoiceRowHtml(clientId, inv, payButtonLabel = '✅ Cobrar') {
    const paidAmt = parseFloat(inv.amountPaid) || 0;
    const remainingAmt = getInvoiceRemainingBalance(inv);
    const paymentsList = Array.isArray(inv.payments) ? inv.payments : [];

    const paymentsHistoryHtml = paymentsList.length > 0
        ? paymentsList.map(p => `<div style="font-size:11px; color:#15803d;">• Abono de <strong>${formatPrice(p.amount)}</strong> el ${escapeHtml(p.date || '')}</div>`).join('')
        : '';

    const paidAtHtml = inv.paidAt
        ? `<div style="font-size:11px; color:#0f766e; font-weight:bold;">✓ Pagado completamente el ${escapeHtml(inv.paidAt)}</div>`
        : '';

    const abonoDetail = (paidAmt > 0 || paymentsHistoryHtml || paidAtHtml)
        ? `<div class="debt-abono-info">Total: ${escapeHtml(inv.totalDue)} | <strong>Abonado: ${formatPrice(paidAmt)}</strong>${paymentsHistoryHtml}${paidAtHtml}</div>`
        : '';

    return `
        <div class="debt-invoice-row">
            <div class="debt-invoice-left">
                <div>
                    <button type="button" class="btn-invoice-link" onclick="openInvoiceFromDebts(${clientId}, ${inv.id})">
                        📄 Invoice ${formatInvoiceFolio(inv)}
                    </button>
                    <span class="debt-invoice-date">📅 ${escapeHtml(normalizeDateStringToUS(inv.date))}</span>
                    ${abonoDetail}
                </div>
            </div>
            <div class="debt-invoice-right">
                <span class="debt-invoice-price">Resta: ${formatPrice(remainingAmt)}</span>
                <button type="button" onclick="abonarClientInvoice(${clientId}, ${inv.id})" class="btn-abonar-action">
                    💵 Abonar
                </button>
                <button type="button" onclick="markInvoiceAsPaid(${clientId}, ${inv.id})" class="btn-pay-action">
                    ${payButtonLabel}
                </button>
            </div>
        </div>
    `;
}

function renderClientDebtsSection(client, invoices) {
    const container = document.getElementById('client-debts-list');
    if (!container) return;
    container.innerHTML = '';

    const pendingInvoices = (invoices || []).filter(isInvoicePending);
    if (pendingInvoices.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#28a745; font-weight:bold; padding:15px;">✅ Este cliente no tiene trabajos o facturas pendientes por pagar.</p>';
        return;
    }

    let totalJobsOwed = pendingInvoices.length;
    let totalMoneyOwed = 0;
    let platesMap = {};

    pendingInvoices.forEach(inv => {
        const invMoney = getInvoiceRemainingBalance(inv);
        totalMoneyOwed += invMoney;

        const rawPlate = inv.carDetails && inv.carDetails.plate ? inv.carDetails.plate.trim().toUpperCase() : 'SIN PLACA';
        const carModelStr = inv.carDetails ? `${inv.carDetails.year || ''} ${inv.carDetails.make || ''} ${inv.carDetails.model || ''}`.trim() : 'Vehículo Desconocido';

        if (!platesMap[rawPlate]) {
            platesMap[rawPlate] = {
                plate: rawPlate,
                carModel: carModelStr,
                totalPlateDebt: 0,
                invoices: []
            };
        }

        platesMap[rawPlate].totalPlateDebt += invMoney;
        platesMap[rawPlate].invoices.push(inv);
    });

    const summaryBox = document.createElement('div');
    summaryBox.className = 'debt-summary-banner';
    summaryBox.innerHTML = `
        <div><strong>Facturas pendientes que debe:</strong> ${totalJobsOwed} factura(s)</div>
        <div><strong>Monto total pendiente:</strong> <span style="color:#dc3545; font-size:15px;">${formatPrice(totalMoneyOwed)}</span></div>
    `;
    container.appendChild(summaryBox);

    const sortedPlates = Object.values(platesMap).sort((a, b) => compareAlphaAZ(a.plate, b.plate));

    sortedPlates.forEach(pGroup => {
        const plateBox = document.createElement('div');
        plateBox.className = 'debt-plate-box';

        const invoicesHtml = pGroup.invoices.map(inv => renderDebtInvoiceRowHtml(client.id, inv, '✅ Marcar Pagada')).join('');

        plateBox.innerHTML = `
            <div class="debt-plate-header">
                <div>
                    <span class="debt-plate-title">🚗 Placa: ${escapeHtml(pGroup.plate)}</span>
                    <div class="debt-plate-subtitle">${escapeHtml(pGroup.carModel)}</div>
                </div>
                <div class="debt-plate-total">
                    Subtotal Placa: ${formatPrice(pGroup.totalPlateDebt)}
                </div>
            </div>
            <div class="debt-plate-body">
                ${invoicesHtml}
            </div>
        `;
        container.appendChild(plateBox);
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

window.abonarClientInvoice = async function (clientId, invoiceId) {
    const clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(clientId));
    if (clientIndex === -1) return;

    const clientObj = clients[clientIndex];
    const targetInv = (clientObj.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!targetInv) return;

    const totalMoney = parseMoneyNumber(targetInv.totalDue);
    const paidSoFar = parseFloat(targetInv.amountPaid) || 0;
    const remaining = Math.max(0, totalMoney - paidSoFar);

    const inputStr = prompt(
        `Factura ${formatInvoiceFolio(targetInv)}\n` +
        `Total: ${formatPrice(totalMoney)}\n` +
        `Abonado: ${formatPrice(paidSoFar)}\n` +
        `Saldo pendiente: ${formatPrice(remaining)}\n\n` +
        `¿Cuánto dinero está abonando el cliente?`
    );

    if (inputStr === null || inputStr.trim() === '') return;

    const abono = parseFloat(inputStr);
    if (isNaN(abono) || abono <= 0) {
        alert("Ingresa un monto válido mayor a 0.");
        return;
    }

    const nowFormatted = getFormattedUSDateTime();
    const newPaid = Math.min(totalMoney, paidSoFar + abono);
    const newRemaining = Math.max(0, totalMoney - newPaid);
    const isFullyPaid = newRemaining <= 0.009;
    const newStatus = isFullyPaid ? 'paid' : 'pending';

    const existingPayments = Array.isArray(targetInv.payments) ? targetInv.payments : [];
    const newPayments = [
        ...existingPayments,
        { amount: abono, date: nowFormatted }
    ];

    let updatedInvoiceObj = null;
    const updatedInvoices = (clientObj.invoices || []).map(inv => {
        if (Number(inv.id) === Number(invoiceId)) {
            const partsCost = Number(inv.partsCost) || 0;
            updatedInvoiceObj = {
                ...inv,
                amountPaid: Number(newPaid.toFixed(2)),
                amountReceived: Number(newPaid.toFixed(2)),
                profit: Number((newPaid - partsCost).toFixed(2)),
                payments: newPayments,
                paymentStatus: newStatus,
                isPending: !isFullyPaid,
                paidAt: isFullyPaid ? nowFormatted : (inv.paidAt || null)
            };
            return updatedInvoiceObj;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(CLIENTS_TABLE)
            .update({ invoices: updatedInvoices })
            .eq('id', clientObj.id);

        if (error) {
            console.error('Error registrando abono en Supabase:', error);
            alert('No se pudo guardar el abono en Supabase.');
            return;
        }

        if (updatedInvoiceObj && typeof window.guardarReciboEnSupabase === 'function') {
            await window.guardarReciboEnSupabase(updatedInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();

    if (isFullyPaid) {
        alert(`✅ ¡Listo! Con este abono la factura ${formatInvoiceFolio(targetInv)} quedó PAGADA (${nowFormatted}).`);
    } else {
        alert(`💵 Abono de ${formatPrice(abono)} registrado (${nowFormatted}). Nuevo saldo pendiente: ${formatPrice(newRemaining)}.`);
    }

    const activeDebtsScreen = document.getElementById('debts-screen')?.classList.contains('active');
    if (activeDebtsScreen) {
        renderDebtsScreen();
    } else if (currentClient) {
        showClientHistory(currentClient.id);
    }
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
        ? `¿Seguro que deseas cambiar la factura ${formatInvoiceFolio(targetInv)} a PAGADA?`
        : `¿Seguro que deseas cambiar la factura ${formatInvoiceFolio(targetInv)} a PENDIENTE / SIN PAGAR?`;

    if (!confirm(confirmMsg)) return;

    const nowFormatted = getFormattedUSDateTime();
    const totalMoney = parseMoneyNumber(targetInv.totalDue);

    let updatedInvoiceObj = null;
    const updatedInvoices = (clientObj.invoices || []).map(inv => {
        if (Number(inv.id) === Number(invoiceId)) {
            const partsCost = Number(inv.partsCost) || 0;
            const amountRec = newStatus === 'paid' ? (Number(inv.amountReceived) || totalMoney) : (Number(inv.amountPaid) || 0);
            updatedInvoiceObj = {
                ...inv,
                paymentStatus: newStatus,
                isPending: (newStatus === 'pending'),
                amountPaid: newStatus === 'paid' ? totalMoney : (inv.amountPaid || 0),
                amountReceived: Number(amountRec.toFixed(2)),
                profit: Number((amountRec - partsCost).toFixed(2)),
                paidAt: newStatus === 'paid' ? nowFormatted : null
            };
            return updatedInvoiceObj;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(CLIENTS_TABLE)
            .update({ invoices: updatedInvoices })
            .eq('id', clientObj.id);

        if (error) {
            console.error('Error actualizando estado de pago en Supabase:', error);
            alert('No se pudo actualizar la factura en Supabase.');
            return;
        }

        if (updatedInvoiceObj && typeof window.guardarReciboEnSupabase === 'function') {
            await window.guardarReciboEnSupabase(updatedInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();

    if (currentlyViewedInvoice && Number(currentlyViewedInvoice.id) === Number(invoiceId)) {
        currentlyViewedInvoice = updatedInvoiceObj || {
            ...currentlyViewedInvoice,
            paymentStatus: newStatus,
            isPending: (newStatus === 'pending'),
            paidAt: newStatus === 'paid' ? nowFormatted : null
        };
        viewSavedInvoice(currentlyViewedInvoice, previousViewerScreen);
    }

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

window.selectDebtorClient = function (clientId) {
    activeDebtorClientId = clientId;
    activeDebtorMonthKey = null;
    renderDebtsScreen();
};

window.backToDebtorClients = function () {
    activeDebtorClientId = null;
    activeDebtorMonthKey = null;
    renderDebtsScreen();
};

window.selectDebtorMonth = function (monthKey) {
    activeDebtorMonthKey = monthKey;
    renderDebtsScreen();
};

window.backToDebtorMonths = function () {
    activeDebtorMonthKey = null;
    renderDebtsScreen();
};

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
            let monthsMap = {};

            pendingInvs.forEach(inv => {
                const invRemaining = getInvoiceRemainingBalance(inv);
                moneyOwed += invRemaining;

                const mInfo = getMonthKeyAndLabel(inv.date);
                if (!monthsMap[mInfo.key]) {
                    monthsMap[mInfo.key] = {
                        key: mInfo.key,
                        label: mInfo.label,
                        sortVal: mInfo.sortVal,
                        totalMonthDebt: 0,
                        platesMap: {}
                    };
                }
                monthsMap[mInfo.key].totalMonthDebt += invRemaining;

                const rawPlate = inv.carDetails && inv.carDetails.plate ? inv.carDetails.plate.trim().toUpperCase() : 'SIN PLACA';
                const carModelStr = inv.carDetails ? `${inv.carDetails.year || ''} ${inv.carDetails.make || ''} ${inv.carDetails.model || ''}`.trim() : 'Vehículo Desconocido';

                if (!monthsMap[mInfo.key].platesMap[rawPlate]) {
                    monthsMap[mInfo.key].platesMap[rawPlate] = {
                        plate: rawPlate,
                        carModel: carModelStr,
                        totalPlateDebt: 0,
                        invoices: []
                    };
                }

                monthsMap[mInfo.key].platesMap[rawPlate].totalPlateDebt += invRemaining;
                monthsMap[mInfo.key].platesMap[rawPlate].invoices.push(inv);
            });

            grandTotalJobs += jobsOwed;
            grandTotalMoney += moneyOwed;

            const sortedMonths = Object.values(monthsMap).sort((a, b) => b.sortVal - a.sortVal);

            debtors.push({
                client,
                months: sortedMonths,
                jobsOwed,
                moneyOwed
            });
        }
    });

    debtors.sort((a, b) => compareAlphaAZ(a.client.name, b.client.name));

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

    if (!activeDebtorClientId) {
        debtors.forEach(d => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'debtor-name-btn';
            btn.onclick = () => selectDebtorClient(d.client.id);
            btn.innerHTML = `
                <div>
                    <div style="font-size:15px; font-weight:bold; color:#0f172a;">👤 ${escapeHtml(d.client.name)}</div>
                    <div style="font-size:12px; color:#64748b; margin-top:2px;">${d.jobsOwed} factura(s) pendiente(s)</div>
                </div>
                <div style="font-size:15px; font-weight:bold; color:#dc3545;">
                    Debe: ${formatPrice(d.moneyOwed)} →
                </div>
            `;
            container.appendChild(btn);
        });
        return;
    }

    const selectedDebtor = debtors.find(d => Number(d.client.id) === Number(activeDebtorClientId));
    if (!selectedDebtor) {
        activeDebtorClientId = null;
        activeDebtorMonthKey = null;
        renderDebtsScreen();
        return;
    }

    if (!activeDebtorMonthKey) {
        const topBar = document.createElement('div');
        topBar.className = 'drilldown-header';
        topBar.innerHTML = `
            <button type="button" class="drill-back-btn" onclick="backToDebtorClients()">← Todos los Deudores</button>
            <div>
                <strong>👤 ${escapeHtml(selectedDebtor.client.name)}</strong>
                <span class="month-badge">${selectedDebtor.jobsOwed} pendiente(s)</span>
            </div>
            <div style="font-weight:bold; color:#dc3545;">Total Debe: ${formatPrice(selectedDebtor.moneyOwed)}</div>
        `;
        container.appendChild(topBar);

        const monthsGrid = document.createElement('div');
        monthsGrid.className = 'month-buttons-grid';

        selectedDebtor.months.forEach(m => {
            const platesCount = Object.keys(m.platesMap).length;
            const mBtn = document.createElement('button');
            mBtn.type = 'button';
            mBtn.className = 'month-select-btn';
            mBtn.style.borderLeftColor = '#dc3545';
            mBtn.onclick = () => selectDebtorMonth(m.key);
            mBtn.innerHTML = `
                <div class="month-btn-title">📅 ${escapeHtml(m.label)}</div>
                <div class="month-btn-meta">${platesCount} placa(s)</div>
                <div class="month-btn-total" style="color:#dc3545;">Debe: ${formatPrice(m.totalMonthDebt)}</div>
            `;
            monthsGrid.appendChild(mBtn);
        });
        container.appendChild(monthsGrid);
        return;
    }

    const selectedMonthGroup = selectedDebtor.months.find(m => m.key === activeDebtorMonthKey) || selectedDebtor.months[0];
    const sortedPlates = Object.values(selectedMonthGroup.platesMap).sort((a, b) => compareAlphaAZ(a.plate, b.plate));

    const topBar = document.createElement('div');
    topBar.className = 'drilldown-header';
    topBar.innerHTML = `
        <button type="button" class="drill-back-btn" onclick="backToDebtorMonths()">← Meses de ${escapeHtml(selectedDebtor.client.name)}</button>
        <div>
            <strong>👤 ${escapeHtml(selectedDebtor.client.name)}</strong>
            <span class="month-badge">${escapeHtml(selectedMonthGroup.label)}</span>
        </div>
        <div style="font-weight:bold; color:#dc3545;">Debe en el mes: ${formatPrice(selectedMonthGroup.totalMonthDebt)}</div>
    `;
    container.appendChild(topBar);

    sortedPlates.forEach(pGroup => {
        const plateBox = document.createElement('div');
        plateBox.className = 'debt-plate-box';

        const invoicesHtml = pGroup.invoices.map(inv => renderDebtInvoiceRowHtml(selectedDebtor.client.id, inv, '✅ Cobrar')).join('');

        plateBox.innerHTML = `
            <div class="debt-plate-header">
                <div>
                    <span class="debt-plate-title">🚗 Placa: ${escapeHtml(pGroup.plate)}</span>
                    <div class="debt-plate-subtitle">${escapeHtml(pGroup.carModel)}</div>
                </div>
                <div class="debt-plate-total">
                    Subtotal Placa: ${formatPrice(pGroup.totalPlateDebt)}
                </div>
            </div>
            <div class="debt-plate-body">
                ${invoicesHtml}
            </div>
        `;
        container.appendChild(plateBox);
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
        createdAt: getFormattedUSDateTime(),
        done: false
    };

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(NOTES_TABLE)
            .insert([{
                id: newNote.id,
                title: newNote.title,
                text: newNote.text,
                done: newNote.done
            }]);

        if (error) {
            console.warn('No se pudo guardar nota en Supabase (guardando en caché local):', error.message);
            cachedNotes = [newNote, ...cachedNotes];
            localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(cachedNotes));
        } else {
            await refreshNotesCache();
        }
    } else {
        cachedNotes = [newNote, ...cachedNotes];
        localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(cachedNotes));
    }

    if (titleInput) titleInput.value = '';
    if (textInput) textInput.value = '';
    renderNotesList();
    renderStartupNotesBanner();
};

window.toggleNoteDone = async function (noteId) {
    const targetNote = loadNotes().find(n => Number(n.id) === Number(noteId));
    if (!targetNote) return;

    const nextDone = !targetNote.done;
    const db = getSupabase();

    if (db) {
        const { error } = await db
            .from(NOTES_TABLE)
            .update({ done: nextDone })
            .eq('id', Number(noteId));

        if (error) {
            console.warn('No se pudo actualizar nota en Supabase (actualizando caché local):', error.message);
            cachedNotes = cachedNotes.map(n => Number(n.id) === Number(noteId) ? { ...n, done: nextDone } : n);
            localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(cachedNotes));
        } else {
            await refreshNotesCache();
        }
    } else {
        cachedNotes = cachedNotes.map(n => Number(n.id) === Number(noteId) ? { ...n, done: nextDone } : n);
        localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(cachedNotes));
    }

    renderNotesList();
    renderStartupNotesBanner();
};

window.deleteNoteReminder = async function (noteId) {
    if (!confirm('¿Borrar esta nota por completo?')) return;

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(NOTES_TABLE)
            .delete()
            .eq('id', Number(noteId));

        if (error) {
            console.warn('No se pudo borrar nota en Supabase (borrando de caché local):', error.message);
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

    const activeInvoices = (client.invoices || []).filter(inv => !isInvoiceArchived(inv));
    if (activeInvoices.length === 0) {
        historyListDiv.innerHTML = '<p style="text-align: center; color: #777;">No hay trabajos registrados para este cliente.</p>';
    } else {
        let foundVehicles = {};

        activeInvoices.forEach(inv => {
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

        const sortedKeys = Object.keys(foundVehicles).sort((a, b) =>
            compareAlphaAZ(foundVehicles[a].plate, foundVehicles[b].plate)
        );

        sortedKeys.forEach(key => {
            const v = foundVehicles[key];
            const item = document.createElement('div');
            item.className = 'history-item';
            item.style.cursor = 'pointer';
            item.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <p style="font-size: 15px; font-weight: bold; color: #007bff; margin: 0 0 4px 0;">🚗 Placa: <span style="color:#d9534f;">${escapeHtml(v.plate)}</span></p>
                        <p style="margin: 0; color:#333;"><strong>Vehículo:</strong> ${escapeHtml(v.carDetails.year || '')} ${escapeHtml(v.carDetails.make || '')} ${escapeHtml(v.carDetails.model || '')}</p>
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
    renderClientInspectionsSection(client, activeInvoices);
    renderClientMonthlyBreakdown(client, activeInvoices);
    renderClientDebtsSection(client, activeInvoices);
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
    const archived = isInvoiceArchived(invoice);

    viewerContentArea.innerHTML = invoiceTemplateHtml;
    const target = viewerContentArea;

    target.querySelector('#invoiceNumberDisplay').textContent = formatInvoiceFolio(invoice);
    const viewerDateEl = target.querySelector('#currentDateInput');
    if (viewerDateEl) {
        viewerDateEl.value = normalizeDateStringToUS(invoice.date);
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
                <td class="text-right">${escapeHtml(item.cost)}</td>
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

    const restoreBtn = document.getElementById('viewer-restore-btn');
    if (restoreBtn) {
        restoreBtn.style.display = archived ? 'inline-block' : 'none';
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

        if (archived) {
            viewerBanner.style.cursor = 'default';
            viewerBanner.style.backgroundColor = '#6c757d';
            viewerBanner.style.color = '#ffffff';
            viewerBanner.style.border = '1px solid #495057';
            viewerBanner.innerHTML = '📦 <strong>FACTURA ARCHIVADA (DUPLICADA / ERRÓNEA):</strong> No suma dinero, no aparece en deudas ni altera folios.';
            viewerBanner.onclick = null;
        } else {
            viewerBanner.style.cursor = 'pointer';
            viewerBanner.style.pointerEvents = 'auto';
            viewerBanner.title = 'Toca aquí para cambiar entre PAGADA y PENDIENTE';

            if (pending) {
                viewerBanner.style.backgroundColor = '#dc3545';
                viewerBanner.style.color = '#ffffff';
                viewerBanner.style.border = '1px solid #b02a37';
                viewerBanner.innerHTML = '🔴 <strong>FACTURA PENDIENTE / SIN PAGAR</strong> <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para marcar como PAGADA)</span>';
            } else {
                const paidDateInfo = invoice.paidAt ? ` • Pagada completamente el ${escapeHtml(invoice.paidAt)}` : '';
                viewerBanner.style.backgroundColor = '#28a745';
                viewerBanner.style.color = '#ffffff';
                viewerBanner.style.border = '1px solid #1e7e34';
                viewerBanner.innerHTML = `✅ <strong>FACTURA PAGADA</strong>${paidDateInfo} <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para pasar a PENDIENTE)</span>`;
            }

            viewerBanner.onclick = function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (currentClient && currentClient.id) {
                    toggleInvoicePaymentStatus(currentClient.id, invoice.id);
                }
            };
        }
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
    } else if (previousViewerScreen === 'archive-screen') {
        showScreen('archive-screen');
    } else if (currentClient && currentClient.id) {
        showClientHistory(currentClient.id);
    } else {
        showScreen('main-menu');
    }
};

// --- 9. UTILITIES & INLINE EDITABLE ROWS ---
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

window.updateRowPriceInline = function (inputEl) {
    const row = inputEl.closest('tr');
    if (!row) return;
    const val = parseFloat(inputEl.value);
    const cleanVal = (!isNaN(val) && val >= 0) ? val : 0;
    row.setAttribute('data-total', cleanVal.toFixed(2));
    calculateTotals();
};

function addItem(description, itemTotal, isTaxable = false) {
    itemCounter++;

    const newRow = document.createElement('tr');
    newRow.setAttribute('data-total', itemTotal.toFixed(2));
    newRow.setAttribute('data-taxable', isTaxable);

    const taxBadge = (currentDocMode === 'invoice' && isTaxable) ? ' <span class="inline-tax-badge" style="font-size:10px; color:#007bff; font-weight:bold; user-select:none;">[TAX]</span>' : '';
    const descHtml = escapeHtml(description).replace(/\n/g, '<br>');

    if (currentDocMode === 'inspection') {
        newRow.innerHTML = `
            <td class="text-center">${itemCounter}</td>
            <td class="item-desc-cell">
                <div class="editable-desc-area" contenteditable="true" spellcheck="false" title="Toca para seguir escribiendo o editar">${descHtml}</div>
            </td>
            <td class="text-center no-print"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>
        `;
    } else {
        newRow.innerHTML = `
            <td class="text-center">${itemCounter}</td>
            <td class="item-desc-cell">
                <div class="editable-desc-area" contenteditable="true" spellcheck="false" title="Toca para seguir escribiendo o editar">${descHtml}</div>${taxBadge}
            </td>
            <td class="text-right">
                <span class="print-only-price">${formatPrice(itemTotal)}</span>
                <input type="number" class="inline-price-input no-print" step="0.01" min="0" value="${itemTotal.toFixed(2)}" oninput="updateRowPriceInline(this)" onblur="this.value = (parseFloat(this.value)||0).toFixed(2); this.parentElement.querySelector('.print-only-price').textContent = formatPrice(parseFloat(this.value)||0);" title="Editar costo">
            </td>
            <td class="text-center no-print"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>
        `;
    }

    const editableArea = newRow.querySelector('.editable-desc-area');
    if (editableArea) {
        editableArea.addEventListener('input', function () {
            newRow.children[1].setAttribute('data-raw-desc', this.innerText.trim());
        });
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

    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();
    updateInvoiceDisplay();
    updateTenMinuteTimerUI();
    bindInactivityAutoTimer();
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
        await showScreen('main-menu');
        checkAndShowCalendarAlertsOnEntry();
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

        const db = getSupabase();
        if (db) {
            try {
                const { data, error } = await db
                    .from(NOTES_TABLE)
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

        const db = getSupabase();
        if (db) {
            const { error } = await db
                .from(NOTES_TABLE)
                .upsert([{
                    id: PERSONAL_ID,
                    title: 'personal',
                    text: JSON.stringify(list),
                    done: false
                }]);
            if (error) {
                console.warn('Error guardando deudas personales en Supabase:', error.message);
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
            date: getFormattedUSDateTime(),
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
        const notaAbono = `[Abono: $${abono.toFixed(2)} el ${getFormattedUSDateTime().split(',')[0]}]`;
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

        const persons = Object.values(personMap).sort((a, b) => compareAlphaAZ(a.name, b.name));
        if (persons.length === 0) {
            listEl.innerHTML = "<p style='color:#777; text-align:center;'>No hay registros guardados.</p>";
            return;
        }

        listEl.innerHTML = persons.map(group => {
            const itemsHtml = group.items.map(item => `
                <div style="border-top:1px dashed #eee; padding-top:6px; margin-top:6px; font-size:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                        <span style="color:${item.paid ? '#28a745' : '#dc3545'}; font-weight:bold;">
                            $${(parseFloat(item.amount) || 0).toFixed(2)} ${item.paid ? '(Pagado)' : '(Pendiente)'}
                        </span>
                        <div style="display:flex; gap:5px; flex-wrap:wrap;">
                            ${!item.paid ? `<button type="button" onclick="abonarPersonalDebt(${item.id})" style="background:#007bff; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">Abonar</button>` : ''}
                            <button type="button" onclick="togglePersonalDebtPaid(${item.id})" style="background:${item.paid ? '#6c757d' : '#28a745'}; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">${item.paid ? 'Pendiente' : 'Pagado'}</button>
                            <button type="button" onclick="deletePersonalDebt(${item.id})" style="background:#dc3545; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">Borrar</button>
                        </div>
                    </div>
                    ${item.text ? `<div style="margin-top:4px; color:#333; white-space:pre-line;">${escapeHtml(item.text)}</div>` : ''}
                    <div style="font-size:10px; color:#888; margin-top:2px;">${escapeHtml(item.date || '')}</div>
                </div>
            `).join('');

            return `
                <div style="border:1px solid #ddd; border-radius:8px; padding:12px; margin-bottom:12px; background:#fff;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <strong style="font-size:15px; color:#222;">${escapeHtml(group.name)}</strong>
                        <span style="font-weight:bold; font-size:14px; color:${group.totalPending > 0 ? '#dc3545' : '#28a745'};">
                            Total pendiente: $${group.totalPending.toFixed(2)}
                        </span>
                    </div>
                    ${itemsHtml}
                </div>
            `;
        }).join('');
    };
})();

// --- 13. MEJORAS: EMAIL DE CLIENTE, SELECCIÓN POR CASILLAS (Set) Y PDF MAESTRO POR PLACA ---
(function () {
    const selectedVehicleInvoiceIds = new Set();
    let activeVehicleBatchData = null;

    function getClientEmailMap() {
        try {
            const raw = localStorage.getItem('ultimateAutoClientEmails');
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function saveClientEmailMap(mapObj) {
        try {
            localStorage.setItem('ultimateAutoClientEmails', JSON.stringify(mapObj || {}));
        } catch (e) {}
    }

    function getEmailForClient(client) {
        if (!client) return '';
        if (client.email) return String(client.email).trim();
        const map = getClientEmailMap();
        return map[String(client.id)] || '';
    }

    function setEmailForClient(clientId, email) {
        if (!clientId) return;
        const map = getClientEmailMap();
        map[String(clientId)] = String(email || '').trim();
        saveClientEmailMap(map);
    }

    const origAddNewClient = window.addNewClient;
    if (typeof origAddNewClient === 'function') {
        window.addNewClient = function () {
            const form = document.getElementById('new-client-form');
            if (form && !document.getElementById('nc-email')) {
                const wrap = document.createElement('div');
                wrap.style.marginBottom = '12px';
                wrap.innerHTML = `
                    <label for="nc-email" style="display:block; font-weight:bold; font-size:12px; margin-bottom:4px; color:#334155;">Correo Electrónico (Opcional)</label>
                    <input type="email" id="nc-email" placeholder="Ej. admin@drivemevo.com" style="width:100%; padding:9px 12px; border:1px solid #cbd5e1; border-radius:6px; font-size:13px;">
                `;
                const licWrap = document.getElementById('nc-license')?.parentElement;
                if (licWrap) {
                    licWrap.insertAdjacentElement('afterend', wrap);
                } else {
                    form.appendChild(wrap);
                }
            }
            return origAddNewClient.apply(this, arguments);
        };
    }

    const origSubmitNewClientForm = window.submitNewClientForm;
    if (typeof origSubmitNewClientForm === 'function') {
        window.submitNewClientForm = async function (event) {
            const nameVal = (document.getElementById('nc-name')?.value || '').trim();
            const emailVal = (document.getElementById('nc-email')?.value || '').trim();
            await origSubmitNewClientForm.apply(this, arguments);
            if (emailVal && nameVal) {
                const match = loadClients().find(c => String(c.name || '').toLowerCase() === nameVal.toLowerCase());
                if (match) setEmailForClient(match.id, emailVal);
            }
        };
    }

    const origShowVehicleHistoryScreen = window.showVehicleHistoryScreen;
    window.showVehicleHistoryScreen = function (vehicleData, sourceScreen) {
        selectedVehicleInvoiceIds.clear();
        activeVehicleBatchData = vehicleData;

        origShowVehicleHistoryScreen.apply(this, arguments);

        const printArea = document.getElementById('vehicle-history-print-area');
        const table = document.getElementById('vh-table');
        if (!printArea || !table) return;

        let toolbar = document.getElementById('vh-batch-toolbar');
        if (!toolbar) {
            toolbar = document.createElement('div');
            toolbar.id = 'vh-batch-toolbar';
            toolbar.className = 'no-print';
            toolbar.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between; background:#0f172a; color:#f8fafc; padding:10px 12px; border-radius:8px; margin-bottom:12px; border:1px solid #38bdf8;';
            printArea.insertBefore(toolbar, table);
        }

        const activeInvoices = (vehicleData.invoices || []).filter(inv => !isInvoiceArchived(inv));
        const tbody = table.querySelector('tbody');
        if (tbody) {
            Array.from(tbody.querySelectorAll('tr')).forEach((tr, idx) => {
                const inv = activeInvoices[idx];
                if (!inv) return;
                const firstTd = tr.querySelector('td');
                if (!firstTd || firstTd.querySelector('.vh-inv-checkbox')) return;

                const wrap = document.createElement('label');
                wrap.style.cssText = 'display:flex; align-items:center; gap:6px; cursor:pointer;';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.className = 'no-print vh-inv-checkbox';
                cb.dataset.invId = String(inv.id);
                cb.onchange = function () {
                    if (cb.checked) selectedVehicleInvoiceIds.add(String(inv.id));
                    else selectedVehicleInvoiceIds.delete(String(inv.id));
                    updateBatchToolbarCounter();
                };
                const span = document.createElement('span');
                span.innerHTML = firstTd.innerHTML;
                firstTd.innerHTML = '';
                wrap.appendChild(cb);
                wrap.appendChild(span);
                firstTd.appendChild(wrap);
            });
        }

        toolbar.innerHTML = `
            <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
                <button type="button" class="btn-invoice-link" onclick="vhSelectAllInvoices()">☑ Seleccionar todo</button>
                <button type="button" class="btn-abonar-action" onclick="vhSelectPendingInvoices()">⏳ Seleccionar pendientes</button>
                <button type="button" class="timer-btn timer-btn-reset" onclick="vhClearSelectedInvoices()">Limpiar</button>
                <span id="vh-selection-counter" style="font-weight:bold; color:#38bdf8; margin-left:6px;">Seleccionadas: 0</span>
            </div>
            <button type="button" class="btn-pay-action" onclick="openBatchMasterPdfModal()">📄 Generar PDF / Enviar</button>
        `;
    };

    function updateBatchToolbarCounter() {
        const el = document.getElementById('vh-selection-counter');
        if (el) el.textContent = `Seleccionadas: ${selectedVehicleInvoiceIds.size}`;
    }

    function syncCheckboxVisuals() {
        document.querySelectorAll('.vh-inv-checkbox').forEach(cb => {
            cb.checked = selectedVehicleInvoiceIds.has(String(cb.dataset.invId));
        });
        updateBatchToolbarCounter();
    }

    window.vhSelectAllInvoices = function () {
        if (!activeVehicleBatchData) return;
        const active = (activeVehicleBatchData.invoices || []).filter(inv => !isInvoiceArchived(inv));
        selectedVehicleInvoiceIds.clear();
        active.forEach(inv => selectedVehicleInvoiceIds.add(String(inv.id)));
        syncCheckboxVisuals();
    };

    window.vhSelectPendingInvoices = function () {
        if (!activeVehicleBatchData) return;
        const active = (activeVehicleBatchData.invoices || []).filter(inv => !isInvoiceArchived(inv) && isInvoicePending(inv));
        selectedVehicleInvoiceIds.clear();
        active.forEach(inv => selectedVehicleInvoiceIds.add(String(inv.id)));
        syncCheckboxVisuals();
    };

    window.vhClearSelectedInvoices = function () {
        selectedVehicleInvoiceIds.clear();
        syncCheckboxVisuals();
    };

    window.openBatchMasterPdfModal = function () {
        if (!activeVehicleBatchData) return;
        const active = (activeVehicleBatchData.invoices || []).filter(inv => !isInvoiceArchived(inv));
        const selected = selectedVehicleInvoiceIds.size > 0
            ? active.filter(inv => selectedVehicleInvoiceIds.has(String(inv.id)))
            : active;

        if (selected.length === 0) {
            alert('No hay facturas para generar el PDF.');
            return;
        }

        const client = activeVehicleBatchData.client;
        const savedEmail = getEmailForClient(client);
        const defaultEmail = savedEmail || (String(client?.name || '').toLowerCase().includes('tarek') ? 'admin@drivemevo.com' : '');

        let modal = document.getElementById('batch-pdf-email-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'batch-pdf-email-modal';
            modal.className = 'no-print';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(2,6,23,0.85); z-index:12000; display:flex; justify-content:center; align-items:center; padding:16px;';
            document.body.appendChild(modal);
        }

        modal.innerHTML = `
            <div style="background:#0f172a; color:#f8fafc; border:1px solid #38bdf8; border-radius:12px; padding:22px; width:100%; max-width:480px; box-shadow:0 16px 40px rgba(0,0,0,0.6);">
                <h3 style="margin:0 0 8px 0; color:#38bdf8;">📄 PDF Maestro por Placa + Correo</h3>
                <p style="font-size:12px; color:#cbd5e1; margin-bottom:12px;">
                    Placa <strong>${escapeHtml(activeVehicleBatchData.plate)}</strong> • Facturas incluidas: <strong>${selected.length}</strong>
                </p>
                <label for="batch-email-input" style="display:block; font-size:12px; font-weight:bold; margin-bottom:6px;">Correo destino (editable):</label>
                <input type="email" id="batch-email-input" value="${escapeHtml(defaultEmail)}" placeholder="admin@drivemevo.com" style="width:100%; padding:9px 12px; border-radius:6px; border:1px solid #38bdf8; background:#020617; color:#fff; margin-bottom:14px;">
                <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end;">
                    <button type="button" class="timer-btn timer-btn-reset" onclick="closeBatchMasterPdfModal()">Cancelar</button>
                    <button type="button" class="btn-invoice-link" onclick="runBatchMasterPdf(false)">👁️ Ver PDF Maestro</button>
                    <button type="button" class="btn-pay-action" onclick="runBatchMasterPdf(true)">✉️ Borrador Gmail</button>
                </div>
            </div>
        `;
        modal.style.display = 'flex';
    };

    window.closeBatchMasterPdfModal = function () {
        const modal = document.getElementById('batch-pdf-email-modal');
        if (modal) modal.style.display = 'none';
    };

    function buildMasterPlatePdfHTML(vehicleData, selectedInvoices, email) {
        const paidList = selectedInvoices.filter(i => !isInvoicePending(i));
        const pendingList = selectedInvoices.filter(i => isInvoicePending(i));

        const totalPaid = paidList.reduce((acc, i) => acc + parseMoneyNumber(i.totalDue), 0);
        const totalPendingBalance = pendingList.reduce((acc, i) => acc + getInvoiceRemainingBalance(i), 0);
        const grandTotal = selectedInvoices.reduce((acc, i) => acc + parseMoneyNumber(i.totalDue), 0);

        const paidRows = paidList.length > 0 ? paidList.map(i => `
            <tr>
                <td style="border:1px solid #cbd5e1; padding:4px 6px;">${formatInvoiceFolio(i)}</td>
                <td style="border:1px solid #cbd5e1; padding:4px 6px;">${escapeHtml(normalizeDateStringToUS(i.date))}</td>
                <td style="border:1px solid #cbd5e1; padding:4px 6px;">${escapeHtml(i.paidAt || '—')}</td>
                <td style="border:1px solid #cbd5e1; padding:4px 6px; text-align:right;">${escapeHtml(i.totalDue || '$0.00')}</td>
            </tr>
        `).join('') : '<tr><td colspan="4" style="border:1px solid #cbd5e1; padding:6px; text-align:center;">—</td></tr>';

        const pendingRows = pendingList.length > 0 ? pendingList.map(i => `
            <tr>
                <td style="border:1px solid #cbd5e1; padding:4px 6px;">${formatInvoiceFolio(i)}</td>
                <td style="border:1px solid #cbd5e1; padding:4px 6px;">${escapeHtml(normalizeDateStringToUS(i.date))}</td>
                <td style="border:1px solid #cbd5e1; padding:4px 6px; text-align:right;">${escapeHtml(i.totalDue || '$0.00')}</td>
                <td style="border:1px solid #cbd5e1; padding:4px 6px; text-align:right; color:#b91c1c; font-weight:bold;">${formatPrice(getInvoiceRemainingBalance(i))}</td>
            </tr>
        `).join('') : '<tr><td colspan="4" style="border:1px solid #cbd5e1; padding:6px; text-align:center;">—</td></tr>';

        const invoicesHtml = selectedInvoices.map((inv) => {
            const pending = isInvoicePending(inv);
            const stampText = pending
                ? `PENDIENTE — SALDO ${formatPrice(getInvoiceRemainingBalance(inv))}`
                : `PAGADA (${inv.paidAt || '—'})`;
            const stampColor = pending ? '#b91c1c' : '#15803d';
            const det = inv.carDetails || vehicleData.carDetails || {};
            const itemsHtml = (inv.items || []).map((it, i) => `
                <tr>
                    <td style="border:1px solid #cbd5e1; padding:5px 7px; text-align:center; width:36px;">${i + 1}</td>
                    <td style="border:1px solid #cbd5e1; padding:5px 7px;">${escapeHtml(it.description || '').replace(/\n/g, '<br>')}</td>
                    <td style="border:1px solid #cbd5e1; padding:5px 7px; text-align:right; width:110px;">${escapeHtml(it.cost || '$0.00')}</td>
                </tr>
            `).join('');

            return `
                <div style="break-inside:avoid; page-break-inside:avoid; border:1px solid #334155; padding:12px 14px; border-radius:6px; margin-top:12px; background:#fff; color:#0f172a; width:100%; box-sizing:border-box;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-bottom:1.5px solid #0f172a; padding-bottom:6px; margin-bottom:8px;">
                        <div style="font-size:13px;">
                            <strong>Ultimate Auto Service</strong> • Folio: <strong>${formatInvoiceFolio(inv)}</strong> • Fecha: ${escapeHtml(normalizeDateStringToUS(inv.date))}
                        </div>
                        <span style="border:1.5px solid ${stampColor}; color:${stampColor}; padding:2px 8px; font-weight:bold; border-radius:4px; font-size:11px;">${escapeHtml(stampText)}</span>
                    </div>
                    <div style="font-size:12px; margin-bottom:8px; color:#334155;">
                        Cliente: <strong>${escapeHtml(inv.customerName || vehicleData.client.name || '—')}</strong> • Placa: <strong>${escapeHtml(det.plate || vehicleData.plate)}</strong> • VIN: ${escapeHtml(det.vin || '—')} • Millaje: ${escapeHtml(det.mileage || '—')}
                    </div>
                    <table style="width:100%; border-collapse:collapse; margin-bottom:8px; font-size:12px;">
                        <thead><tr style="background:#f1f5f9;"><th style="border:1px solid #cbd5e1; padding:5px;">#</th><th style="border:1px solid #cbd5e1; padding:5px; text-align:left;">Descripción</th><th style="border:1px solid #cbd5e1; padding:5px; text-align:right;">Total</th></tr></thead>
                        <tbody>${itemsHtml}</tbody>
                    </table>
                    <div style="text-align:right; font-weight:bold; font-size:13px;">TOTAL: ${escapeHtml(inv.totalDue || '$0.00')}</div>
                </div>
            `;
        }).join('');

        const carText = `${vehicleData.carDetails.year || ''} ${vehicleData.carDetails.make || ''} ${vehicleData.carDetails.model || ''}`.trim() || '—';

        return `
            <div style="background:#fff; color:#0f172a; padding:16px; border-radius:8px; width:100%; box-sizing:border-box;">
                <div class="no-print" style="display:flex; flex-wrap:wrap; gap:8px; justify-content:space-between; align-items:center; background:#0f172a; color:#fff; padding:10px 12px; border-radius:8px; margin-bottom:14px;">
                    <div style="font-size:12px;">
                        <strong>Vista previa PDF Maestro</strong> — Placa <strong>${escapeHtml(vehicleData.plate)}</strong>
                        ${email ? ` • Para: <strong>${escapeHtml(email)}</strong>` : ''}
                    </div>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" onclick="window.print()" style="background:#2563eb; color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:bold; cursor:pointer;">🖨️ Guardar / Imprimir PDF</button>
                        <button type="button" onclick="openGmailDraftFromPreview()" style="background:#16a34a; color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:bold; cursor:pointer;">✉️ Abrir Gmail</button>
                        <button type="button" onclick="goBackFromViewer()" style="background:#475569; color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:bold; cursor:pointer;">← Volver</button>
                    </div>
                </div>

                <div style="border-bottom:2px solid #0f172a; padding-bottom:8px; margin-bottom:12px;">
                    <h2 style="margin:0; color:#0f172a; font-size:18px;">REPORTE MAESTRO POR PLACA — ${escapeHtml(vehicleData.plate)}</h2>
                    <p style="margin:4px 0 0 0; font-size:12px;">
                        VIN: <strong>${escapeHtml(vehicleData.carDetails.vin || '—')}</strong> • Modelo: <strong>${escapeHtml(carText)}</strong> • Facturas: <strong>${selectedInvoices.length}</strong>
                    </p>
                </div>

                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:10px; margin-bottom:12px;">
                    <div style="border:1px solid #16a34a; border-radius:6px; padding:8px;">
                        <strong style="color:#15803d; font-size:12px;">PAGADAS (${paidList.length})</strong>
                        <table style="width:100%; border-collapse:collapse; font-size:11px; margin-top:5px;">
                            <thead><tr style="background:#f0fdf4;"><th style="border:1px solid #cbd5e1; padding:4px;">Folio</th><th style="border:1px solid #cbd5e1; padding:4px;">Fecha</th><th style="border:1px solid #cbd5e1; padding:4px;">Pago</th><th style="border:1px solid #cbd5e1; padding:4px; text-align:right;">Monto</th></tr></thead>
                            <tbody>${paidRows}</tbody>
                        </table>
                    </div>
                    <div style="border:1px solid #dc2626; border-radius:6px; padding:8px;">
                        <strong style="color:#b91c1c; font-size:12px;">PENDIENTES (${pendingList.length})</strong>
                        <table style="width:100%; border-collapse:collapse; font-size:11px; margin-top:5px;">
                            <thead><tr style="background:#fef2f2;"><th style="border:1px solid #cbd5e1; padding:4px;">Folio</th><th style="border:1px solid #cbd5e1; padding:4px;">Fecha</th><th style="border:1px solid #cbd5e1; padding:4px; text-align:right;">Total</th><th style="border:1px solid #cbd5e1; padding:4px; text-align:right;">Saldo</th></tr></thead>
                            <tbody>${pendingRows}</tbody>
                        </table>
                    </div>
                </div>

                <div style="background:#f8fafc; border:1px solid #cbd5e1; padding:8px 12px; border-radius:6px; margin-bottom:12px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; font-weight:bold; font-size:12px;">
                    <span>Total Pagado: ${formatPrice(totalPaid)}</span>
                    <span style="color:#b91c1c;">Saldo Pendiente: ${formatPrice(totalPendingBalance)}</span>
                    <span>Total General: ${formatPrice(grandTotal)}</span>
                </div>

                <div style="font-size:13px; font-weight:bold; color:#0f172a; margin-top:8px;">Detalle de Invoices</div>
                ${invoicesHtml}
            </div>
        `;
    }

    window.__lastBatchEmailDraft = null;

    window.openGmailDraftFromPreview = function () {
        const draft = window.__lastBatchEmailDraft;
        if (!draft) return;
        const subject = encodeURIComponent(draft.subject);
        const body = encodeURIComponent(draft.body);
        const toParam = draft.email ? `&to=${encodeURIComponent(draft.email)}` : '';
        window.open(`https://mail.google.com/mail/?view=cm&fs=1${toParam}&su=${subject}&body=${body}`, '_blank', 'noopener');
    };

    window.runBatchMasterPdf = function (openGmailDraft = false) {
        if (!activeVehicleBatchData) return;
        const email = (document.getElementById('batch-email-input')?.value || '').trim();
        if (email && activeVehicleBatchData.client?.id) {
            setEmailForClient(activeVehicleBatchData.client.id, email);
        }

        const active = (activeVehicleBatchData.invoices || []).filter(inv => !isInvoiceArchived(inv));
        const selected = selectedVehicleInvoiceIds.size > 0
            ? active.filter(inv => selectedVehicleInvoiceIds.has(String(inv.id)))
            : active;

        const paidTotal = selected.filter(i => !isInvoicePending(i)).reduce((s, i) => s + parseMoneyNumber(i.totalDue), 0);
        const pendingTotal = selected.filter(i => isInvoicePending(i)).reduce((s, i) => s + getInvoiceRemainingBalance(i), 0);
        const foliosText = selected.map(i => formatInvoiceFolio(i)).join(', ');

        window.__lastBatchEmailDraft = {
            email,
            subject: `Facturas placa ${activeVehicleBatchData.plate} — Ultimate Auto Service`,
            body:
                `Hola,\n\n` +
                `Resumen placa ${activeVehicleBatchData.plate} (${selected.length} factura(s): ${foliosText}).\n` +
                `Total Pagado: ${formatPrice(paidTotal)} | Saldo Pendiente: ${formatPrice(pendingTotal)}\n\n` +
                `(Recuerda guardar este PDF Maestro desde "Guardar / Imprimir PDF" y adjuntarlo al correo.)\n\nUltimate Auto Service`
        };

        const viewerArea = document.getElementById('viewer-content-area');
        if (viewerArea) {
            viewerArea.innerHTML = buildMasterPlatePdfHTML(activeVehicleBatchData, selected, email);
            previousViewerScreen = 'vehicle-history-screen';
            const restoreBtn = document.getElementById('viewer-restore-btn');
            if (restoreBtn) restoreBtn.style.display = 'none';
            showScreen('invoice-viewer');
        }

        closeBatchMasterPdfModal();

        if (openGmailDraft) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(window.__lastBatchEmailDraft.body).catch(() => {});
            }
            window.openGmailDraftFromPreview();
        }
    };

    function syncBatchToolbarFromDom() {
        const toolbar = document.getElementById('vh-batch-toolbar');
        const counter = document.getElementById('vh-selection-counter');
        const boxes = Array.from(document.querySelectorAll('.vh-inv-checkbox[data-inv-id]'));
        const checkedCount = boxes.filter(cb => cb.checked).length;

        if (counter) counter.textContent = `${checkedCount} seleccionadas`;
        if (toolbar) toolbar.style.display = checkedCount > 0 ? 'flex' : 'none';
    }

    window.toggleSelectAllVehicleInvoices = function (checked) {
        document.querySelectorAll('.vh-inv-checkbox[data-inv-id]').forEach(cb => {
            cb.checked = checked;
        });
        syncBatchToolbarFromDom();
    };

    window.clearVehicleInvoiceSelection = function () {
        const selectAll = document.getElementById('vh-select-all-checkbox');
        if (selectAll) selectAll.checked = false;
        window.toggleSelectAllVehicleInvoices(false);
    };

    window.openBatchPdfEmailModal = function (mode) {
        const selectedIds = Array.from(document.querySelectorAll('.vh-inv-checkbox[data-inv-id]:checked'))
            .map(cb => cb.getAttribute('data-inv-id'));
        if (!selectedIds.length) {
            alert('Selecciona al menos una factura.');
            return;
        }
        window.__batchMode = mode;
        window.__batchSelectedIds = selectedIds;

        const modal = document.getElementById('batch-pdf-email-modal');
        const title = document.getElementById('batch-modal-title');
        const summary = document.getElementById('batch-modal-summary');
        const emailWrap = document.getElementById('batch-email-field-wrap');
        const confirmBtn = document.getElementById('batch-modal-confirm-btn');

        if (title) title.textContent = mode === 'email' ? '✉️ Enviar Facturas por Correo' : '📄 PDF Maestro de Facturas';
        if (summary) summary.textContent = `${selectedIds.length} factura(s) seleccionada(s).`;
        if (emailWrap) emailWrap.style.display = mode === 'email' ? 'block' : 'none';
        if (confirmBtn) confirmBtn.textContent = mode === 'email' ? 'Enviar' : 'Generar PDF';
        if (modal) modal.style.display = 'flex';
    };

    window.closeBatchPdfEmailModal = function () {
        const modal = document.getElementById('batch-pdf-email-modal');
        if (modal) modal.style.display = 'none';
    };

    window.confirmBatchAction = function () {
        const mode = window.__batchMode || 'print';
        window.closeBatchPdfEmailModal();
        if (mode === 'print') {
            window.runBatchMasterPdf(false);
        } else {
            const email = (document.getElementById('batch-recipient-email')?.value || '').trim();
            if (!email) {
                alert('Escribe un correo destinatario.');
                return;
            }
            alert(`Listo para enviar ${(window.__batchSelectedIds || []).length} factura(s) a ${email}.`);
        }
    };

    document.addEventListener('change', (e) => {
        if (e.target && e.target.matches('.vh-inv-checkbox[data-inv-id]')) {
            syncBatchToolbarFromDom();
        }
    });
})();
```[cite: 3]
