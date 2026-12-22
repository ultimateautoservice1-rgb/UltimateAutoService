import { compareAlphaAZ, escapeHtml } from '../Core/DateUtils.js';
import { getClientUsersMap, loadClients, saveClientUsersMap } from '../Services/StorageService.js';

export function generateDefaultUsername(clientName, idx) {
    const clean = String(clientName || 'cliente')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    return `${clean || 'cliente'}${idx + 1}`;
}

export function generateDefaultPassword() {
    return 'Auto' + Math.floor(1000 + Math.random() * 9000);
}

export function getOrCreateClientCreds(client, index = 0) {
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

export function editClientCredentials(clientId) {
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
}

export function renderUsersScreen() {
    const container = document.getElementById('users-list-container');
    if (!container) return;

    const searchEl = document.getElementById('user-search-input');
    const term = (searchEl ? searchEl.value : '').toLowerCase().trim();
    const clients = loadClients().sort((a, b) => compareAlphaAZ(a.name, b.name));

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
}

window.editClientCredentials = editClientCredentials;
window.renderUsersScreen = renderUsersScreen;