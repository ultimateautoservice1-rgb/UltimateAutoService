import { AUTH_CONFIG, DB_TABLES, STORAGE_KEYS } from '../Core/Config.js';
import { escapeHtml, getFormattedUSDateTime } from '../Core/DateUtils.js';
import {
    getSupabase,
    refreshNotesCache,
    setNotesCache
} from '../Services/SupabaseService.js';
import { loadNotes } from '../Services/StorageService.js';

export async function addNoteReminder() {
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
            .from(DB_TABLES.NOTES)
            .insert([{
                id: newNote.id,
                title: newNote.title,
                text: newNote.text,
                done: newNote.done
            }]);

        if (error) {
            console.warn('No se pudo guardar nota en Supabase (guardando en caché local):', error.message);
            const updated = [newNote, ...loadNotes()];
            setNotesCache(updated);
            localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(updated));
        } else {
            await refreshNotesCache();
        }
    } else {
        const updated = [newNote, ...loadNotes()];
        setNotesCache(updated);
        localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(updated));
    }

    if (titleInput) titleInput.value = '';
    if (textInput) textInput.value = '';
    renderNotesList();
    renderStartupNotesBanner();
}

export async function toggleNoteDone(noteId) {
    const targetNote = loadNotes().find(n => Number(n.id) === Number(noteId));
    if (!targetNote) return;

    const nextDone = !targetNote.done;
    const db = getSupabase();

    if (db) {
        const { error } = await db
            .from(DB_TABLES.NOTES)
            .update({ done: nextDone })
            .eq('id', Number(noteId));

        if (error) {
            console.warn('No se pudo actualizar nota en Supabase (actualizando caché local):', error.message);
            const updated = loadNotes().map(n => Number(n.id) === Number(noteId) ? { ...n, done: nextDone } : n);
            setNotesCache(updated);
            localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(updated));
        } else {
            await refreshNotesCache();
        }
    } else {
        const updated = loadNotes().map(n => Number(n.id) === Number(noteId) ? { ...n, done: nextDone } : n);
        setNotesCache(updated);
        localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(updated));
    }

    renderNotesList();
    renderStartupNotesBanner();
}

export async function deleteNoteReminder(noteId) {
    if (!confirm('¿Borrar esta nota por completo?')) return;

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(DB_TABLES.NOTES)
            .delete()
            .eq('id', Number(noteId));

        if (error) {
            console.warn('No se pudo borrar nota en Supabase (borrando de caché local):', error.message);
        }
    }

    const updated = loadNotes().filter(n => Number(n.id) !== Number(noteId) && Number(n.id) !== AUTH_CONFIG.PERSONAL_ID);
    setNotesCache(updated);
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(updated));
    renderNotesList();
    renderStartupNotesBanner();
}

export function renderNotesList() {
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

export function renderStartupNotesBanner() {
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
}

window.addNoteReminder = addNoteReminder;
window.toggleNoteDone = toggleNoteDone;
window.deleteNoteReminder = deleteNoteReminder;
window.renderStartupNotesBanner = renderStartupNotesBanner;