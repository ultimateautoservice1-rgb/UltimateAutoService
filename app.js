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
                    ${formatInvoiceFolio(inv)} — ${escapeHtml(normalizeDateStringToUS(inv.date))}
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

        const row = document.createElement('div');
        row.className = 'month-work-row';
        row.onclick = () => viewSavedInvoiceFromClientMonth(inv.id, client.id);
        row.innerHTML = `
            <div style="flex: 1;">
                <div style="font-weight:bold; color:#222;">
                    ${formatInvoiceFolio(inv)} — ${escapeHtml(normalizeDateStringToUS(inv.date))}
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

window.abonarInvoiceDebt = async function (clientId, invoiceId) {
    const clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(clientId));
    if (clientIndex === -1) return;

    const clientObj = clients[clientIndex];
    const targetInv = (clientObj.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!targetInv) return;

    const remaining = getInvoiceRemainingBalance(targetInv);
    const inputStr = prompt(`Factura ${formatInvoiceFolio(targetInv)}\nSaldo pendiente: ${formatPrice(remaining)}\n\n¿Cuánto desea abonar hoy?`);
    if (inputStr === null || inputStr.trim() === '') return;

    const abono = parseFloat(inputStr);
    if (isNaN(abono) || abono <= 0) {
        alert('Ingresa un monto válido mayor a 0.');
        return;
    }

    const nowStamp = getFormattedUSDateTime();
    const newPaidAmount = Number((parseMoneyNumber(targetInv.paidAmount || 0) + abono).toFixed(2));
    const originalTotal = parseMoneyNumber(targetInv.totalDue);
    const isFullyPaid = newPaidAmount >= originalTotal;

    const existingPayments = Array.isArray(targetInv.payments) ? [...targetInv.payments] : [];
    existingPayments.push({
        amount: Number(abono.toFixed(2)),
        date: nowStamp
    });

    const updatedInvoices = (clientObj.invoices || []).map(inv => {
        if (Number(inv.id) === Number(invoiceId)) {
            return {
                ...inv,
                paidAmount: newPaidAmount,
                payments: existingPayments,
                paymentStatus: isFullyPaid ? 'paid' : 'pending',
                isPending: !isFullyPaid,
                paidAt: isFullyPaid ? nowStamp : (inv.paidAt || null)
            };
        }
        return inv;
    });

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
        const { error } = await supabaseClient
            .from('clientes')
            .update({ invoices: updatedInvoices })
            .eq('id', clientObj.id);

        if (error) {
            alert('Error guardando el abono en Supabase.');
            return;
        }
    }

    await refreshClientsCache();
    alert(isFullyPaid
        ? `✅ ¡Abono registrado! Factura ${formatInvoiceFolio(targetInv)} PAGADA COMPLETAMENTE (${nowStamp}).`
        : `💵 Abono de ${formatPrice(abono)} registrado (${nowStamp}). Restan: ${formatPrice(Math.max(0, originalTotal - newPaidAmount))}.`
    );

    if (document.getElementById('debts-screen')?.classList.contains('active')) {
        renderDebtsScreen();
    } else if (currentClient) {
        showClientHistory(currentClient.id);
    }
};

function renderPaymentsHistoryHtml(inv) {
    const payments = Array.isArray(inv.payments) ? inv.payments : [];
    const lines = [];
    payments.forEach((p, idx) => {
        lines.push(`• Abono #${idx + 1}: <strong>${formatPrice(p.amount)}</strong> — <em>${escapeHtml(p.date || '')}</em>`);
    });
    if (!isInvoicePending(inv) && inv.paidAt) {
        lines.push(`• <strong style="color:#198754;">Pagado completamente:</strong> <em>${escapeHtml(inv.paidAt)}</em>`);
    }
    if (lines.length === 0) return '';
    return `<div style="margin-top:4px; font-size:11px; color:#475569; background:#f8fafc; padding:5px 8px; border-radius:4px;">${lines.join('<br>')}</div>`;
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
        const rem = getInvoiceRemainingBalance(inv);
        totalMoneyOwed += rem;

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

        platesMap[rawPlate].totalPlateDebt += rem;
        platesMap[rawPlate].invoices.push(inv);
    });

    const summaryBox = document.createElement('div');
    summaryBox.className = 'debt-summary-banner';
    summaryBox.innerHTML = `
        <div><strong>Facturas pendientes que debe:</strong> ${totalJobsOwed} factura(s)</div>
        <div><strong>Saldo total pendiente:</strong> <span style="color:#dc3545; font-size:15px;">${formatPrice(totalMoneyOwed)}</span></div>
    `;
    container.appendChild(summaryBox);

    const sortedPlates = Object.values(platesMap).sort((a, b) => compareAlphaAZ(a.plate, b.plate));

    sortedPlates.forEach(pGroup => {
        const plateBox = document.createElement('div');
        plateBox.className = 'debt-plate-box';

        const invoicesHtml = pGroup.invoices.map(inv => {
            const rem = getInvoiceRemainingBalance(inv);
            return `
            <div class="debt-invoice-row" style="flex-direction:column; align-items:stretch;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div class="debt-invoice-left">
                        <button type="button" class="btn-invoice-link" onclick="openInvoiceFromDebts(${client.id}, ${inv.id})">
                            📄 Invoice ${formatInvoiceFolio(inv)}
                        </button>
                        <span class="debt-invoice-date">📅 ${escapeHtml(normalizeDateStringToUS(inv.date))}</span>
                    </div>
                    <div class="debt-invoice-right">
                        <span class="debt-invoice-price">Resta: ${formatPrice(rem)} <small style="color:#666;">(Total: ${escapeHtml(inv.totalDue || '$0.00')})</small></span>
                        <button type="button" onclick="abonarInvoiceDebt(${client.id}, ${inv.id})" style="background:#007bff; color:#fff; border:none; padding:4px 10px; border-radius:4px; font-size:11px; font-weight:bold;">
                            💵 Abonar
                        </button>
                        <button type="button" onclick="markInvoiceAsPaid(${client.id}, ${inv.id})" class="btn-pay-action">
                            ✅ Marcar Pagada
                        </button>
                    </div>
                </div>
                ${renderPaymentsHistoryHtml(inv)}
            </div>
        `;
        }).join('');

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

    const nowStamp = getFormattedUSDateTime();
    const totalAmt = parseMoneyNumber(targetInv.totalDue);

    const updatedInvoices = (clientObj.invoices || []).map(inv => {
        if (Number(inv.id) === Number(invoiceId)) {
            return {
                ...inv,
                paymentStatus: newStatus,
                isPending: (newStatus === 'pending'),
                paidAmount: newStatus === 'paid' ? totalAmt : (inv.paidAmount || 0),
                paidAt: newStatus === 'paid' ? nowStamp : null
            };
        }
        return inv;
    });

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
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
            isPending: (newStatus === 'pending'),
            paidAt: newStatus === 'paid' ? nowStamp : null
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

window.selectDebtClient = function (clientId) {
    activeDebtClientId = Number(clientId);
    activeDebtMonthKey = null;
    renderDebtsScreen();
};

window.backToDebtClients = function () {
    activeDebtClientId = null;
    activeDebtMonthKey = null;
    renderDebtsScreen();
};

window.selectDebtMonth = function (monthKey) {
    activeDebtMonthKey = monthKey;
    renderDebtsScreen();
};

window.backToDebtMonths = function () {
    activeDebtMonthKey = null;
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
            let moneyOwed = 0;
            const monthsMap = {};

            pendingInvs.forEach(inv => {
                const rem = getInvoiceRemainingBalance(inv);
                moneyOwed += rem;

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
                monthsMap[mInfo.key].totalMonthDebt += rem;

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
                monthsMap[mInfo.key].platesMap[rawPlate].totalPlateDebt += rem;
                monthsMap[mInfo.key].platesMap[rawPlate].invoices.push(inv);
            });

            grandTotalJobs += pendingInvs.length;
            grandTotalMoney += moneyOwed;

            const sortedMonths = Object.values(monthsMap).sort((a, b) => b.sortVal - a.sortVal);
            debtors.push({
                client,
                months: sortedMonths,
                jobsOwed: pendingInvs.length,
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

    if (!activeDebtClientId) {
        const grid = document.createElement('div');
        grid.className = 'month-buttons-grid';

        debtors.forEach(d => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'month-select-btn';
            btn.style.borderLeftColor = '#dc3545';
            btn.onclick = () => selectDebtClient(d.client.id);
            btn.innerHTML = `
                <div class="month-btn-title">👤 ${escapeHtml(d.client.name)}</div>
                <div class="month-btn-meta">${d.months.length} mes(es) • ${d.jobsOwed} factura(s)</div>
                <div class="month-btn-total" style="color:#dc3545;">Debe: ${formatPrice(d.moneyOwed)}</div>
            `;
            grid.appendChild(btn);
        });

        container.appendChild(grid);
        return;
    }

    const selectedDebtor = debtors.find(d => Number(d.client.id) === Number(activeDebtClientId)) || debtors[0];

    if (!activeDebtMonthKey) {
        const topBar = document.createElement('div');
        topBar.className = 'drilldown-header';
        topBar.innerHTML = `
            <button type="button" class="drill-back-btn" onclick="backToDebtClients()">← Todos los Deudores</button>
            <div><strong>👤 ${escapeHtml(selectedDebtor.client.name)}</strong></div>
            <div style="font-weight:bold; color:#dc3545;">Total Debe: ${formatPrice(selectedDebtor.moneyOwed)}</div>
        `;
        container.appendChild(topBar);

        const monthsGrid = document.createElement('div');
        monthsGrid.className = 'month-buttons-grid';
        selectedDebtor.months.forEach(m => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'month-select-btn';
            btn.style.borderLeftColor = '#dc3545';
            btn.onclick = () => selectDebtMonth(m.key);
            const plateCount = Object.keys(m.platesMap).length;
            btn.innerHTML = `
                <div class="month-btn-title">📅 ${escapeHtml(m.label)}</div>
                <div class="month-btn-meta">${plateCount} placa(s)</div>
                <div class="month-btn-total" style="color:#dc3545;">Debe: ${formatPrice(m.totalMonthDebt)}</div>
            `;
            monthsGrid.appendChild(btn);
        });
        container.appendChild(monthsGrid);
        return;
    }

    const selectedMonth = selectedDebtor.months.find(m => m.key === activeDebtMonthKey) || selectedDebtor.months[0];

    const topBar = document.createElement('div');
    topBar.className = 'drilldown-header';
    topBar.innerHTML = `
        <button type="button" class="drill-back-btn" onclick="backToDebtMonths()">← Meses de ${escapeHtml(selectedDebtor.client.name)}</button>
        <div><strong>👤 ${escapeHtml(selectedDebtor.client.name)} — 📅 ${escapeHtml(selectedMonth.label)}</strong></div>
        <div style="font-weight:bold; color:#dc3545;">Debe en mes: ${formatPrice(selectedMonth.totalMonthDebt)}</div>
    `;
    container.appendChild(topBar);

    const sortedPlates = Object.values(selectedMonth.platesMap).sort((a, b) => compareAlphaAZ(a.plate, b.plate));

    sortedPlates.forEach(pGroup => {
        const plateBox = document.createElement('div');
        plateBox.className = 'debt-plate-box';

        const invoicesHtml = pGroup.invoices.map(inv => {
            const rem = getInvoiceRemainingBalance(inv);
            return `
            <div class="debt-invoice-row" style="flex-direction:column; align-items:stretch;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div class="debt-invoice-left">
                        <button type="button" class="btn-invoice-link" onclick="openInvoiceFromDebts(${selectedDebtor.client.id}, ${inv.id})">
                            📄 Invoice ${formatInvoiceFolio(inv)}
                        </button>
                        <span class="debt-invoice-date">📅 ${escapeHtml(normalizeDateStringToUS(inv.date))}</span>
                    </div>
                    <div class="debt-invoice-right">
                        <span class="debt-invoice-price">Resta: ${formatPrice(rem)} <small style="color:#666;">(Total: ${escapeHtml(inv.totalDue || '$0.00')})</small></span>
                        <button type="button" onclick="abonarInvoiceDebt(${selectedDebtor.client.id}, ${inv.id})" style="background:#007bff; color:#fff; border:none; padding:4px 10px; border-radius:4px; font-size:11px; font-weight:bold;">
                            💵 Abonar
                        </button>
                        <button type="button" onclick="markInvoiceAsPaid(${selectedDebtor.client.id}, ${inv.id})" class="btn-pay-action">
                            ✅ Cobrar
                        </button>
                    </div>
                </div>
                ${renderPaymentsHistoryHtml(inv)}
            </div>
        `;
        }).join('');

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

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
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

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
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

    if (typeof supabaseClient !== 'undefined' && supabaseClient) {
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

// --- 8C. PORTAL DE SOLO LECTURA PARA CLIENTE ---
window.openClientReadOnlyPortal = function (profileRecord) {
    currentSessionRole = 'cliente';
    currentLoggedInUserProfile = profileRecord;
    if (loginOverlay) loginOverlay.style.display = 'none';
    if (appContainer) appContainer.style.display = 'none';

    let portalEl = document.getElementById('client-portal-container');
    if (!portalEl) {
        portalEl = document.createElement('div');
        portalEl.id = 'client-portal-container';
        portalEl.className = 'invoice-box';
        document.body.appendChild(portalEl);
    }
    portalEl.style.display = 'block';
    renderClientPortalIfActive();
    resetInactivityTimer();
};

window.logoutClientPortal = function () {
    currentSessionRole = 'admin';
    currentLoggedInUserProfile = null;
    if (typeof supabaseClient !== 'undefined' && supabaseClient && supabaseClient.auth) {
        supabaseClient.auth.signOut().catch(() => {});
    }
    const portalEl = document.getElementById('client-portal-container');
    if (portalEl) portalEl.style.display = 'none';
    if (loginOverlay) {
        loginOverlay.style.display = 'flex';
        const msg = document.getElementById('login-message');
        if (msg) msg.textContent = '';
    }
};

window.renderClientPortalIfActive = function () {
    const portalEl = document.getElementById('client-portal-container');
    if (!portalEl || portalEl.style.display === 'none' || !currentLoggedInUserProfile) return;

    const clients = loadClients();
    const clientObj = clients.find(c =>
        (currentLoggedInUserProfile.client_id && Number(c.id) === Number(currentLoggedInUserProfile.client_id)) ||
        (currentLoggedInUserProfile.full_name && c.name.toLowerCase() === String(currentLoggedInUserProfile.full_name).toLowerCase())
    );

    const activeInvoices = clientObj ? (clientObj.invoices || []).filter(inv => !isInvoiceArchived(inv) && inv.docMode !== 'inspection') : [];
    const platesMap = {};
    activeInvoices.forEach(inv => {
        const rawPlate = (inv.carDetails && inv.carDetails.plate) ? inv.carDetails.plate.trim().toUpperCase() : 'SIN PLACA';
        const carDesc = inv.carDetails ? `${inv.carDetails.year || ''} ${inv.carDetails.make || ''} ${inv.carDetails.model || ''}`.trim() : '';
        if (!platesMap[rawPlate]) {
            platesMap[rawPlate] = { plate: rawPlate, carDesc, invoices: [] };
        }
        platesMap[rawPlate].invoices.push(inv);
    });

    const sortedPlates = Object.values(platesMap).sort((a, b) => compareAlphaAZ(a.plate, b.plate));
    const pendingDebts = activeInvoices.filter(isInvoicePending);
    const totalDebtAmt = pendingDebts.reduce((acc, inv) => acc + getInvoiceRemainingBalance(inv), 0);

    portalEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #007bff; padding-bottom:12px; margin-bottom:16px; flex-wrap:wrap; gap:10px;">
            <div>
                <h2 style="margin:0; color:#0f172a;">👤 Portal del Cliente — ${escapeHtml(currentLoggedInUserProfile.full_name || currentLoggedInUserProfile.username || '')}</h2>
                <div style="font-size:12px; color:#64748b;">Vista de solo lectura • Sus recibos, estado del carro y deudas</div>
            </div>
            <button type="button" onclick="logoutClientPortal()" style="background:#dc3545; color:#fff; border:none; padding:8px 14px; border-radius:6px; font-weight:bold;">Cerrar Sesión</button>
        </div>

        <div class="debt-summary-banner" style="margin-bottom:18px;">
            <div><strong>Deudas pendientes del carro:</strong> ${pendingDebts.length} factura(s)</div>
            <div><strong>Saldo pendiente:</strong> <span style="color:#dc3545; font-size:15px;">${formatPrice(totalDebtAmt)}</span></div>
        </div>

        <h3 style="margin-bottom:10px; color:#1e293b;">🚗 Mis Vehículos, Estado Actual y Trabajos Realizados</h3>
        ${sortedPlates.length === 0 ? '<p style="color:#777;">No hay trabajos registrados todavía.</p>' : sortedPlates.map(pGroup => {
            const currentStage = getVehicleStatusStage(pGroup.plate);
            return `
                <div class="debtor-card" style="background:#fff; border-color:#cbd5e1;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                        <div>
                            <strong style="font-size:15px; color:#d9534f;">🚗 Placa: ${escapeHtml(pGroup.plate)}</strong>
                            <span style="font-size:12px; color:#475569; margin-left:8px;">${escapeHtml(pGroup.carDesc)}</span>
                        </div>
                        <span style="background:#e0f2fe; color:#0369a1; border:1px solid #7dd3fc; padding:4px 10px; border-radius:12px; font-size:12px; font-weight:bold;">
                            Estado: ${escapeHtml(currentStage)}
                        </span>
                    </div>
                    ${pGroup.invoices.map(inv => {
                        const worksList = (inv.items || []).map(it => `<li>${escapeHtml(it.description).replace(/\n/g, '<br>')} — <strong>${escapeHtml(it.cost || '')}</strong></li>`).join('');
                        const isPend = isInvoicePending(inv);
                        return `
                            <div style="border-top:1px dashed #e2e8f0; padding:8px 0; display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
                                <div>
                                    <div style="font-weight:bold; font-size:13px;">
                                        ${formatInvoiceFolio(inv)} • 📅 ${escapeHtml(normalizeDateStringToUS(inv.date))}
                                        ${isPend ? `<span style="color:#dc3545; margin-left:6px;">[PENDIENTE - Resta ${formatPrice(getInvoiceRemainingBalance(inv))}]</span>` : '<span style="color:#28a745; margin-left:6px;">[PAGADA]</span>'}
                                    </div>
                                    <ul style="padding-left:18px; font-size:12px; color:#334155; margin-top:4px;">${worksList}</ul>
                                </div>
                                <button type="button" class="btn-invoice-link" onclick="viewClientInvoiceReadOnly(${clientObj ? clientObj.id : 0}, ${inv.id})">Ver Recibo</button>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        }).join('')}
    `;
};

window.viewClientInvoiceReadOnly = function (clientId, invoiceId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));
    if (!client) return;
    const inv = (client.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!inv) return;
    currentClient = client;
    viewSavedInvoice(inv, 'client-portal-view');
    const editBtn = document.getElementById('viewer-edit-btn');
    if (editBtn) editBtn.style.display = 'none';
};

// --- 8D. CLIENT HISTORY VIEW ---
window.showClientHistory = function (clientId) {
    const clients = loadClients();
    const client = clients.find(c => Number(c.id) === Number(clientId));

    if (!client) return;
    currentClient = client;

    if (historyClientNameHeader) historyClientNameHeader.textContent = `Registros de: ${client.name}`;
    if (historyListDiv) historyListDiv.innerHTML = '';

    const activeInvoices = (client.invoices || []).filter(inv => !isInvoiceArchived(inv));
    if (historyListDiv) {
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
    }

    activeClientMonthKey = null;
    activeClientPlate = null;
    renderClientMonthlyBreakdown(client, activeInvoices);
    renderClientDebtsSection(client, activeInvoices);
    renderClientInspectionsSection(client);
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

    if (!viewerContentArea) return;
    viewerContentArea.innerHTML = invoiceTemplateHtml;
    const target = viewerContentArea;

    if (target.querySelector('#invoiceNumberDisplay')) target.querySelector('#invoiceNumberDisplay').textContent = formatInvoiceFolio(invoice);
    const viewerDateEl = target.querySelector('#currentDateInput');
    if (viewerDateEl) {
        viewerDateEl.value = normalizeDateStringToUS(invoice.date);
    }

    const details = invoice.carDetails || {};
    if (target.querySelector('#car-year')) target.querySelector('#car-year').value = details.year || '';
    if (target.querySelector('#car-make')) target.querySelector('#car-make').value = details.make || '';
    if (target.querySelector('#car-model')) target.querySelector('#car-model').value = details.model || '';
    if (target.querySelector('#car-mileage')) target.querySelector('#car-mileage').value = details.mileage || '';
    if (target.querySelector('#car-plate')) target.querySelector('#car-plate').value = details.plate || '';
    if (target.querySelector('#car-vin')) target.querySelector('#car-vin').value = details.vin || '';
    if (target.querySelector('#customer-name')) target.querySelector('#customer-name').value = invoice.customerName || '';
    if (target.querySelector('#customer-phone')) target.querySelector('#customer-phone').value = invoice.customerPhone || '';
    if (target.querySelector('#customer-license')) target.querySelector('#customer-license').value = invoice.customerLicense || '';

    if (target.querySelector('#subtotal')) target.querySelector('#subtotal').textContent = invoice.subtotal || '$0.00';
    if (target.querySelector('#tax')) target.querySelector('#tax').textContent = invoice.tax || '$0.00';
    if (target.querySelector('#total')) target.querySelector('#total').textContent = invoice.totalDue || '$0.00';

    const itemsTableBody = target.querySelector('#itemsTable tbody');
    if (itemsTableBody) {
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
    }

    const warrantedBox = target.querySelector('#warranty-warranted');
    const notWarrantedBox = target.querySelector('#warranty-not-warranted');
    if (warrantedBox) warrantedBox.checked = (invoice.warranty === 'Warranted');
    if (notWarrantedBox) notWarrantedBox.checked = (invoice.warranty === 'Not Warranted');

    if (isInspection) {
        target.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = 'none');
        if (target.querySelector('#descHeaderCol')) target.querySelector('#descHeaderCol').style.width = '90%';
    } else {
        target.querySelectorAll('.mode-invoice-only').forEach(el => el.style.display = '');
        if (target.querySelector('#descHeaderCol')) target.querySelector('#descHeaderCol').style.width = '70%';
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
            viewerBanner.style.cursor = currentSessionRole === 'admin' ? 'pointer' : 'default';
            viewerBanner.style.pointerEvents = 'auto';
            viewerBanner.title = 'Toca aquí para cambiar entre PAGADA y PENDIENTE';

            if (pending) {
                viewerBanner.style.backgroundColor = '#dc3545';
                viewerBanner.style.color = '#ffffff';
                viewerBanner.style.border = '1px solid #b02a37';
                viewerBanner.innerHTML = '🔴 <strong>FACTURA PENDIENTE / SIN PAGAR</strong>' + (currentSessionRole === 'admin' ? ' <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para marcar como PAGADA)</span>' : '');
            } else {
                viewerBanner.style.backgroundColor = '#28a745';
                viewerBanner.style.color = '#ffffff';
                viewerBanner.style.border = '1px solid #1e7e34';
                viewerBanner.innerHTML = '✅ <strong>FACTURA PAGADA</strong>' + (currentSessionRole === 'admin' ? ' <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para pasar a PENDIENTE)</span>' : '');
            }

            viewerBanner.onclick = function (e) {
                if (currentSessionRole !== 'admin') return;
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
    if (previousViewerScreen === 'client-portal-view') {
        if (invoiceViewer) invoiceViewer.classList.remove('active');
        openClientReadOnlyPortal(currentLoggedInUserProfile);
        return;
    }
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
    if (!tableBody || !subtotalDisplay || !taxDisplay || !totalDisplay) return;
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
    if (!tableBody) return;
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
    if (!tableBody) return;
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
    if (descriptionSelector && descriptionSelector.options.length === 0) {
        defaultDescriptions.forEach(desc => {
            const option = document.createElement('option');
            option.value = (desc.includes("Other")) ? 'OTHER' : desc;
            option.textContent = desc;
            descriptionSelector.appendChild(option);
        });
    }

    const customDescEl = document.getElementById('customDescription');
    const itemTotalEl = document.getElementById('itemTotal');

    if (descriptionSelector && customDescEl) {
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
    }

    if (customDescEl) {
        customDescEl.addEventListener('input', function () {
            this.style.height = 'auto';
            this.style.height = (this.scrollHeight) + 'px';
        });

        customDescEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.stopPropagation();
            }
        });
    }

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

    const addItemForm = document.getElementById('addItemForm');
    if (addItemForm) {
        addItemForm.addEventListener('submit', function (event) {
            event.preventDefault();
            const selectedDescription = descriptionSelector ? descriptionSelector.value : '';
            const customText = customDescEl ? customDescEl.value.trim() : '';
            const rawCost = itemTotalEl ? itemTotalEl.value.trim() : '';
            const finalCost = rawCost === '' ? 0 : parseFloat(rawCost);
            const taxCheck = document.getElementById('isTaxableCheck');
            const isTaxable = taxCheck ? taxCheck.checked : false;

            let finalDescription = '';

            if (selectedDescription === 'OTHER') {
                if (customText === '') {
                    alert("Please enter the custom labor/part description.");
                    if (customDescEl) customDescEl.focus();
                    return;
                }
                finalDescription = customText;
            } else if (!selectedDescription || selectedDescription.includes("Select")) {
                alert("Please select a job or choose 'Other'.");
                return;
            } else {
                finalDescription = selectedDescription;
            }

            if (!isNaN(finalCost) && finalCost >= 0) {
                addItem(finalDescription, finalCost, isTaxable);
                this.reset();
                if (customDescEl) {
                    customDescEl.style.display = 'none';
                    customDescEl.value = '';
                    customDescEl.style.height = '42px';
                }
            } else {
                alert("Please enter a valid non-negative cost.");
                if (itemTotalEl) itemTotalEl.focus();
            }
        });
    }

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

    const inspDescInput = document.getElementById('inspectionDescInput');
    if (inspDescInput) {
        inspDescInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                addInspectionRow();
            }
        });
    }

    if (itemTotalEl && addItemForm) {
        itemTotalEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                addItemForm.requestSubmit();
            }
        });
    }

    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();
    updateInvoiceDisplay();
}

// Permitir escribir usuario (ej. Olmanguerra0628) sin que type="email" obligue '@'
const userFieldEl = document.getElementById('username');
if (userFieldEl && userFieldEl.type === 'email') {
    userFieldEl.type = 'text';
}

async function enterAppWithAuthenticatedUser(authUser, fallbackUsername = '') {
    await refreshProfilesCache();
    const matchedProfile = cachedProfiles.find(p =>
        String(p.id || '') === String(authUser.id || '') ||
        String(p.email || '').toLowerCase() === String(authUser.email || '').toLowerCase()
    ) || {
        id: authUser.id,
        email: authUser.email,
        username: fallbackUsername || authUser.email,
        full_name: authUser.email,
        role: 'admin'
    };

    await refreshClientsCache();
    await refreshNotesCache();
    await refreshVehicleStatusesCache();
    await refreshCalendarCache();

    const message = document.getElementById('login-message');
    if (message) message.textContent = '';

    if (String(matchedProfile.role || '').toLowerCase() === 'cliente') {
        openClientReadOnlyPortal(matchedProfile);
    } else {
        currentSessionRole = 'admin';
        currentLoggedInUserProfile = matchedProfile;
        if (loginOverlay) loginOverlay.style.display = 'none';
        if (appContainer) appContainer.style.display = 'block';
        initializeApp();
        await showScreen('main-menu');
        resetInactivityTimer();
        checkAndShowStartupCalendarAlert();
    }
}

const loginForm = document.getElementById('login-form');
if (loginForm) {
    loginForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        const identifierInput = document.getElementById('username');
        if (identifierInput && identifierInput.type === 'email') {
            identifierInput.type = 'text';
        }
        const userIdentifier = identifierInput ? identifierInput.value.trim() : '';
        const pass = document.getElementById('password') ? document.getElementById('password').value : '';
        const message = document.getElementById('login-message');

        if (!userIdentifier || !pass) {
            if (message) {
                message.style.color = '#dc3545';
                message.textContent = 'Ingresa tu usuario o correo y contraseña.';
            }
            return;
        }

        if (message) {
            message.style.color = '#334155';
            message.textContent = 'Verificando acceso...';
        }

        try {
            const resolvedEmail = await resolveEmailForLoginInput(userIdentifier);

            if (!resolvedEmail) {
                if (message) {
                    message.style.color = '#dc3545';
                    message.textContent = 'Usuario no encontrado en profiles.';
                }
                return;
            }

            if (typeof supabaseClient === 'undefined' || !supabaseClient || !supabaseClient.auth) {
                if (message) {
                    message.style.color = '#dc3545';
                    message.textContent = 'Supabase Auth no está inicializado.';
                }
                return;
            }

            const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({
                email: resolvedEmail,
                password: pass
            });

            if (authError || !authData || !authData.user) {
                if (message) {
                    message.style.color = '#dc3545';
                    message.textContent = authError && authError.message
                        ? `Acceso denegado: ${authError.message}`
                        : 'Usuario o contraseña incorrectos.';
                }
                return;
            }

            await enterAppWithAuthenticatedUser(authData.user, userIdentifier);
        } catch (err) {
            console.error('Error en inicio de sesión:', err);
            if (message) {
                message.style.color = '#dc3545';
                message.textContent = 'Error al iniciar sesión.';
            }
        }
    });
}

// Escuchar sesión activa / enlaces de Auth (#access_token)
if (typeof supabaseClient !== 'undefined' && supabaseClient && supabaseClient.auth) {
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
        if ((event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY') && session && session.user) {
            if (window.location.hash && window.location.hash.includes('access_token')) {
                history.replaceState(null, '', window.location.pathname + window.location.search);
            }
            if (!currentLoggedInUserProfile) {
                await enterAppWithAuthenticatedUser(session.user);
            }
        }
    });
}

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
