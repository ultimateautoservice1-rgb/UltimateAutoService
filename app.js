


Ícono de JS
JS_VERIFICADO
// --- 1. CONFIGURATION ---
const INVOICE_COUNTER_KEY = 'lastInvoiceNumber';
const NOTES_STORAGE_KEY = 'ultimateAutoHauzNotes';
const NOTES_TABLE = 'Recordatorio';
const USERS_STORAGE_KEY = 'ultimateAutoClientUsers';
const VEHICLE_STATUS_KEY = 'ultimateAutoVehicleStatuses';
const CALENDAR_STORAGE_KEY = 'ultimateAutoCalendarEvents';
const CALENDAR_NOTIFIED_KEY = 'ultimateAutoCalendarNotifiedLog';
const INITIAL_INVOICE_NUMBER = 1;
const TAX_RATE = 0.1025; // 10.25%
const INACTIVITY_LIMIT_MS = 10 * 60 * 1000; // 10 minutos

let itemCounter = 0;
let currentClient = null;
let editingInvoiceId = null;
let currentlyViewedInvoice = null;
let previousViewerScreen = 'client-history-screen';
let currentDocMode = 'invoice'; // 'invoice', 'inspection', o 'pending'
let currentPaymentStatus = 'paid'; // 'paid' o 'pending'
let currentSessionRole = 'admin'; // 'admin' o 'cliente'
let currentLoggedInUserProfile = null;
let inactivityTimerId = null;

let currentClientVehiclesMap = {};
let vehicleHistorySourceScreen = 'main-menu';

// Variables de estado para navegación por niveles
let activeGlobalMonthKey = null;
let activeGlobalMonthClientName = null;
let activeGlobalPlate = null;
let activeClientMonthKey = null;
let activeClientPlate = null;
let activeArchiveMonthKey = null;
let activeDebtClientId = null;
let activeDebtMonthKey = null;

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
const invoiceTemplateHtml = document.getElementById('invoice-template') ? document.getElementById('invoice-template').outerHTML : '';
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


// --- 2A. VERIFICACION DE ENTRADA Y DATOS ANTERIORES ---
(function setupEntryVerification() {
    window.verifyPreviousDataAccess = async function () {
        const summary = {
            supabaseReady: typeof supabaseClient !== 'undefined' && Boolean(supabaseClient),
            authSession: null,
            clientesCount: cachedClients.length,
            notasCount: cachedNotes.length,
            perfilesCount: cachedProfiles.length,
            calendarioCount: cachedCalendarEvents.length,
            localStorageKeys: []
        };

        try {
            summary.localStorageKeys = Object.keys(localStorage || {});
        } catch (e) {}

        if (typeof supabaseClient !== 'undefined' && supabaseClient && supabaseClient.auth && typeof supabaseClient.auth.getSession === 'function') {
            try {
                const { data } = await supabaseClient.auth.getSession();
                summary.authSession = data && data.session ? {
                    userId: data.session.user?.id || null,
                    email: data.session.user?.email || null,
                    expiresAt: data.session.expires_at || null
                } : null;
            } catch (e) {}
        }

        await refreshClientsCache();
        await refreshNotesCache();
        await refreshProfilesCache();
        await refreshVehicleStatusesCache();
        await refreshCalendarCache();

        summary.clientesCount = cachedClients.length;
        summary.notasCount = cachedNotes.length;
        summary.perfilesCount = cachedProfiles.length;
        summary.calendarioCount = cachedCalendarEvents.length;

        console.log('[Verificación de Entrada y Base de Datos Anterior]', summary);
        return summary;
    };

    async function runInitialEntryCheck() {
        const info = await window.verifyPreviousDataAccess();
        if (info.authSession && info.authSession.email && !currentLoggedInUserProfile) {
            await enterAppWithAuthenticatedUser({
                id: info.authSession.userId,
                email: info.authSession.email
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', runInitialEntryCheck);
    } else {
        runInitialEntryCheck();
    }
})();

// --- 2B. TEMPORIZADOR DE INACTIVIDAD DE 10 MINUTOS ---
function lockSessionDueToInactivity() {
    clearTimeout(inactivityTimerId);
    currentSessionRole = 'admin';
    currentLoggedInUserProfile = null;

    if (typeof supabaseClient !== 'undefined' && supabaseClient && supabaseClient.auth) {
        supabaseClient.auth.signOut().catch(() => {});
    }

    if (appContainer) appContainer.style.display = 'none';
    const portalEl = document.getElementById('client-portal-container');
    if (portalEl) portalEl.style.display = 'none';
    if (loginOverlay) {
        loginOverlay.style.display = 'flex';
        const msg = document.getElementById('login-message');
        if (msg) {
            msg.style.color = '#d9534f';
            msg.textContent = 'Sesión bloqueada automáticamente tras 10 minutos de inactividad.';
        }
    }
}

function resetInactivityTimer() {
    if (!loginOverlay || loginOverlay.style.display === 'flex') return;
    clearTimeout(inactivityTimerId);
    inactivityTimerId = setTimeout(lockSessionDueToInactivity, INACTIVITY_LIMIT_MS);
}

['click', 'keydown', 'mousemove', 'touchstart', 'scroll'].forEach(evtName => {
    window.addEventListener(evtName, resetInactivityTimer, { passive: true });
});

// --- 2C. ORDEN ALFABÉTICO A -> Z & FORMATO DE FECHA EE. UU. (MM/DD/YYYY) ---
function compareAlphaAZ(a, b) {
    return String(a || '').trim().localeCompare(String(b || '').trim(), 'es', { sensitivity: 'base' });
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

// --- 3. SUPABASE CLIENT & DATA OPERATIONS ---
let cachedClients = [];
let cachedNotes = [];
let cachedProfiles = [];
let cachedVehicleStatuses = {};
let cachedCalendarEvents = [];

async function refreshClientsCache() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) {
        return cachedClients;
    }
    const { data, error } = await supabaseClient
        .from('clientes')
        .select('*');

    if (error) {
        console.error('Error al cargar clientes de Supabase:', error);
        return cachedClients;
    }

    cachedClients = (data || [])
        .map(client => ({
            ...client,
            invoices: client.invoices || [],
            inspections: client.inspections || []
        }))
        .sort((a, b) => compareAlphaAZ(a.name, b.name));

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

    if (typeof supabaseClient === 'undefined' || !supabaseClient) {
        cachedNotes = localNotes.filter(n => Number(n.id) !== 999999);
        return cachedNotes;
    }

    const { data, error } = await supabaseClient
        .from(NOTES_TABLE)
        .select('*')
        .order('id', { ascending: false });

    if (error) {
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

// --- 3B. PERFILES / USUARIOS EN SUPABASE (SIN GUARDAR CONTRASEÑAS EN JS) ---
async function refreshProfilesCache() {
    let localProfiles = [];
    try {
        const raw = localStorage.getItem(USERS_STORAGE_KEY);
        localProfiles = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(localProfiles)) localProfiles = [];
    } catch (e) {
        localProfiles = [];
    }

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
            const { data, error } = await supabaseClient.from('profiles').select('*');
            if (!error && Array.isArray(data)) {
                cachedProfiles = data.sort((a, b) => compareAlphaAZ(a.full_name || a.username || a.email, b.full_name || b.username || b.email));
                localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(cachedProfiles));
                return cachedProfiles;
            }
        } catch (e) {}
    }

    cachedProfiles = localProfiles.sort((a, b) => compareAlphaAZ(a.full_name || a.username || a.email, b.full_name || b.username || b.email));
    return cachedProfiles;
}

async function resolveEmailForLoginInput(identifierRaw) {
    const cleanId = String(identifierRaw || '').trim();
    if (!cleanId) return null;

    if (cleanId.includes('@')) {
        return cleanId;
    }

    await refreshProfilesCache();
    const match = cachedProfiles.find(p =>
        String(p.username || '').trim().toLowerCase() === cleanId.toLowerCase()
    );
    return match ? match.email : null;
}

window.saveClientProfileAssignment = async function () {
    const selectEl = document.getElementById('user-client-select');
    const usernameInput = document.getElementById('user-login-input');
    const emailInput = document.getElementById('user-email-input');

    const clientId = selectEl ? Number(selectEl.value) : 0;
    const username = usernameInput ? usernameInput.value.trim() : '';
    const email = emailInput ? emailInput.value.trim() : '';

    const clients = loadClients();
    const clientObj = clients.find(c => Number(c.id) === clientId);
    if (!clientObj) {
        alert('Selecciona un cliente.');
        return;
    }
    if (!username || !email) {
        alert('Ingresa el usuario y el correo registrado en Supabase Auth para este cliente.');
        return;
    }

    const profileRow = {
        email,
        username,
        full_name: clientObj.name,
        role: 'cliente',
        client_id: clientObj.id
    };

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { error } = await supabaseClient
            .from('profiles')
            .upsert([profileRow], { onConflict: 'email' });
        if (error) {
            alert('Error guardando perfil en Supabase: ' + error.message);
            return;
        }
    }

    await refreshProfilesCache();
    if (usernameInput) usernameInput.value = '';
    if (emailInput) emailInput.value = '';
    alert(`Perfil de cliente vinculado: ${clientObj.name} (${username}). Recuerda crear o asignar su contraseña en Supabase → Authentication → Users.`);
    renderUsersManagementScreen();
};

window.renderUsersManagementScreen = function () {
    const selectEl = document.getElementById('user-client-select');
    const listEl = document.getElementById('users-list-container');
    const clients = loadClients();

    if (selectEl) {
        selectEl.innerHTML = '<option value="">-- Seleccionar Cliente --</option>' +
            clients.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
    }

    if (!listEl) return;
    const users = [...cachedProfiles].sort((a, b) => compareAlphaAZ(a.full_name || a.username || a.email, b.full_name || b.username || b.email));

    if (users.length === 0) {
        listEl.innerHTML = '<p style="text-align:center; color:#777; padding:15px;">No hay usuarios registrados en profiles.</p>';
        return;
    }

    listEl.innerHTML = users.map(u => `
        <div class="month-group-card" style="padding:12px 14px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div>
                <div style="font-size:14px; font-weight:bold; color:#0f172a;">👤 ${escapeHtml(u.full_name || u.username || u.email)} <span style="font-size:11px; color:#007bff;">[${escapeHtml(u.role || 'cliente')}]</span></div>
                <div style="font-size:12px; color:#334155; margin-top:4px;">
                    <strong>Usuario:</strong> <code>${escapeHtml(u.username || '-')}</code> •
                    <strong>Correo Auth:</strong> <code>${escapeHtml(u.email || '-')}</code>
                </div>
                <div style="font-size:11px; color:#64748b; margin-top:2px;">🔒 Contraseña gestionada de forma segura en Supabase Auth (no en código).</div>
            </div>
        </div>
    `).join('');
};

// --- 3C. ESTADO DE VEHÍCULOS + AVISO POR CORREO ---
async function refreshVehicleStatusesCache() {
    let localMap = {};
    try {
        const raw = localStorage.getItem(VEHICLE_STATUS_KEY);
        localMap = raw ? JSON.parse(raw) : {};
    } catch (e) {
        localMap = {};
    }

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
            const { data, error } = await supabaseClient.from('estados_vehiculos').select('*');
            if (!error && Array.isArray(data)) {
                data.forEach(row => {
                    if (row.plate_key) {
                        localMap[row.plate_key] = row;
                    }
                });
            }
        } catch (e) {}
    }

    cachedVehicleStatuses = localMap;
    localStorage.setItem(VEHICLE_STATUS_KEY, JSON.stringify(cachedVehicleStatuses));
    return cachedVehicleStatuses;
}

function getVehicleStatusStage(plate) {
    const cleanPlate = String(plate || '').trim().toUpperCase().replace(/[\s-]/g, '');
    if (!cleanPlate) return 'Carro en el taller';
    const entry = cachedVehicleStatuses[cleanPlate];
    return (entry && entry.stage) ? entry.stage : 'Carro en el taller';
}

window.setVehicleStageQuick = async function (plate, clientId, clientName, clientEmail, stage) {
    const cleanPlate = String(plate || '').trim().toUpperCase().replace(/[\s-]/g, '');
    if (!cleanPlate) {
        alert('Ingresa o selecciona una placa válida para actualizar el estado.');
        return;
    }

    const validStages = ['Carro en el taller', 'Carro comenzando a reparar', 'Trabajo terminado'];
    const chosenStage = validStages.includes(stage) ? stage : 'Carro en el taller';

    const record = {
        plate_key: cleanPlate,
        plate: String(plate || '').trim().toUpperCase(),
        client_id: clientId || null,
        client_name: clientName || '',
        client_email: clientEmail || '',
        stage: chosenStage,
        updated_at: getFormattedUSDateTime()
    };

    cachedVehicleStatuses[cleanPlate] = record;
    localStorage.setItem(VEHICLE_STATUS_KEY, JSON.stringify(cachedVehicleStatuses));

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
            await supabaseClient.from('estados_vehiculos').upsert([record], { onConflict: 'plate_key' });
        } catch (e) {}
    }

    sendVehicleStatusNotification(record);
    renderVehicleStageBar();
    renderClientPortalIfActive();
};

function sendVehicleStatusNotification(record) {
    const subject = encodeURIComponent(`Ultimate Auto Hauz - Placa ${record.plate}: ${record.stage}`);
    const body = encodeURIComponent(
        `Hola ${record.client_name || 'Cliente'},\n\n` +
        `Estado actual de su vehículo (Placa: ${record.plate}): ${record.stage}.\n` +
        `Actualizado: ${record.updated_at}\n\n` +
        `Ultimate Auto Hauz`
    );
    const toEmail = record.client_email ? encodeURIComponent(record.client_email) : '';
    const mailtoUrl = `mailto:${toEmail}?subject=${subject}&body=${body}`;

    if (typeof window.onVehicleStatusChanged === 'function') {
        window.onVehicleStatusChanged(record);
    }

    const statusNotice = document.getElementById('vehicle-stage-notify-box');
    if (statusNotice) {
        statusNotice.style.display = 'block';
        statusNotice.innerHTML = `
            ✅ Estado marcado: <strong>${escapeHtml(record.stage)}</strong> (${escapeHtml(record.plate)})
            ${record.client_email ? `• <a href="${mailtoUrl}" target="_blank" style="color:#0056b3; font-weight:bold;">Enviar correo a ${escapeHtml(record.client_email)}</a>` : `• <a href="${mailtoUrl}" target="_blank" style="color:#0056b3; font-weight:bold;">Abrir correo (Gmail / Cliente)</a>`}
        `;
    }
}

window.renderVehicleStageBar = function () {
    const container = document.getElementById('vehicle-stage-control-bar');
    if (!container) return;

    const currentPlate = (carPlateInput && carPlateInput.value.trim()) || (currentlyViewedInvoice && currentlyViewedInvoice.carDetails && currentlyViewedInvoice.carDetails.plate) || '';
    const activeStage = getVehicleStatusStage(currentPlate);
    const clientName = (customerNameInput && customerNameInput.value.trim()) || (currentClient && currentClient.name) || '';
    const clientId = currentClient ? currentClient.id : null;

    const profObj = cachedProfiles.find(p =>
        (clientId && Number(p.client_id) === Number(clientId)) ||
        (clientName && String(p.full_name || '').toLowerCase() === clientName.toLowerCase())
    );
    const clientEmail = profObj ? (profObj.email || '') : '';

    const stages = ['Carro en el taller', 'Carro comenzando a reparar', 'Trabajo terminado'];

    container.innerHTML = `
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; background:#f8fafc; border:1px solid #cbd5e1; padding:10px 12px; border-radius:8px; margin-bottom:12px;">
            <div style="font-size:12px; font-weight:bold; color:#1e293b;">
                🚗 Estado (${escapeHtml(currentPlate || 'Sin placa')}): <span style="color:#007bff;">${escapeHtml(activeStage)}</span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
                ${stages.map(st => {
                    const isSelected = activeStage === st;
                    return `<button type="button" onclick="setVehicleStageQuick(${JSON.stringify(currentPlate)}, ${clientId ? clientId : 'null'}, ${JSON.stringify(clientName)}, ${JSON.stringify(clientEmail)}, ${JSON.stringify(st)})" style="padding:6px 10px; border-radius:5px; font-size:11px; font-weight:bold; border:1px solid ${isSelected ? '#0056b3' : '#cbd5e1'}; background:${isSelected ? '#007bff' : '#fff'}; color:${isSelected ? '#fff' : '#334155'};">${escapeHtml(st)}</button>`;
                }).join('')}
            </div>
        </div>
        <div id="vehicle-stage-notify-box" style="display:none; font-size:12px; background:#e7f3ff; border:1px solid #b6d4fe; color:#084298; padding:8px 12px; border-radius:6px; margin-bottom:12px;"></div>
    `;
};

// --- 3D. CALENDARIO A PANTALLA COMPLETA CON AVISO ÚNICO ---
async function refreshCalendarCache() {
    let localEvents = [];
    try {
        const raw = localStorage.getItem(CALENDAR_STORAGE_KEY);
        localEvents = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(localEvents)) localEvents = [];
    } catch (e) {
        localEvents = [];
    }

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
            const { data, error } = await supabaseClient.from('calendario_taller').select('*');
            if (!error && Array.isArray(data) && data.length > 0) {
                cachedCalendarEvents = data;
                localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(cachedCalendarEvents));
                return cachedCalendarEvents;
            }
        } catch (e) {}
    }

    cachedCalendarEvents = localEvents;
    return cachedCalendarEvents;
}

function getNotifiedLog() {
    try {
        const raw = localStorage.getItem(CALENDAR_NOTIFIED_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch (e) {
        return {};
    }
}

function saveNotifiedLog(logObj) {
    try {
        localStorage.setItem(CALENDAR_NOTIFIED_KEY, JSON.stringify(logObj));
    } catch (e) {}
}

window.addCalendarTask = async function () {
    const dateInput = document.getElementById('cal-event-date');
    const timeInput = document.getElementById('cal-event-time');
    const titleInput = document.getElementById('cal-event-title');

    const dateStr = dateInput ? dateInput.value.trim() : '';
    const timeStr = timeInput ? timeInput.value.trim() : '09:00';
    const titleStr = titleInput ? titleInput.value.trim() : '';

    if (!dateStr || !titleStr) {
        alert('Selecciona la fecha y escribe lo que hay que hacer.');
        return;
    }

    const newEv = {
        id: Date.now(),
        date: dateStr,
        time: timeStr,
        title: titleStr,
        done: false
    };

    const list = await refreshCalendarCache();
    const updated = [...list, newEv].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    cachedCalendarEvents = updated;
    localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(updated));

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
            await supabaseClient.from('calendario_taller').insert([newEv]);
        } catch (e) {}
    }

    if (titleInput) titleInput.value = '';
    renderCalendarScreen();
};

window.toggleCalendarTaskDone = async function (eventId) {
    const list = await refreshCalendarCache();
    const updated = list.map(ev => Number(ev.id) === Number(eventId) ? { ...ev, done: !ev.done } : ev);
    cachedCalendarEvents = updated;
    localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(updated));
    renderCalendarScreen();
};

window.deleteCalendarTask = async function (eventId) {
    if (!confirm('¿Eliminar esta actividad del calendario?')) return;
    const list = await refreshCalendarCache();
    const updated = list.filter(ev => Number(ev.id) !== Number(eventId));
    cachedCalendarEvents = updated;
    localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(updated));
    renderCalendarScreen();
};

window.renderCalendarScreen = function () {
    const container = document.getElementById('calendar-events-list');
    if (!container) return;

    const events = [...cachedCalendarEvents].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    if (events.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:20px;">No hay actividades agendadas en el calendario.</p>';
        return;
    }

    container.innerHTML = events.map(ev => {
        const [y, m, d] = (ev.date || '').split('-');
        const usDate = (y && m && d) ? `${m}/${d}/${y}` : ev.date;
        return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:12px; border:1px solid #cbd5e1; border-radius:8px; margin-bottom:10px; background:${ev.done ? '#f1f5f9' : '#fff'};">
                <div>
                    <div style="font-weight:bold; font-size:14px; color:${ev.done ? '#64748b' : '#0f172a'}; ${ev.done ? 'text-decoration:line-through;' : ''}">
                        📅 ${escapeHtml(usDate)} 🕒 ${escapeHtml(ev.time || '')} — ${escapeHtml(ev.title)}
                    </div>
                </div>
                <div style="display:flex; gap:6px;">
                    <button type="button" onclick="toggleCalendarTaskDone(${ev.id})" style="background:${ev.done ? '#6c757d' : '#28a745'}; color:#fff; border:none; padding:6px 10px; border-radius:5px; font-size:11px; font-weight:bold;">
                        ${ev.done ? 'Reabrir' : 'Listo'}
                    </button>
                    <button type="button" onclick="deleteCalendarTask(${ev.id})" style="background:#dc3545; color:#fff; border:none; padding:6px 10px; border-radius:5px; font-size:11px; font-weight:bold;">
                        Borrar
                    </button>
                </div>
            </div>
        `;
    }).join('');
};

window.dismissFullscreenCalendarAlert = function () {
    const modal = document.getElementById('fullscreen-calendar-alert');
    if (modal) modal.style.display = 'none';
};

function checkAndShowStartupCalendarAlert() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const log = getNotifiedLog();
    let logChanged = false;
    const alertsToShow = [];

    (cachedCalendarEvents || []).forEach(ev => {
        if (ev.done || !ev.date) return;
        const parts = String(ev.date).split('-');
        if (parts.length !== 3) return;
        const evYear = parseInt(parts[0], 10);
        const evMonth = parseInt(parts[1], 10) - 1;
        const evDay = parseInt(parts[2], 10);
        const evDateStart = new Date(evYear, evMonth, evDay).getTime();

        const diffDays = Math.round((evDateStart - todayStart) / (24 * 60 * 60 * 1000));

        if (diffDays === 1) {
            const keyBefore = `${ev.id}_before_day`;
            if (!log[keyBefore]) {
                log[keyBefore] = true;
                logChanged = true;
                alertsToShow.push({
                    badge: 'AVISO PREVIO (MAÑANA)',
                    dateText: `${String(evMonth + 1).padStart(2, '0')}/${String(evDay).padStart(2, '0')}/${evYear}`,
                    timeText: ev.time || '',
                    title: ev.title
                });
            }
        }

        if (diffDays === 0) {
            const keyOnDay = `${ev.id}_on_day`;
            if (!log[keyOnDay]) {
                log[keyOnDay] = true;
                logChanged = true;
                alertsToShow.push({
                    badge: 'HOY ES EL DÍA',
                    dateText: `${String(evMonth + 1).padStart(2, '0')}/${String(evDay).padStart(2, '0')}/${evYear}`,
                    timeText: ev.time || '',
                    title: ev.title
                });
            }
        }
    });

    if (logChanged) {
        saveNotifiedLog(log);
    }

    if (alertsToShow.length === 0) return;

    let modal = document.getElementById('fullscreen-calendar-alert');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'fullscreen-calendar-alert';
        modal.style.cssText = 'position:fixed; inset:0; z-index:10000; background:rgba(15,23,42,0.96); color:#fff; display:flex; flex-direction:column; justify-content:center; align-items:center; padding:24px; text-align:center;';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div style="max-width:650px; width:100%; background:#1e293b; border:2px solid #f59e0b; border-radius:14px; padding:28px; box-shadow:0 20px 50px rgba(0,0,0,0.6);">
            <div style="font-size:24px; font-weight:bold; color:#fbbf24; margin-bottom:14px;">📅 RECORDATORIO DEL CALENDARIO</div>
            <div style="text-align:left; margin-bottom:22px;">
                ${alertsToShow.map(a => `
                    <div style="background:#0f172a; border-left:4px solid #38bdf8; padding:12px 16px; border-radius:8px; margin-bottom:10px;">
                        <div style="font-size:11px; font-weight:bold; color:#38bdf8;">${escapeHtml(a.badge)} • ${escapeHtml(a.dateText)} ${escapeHtml(a.timeText)}</div>
                        <div style="font-size:16px; font-weight:bold; color:#fff; margin-top:4px;">${escapeHtml(a.title)}</div>
                    </div>
                `).join('')}
            </div>
            <button type="button" onclick="dismissFullscreenCalendarAlert()" style="background:#f59e0b; color:#0f172a; border:none; padding:12px 28px; border-radius:8px; font-size:15px; font-weight:bold; cursor:pointer;">
                Entendido, continuar al sistema
            </button>
        </div>
    `;
    modal.style.display = 'flex';
}

window.exportBackupJSON = async function () {
    await refreshClientsCache();
    await refreshNotesCache();
    const backupObj = {
        exportedAt: new Date().toISOString(),
        lastInvoiceNumber: getInvoiceNumber(),
        clientsData: loadClients(),
        notesData: loadNotes(),
        profiles: cachedProfiles,
        vehicleStatuses: cachedVehicleStatuses,
        calendarEvents: cachedCalendarEvents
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

        if (Array.isArray(parsed.notesData) && typeof supabaseClient !== 'undefined' && supabaseClient) {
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
    resetInactivityTimer();
    await refreshClientsCache();
    if (screenId === 'main-menu' || screenId === 'notes-screen') {
        await refreshNotesCache();
    }

    screens.forEach(screen => {
        screen.classList.remove('active');
    });
    const targetScreen = document.getElementById(screenId);
    if (targetScreen) targetScreen.classList.add('active');

    if (screenId === 'main-menu') {
        renderStartupNotesBanner();
    } else if (screenId === 'clients-screen') {
        renderClientList(clientListDiv, false);
    } else if (screenId === 'select-client-invoice') {
        renderClientList(invoiceClientListDiv, currentPaymentStatus === 'pending' ? 'pending' : true);
    } else if (screenId === 'search-invoices-screen') {
        updateSearchUI();
    } else if (screenId === 'debts-screen') {
        activeDebtClientId = null;
        activeDebtMonthKey = null;
        renderDebtsScreen();
    } else if (screenId === 'notes-screen') {
        renderNotesList();
    } else if (screenId === 'archive-screen') {
        renderArchiveScreen();
    } else if (screenId === 'users-screen') {
        renderUsersManagementScreen();
    } else if (screenId === 'calendar-screen') {
        renderCalendarScreen();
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
        invoices: [],
        inspections: []
    };

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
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
    if (!inv || isInvoiceArchived(inv)) return false;
    return Boolean(inv.paymentStatus === 'pending' || inv.isPending === true || String(inv.totalDue || '').toUpperCase().includes('PENDING'));
}

function renderClientList(targetDiv, forInvoiceSelection = false) {
    if (!targetDiv) return;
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

    const filteredClients = clients
        .filter(client =>
            client.name.toLowerCase().includes(searchTerm) ||
            (client.phone || '').toLowerCase().includes(searchTerm)
        )
        .sort((a, b) => compareAlphaAZ(a.name, b.name));

    filteredClients.forEach(client => {
        const pendingInvs = (client.invoices || []).filter(isInvoicePending);
        const inspCount = getClientInspections(client).length;
        const debtBadge = pendingInvs.length > 0
            ? `<span style="background:#fff3cd; color:#856404; border:1px solid #ffeeba; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:bold; margin-left:8px;">⚠️ Debe ${pendingInvs.length}</span>`
            : '';
        const inspBadge = inspCount > 0
            ? `<span style="background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:bold; margin-left:6px;">🔍 ${inspCount} Insp.</span>`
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
    const searchTypeEl = document.querySelector('input[name="searchType"]:checked');
    const searchType = searchTypeEl ? searchTypeEl.value : 'plate';
    const input = document.getElementById('global-invoice-search');
    if (!input) return;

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
    const searchTypeEl = document.querySelector('input[name="searchType"]:checked');
    const searchType = searchTypeEl ? searchTypeEl.value : 'plate';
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
            item.innerHTML = `
                <div style="display: flex; justify-content: space-between;">
                    <div>
                        <p><strong>Factura:</strong> ${formatInvoiceFolio(data.invoice)} ${pending ? '<span style="color:#dc3545; font-weight:bold;">[PENDIENTE / DEBE]</span>' : '<span style="color:#28a745; font-weight:bold;">[PAGADA]</span>'}</p>
                        <p><strong>Cliente:</strong> ${escapeHtml(data.client.name)}</p>
                        <p style="margin-top: 4px; font-size: 12px; color: #555;"><strong>Vehículo:</strong> ${escapeHtml(carInfo)}</p>
                        <p style="margin-top: 4px; font-size: 12px; color: #888;"><strong>Fecha y Hora:</strong> ${escapeHtml(normalizeDateStringToUS(data.invoice.date))}</p>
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
        const statusLabel = inv.docMode === 'inspection'
            ? '<span style="color:#007bff; font-weight:bold;">INSPECCIÓN</span>'
            : (pending
                ? '<span style="background:#f8d7da; color:#842029; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold;">PENDIENTE</span>'
                : '<span style="background:#d1e7dd; color:#0f5132; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:bold;">PAGADA</span>');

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
    const client = clients.find(c => c.id === clientId);
    if (client) {
        currentClient = client;
        const inv = (client.invoices || []).find(i => i.id === invoiceId);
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
        if (document.getElementById('addItemContainer')) document.getElementById('addItemContainer').style.display = 'none';
        if (document.getElementById('descHeaderCol')) document.getElementById('descHeaderCol').style.width = '90%';
    } else {
        document.body.classList.remove('mode-inspection');
        document.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = '');
        document.querySelectorAll('.mode-inspection-only').forEach(el => el.style.display = 'none');
        if (document.getElementById('addItemContainer')) document.getElementById('addItemContainer').style.display = 'block';
        if (document.getElementById('descHeaderCol')) document.getElementById('descHeaderCol').style.width = '70%';
    }
    updatePaymentStatusBanner();
    updateArchiveButtonVisibility();
    renderVehicleStageBar();
}

function resetInvoiceForm() {
    editingInvoiceId = null;
    currentPaymentStatus = 'paid';
    if (document.getElementById('addItemForm')) document.getElementById('addItemForm').reset();
    if (customDescriptionInput) {
        customDescriptionInput.style.display = 'none';
        customDescriptionInput.value = '';
        customDescriptionInput.style.height = '42px';
    }
    if (document.getElementById('inspectionDescInput')) document.getElementById('inspectionDescInput').value = '';

    if (subtotalDisplay) subtotalDisplay.textContent = '$0.00';
    if (taxDisplay) taxDisplay.textContent = '$0.00';
    if (totalDisplay) totalDisplay.textContent = '$0.00';

    if (tableBody) tableBody.innerHTML = '';
    itemCounter = 0;

    carDetailsInputs.forEach(input => {
        if (!input) return;
        input.value = '';
        input.readOnly = false;
    });

    if (customerNameInput) customerNameInput.readOnly = false;

    if (warrantyWarranted) {
        warrantyWarranted.checked = false;
        warrantyWarranted.disabled = false;
    }
    if (warrantyNotWarranted) {
        warrantyNotWarranted.checked = false;
        warrantyNotWarranted.disabled = false;
    }
    updateArchiveButtonVisibility();
}

window.startNewInspection = function () {
    currentClient = null;
    resetInvoiceForm();
    applyDocMode('inspection', 'paid');

    if (customerNameInput) customerNameInput.readOnly = false;
    if (invoiceNumberDisplay) invoiceNumberDisplay.textContent = 'INS-' + String(getInvoiceNumber()).padStart(4, '0');
    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();

    showScreen('invoice-content');
    const inspInput = document.getElementById('inspectionDescInput');
    if (inspInput) inspInput.focus();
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

    if (customerNameInput) {
        customerNameInput.value = currentClient.name;
        customerNameInput.readOnly = false;
    }

    if (customerPhoneInput) {
        customerPhoneInput.value = currentClient.phone === 'N/A' ? '' : currentClient.phone;
        customerPhoneInput.readOnly = false;
    }

    if (invoiceNumberDisplay) invoiceNumberDisplay.textContent = formatInvoiceNumber(invoiceNumberToDisplay);
    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();

    const datalist = document.getElementById('plate-suggestions');
    if (datalist) {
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
    }

    showScreen('invoice-content');
};

if (carPlateInput) {
    carPlateInput.addEventListener('input', function () {
        const val = this.value.trim().toUpperCase().replace(/[\s-]/g, '');
        if (currentClientVehiclesMap[val]) {
            const vDetails = currentClientVehiclesMap[val];
            if (document.getElementById('car-year')) document.getElementById('car-year').value = vDetails.year || '';
            if (document.getElementById('car-make')) document.getElementById('car-make').value = vDetails.make || '';
            if (document.getElementById('car-model')) document.getElementById('car-model').value = vDetails.model || '';
            if (carVinInput) carVinInput.value = vDetails.vin || '';
        }
        renderVehicleStageBar();
    });
}

window.addInspectionRow = function () {
    const input = document.getElementById('inspectionDescInput');
    const desc = input ? input.value.trim() : '';
    if (!desc) {
        alert("Please enter an inspection description.");
        return;
    }
    addItem(desc, 0, false);
    if (input) {
        input.value = '';
        input.focus();
    }
};

window.editSavedInvoice = function () {
    if (!currentlyViewedInvoice || !currentClient) return;

    const existingPaymentStatus = isInvoicePending(currentlyViewedInvoice) ? 'pending' : 'paid';
    resetInvoiceForm();
    applyDocMode(currentlyViewedInvoice.docMode || 'invoice', existingPaymentStatus);
    editingInvoiceId = currentlyViewedInvoice.id;
    updateArchiveButtonVisibility();

    if (invoiceNumberDisplay) invoiceNumberDisplay.textContent = formatInvoiceNumber(editingInvoiceId);
    if (currentDateInput) {
        currentDateInput.value = normalizeDateStringToUS(currentlyViewedInvoice.date);
    }

    if (document.getElementById('car-year')) document.getElementById('car-year').value = currentlyViewedInvoice.carDetails.year || '';
    if (document.getElementById('car-make')) document.getElementById('car-make').value = currentlyViewedInvoice.carDetails.make || '';
    if (document.getElementById('car-model')) document.getElementById('car-model').value = currentlyViewedInvoice.carDetails.model || '';
    if (document.getElementById('car-mileage')) document.getElementById('car-mileage').value = currentlyViewedInvoice.carDetails.mileage || '';
    if (carPlateInput) carPlateInput.value = currentlyViewedInvoice.carDetails.plate || '';
    if (carVinInput) carVinInput.value = currentlyViewedInvoice.carDetails.vin || '';

    if (customerNameInput) {
        customerNameInput.value = currentlyViewedInvoice.customerName || '';
        customerNameInput.readOnly = false;
    }
    if (customerPhoneInput) {
        customerPhoneInput.value = currentlyViewedInvoice.customerPhone || '';
        customerPhoneInput.readOnly = false;
    }
    if (customerLicenseInput) customerLicenseInput.value = currentlyViewedInvoice.customerLicense || '';

    if (warrantyWarranted) warrantyWarranted.checked = (currentlyViewedInvoice.warranty === 'Warranted');
    if (warrantyNotWarranted) warrantyNotWarranted.checked = (currentlyViewedInvoice.warranty === 'Not Warranted');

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

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { error } = await supabaseClient
            .from('clientes')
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

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { error } = await supabaseClient
            .from('clientes')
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
    }

    await refreshClientsCache();
    alert(`✅ ${formatInvoiceFolio(currentlyViewedInvoice)} restaurada correctamente.`);
    showScreen('archive-screen');
};

function getClientInspections(client) {
    if (!client) return [];
    const fromArray = Array.isArray(client.inspections) ? client.inspections : [];
    const fromInvoices = (client.invoices || []).filter(inv => inv.docMode === 'inspection' && !isInvoiceArchived(inv));
    const map = new Map();
    [...fromInvoices, ...fromArray].forEach(item => {
        map.set(String(item.id), item);
    });
    return Array.from(map.values());
}

async function saveInspectionForClient(clientNameInput, phoneInput, carDetails, items, dateStr, inspectionId) {
    const cleanName = (clientNameInput || '').trim() || 'Cliente sin nombre';
    const cleanPhone = (phoneInput || '').trim() || 'N/A';

    const inspectionRecord = {
        id: inspectionId,
        docMode: 'inspection',
        date: dateStr,
        customerName: cleanName,
        customerPhone: cleanPhone,
        carDetails,
        items,
        totalDue: 'INSPECTION'
    };

    let clients = loadClients();
    let targetClient = clients.find(c => c.name.trim().toLowerCase() === cleanName.toLowerCase());

    if (!targetClient && typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { data: inserted, error: insErr } = await supabaseClient
            .from('clientes')
            .insert([{
                name: cleanName,
                phone: cleanPhone,
                invoices: [inspectionRecord],
                inspections: [inspectionRecord]
            }])
            .select()
            .single();

        if (!insErr && inserted) {
            await refreshClientsCache();
            return inserted;
        }
    }

    if (targetClient) {
        const existingInsp = Array.isArray(targetClient.inspections) ? [...targetClient.inspections] : [];
        const idxInsp = existingInsp.findIndex(x => String(x.id) === String(inspectionId));
        if (idxInsp >= 0) existingInsp[idxInsp] = inspectionRecord;
        else existingInsp.unshift(inspectionRecord);

        const existingInvs = Array.isArray(targetClient.invoices) ? [...targetClient.invoices] : [];
        const idxInv = existingInvs.findIndex(x => String(x.id) === String(inspectionId));
        if (idxInv >= 0) existingInvs[idxInv] = inspectionRecord;
        else existingInvs.unshift(inspectionRecord);

        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
            await supabaseClient
                .from('clientes')
                .update({
                    inspections: existingInsp,
                    invoices: existingInvs,
                    phone: targetClient.phone && targetClient.phone !== 'N/A' ? targetClient.phone : cleanPhone
                })
                .eq('id', targetClient.id);
        } else {
            targetClient.inspections = existingInsp;
            targetClient.invoices = existingInvs;
            cachedClients = clients;
        }
        await refreshClientsCache();
        return targetClient;
    }

    return null;
}

let isSaving = false;
window.saveInvoice = async function (shouldPrint = true) {
    if (isSaving) return;

    if (!tableBody || tableBody.children.length === 0) {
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
    if (btnOnly) btnOnly.disabled = true;
    if (btnPrint) btnPrint.disabled = true;

    try {
        const invoiceIdToSave = editingInvoiceId !== null ? editingInvoiceId : getInvoiceNumber();
        const rawDateVal = currentDateInput ? currentDateInput.value.trim() : '';
        const saveDate = rawDateVal !== '' ? normalizeDateStringToUS(rawDateVal) : getFormattedUSDateTime();
        const clientNameToSave = (customerNameInput && customerNameInput.value.trim()) || (currentClient ? currentClient.name : 'Inspection Client');

        const statusLabelText = currentPaymentStatus === 'pending' ? ' [PENDIENTE / DEBE]' : '';
        const actionText = shouldPrint ? "saving, printing, and completing" : "saving";
        if (!confirm(`Confirm ${actionText} ${formatInvoiceNumber(invoiceIdToSave)}${statusLabelText} for ${clientNameToSave}?`)) {
            return;
        }

        const wasArchived = editingInvoiceId !== null && currentlyViewedInvoice && isInvoiceArchived(currentlyViewedInvoice);

        const carDetailsObj = {
            year: document.getElementById('car-year') ? document.getElementById('car-year').value : '',
            make: document.getElementById('car-make') ? document.getElementById('car-make').value : '',
            model: document.getElementById('car-model') ? document.getElementById('car-model').value : '',
            mileage: document.getElementById('car-mileage') ? document.getElementById('car-mileage').value : '',
            plate: carPlateInput ? carPlateInput.value : '',
            vin: carVinInput ? carVinInput.value : ''
        };

        const parsedItems = [];
        tableBody.querySelectorAll('tr').forEach(row => {
            const costFloat = parseFloat(row.getAttribute('data-total')) || 0;
            const isTaxable = row.getAttribute('data-taxable') === 'true';
            const descCell = row.children[1];
            const editableArea = descCell.querySelector('.editable-desc-area');
            const rawDesc = editableArea
                ? editableArea.innerText.trim()
                : (descCell.getAttribute('data-raw-desc') || descCell.textContent.replace('[TAX]', '').trim());

            parsedItems.push({
                description: rawDesc,
                cost: formatPrice(costFloat),
                taxable: isTaxable
            });
        });

        const invoiceData = {
            id: invoiceIdToSave,
            docMode: currentDocMode,
            paymentStatus: currentDocMode === 'invoice' ? currentPaymentStatus : 'paid',
            archived: wasArchived ? true : false,
            date: saveDate,
            customerName: clientNameToSave,
            customerPhone: customerPhoneInput ? customerPhoneInput.value : '',
            customerLicense: customerLicenseInput ? customerLicenseInput.value : '',
            carDetails: carDetailsObj,
            items: parsedItems,
            subtotal: currentDocMode === 'invoice' && subtotalDisplay ? subtotalDisplay.textContent : '$0.00',
            tax: currentDocMode === 'invoice' && taxDisplay ? taxDisplay.textContent : '$0.00',
            totalDue: currentDocMode === 'invoice' && totalDisplay ? totalDisplay.textContent : 'INSPECTION',
            warranty: (warrantyWarranted && warrantyWarranted.checked) ? 'Warranted' :
                (warrantyNotWarranted && warrantyNotWarranted.checked) ? 'Not Warranted' : 'Unspecified'
        };

        if (currentDocMode === 'inspection') {
            await saveInspectionForClient(
                clientNameToSave,
                customerPhoneInput ? customerPhoneInput.value : '',
                carDetailsObj,
                parsedItems,
                saveDate,
                invoiceIdToSave
            );
        }

        let clients = loadClients();
        if (currentClient && currentDocMode !== 'inspection') {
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

                if (typeof supabaseClient !== 'undefined' && supabaseClient) {
                    const { error: clientUpdateErr } = await supabaseClient
                        .from('clientes')
                        .update({
                            name: clientNameToSave,
                            invoices: updatedInvoices,
                            phone: (customerPhoneInput && customerPhoneInput.value) || clients[clientIndex].phone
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
        if (btnOnly) btnOnly.disabled = false;
        if (btnPrint) btnPrint.disabled = false;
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

// --- 8. MONTHLY BREAKDOWN, DEBTS (WITH PARTIAL PAYMENTS + TIMESTAMPS), ARCHIVE & HISTORY ---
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

function getInvoiceRemainingBalance(inv) {
    const originalTotal = parseMoneyNumber(inv.totalDue);
    const paidSoFar = parseMoneyNumber(inv.paidAmount || 0);
    return Math.max(0, Number((originalTotal - paidSoFar).toFixed(2)));
}

window.switchClientHistoryTab = function (tabName) {
    const vehiclesTabBtn = document.getElementById('tab-client-vehicles');
    const monthlyTabBtn = document.getElementById('tab-client-monthly');
    const debtsTabBtn = document.getElementById('tab-client-debts');
    const inspectionsTabBtn = document.getElementById('tab-client-inspections');

    const vehiclesPanel = document.getElementById('client-vehicles-panel');
    const monthlyPanel = document.getElementById('client-monthly-panel');
    const debtsPanel = document.getElementById('client-debts-panel');
    const inspectionsPanel = document.getElementById('client-inspections-panel');

    [vehiclesTabBtn, monthlyTabBtn, debtsTabBtn, inspectionsTabBtn].forEach(btn => {
        if (btn) btn.classList.remove('active-tab');
    });
    [vehiclesPanel, monthlyPanel, debtsPanel, inspectionsPanel].forEach(panel => {
        if (panel) panel.style.display = 'none';
    });

    if (tabName === 'monthly') {
        if (monthlyTabBtn) monthlyTabBtn.classList.add('active-tab');
        if (monthlyPanel) monthlyPanel.style.display = 'block';
    } else if (tabName === 'debts') {
        if (debtsTabBtn) debtsTabBtn.classList.add('active-tab');
        if (debtsPanel) debtsPanel.style.display = 'block';
    } else if (tabName === 'inspections') {
        if (inspectionsTabBtn) inspectionsTabBtn.classList.add('active-tab');
        if (inspectionsPanel) inspectionsPanel.style.display = 'block';
    } else {
        if (vehiclesTabBtn) vehiclesTabBtn.classList.add('active-tab');
        if (vehiclesPanel) vehiclesPanel.style.display = 'block';
    }
};

function renderClientInspectionsSection(client) {
    const container = document.getElementById('client-inspections-list');
    if (!container) return;
    container.innerHTML = '';

    const list = getClientInspections(client);
    if (list.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; padding:15px;">No hay inspecciones guardadas para este cliente.</p>';
        return;
    }

    list.forEach(insp => {
        const carStr = insp.carDetails
            ? `${insp.carDetails.year || ''} ${insp.carDetails.make || ''} ${insp.carDetails.model || ''} • Placa: ${insp.carDetails.plate || 'N/A'}`.trim()
            : '';
        const itemsHtml = (insp.items || []).map(it => `<li>${escapeHtml(it.description).replace(/\n/g, '<br>')}</li>`).join('');

        const card = document.createElement('div');
        card.className = 'month-group-card';
        card.innerHTML = `
            <div class="month-group-header">
                <div>
                    <strong>🔍 ${formatInvoiceFolio(insp)}</strong>
                    <span class="month-badge">${escapeHtml(normalizeDateStringToUS(insp.date))}</span>
                </div>
                <button type="button" class="btn-invoice-link" onclick="openInspectionById(${client.id}, ${insp.id})">Ver Inspección</button>
            </div>
            <div style="padding:10px 14px; font-size:12px;">
                <div style="color:#475569; margin-bottom:6px;">🚗 ${escapeHtml(carStr)}</div>
                <ul style="padding-left:18px; color:#1e293b;">${itemsHtml}</ul>
            </div>
        `;
        container.appendChild(card);
    });
}

window.openInspectionById = function (clientId, inspectionId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));
    if (!client) return;
    const insp = getClientInspections(client).find(i => Number(i.id) === Number(inspectionId));
    if (!insp) return;
    currentClient = client;
    viewSavedInvoice(insp, 'client-history-screen');
};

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
        const isPending = isInvoicePending(inv);
        const remainingDebt = isPending ? getInvoiceRemainingBalance(inv) : 0;
        groups[info.key].totalMoney += invMoney;
        if (isPending) {
            groups[info.key].unpaidMoney += remainingDebt;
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
            groups[info.key].clientsMap[clientName].unpaidMoney += remainingDebt;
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
            groups[info.key].clientsMap[clientName].platesMap[plate].unpaidMoney += remainingDebt;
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
                <span style="color:#dc3545; font-weight:bold; margin-left:8px; font-size:12px;">Deuda: ${formatPrice(selectedClientGr
La vista previa muestra el comienzo del archivo. Descárgalo para ver el resto.
