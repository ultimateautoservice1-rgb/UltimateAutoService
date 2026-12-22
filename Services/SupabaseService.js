import { AUTH_CONFIG, BILLING_CONFIG, DB_TABLES, STORAGE_KEYS } from '../Core/Config.js';
import { getFormattedUSDateTime } from '../Core/DateUtils.js';
import { compareAlphaAZ } from '../Core/DateUtils.js';

let cachedClients = [];
let cachedNotes = [];

function syncWindowCaches() {
    window.clientsCache = cachedClients;
    window.notesCache = cachedNotes;
}

export function getClientsCache() {
    return cachedClients;
}

export function setClientsCache(list) {
    cachedClients = Array.isArray(list) ? list : [];
    syncWindowCaches();
}

export function getNotesCache() {
    return cachedNotes;
}

export function setNotesCache(list) {
    cachedNotes = Array.isArray(list) ? list : [];
    syncWindowCaches();
}

export function getSupabase() {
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

export function readLocalClientsCache() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.CLIENTS_CACHE);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

export function writeLocalClientsCache(list) {
    try {
        localStorage.setItem(STORAGE_KEYS.CLIENTS_CACHE, JSON.stringify(Array.isArray(list) ? list : []));
    } catch (e) {}
}

export function syncMaxInvoiceCounter() {
    let maxNum = 0;
    cachedClients.forEach(c => {
        (c.invoices || []).forEach(inv => {
            const num = parseInt(inv.id, 10);
            if (!isNaN(num) && num > maxNum) {
                maxNum = num;
            }
        });
    });
    const localVal = parseInt(localStorage.getItem(STORAGE_KEYS.INVOICE_COUNTER), 10) || BILLING_CONFIG.INITIAL_INVOICE_NUMBER;
    const finalNext = Math.max(localVal, maxNum + 1);
    localStorage.setItem(STORAGE_KEYS.INVOICE_COUNTER, String(finalNext));
}

export async function guardarReciboEnSupabase(invoiceData) {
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
            .from(DB_TABLES.RECEIPTS)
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
}

export async function refreshClientsCache() {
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
        syncWindowCaches();
        syncMaxInvoiceCounter();
        return cachedClients;
    }

    const { data, error } = await db
        .from(DB_TABLES.CLIENTS)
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
        syncWindowCaches();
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

    syncWindowCaches();
    writeLocalClientsCache(cachedClients);
    syncMaxInvoiceCounter();
    return cachedClients;
}

export async function refreshNotesCache() {
    let localNotes = [];
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.NOTES);
        localNotes = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(localNotes)) localNotes = [];
    } catch (e) {
        localNotes = [];
    }

    const db = getSupabase();
    if (!db) {
        cachedNotes = localNotes.filter(n => Number(n.id) !== AUTH_CONFIG.PERSONAL_ID);
        syncWindowCaches();
        return cachedNotes;
    }

    const { data, error } = await db
        .from(DB_TABLES.NOTES)
        .select('*')
        .order('id', { ascending: false });

    if (error) {
        console.warn('No se pudo leer notas desde Supabase (usando caché local):', error.message);
        cachedNotes = localNotes.filter(n => Number(n.id) !== AUTH_CONFIG.PERSONAL_ID);
        syncWindowCaches();
        return cachedNotes;
    }

    const dbNotes = (data || [])
        .filter(row => Number(row.id) !== AUTH_CONFIG.PERSONAL_ID && (row.title || '').toLowerCase() !== 'personal')
        .map(row => ({
            id: Number(row.id),
            title: row.title || 'Recordatorio',
            text: row.text || '',
            createdAt: row.created_at ? getFormattedUSDateTime(new Date(row.created_at)) : '',
            done: Boolean(row.done)
        }));

    cachedNotes = dbNotes;
    syncWindowCaches();
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(cachedNotes));
    return cachedNotes;
}

syncWindowCaches();
window.guardarReciboEnSupabase = guardarReciboEnSupabase;
