import { AUTH_CONFIG, DB_TABLES, STORAGE_KEYS } from '../Core/Config.js';
import {
    getSupabase,
    guardarReciboEnSupabase,
    refreshClientsCache,
    refreshNotesCache,
    setNotesCache
} from './SupabaseService.js';
import {
    getCalendarEvents,
    getClientUsersMap,
    loadClients,
    loadNotes,
    saveCalendarEvents,
    saveClientUsersMap
} from './StorageService.js';

export async function exportBackupJSON() {
    await refreshClientsCache();
    await refreshNotesCache();
    const backupObj = {
        exportedAt: new Date().toISOString(),
        lastInvoiceNumber: window.getInvoiceNumber ? window.getInvoiceNumber() : 1,
        clientsData: loadClients(),
        notesData: loadNotes(),
        calendarEvents: getCalendarEvents(),
        clientUsers: getClientUsersMap()
    };
    const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'respaldo-ultimate-auto-service.json';
    a.click();
    URL.revokeObjectURL(url);
}

export async function syncClientsArrayToSupabase(clientsArray, explicitLastInvoiceNumber = null) {
    const currentNext = window.getInvoiceNumber ? window.getInvoiceNumber() : 1;
    if (!Array.isArray(clientsArray) || clientsArray.length === 0) {
        return { migratedClients: 0, nextInvoiceNumber: currentNext };
    }

    let maxInvoiceNum = currentNext - 1;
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
                .from(DB_TABLES.CLIENTS)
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
                    .from(DB_TABLES.CLIENTS)
                    .update({ invoices: mergedInvoices, phone: payloadCliente.phone })
                    .eq('id', existing[0].id);
            } else {
                await db
                    .from(DB_TABLES.CLIENTS)
                    .insert([payloadCliente]);
            }

            for (const inv of invoices) {
                await guardarReciboEnSupabase(inv);
            }
        }

        migratedClients++;
    }

    const nextInvoiceNumber = Math.max(currentNext, maxInvoiceNum + 1);
    localStorage.setItem(STORAGE_KEYS.INVOICE_COUNTER, String(nextInvoiceNumber));
    if (window.updateInvoiceDisplay) window.updateInvoiceDisplay();
    await refreshClientsCache();

    return { migratedClients, nextInvoiceNumber };
}

export function triggerImportBackupJSON() {
    const fileInput = document.getElementById('import-json-file');
    if (fileInput) {
        fileInput.value = '';
        fileInput.click();
    }
}

export async function handleImportBackupFile(event) {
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
                if (Number(n.id) === AUTH_CONFIG.PERSONAL_ID) continue;
                await db.from(DB_TABLES.NOTES).upsert([{
                    id: Number(n.id || Date.now()),
                    title: n.title || 'Recordatorio',
                    text: n.text || '',
                    done: Boolean(n.done)
                }]);
            }
            await refreshNotesCache();
        } else if (Array.isArray(parsed.notesData)) {
            const filtered = parsed.notesData.filter(n => Number(n.id) !== AUTH_CONFIG.PERSONAL_ID);
            setNotesCache(filtered);
            localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(filtered));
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
        const folio = window.formatInvoiceNumber ? window.formatInvoiceNumber(res.nextInvoiceNumber) : res.nextInvoiceNumber;
        alert(`Importación lista: ${res.migratedClients} cliente(s) procesados. Siguiente Invoice: ${folio}.`);
    } catch (err) {
        console.error('Error leyendo archivo JSON:', err);
        alert('No se pudo leer el archivo JSON. Verifica que sea un respaldo válido.');
    }
}

export async function migrateOldIndexedDBToSupabase() {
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
    const folio = window.formatInvoiceNumber ? window.formatInvoiceNumber(res.nextInvoiceNumber) : res.nextInvoiceNumber;
    alert(`Migración lista: ${res.migratedClients} cliente(s) subidos a Supabase. Siguiente Invoice: ${folio}.`);
}

window.exportBackupJSON = exportBackupJSON;
window.triggerImportBackupJSON = triggerImportBackupJSON;
window.handleImportBackupFile = handleImportBackupFile;
window.migrateOldIndexedDBToSupabase = migrateOldIndexedDBToSupabase;